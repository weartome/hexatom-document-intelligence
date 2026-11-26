export interface DiffToken {
  kind: 'equal' | 'removed' | 'added';
  text: string;
}

export interface SideBySideDiffRow {
  kind: 'unchanged' | 'changed' | 'removed' | 'added';
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  leftText: string;
  rightText: string;
  leftTokens: DiffToken[];
  rightTokens: DiffToken[];
}

export interface SideBySideDiffStats {
  totalRows: number;
  unchangedLines: number;
  changedLines: number;
  removedLines: number;
  addedLines: number;
  changeRatioPercent: number;
}

export interface SideBySideDiffResult {
  rows: SideBySideDiffRow[];
  stats: SideBySideDiffStats;
}

function tokenizeLine(line: string): string[] {
  if (!line) return [];
  return line.match(/\S+|\s+/g) ?? [line];
}

function computeTokenDiff(leftLine: string, rightLine: string): {
  leftTokens: DiffToken[];
  rightTokens: DiffToken[];
} {
  if (leftLine === rightLine) {
    return {
      leftTokens: leftLine ? [{ kind: 'equal', text: leftLine }] : [],
      rightTokens: rightLine ? [{ kind: 'equal', text: rightLine }] : [],
    };
  }

  const a = tokenizeLine(leftLine);
  const b = tokenizeLine(rightLine);

  // Guardrail for very long lines: highlight full line cleanly without quadratic work
  if (a.length * b.length > 25_000) {
    return {
      leftTokens: leftLine ? [{ kind: 'removed', text: leftLine }] : [],
      rightTokens: rightLine ? [{ kind: 'added', text: rightLine }] : [],
    };
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const leftTokens: DiffToken[] = [];
  const rightTokens: DiffToken[] = [];

  const pushToken = (target: DiffToken[], kind: DiffToken['kind'], text: string) => {
    if (!text) return;
    const prev = target[target.length - 1];
    if (prev && prev.kind === kind) {
      prev.text += text;
    } else {
      target.push({ kind, text });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      pushToken(leftTokens, 'equal', a[i]);
      pushToken(rightTokens, 'equal', b[j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      pushToken(leftTokens, 'removed', a[i]);
      i++;
    } else {
      pushToken(rightTokens, 'added', b[j]);
      j++;
    }
  }
  while (i < m) {
    pushToken(leftTokens, 'removed', a[i++]);
  }
  while (j < n) {
    pushToken(rightTokens, 'added', b[j++]);
  }

  return { leftTokens, rightTokens };
}

/**
 * Pure deterministic side-by-side line and inline-token diff engine comparing
 * legacy source text (left) against post-conversion Unicode output (right).
 */
export function computeSideBySideDiff(leftInput: string, rightInput: string): SideBySideDiffResult {
  const leftNorm = leftInput.replace(/\r\n?/g, '\n');
  const rightNorm = rightInput.replace(/\r\n?/g, '\n');

  if (!leftNorm && !rightNorm) {
    return {
      rows: [],
      stats: {
        totalRows: 0,
        unchangedLines: 0,
        changedLines: 0,
        removedLines: 0,
        addedLines: 0,
        changeRatioPercent: 0,
      },
    };
  }

  const leftLines = leftNorm.split('\n');
  const rightLines = rightNorm.split('\n');
  const m = leftLines.length;
  const n = rightLines.length;

  type LineOp = { type: 'equal' | 'remove' | 'add'; leftIdx?: number; rightIdx?: number };
  const ops: LineOp[] = [];

  if (m * n <= 160_000) {
    // Exact LCS line alignment
    const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (leftLines[i] === rightLines[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (leftLines[i] === rightLines[j]) {
        ops.push({ type: 'equal', leftIdx: i, rightIdx: j });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'remove', leftIdx: i });
        i++;
      } else {
        ops.push({ type: 'add', rightIdx: j });
        j++;
      }
    }
    while (i < m) ops.push({ type: 'remove', leftIdx: i++ });
    while (j < n) ops.push({ type: 'add', rightIdx: j++ });
  } else {
    // Bounded O(N) positional alignment for very large multi-thousand-line files
    const maxLen = Math.max(m, n);
    for (let k = 0; k < maxLen; k++) {
      if (k < m && k < n) {
        if (leftLines[k] === rightLines[k]) {
          ops.push({ type: 'equal', leftIdx: k, rightIdx: k });
        } else {
          ops.push({ type: 'remove', leftIdx: k });
          ops.push({ type: 'add', rightIdx: k });
        }
      } else if (k < m) {
        ops.push({ type: 'remove', leftIdx: k });
      } else {
        ops.push({ type: 'add', rightIdx: k });
      }
    }
  }

  // Pair contiguous remove + add hunks into side-by-side 'changed' rows
  const rows: SideBySideDiffRow[] = [];
  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.type === 'equal') {
      const l = leftLines[op.leftIdx!];
      const r = rightLines[op.rightIdx!];
      rows.push({
        kind: 'unchanged',
        leftLineNumber: op.leftIdx! + 1,
        rightLineNumber: op.rightIdx! + 1,
        leftText: l,
        rightText: r,
        leftTokens: l ? [{ kind: 'equal', text: l }] : [],
        rightTokens: r ? [{ kind: 'equal', text: r }] : [],
      });
      idx++;
      continue;
    }

    const removedChunk: number[] = [];
    const addedChunk: number[] = [];
    while (idx < ops.length && ops[idx].type !== 'equal') {
      if (ops[idx].type === 'remove') removedChunk.push(ops[idx].leftIdx!);
      else addedChunk.push(ops[idx].rightIdx!);
      idx++;
    }

    const pairCount = Math.max(removedChunk.length, addedChunk.length);
    for (let p = 0; p < pairCount; p++) {
      const lIdx = removedChunk[p];
      const rIdx = addedChunk[p];
      if (lIdx !== undefined && rIdx !== undefined) {
        const lText = leftLines[lIdx];
        const rText = rightLines[rIdx];
        const { leftTokens, rightTokens } = computeTokenDiff(lText, rText);
        rows.push({
          kind: 'changed',
          leftLineNumber: lIdx + 1,
          rightLineNumber: rIdx + 1,
          leftText: lText,
          rightText: rText,
          leftTokens,
          rightTokens,
        });
      } else if (lIdx !== undefined) {
        const lText = leftLines[lIdx];
        rows.push({
          kind: 'removed',
          leftLineNumber: lIdx + 1,
          rightLineNumber: null,
          leftText: lText,
          rightText: '',
          leftTokens: lText ? [{ kind: 'removed', text: lText }] : [],
          rightTokens: [],
        });
      } else if (rIdx !== undefined) {
        const rText = rightLines[rIdx];
        rows.push({
          kind: 'added',
          leftLineNumber: null,
          rightLineNumber: rIdx + 1,
          leftText: '',
          rightText: rText,
          leftTokens: [],
          rightTokens: rText ? [{ kind: 'added', text: rText }] : [],
        });
      }
    }
  }

  let unchangedLines = 0;
  let changedLines = 0;
  let removedLines = 0;
  let addedLines = 0;
  for (const row of rows) {
    if (row.kind === 'unchanged') unchangedLines++;
    else if (row.kind === 'changed') changedLines++;
    else if (row.kind === 'removed') removedLines++;
    else addedLines++;
  }

  const totalRows = rows.length;
  const diffRows = changedLines + removedLines + addedLines;
  const changeRatioPercent = totalRows > 0 ? Math.round((diffRows / totalRows) * 100) : 0;

  return {
    rows,
    stats: {
      totalRows,
      unchangedLines,
      changedLines,
      removedLines,
      addedLines,
      changeRatioPercent,
    },
  };
}
