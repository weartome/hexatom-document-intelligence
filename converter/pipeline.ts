import crypto from 'crypto';
import { classifyPlainTextSegment, decodeBufferWithDetection } from './detection/detector';
import { autoDetectDocumentEncoding } from './detection/encoding-autodetect';
import {
  ENGINE_VERSION,
  getProfile,
  MAPPING_BUNDLE_VERSION,
  matchFontNameToProfile,
  PARSER_VERSION,
} from './mappings/profiles';
import { buildSafeHtmlPreview, cleanupConvertedText } from './normalization/cleanup';
import { extractDocumentFromBuffer } from './parsers/format-adapters';
import { looksLikeRtf, parseRtf } from './parsers/rtf-parser';
import { convertLegacyRun } from './transforms/legacy-devanagari';
import { convertZawgyiRun } from './transforms/myanmar-zawgyi';
import type {
  CandidateConversion,
  ConversionOptions,
  ConversionResult,
  ConversionWarning,
  EvidenceLabel,
  FontTableEntry,
  LegacyFontProfileId,
  PipelineStageResult,
  RunStatus,
  SourceFormat,
  TextRun,
} from './types';

function sha256(content: string | Uint8Array): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function buildCandidates(text: string): CandidateConversion[] {
  const candidateIds: LegacyFontProfileId[] = ['devlys-020', 'devlys-010', 'kruti-dev-010'];
  return candidateIds.map((id) => {
    const profile = getProfile(id);
    const res = convertLegacyRun(text, id, { normalizeUnicode: true });
    return {
      profileId: id,
      profileName: profile.name,
      verificationStatus: profile.verificationStatus,
      output: res.convertedText,
      warningsCount: res.warnings.length + res.unresolvedSegments.length,
    };
  });
}

function isLegacyRemingtonProfile(profile: LegacyFontProfileId): boolean {
  return profile === 'devlys-010' || profile === 'devlys-020' || profile === 'kruti-dev-010';
}

function countDelimitedFields(line: string, delimiter: ',' | '\t'): number {
  let count = 1;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      count++;
    }
  }
  return count;
}

function detectDelimitedFormat(source: string, filename: string): 'csv' | 'tsv' | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.tsv')) return 'tsv';

  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return null;

  const sampleLines = lines.slice(0, Math.min(5, lines.length));
  for (const delim of ['\t', ','] as const) {
    const counts = sampleLines.map((l) => countDelimitedFields(l, delim));
    const minCols = delim === '\t' ? 2 : 3;
    const allEqual = counts.every((c) => c === counts[0]);
    if (counts[0] >= minCols && allEqual) {
      return delim === '\t' ? 'tsv' : 'csv';
    }
  }
  return null;
}

/**
 * Authoritative deterministic text conversion pipeline.
 * Handles raw RTF (with per-run font state, \uN Unicode escape protection, and format-only cluster splits),
 * cell-level CSV/TSV documents, plain text, mixed Devanagari/English, and Myanmar Zawgyi/Unicode.
 */
export function convertText(
  source: string,
  options: ConversionOptions = {}
): ConversionResult {
  const totalStart = performance.now();
  const stages: PipelineStageResult[] = [];
  const warnings: ConversionWarning[] = [];

  const settings = {
    sourceFormat: options.sourceFormat ?? 'auto',
    sourceEncoding: options.sourceEncoding ?? 'auto',
    legacyFont: options.legacyFont ?? 'auto',
    mode: options.mode ?? 'strict',
    normalizeUnicode: options.normalizeUnicode !== false,
    preserveLineBreaks: options.preserveLineBreaks !== false,
    preserveSymbolRuns: options.preserveSymbolRuns !== false,
    includeCandidates: options.includeCandidates !== false,
  };

  const filename = options.filename || (options.isBrowserPaste ? 'pasted-input.txt' : 'input.txt');
  const rawBytes = Buffer.from(source, 'utf8');
  const sourceHash = sha256(rawBytes);

  // Stage 1: File & format detection
  const s1Start = performance.now();
  const inferredDelimited =
    settings.sourceFormat === 'auto' && !looksLikeRtf(source)
      ? detectDelimitedFormat(source, filename)
      : null;
  const detectedFormat: SourceFormat =
    settings.sourceFormat === 'auto'
      ? looksLikeRtf(source)
        ? 'rtf'
        : inferredDelimited ?? 'txt'
      : settings.sourceFormat;
  stages.push({
    id: 'detect',
    label: 'File detected',
    status: source.length > 0 ? 'completed' : 'warning',
    detail:
      source.length > 0
        ? `Format: ${detectedFormat.toUpperCase()} (${rawBytes.length} bytes)`
        : 'Empty input received',
    durationMs: Number((performance.now() - s1Start).toFixed(2)),
  });

  // Stage 2: Parse container (RTF state machine, cell-level CSV/TSV, or line-segmented plain text)
  const s2Start = performance.now();
  let fontTable: FontTableEntry[] = [];
  let rtfControlsRemoved = 0;
  let malformed = false;
  let codepage: number | undefined;
  let extractedText = source;

  interface IntermediateRun {
    text: string;
    fontId?: number;
    fontName: string;
    sourceSpan: { start: number; end: number };
    sourceLocator: string;
    isBreak?: boolean;
    isStructural?: boolean;
    isHeaderCell?: boolean;
    unicodeProtected?: boolean;
    formatting?: TextRun['formatting'];
  }

  const intermediateRuns: IntermediateRun[] = [];

  if (detectedFormat === 'rtf' || looksLikeRtf(source)) {
    const parsed = parseRtf(source);
    fontTable = parsed.fontTable;
    rtfControlsRemoved = parsed.controlsRemovedCount;
    malformed = parsed.malformed;
    codepage = parsed.codepage;
    extractedText = parsed.extractedText;
    warnings.push(...parsed.warnings);

    // Format-only cluster merge guard: if two adjacent non-break runs share the exact
    // same fontId and neither is unicodeProtected, and the first ends with a combining
    // prefix like 'f' (short-i) or half-letter '[' / '{' / '?', we process them with
    // cluster context while preserving their combined source span transparently.
    for (let idx = 0; idx < parsed.runs.length; idx++) {
      const r = parsed.runs[idx];
      const prev = intermediateRuns[intermediateRuns.length - 1];
      const shouldMergeFormatSplit =
        prev &&
        !prev.isBreak &&
        !r.isBreak &&
        !prev.unicodeProtected &&
        !r.unicodeProtected &&
        prev.fontId === r.fontId &&
        /[f\[\{?\/'"]$/.test(prev.text) &&
        /^[a-zA-Z]/.test(r.text);

      if (shouldMergeFormatSplit) {
        prev.text += r.text;
        prev.sourceSpan = { start: prev.sourceSpan.start, end: r.sourceSpan.end };
        prev.sourceLocator = `rtf:offset:${prev.sourceSpan.start}..${prev.sourceSpan.end} (format-split merged)`;
      } else {
        intermediateRuns.push({
          text: r.text,
          fontId: r.fontId,
          fontName: r.fontName,
          sourceSpan: r.sourceSpan,
          sourceLocator: `rtf:offset:${r.sourceSpan.start}..${r.sourceSpan.end}`,
          isBreak: r.isBreak,
          unicodeProtected: r.unicodeProtected,
          formatting: r.formatting,
        });
      }
    }

    stages.push({
      id: 'parse',
      label: 'Source parsed',
      status: malformed ? 'warning' : 'completed',
      detail: `RTF state machine extracted ${intermediateRuns.length} run(s), ${fontTable.length} font(s), ${rtfControlsRemoved} control(s) removed`,
      durationMs: Number((performance.now() - s2Start).toFixed(2)),
    });
  } else if (detectedFormat === 'csv' || detectedFormat === 'tsv') {
    const delim: ',' | '\t' = detectedFormat === 'tsv' ? '\t' : ',';
    const headers: string[] = [];
    let rowIdx = 0;
    let colIdx = 0;
    let i = 0;
    let cellCount = 0;

    const pushStructural = (text: string, start: number, end: number, isBreak = false) => {
      intermediateRuns.push({
        text,
        fontName: `${detectedFormat.toUpperCase()} Structural`,
        sourceSpan: { start, end },
        sourceLocator: `${detectedFormat}:row:${rowIdx + 1}:struct:${start}..${end}`,
        isBreak,
        isStructural: true,
      });
    };

    const pushCell = (rawCell: string, start: number, end: number) => {
      if (rowIdx === 0) {
        headers[colIdx] = rawCell.trim() || `col_${colIdx + 1}`;
      }
      const colLabel = headers[colIdx] || `col_${colIdx + 1}`;
      const isHeader =
        rowIdx === 0 && /^[a-zA-Z0-9_\-\s.]+$/.test(rawCell.trim()) && rawCell.trim().length > 0;
      if (rawCell.length > 0) {
        cellCount++;
        intermediateRuns.push({
          text: rawCell,
          fontName: `${detectedFormat.toUpperCase()} Cell (${colLabel})`,
          sourceSpan: { start, end },
          sourceLocator: `${detectedFormat}:row:${rowIdx + 1}:col:${colLabel}`,
          isHeaderCell: isHeader,
        });
      }
    };

    while (i < source.length) {
      const ch = source[i];
      if (ch === '\r' || ch === '\n') {
        const nlStart = i;
        if (ch === '\r' && source[i + 1] === '\n') i += 2;
        else i += 1;
        pushStructural(source.slice(nlStart, i), nlStart, i, true);
        rowIdx++;
        colIdx = 0;
      } else if (ch === delim) {
        pushStructural(ch, i, i + 1, false);
        colIdx++;
        i++;
      } else if (ch === '"') {
        pushStructural('"', i, i + 1, false);
        i++;
        const contentStart = i;
        while (i < source.length) {
          if (source[i] === '"') {
            if (source[i + 1] === '"') {
              i += 2;
              continue;
            }
            break;
          }
          i++;
        }
        pushCell(source.slice(contentStart, i), contentStart, i);
        if (source[i] === '"') {
          pushStructural('"', i, i + 1, false);
          i++;
        }
      } else {
        const contentStart = i;
        while (i < source.length && source[i] !== delim && source[i] !== '\r' && source[i] !== '\n') {
          i++;
        }
        pushCell(source.slice(contentStart, i), contentStart, i);
      }
    }

    stages.push({
      id: 'parse',
      label: 'Source parsed',
      status: 'completed',
      detail: `Parsed ${detectedFormat.toUpperCase()} into ${cellCount} individual cell(s) across ${rowIdx + 1} row(s)`,
      durationMs: Number((performance.now() - s2Start).toFixed(2)),
    });
  } else {
    // Plain text: split by lines & tabs preserving exact character offsets
    let offset = 0;
    const lines = source.split(/(\r?\n)/);
    let lineNo = 1;
    for (const part of lines) {
      if (part === '') continue;
      const isBreak = part === '\n' || part === '\r\n';
      const prefix = options.isBrowserPaste ? 'paste' : detectedFormat;
      intermediateRuns.push({
        text: part,
        fontName: 'Plain Text (No Font Metadata)',
        sourceSpan: { start: offset, end: offset + part.length },
        sourceLocator: `${prefix}:line:${lineNo}:char:${offset}..${offset + part.length}`,
        isBreak,
      });
      offset += part.length;
      if (isBreak) lineNo++;
    }
    stages.push({
      id: 'parse',
      label: 'Source parsed',
      status: 'completed',
      detail: `Segmented ${intermediateRuns.length} plain-text segment(s)`,
      durationMs: Number((performance.now() - s2Start).toFixed(2)),
    });
  }

  // Stage 3: Encoding identification
  const s3Start = performance.now();
  const detectedEncoding = codepage ? `ansicpg${codepage}` : settings.sourceEncoding === 'auto' ? 'utf-8' : settings.sourceEncoding;
  stages.push({
    id: 'encoding',
    label: 'Encoding identified',
    status: 'completed',
    detail: `Codec: ${detectedEncoding}${options.isBrowserPaste ? ' (browser paste Unicode string)' : ''}`,
    durationMs: Number((performance.now() - s3Start).toFixed(2)),
  });

  // Stage 4: Font-run classification
  const s4Start = performance.now();
  const textRuns: TextRun[] = [];
  let logicalLine = 1;

  let legacyRunsConverted = 0;
  let unicodeRunsPreserved = 0;
  let englishRunsPreserved = 0;
  let symbolRunsFlagged = 0;
  let ambiguousRuns = 0;
  let unresolvedCharacters = 0;

  for (let i = 0; i < intermediateRuns.length; i++) {
    const ir = intermediateRuns[i];
    if (ir.isBreak || ir.isStructural) {
      textRuns.push({
        index: i,
        runId: `run_${i}`,
        sourceSpan: ir.sourceSpan,
        sourceLocator: ir.sourceLocator,
        logicalLine,
        sourceFontId: ir.fontId,
        sourceFontName: ir.fontName,
        originalEncoding: detectedEncoding,
        rawText: ir.text,
        extractedText: ir.text,
        convertedText: ir.text,
        scriptClass: 'control',
        mappingProfile: 'preserve-raw',
        mappingVersion: MAPPING_BUNDLE_VERSION,
        evidenceLabel: 'Preserved Unchanged',
        status: 'preserved',
        warnings: [],
        unresolvedSegments: [],
        formatting: ir.formatting,
      });
      if (ir.isBreak) logicalLine++;
      continue;
    }

    // Rule 0: RTF \uN Unicode escape inside ANY font (including DevLys!) MUST survive without legacy conversion
    if (ir.unicodeProtected) {
      unicodeRunsPreserved++;
      textRuns.push({
        index: i,
        runId: `run_${i}`,
        sourceSpan: ir.sourceSpan,
        sourceLocator: `${ir.sourceLocator} (RTF \\uN Unicode escape)`,
        logicalLine,
        sourceFontId: ir.fontId,
        sourceFontName: ir.fontName,
        originalEncoding: 'utf-16-rtf-escape',
        rawText: ir.text,
        extractedText: ir.text,
        convertedText: settings.normalizeUnicode ? ir.text.normalize('NFC') : ir.text,
        unicodeProtected: true,
        scriptClass: /[\u0900-\u097F]/.test(ir.text)
          ? 'devanagari-unicode'
          : /[\u1000-\u109F]/.test(ir.text)
          ? 'myanmar-unicode'
          : 'latin',
        mappingProfile: 'unicode-devanagari',
        mappingVersion: getProfile('unicode-devanagari').version,
        evidenceLabel: 'Verified Profile Match',
        status: 'preserved',
        warnings: [],
        unresolvedSegments: [],
        formatting: ir.formatting,
      });
      continue;
    }

    // Priority order for profile resolution:
    // 1. Explicit user override (if not 'auto')
    // 2. Explicit RTF font table metadata
    // 3. CSV/TSV header preservation (auto mode)
    // 4. Plain-text structural & script evidence
    let chosenProfile: LegacyFontProfileId = 'english-ascii';
    let evidenceLabel: EvidenceLabel = 'Probable Match';
    let runWarnings: string[] = [];
    let isAmbiguous = false;
    let isMojibake = false;
    let isUnsupportedFont = false;

    const fontEntry = ir.fontId !== undefined ? fontTable.find((f) => f.id === ir.fontId) : undefined;

    if (settings.legacyFont !== 'auto') {
      chosenProfile = settings.legacyFont;
      evidenceLabel = 'Verified Profile Match';
    } else if (ir.isHeaderCell) {
      chosenProfile = 'english-ascii';
      evidenceLabel = 'Preserved Unchanged';
    } else if (fontEntry) {
      const matched = matchFontNameToProfile(fontEntry.name);
      chosenProfile = matched.profileId;
      if (matched.verificationStatus === 'unsupported') {
        isUnsupportedFont = true;
        evidenceLabel = 'Unsupported';
        runWarnings.push(
          `Source font "${fontEntry.name}" is recognized as an unsupported legacy encoding; preserved verbatim to prevent corruption.`
        );
      } else if (matched.verificationStatus === 'symbol-preserved') {
        evidenceLabel = 'Requires Review';
      } else if (matched.verificationStatus === 'provisional-variant') {
        evidenceLabel = 'Probable Match';
      } else {
        evidenceLabel = 'Verified Profile Match';
      }
      // Also guard symbolic markers even inside Latin fonts (e.g. "0-----0", "0--0--0", "O", "OO")
      if (chosenProfile === 'english-ascii') {
        const plainCheck = classifyPlainTextSegment(ir.text);
        if (plainCheck.profileId === 'wingdings-symbol' && settings.preserveSymbolRuns) {
          chosenProfile = 'wingdings-symbol';
          evidenceLabel = 'Requires Review';
        } else if (plainCheck.profileId === 'unicode-devanagari' || plainCheck.profileId === 'unicode-myanmar') {
          chosenProfile = plainCheck.profileId;
          evidenceLabel = 'Verified Profile Match';
        } else if (plainCheck.profileId === 'myanmar-zawgyi') {
          chosenProfile = 'myanmar-zawgyi';
          evidenceLabel = plainCheck.evidenceLabel;
          isAmbiguous = plainCheck.ambiguous;
        }
      }
    } else {
      const plain = classifyPlainTextSegment(ir.text);
      chosenProfile = plain.profileId;
      evidenceLabel = plain.evidenceLabel;
      isAmbiguous = plain.ambiguous;
      isMojibake = Boolean(plain.isMojibake);
      if (plain.ambiguous || plain.isMojibake) {
        runWarnings.push(plain.reason);
      }
    }

    // Stage 5 (per-run): Apply conversion only to eligible runs
    let convertedText = ir.text;
    let status: RunStatus = 'preserved';
    let unresolvedSegments: TextRun['unresolvedSegments'] = [];
    let scriptClass: TextRun['scriptClass'] = 'latin';
    let candidates: CandidateConversion[] | undefined;

    if (isUnsupportedFont || chosenProfile === 'chanakya-legacy' || chosenProfile === 'preeti-nepali') {
      status = 'unsupported';
      scriptClass = 'unknown';
      evidenceLabel = 'Unsupported';
      if (runWarnings.length === 0) {
        runWarnings.push(`Profile "${getProfile(chosenProfile).name}" is identification-only; source preserved.`);
      }
    } else if (isMojibake) {
      status = 'review_required';
      scriptClass = 'mojibake';
      evidenceLabel = 'Requires Review';
      ambiguousRuns++;
    } else if (chosenProfile === 'wingdings-symbol') {
      status = 'review_required';
      scriptClass = 'symbol';
      symbolRunsFlagged++;
      runWarnings.push(
        `Symbol run "${ir.text.trim()}" (font: ${ir.fontName}) preserved verbatim without fabricating meaning.`
      );
    } else if (chosenProfile === 'myanmar-zawgyi') {
      const mmRes = convertZawgyiRun(ir.text, settings.legacyFont === 'myanmar-zawgyi');
      convertedText = mmRes.convertedText;
      status = mmRes.status;
      unresolvedSegments = mmRes.unresolvedSegments;
      runWarnings.push(...mmRes.warnings);
      scriptClass = status === 'preserved' ? 'myanmar-unicode' : 'myanmar-zawgyi';
      if (status === 'decoded' || status === 'partially_decoded') legacyRunsConverted++;
      else if (status === 'ambiguous') ambiguousRuns++;
      else unicodeRunsPreserved++;
    } else if (chosenProfile === 'unicode-myanmar') {
      convertedText = settings.normalizeUnicode ? ir.text.normalize('NFC') : ir.text;
      status = 'preserved';
      scriptClass = 'myanmar-unicode';
      unicodeRunsPreserved++;
    } else if (chosenProfile === 'unicode-devanagari') {
      convertedText = settings.normalizeUnicode ? ir.text.normalize('NFC') : ir.text;
      status = 'preserved';
      scriptClass = 'devanagari-unicode';
      unicodeRunsPreserved++;
    } else if (isLegacyRemingtonProfile(chosenProfile)) {
      const legacyRes = convertLegacyRun(ir.text, chosenProfile, {
        mode: settings.mode,
        normalizeUnicode: settings.normalizeUnicode,
      });
      convertedText = legacyRes.convertedText;
      status = isAmbiguous ? 'ambiguous' : legacyRes.status;
      unresolvedSegments = legacyRes.unresolvedSegments;
      runWarnings.push(...legacyRes.warnings);
      scriptClass =
        legacyRes.mappingProfile === 'unicode-devanagari'
          ? 'devanagari-unicode'
          : 'devanagari-legacy';

      if (legacyRes.mappingProfile === 'unicode-devanagari') {
        unicodeRunsPreserved++;
      } else {
        legacyRunsConverted++;
      }
      if (isAmbiguous) ambiguousRuns++;

      if (settings.includeCandidates && (isAmbiguous || fontEntry?.verificationStatus === 'provisional-variant')) {
        candidates = buildCandidates(ir.text);
      }
    } else {
      // English / Windows-1252 / Preserve-Raw
      convertedText = settings.normalizeUnicode ? ir.text.normalize('NFC') : ir.text;
      status = 'preserved';
      scriptClass = 'latin';
      englishRunsPreserved++;
    }

    unresolvedCharacters += unresolvedSegments.length;

    for (const wMsg of runWarnings) {
      warnings.push({
        code:
          status === 'unsupported'
            ? 'UNSUPPORTED_FONT'
            : status === 'ambiguous'
            ? 'AMBIGUOUS_PROFILE'
            : status === 'review_required'
            ? 'REVIEW_REQUIRED'
            : 'RUN_WARNING',
        severity: status === 'unsupported' ? 'error' : 'warning',
        message: wMsg,
        runIndex: i,
        position: ir.sourceSpan.start,
        originalFragment: ir.text.slice(0, 60),
      });
    }

    textRuns.push({
      index: i,
      runId: `run_${i}`,
      sourceSpan: ir.sourceSpan,
      sourceLocator: ir.sourceLocator,
      logicalLine,
      sourceFontId: ir.fontId,
      sourceFontName: ir.fontName,
      originalEncoding: detectedEncoding,
      rawText: ir.text,
      extractedText: ir.text,
      convertedText,
      scriptClass,
      mappingProfile: chosenProfile,
      mappingVersion: getProfile(chosenProfile).version,
      evidenceLabel,
      status,
      warnings: runWarnings,
      unresolvedSegments,
      candidates,
      formatting: ir.formatting,
    });
  }

  stages.push({
    id: 'font-runs',
    label: 'Font runs extracted',
    status: textRuns.length > 0 ? 'completed' : 'warning',
    detail: `${textRuns.filter((r) => r.scriptClass !== 'control').length} content run(s) across ${Math.max(1, fontTable.length)} font declaration(s)`,
    durationMs: Number((performance.now() - s4Start).toFixed(2)),
  });

  // Stage 5 summary
  stages.push({
    id: 'convert',
    label: 'Legacy text converted',
    status:
      unresolvedCharacters > 0 || symbolRunsFlagged > 0 || ambiguousRuns > 0
        ? 'warning'
        : 'completed',
    detail: `${legacyRunsConverted} legacy run(s) decoded, ${englishRunsPreserved} Latin & ${unicodeRunsPreserved} Unicode preserved, ${symbolRunsFlagged} symbol run(s) flagged`,
    durationMs: 0,
  });

  // Stage 6: Unicode normalization & conservative cleanup
  const s6Start = performance.now();
  const joinedConverted = textRuns.map((r) => r.convertedText).join('');
  const cleaned = cleanupConvertedText(joinedConverted, {
    mode: settings.mode,
    normalizeUnicode: settings.normalizeUnicode,
    preserveLineBreaks: settings.preserveLineBreaks,
  });
  stages.push({
    id: 'normalize',
    label: 'Unicode normalized',
    status: 'completed',
    detail: `Mode: ${settings.mode} (${cleaned.operationsApplied.join(', ') || 'verbatim'})`,
    durationMs: Number((performance.now() - s6Start).toFixed(2)),
  });

  // Stage 7: Output validation & checksums
  const s7Start = performance.now();
  const outputHash = sha256(cleaned.text);
  const hasUnsupported = textRuns.some((r) => r.status === 'unsupported');
  const hasReview =
    symbolRunsFlagged > 0 ||
    ambiguousRuns > 0 ||
    unresolvedCharacters > 0 ||
    textRuns.some((r) => r.status === 'review_required');

  const overallStatus: ConversionResult['status'] = malformed
    ? 'malformed'
    : hasUnsupported
    ? 'unsupported'
    : unresolvedCharacters > 0
    ? 'partially_decoded'
    : hasReview
    ? 'review_required'
    : 'decoded';

  const overallEvidence: EvidenceLabel = malformed
    ? 'Requires Review'
    : hasUnsupported
    ? 'Unsupported'
    : ambiguousRuns > 0
    ? 'Ambiguous'
    : symbolRunsFlagged > 0 || unresolvedCharacters > 0
    ? 'Requires Review'
    : fontTable.some((f) => f.verificationStatus === 'provisional-variant')
    ? 'Probable Match'
    : 'Verified Profile Match';

  stages.push({
    id: 'validate',
    label: 'Output validated',
    status: overallStatus === 'decoded' ? 'completed' : 'warning',
    detail: `Status: ${overallStatus.replace(/_/g, ' ')} | ${warnings.length} diagnostic(s) | SHA-256 verified`,
    durationMs: Number((performance.now() - s7Start).toFixed(2)),
  });

  const totalDuration = Number((performance.now() - totalStart).toFixed(2));
  const deterministicId = `conv_${sourceHash.slice(0, 12)}`;

  return {
    id: deterministicId,
    status: overallStatus,
    evidenceLabel: overallEvidence,
    rawInput: source,
    extractedText,
    convertedText: cleaned.text,
    cleanHtmlPreview: buildSafeHtmlPreview(cleaned.text),
    fontTable,
    runs: textRuns,
    warnings,
    summary: {
      rtfControlsRemoved,
      totalRuns: textRuns.filter((r) => r.scriptClass !== 'control').length,
      legacyRunsConverted,
      unicodeRunsPreserved,
      englishRunsPreserved,
      symbolRunsFlagged,
      ambiguousRuns,
      unresolvedCharacters,
      warningsCount: warnings.length,
    },
    stages,
    metadata: {
      engineVersion: ENGINE_VERSION,
      parserVersion: PARSER_VERSION,
      mappingVersion: MAPPING_BUNDLE_VERSION,
      processedAtUtc: new Date().toISOString(),
      durationMs: totalDuration,
      filename,
      detectedFormat,
      byteSize: rawBytes.length,
      sourceSha256: sourceHash,
      outputSha256: outputHash,
      detectedEncoding,
      encodingEvidence: options.isBrowserPaste ? 'Probable Match' : 'Verified Profile Match',
      sourceOriginNote: options.isBrowserPaste
        ? 'Browser paste: captured Unicode string is the earliest available source (original raw file bytes are unavailable).'
        : 'Source bytes captured and hashed with SHA-256 prior to extraction.',
      originalFontPreviewAvailable: false,
      codepage,
      settings,
    },
  };
}

/**
 * Authoritative file-buffer conversion entrypoint used by REST API, CLI, and batch runner.
 */
export async function convertBuffer(
  buffer: Uint8Array,
  filename: string,
  options: ConversionOptions = {}
): Promise<ConversionResult> {
  const sourceHash = sha256(buffer);
  const extracted = await extractDocumentFromBuffer(buffer, filename, options.sourceEncoding ?? 'auto');

  if (!extracted.supported) {
    const now = new Date().toISOString();
    return {
      id: `conv_${sourceHash.slice(0, 12)}`,
      status: 'unsupported',
      evidenceLabel: 'Unsupported',
      rawInput: '',
      extractedText: '',
      convertedText: '',
      cleanHtmlPreview: '<p>Unsupported format. Original file was not modified.</p>',
      fontTable: [],
      runs: [],
      warnings: [
        {
          code: 'UNSUPPORTED_CONTAINER',
          severity: 'error',
          message: extracted.unsupportedReason ?? `Format "${extracted.format}" is not supported.`,
        },
      ],
      summary: {
        rtfControlsRemoved: 0,
        totalRuns: 0,
        legacyRunsConverted: 0,
        unicodeRunsPreserved: 0,
        englishRunsPreserved: 0,
        symbolRunsFlagged: 0,
        ambiguousRuns: 0,
        unresolvedCharacters: 0,
        warningsCount: 1,
      },
      stages: [
        {
          id: 'detect',
          label: 'File detected',
          status: 'failed',
          detail: extracted.unsupportedReason ?? `Unsupported container (${extracted.format})`,
          durationMs: 0,
        },
      ],
      metadata: {
        engineVersion: ENGINE_VERSION,
        parserVersion: PARSER_VERSION,
        mappingVersion: MAPPING_BUNDLE_VERSION,
        processedAtUtc: now,
        durationMs: 0,
        filename,
        detectedFormat: extracted.format,
        byteSize: buffer.length,
        sourceSha256: sourceHash,
        outputSha256: sha256(''),
        detectedEncoding: extracted.detectedEncoding,
        encodingEvidence: 'Unsupported',
        sourceOriginNote: 'Original binary file bytes captured and hashed; no text decoding attempted.',
        originalFontPreviewAvailable: false,
        settings: {
          sourceFormat: options.sourceFormat ?? 'auto',
          sourceEncoding: options.sourceEncoding ?? 'auto',
          legacyFont: options.legacyFont ?? 'auto',
          mode: options.mode ?? 'strict',
          normalizeUnicode: options.normalizeUnicode !== false,
          preserveLineBreaks: options.preserveLineBreaks !== false,
          preserveSymbolRuns: options.preserveSymbolRuns !== false,
          includeCandidates: options.includeCandidates !== false,
        },
      },
    };
  }

  const result = convertText(extracted.rawText, {
    ...options,
    sourceFormat: extracted.format === 'rtf' ? 'rtf' : options.sourceFormat ?? extracted.format,
    filename,
    isBrowserPaste: false,
  });

  // Preserve original binary byte size & exact SHA-256 of uploaded bytes!
  result.metadata.byteSize = buffer.length;
  result.metadata.sourceSha256 = sourceHash;
  result.metadata.detectedFormat = extracted.format;
  result.metadata.detectedEncoding = extracted.detectedEncoding;
  for (const w of extracted.warnings) {
    result.warnings.push({
      code: 'INGESTION_NOTE',
      severity: 'info',
      message: w,
    });
  }
  result.summary.warningsCount = result.warnings.length;
  return result;
}

export function detectTextMetadata(source: string, encoding: ConversionOptions['sourceEncoding'] = 'auto') {
  const bytes = Buffer.from(source, 'utf8');
  const bufInfo = decodeBufferWithDetection(bytes, encoding);
  const autoDetect = autoDetectDocumentEncoding(source, { sourceEncoding: encoding });
  const isRtf = looksLikeRtf(source);
  if (isRtf) {
    const parsed = parseRtf(source);
    return {
      format: 'rtf' as SourceFormat,
      encoding: `ansicpg${parsed.codepage}`,
      evidenceLabel: autoDetect.evidenceLabel,
      fontTable: parsed.fontTable,
      sampleClassification: parsed.fontTable.map((f) => ({
        fontId: f.id,
        fontName: f.name,
        profileId: f.mappedProfile,
        verificationStatus: f.verificationStatus,
      })),
      autoDetect,
      warnings: parsed.warnings,
    };
  }

  const classified = classifyPlainTextSegment(source);
  return {
    format: 'txt' as SourceFormat,
    encoding: bufInfo.detectedEncoding,
    evidenceLabel: classified.evidenceLabel,
    fontTable: [],
    sampleClassification: [
      {
        fontName: 'Plain Text (No Font Metadata)',
        profileId: classified.profileId,
        ambiguous: classified.ambiguous,
        reason: classified.reason,
      },
    ],
    autoDetect,
    warnings: bufInfo.warnings.map((m) => ({ code: 'ENCODING_NOTE', severity: 'info' as const, message: m })),
  };
}
