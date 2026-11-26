import { matchFontNameToProfile } from '../mappings/profiles';
import type { ConversionWarning, FontTableEntry } from '../types';

/**
 * Complete Windows-1252 (CP1252) decode table for bytes 0x80..0x9F.
 * Crucial because RTF \'hh hex escapes in \ansicpg1252 encode extended Remington
 * glyphs (e.g. \'82 = ‚, \'91 = ‘, \'93 = “, \'a1 = ¡, \'d8 = Ø).
 */
const CP1252_HIGH_MAP: Record<number, number> = {
  0x80: 0x20ac,
  0x81: 0x0081,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8d: 0x008d,
  0x8e: 0x017d,
  0x8f: 0x008f,
  0x90: 0x0090,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9d: 0x009d,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

export function decodeAnsiByte(byte: number, codepage = 1252): string {
  const b = byte & 0xff;
  if (codepage === 1252 && b >= 0x80 && b <= 0x9f) {
    return String.fromCodePoint(CP1252_HIGH_MAP[b] ?? b);
  }
  return String.fromCodePoint(b);
}

export interface RtfExtractedRun {
  text: string;
  fontId: number;
  fontName: string;
  charset?: number;
  sourceSpan: { start: number; end: number };
  isBreak?: boolean;
  unicodeProtected?: boolean;
  formatting: {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    fontSizePt?: number;
  };
}

export interface RtfParseResult {
  isRtf: boolean;
  malformed: boolean;
  codepage: number;
  defaultFontId: number;
  fontTable: FontTableEntry[];
  runs: RtfExtractedRun[];
  extractedText: string;
  controlsRemovedCount: number;
  warnings: ConversionWarning[];
}

interface RtfGroupState {
  fontId: number;
  fontSizeHalfPt: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  ucCount: number;
  destination:
    | 'body'
    | 'skip'
    | 'fonttbl'
    | 'fontentry'
    | 'field'
    | 'fldinst'
    | 'fldrslt';
}

const SKIP_DESTINATIONS = new Set([
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'objdata',
  'objclass',
  'header',
  'footer',
  'headerl',
  'headerr',
  'headerf',
  'footerl',
  'footerr',
  'footerf',
  'footnote',
  'listtable',
  'listoverridetable',
  'revtbl',
  'rsidtbl',
  'generator',
  'mmathPr',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'datastore',
  'xmlnstbl',
  'bkmkstart',
  'bkmkend',
  'xe',
  'tc',
  'rxe',
  'datafield',
  'pnseclvl',
]);

export function looksLikeRtf(text: string): boolean {
  const trimmed = text.trimStart();
  return trimmed.startsWith('{\\rtf');
}

/**
 * State-machine RTF 1.9.1 parser preserving font tables, per-run font state,
 * escaped bytes, signed 16-bit Unicode escapes, fallback skip counts, binary blocks,
 * nested groups, and visible field results (\fldrslt).
 */
export function parseRtf(source: string): RtfParseResult {
  const warnings: ConversionWarning[] = [];
  const fontMap = new Map<number, FontTableEntry>();
  const runs: RtfExtractedRun[] = [];
  let controlsRemovedCount = 0;
  let codepage = 1252;
  let defaultFontId = 0;
  let malformed = false;

  if (!source || !source.trim()) {
    return {
      isRtf: false,
      malformed: false,
      codepage,
      defaultFontId,
      fontTable: [],
      runs: [],
      extractedText: '',
      controlsRemovedCount: 0,
      warnings: [{ code: 'EMPTY_DOCUMENT', severity: 'info', message: 'Input document is empty.' }],
    };
  }

  const trimmedStart = source.trimStart();
  if (!trimmedStart.startsWith('{\\rtf')) {
    return {
      isRtf: false,
      malformed: false,
      codepage,
      defaultFontId,
      fontTable: [],
      runs: [],
      extractedText: source,
      controlsRemovedCount: 0,
      warnings,
    };
  }

  const stack: RtfGroupState[] = [];
  let state: RtfGroupState = {
    fontId: 0,
    fontSizeHalfPt: 24,
    bold: false,
    italic: false,
    underline: false,
    ucCount: 1,
    destination: 'body',
  };

  // Font table accumulation state
  let currentFontEntry: {
    id: number;
    family?: string;
    charset?: number;
    codepage?: number;
    nameBuffer: string;
  } | null = null;

  const commitFontEntry = () => {
    if (!currentFontEntry) return;
    const cleanName = currentFontEntry.nameBuffer.replace(/;+$/, '').trim();
    if (cleanName) {
      const matched = matchFontNameToProfile(cleanName);
      fontMap.set(currentFontEntry.id, {
        id: currentFontEntry.id,
        name: cleanName,
        family: currentFontEntry.family,
        charset: currentFontEntry.charset,
        codepage: currentFontEntry.codepage,
        mappedProfile: matched.profileId,
        verificationStatus: matched.verificationStatus,
      });
    }
    currentFontEntry = null;
  };

  // Active text run buffer
  let runBuf = '';
  let runStart = -1;
  let runFontId = state.fontId;
  let runBold = state.bold;
  let runItalic = state.italic;
  let runUnderline = state.underline;
  let runFontSizeHalfPt = state.fontSizeHalfPt;
  let runUnicodeProtected = false;

  const flushRun = (endPos: number, isBreak = false) => {
    if (!runBuf) return;
    const entry = fontMap.get(runFontId);
    const fontName = entry?.name ?? `Font #${runFontId}`;
    runs.push({
      text: runBuf,
      fontId: runFontId,
      fontName,
      charset: entry?.charset,
      sourceSpan: { start: runStart >= 0 ? runStart : endPos, end: endPos },
      isBreak,
      unicodeProtected: runUnicodeProtected || undefined,
      formatting: {
        bold: runBold,
        italic: runItalic,
        underline: runUnderline,
        fontSizePt: runFontSizeHalfPt ? runFontSizeHalfPt / 2 : undefined,
      },
    });
    runBuf = '';
    runStart = -1;
    runUnicodeProtected = false;
  };

  const appendChar = (ch: string, pos: number, fromUnicodeEscape = false) => {
    if (state.destination === 'skip' || state.destination === 'fldinst') return;

    if (state.destination === 'fonttbl' || state.destination === 'fontentry') {
      if (currentFontEntry) {
        if (ch === ';') {
          commitFontEntry();
        } else if (ch !== '\r' && ch !== '\n') {
          currentFontEntry.nameBuffer += ch;
        }
      }
      return;
    }

    // Check if font, formatting, or unicode-escape protection changed mid-buffer
    if (
      runBuf &&
      (runFontId !== state.fontId ||
        runBold !== state.bold ||
        runItalic !== state.italic ||
        runUnderline !== state.underline ||
        runFontSizeHalfPt !== state.fontSizeHalfPt ||
        runUnicodeProtected !== fromUnicodeEscape)
    ) {
      flushRun(pos);
    }

    if (!runBuf) {
      runStart = pos;
      runFontId = state.fontId;
      runBold = state.bold;
      runItalic = state.italic;
      runUnderline = state.underline;
      runFontSizeHalfPt = state.fontSizeHalfPt;
      runUnicodeProtected = fromUnicodeEscape;
    }
    runBuf += ch;
  };

  const appendBreak = (br: string, pos: number) => {
    if (state.destination !== 'body' && state.destination !== 'fldrslt') return;
    flushRun(pos);
    const entry = fontMap.get(state.fontId);
    runs.push({
      text: br,
      fontId: state.fontId,
      fontName: entry?.name ?? `Font #${state.fontId}`,
      charset: entry?.charset,
      sourceSpan: { start: pos, end: pos + 1 },
      isBreak: true,
      formatting: {
        bold: state.bold,
        italic: state.italic,
        underline: state.underline,
        fontSizePt: state.fontSizeHalfPt ? state.fontSizeHalfPt / 2 : undefined,
      },
    });
  };

  let i = 0;
  const len = source.length;
  let unicodeSkipPending = 0;
  let pendingHighSurrogate: number | null = null;
  let maxDepth = 0;

  while (i < len) {
    const ch = source[i];

    if (ch === '{') {
      flushRun(i);
      stack.push({ ...state });
      if (stack.length > maxDepth) maxDepth = stack.length;
      if (state.destination === 'fonttbl') {
        state = { ...state, destination: 'fontentry' };
      } else {
        state = { ...state };
      }
      i++;
      continue;
    }

    if (ch === '}') {
      if (state.destination === 'fontentry' || state.destination === 'fonttbl') {
        commitFontEntry();
      }
      flushRun(i);
      const prev = stack.pop();
      if (!prev) {
        malformed = true;
        warnings.push({
          code: 'UNMATCHED_CLOSING_BRACE',
          severity: 'warning',
          message: `Unmatched closing brace "}" at offset ${i}.`,
          position: i,
        });
      } else {
        state = prev;
      }
      i++;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      // Unescaped CR/LF are ignored in RTF
      i++;
      continue;
    }

    if (ch === '\\') {
      const startPos = i;
      i++;
      if (i >= len) {
        malformed = true;
        warnings.push({
          code: 'TRUNCATED_ESCAPE',
          severity: 'warning',
          message: 'RTF stream ended immediately after backslash.',
          position: startPos,
        });
        break;
      }

      const next = source[i];

      // Ignorable destination marker \*
      if (next === '*') {
        controlsRemovedCount++;
        // Check if next control word is a known visible field or ignorable metadata
        state.destination = 'skip';
        i++;
        continue;
      }

      // Escaped literal characters \{ \} \\
      if (next === '{' || next === '}' || next === '\\') {
        controlsRemovedCount++;
        if (unicodeSkipPending > 0) {
          unicodeSkipPending--;
        } else {
          appendChar(next, startPos);
        }
        i++;
        continue;
      }

      // Escaped newline (acts as \par)
      if (next === '\r' || next === '\n') {
        controlsRemovedCount++;
        if (next === '\r' && source[i + 1] === '\n') i++;
        appendBreak('\n', startPos);
        i++;
        continue;
      }

      // Non-breaking space \~ , non-breaking hyphen \_ , optional hyphen \-
      if (next === '~') {
        controlsRemovedCount++;
        if (unicodeSkipPending > 0) unicodeSkipPending--;
        else appendChar(' ', startPos);
        i++;
        continue;
      }
      if (next === '_') {
        controlsRemovedCount++;
        if (unicodeSkipPending > 0) unicodeSkipPending--;
        else appendChar('-', startPos);
        i++;
        continue;
      }
      if (next === '-') {
        controlsRemovedCount++;
        i++;
        continue;
      }

      // Hex-escaped byte \'hh
      if (next === "'") {
        controlsRemovedCount++;
        const hex = source.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          const byteVal = parseInt(hex, 16);
          i += 3;
          if (unicodeSkipPending > 0) {
            unicodeSkipPending--;
          } else {
            const activeFont = fontMap.get(state.fontId);
            const decoded = decodeAnsiByte(byteVal, activeFont?.codepage ?? codepage);
            appendChar(decoded, startPos);
          }
        } else {
          malformed = true;
          warnings.push({
            code: 'INVALID_HEX_ESCAPE',
            severity: 'warning',
            message: `Invalid RTF hex escape "\\'${hex}" at offset ${startPos}.`,
            position: startPos,
          });
          i++;
        }
        continue;
      }

      // Control word: ASCII letters followed by optional signed integer + optional single space delimiter
      if (/[a-zA-Z]/.test(next)) {
        let wordEnd = i;
        while (wordEnd < len && /[a-zA-Z]/.test(source[wordEnd])) wordEnd++;
        const word = source.slice(i, wordEnd);
        i = wordEnd;

        let param: number | undefined;
        if (i < len && (source[i] === '-' || /[0-9]/.test(source[i]))) {
          const numStart = i;
          if (source[i] === '-') i++;
          while (i < len && /[0-9]/.test(source[i])) i++;
          const parsedNum = parseInt(source.slice(numStart, i), 10);
          if (!Number.isNaN(parsedNum)) param = parsedNum;
        }

        // Consume optional single space delimiter after control word
        if (i < len && source[i] === ' ') {
          i++;
        }

        controlsRemovedCount++;

        // Handle \binN (skip exact N bytes safely)
        if (word === 'bin') {
          const skipBytes = Math.max(0, param ?? 0);
          if (i + skipBytes > len) {
            malformed = true;
            warnings.push({
              code: 'TRUNCATED_BIN_BLOCK',
              severity: 'warning',
              message: `\\bin${skipBytes} exceeds remaining document length at offset ${startPos}.`,
              position: startPos,
            });
            i = len;
          } else {
            i += skipBytes;
          }
          continue;
        }

        // Handle destinations
        if (word === 'fonttbl') {
          state.destination = 'fonttbl';
          continue;
        }
        if (word === 'field') {
          state.destination = 'field';
          continue;
        }
        if (word === 'fldinst') {
          state.destination = 'fldinst';
          continue;
        }
        if (word === 'fldrslt') {
          state.destination = 'fldrslt';
          continue;
        }
        if (SKIP_DESTINATIONS.has(word)) {
          state.destination = 'skip';
          continue;
        }

        // Font table entries
        if (state.destination === 'fonttbl' || state.destination === 'fontentry') {
          if (word === 'f' && param !== undefined) {
            commitFontEntry();
            currentFontEntry = { id: param, nameBuffer: '' };
          } else if (
            currentFontEntry &&
            (word === 'fnil' ||
              word === 'froman' ||
              word === 'fswiss' ||
              word === 'fmodern' ||
              word === 'fscript' ||
              word === 'fdecor' ||
              word === 'ftech' ||
              word === 'fbidi')
          ) {
            currentFontEntry.family = word;
          } else if (currentFontEntry && word === 'fcharset' && param !== undefined) {
            currentFontEntry.charset = param;
          } else if (currentFontEntry && word === 'cpg' && param !== undefined) {
            currentFontEntry.codepage = param;
          }
          continue;
        }

        if (state.destination === 'skip' || state.destination === 'fldinst') {
          continue;
        }

        // Header & document state controls
        if (word === 'ansicpg' && param !== undefined) {
          codepage = param;
          continue;
        }
        if (word === 'deff' && param !== undefined) {
          defaultFontId = param;
          state.fontId = param;
          continue;
        }
        if (word === 'uc' && param !== undefined) {
          state.ucCount = Math.max(0, param);
          continue;
        }
        if (word === 'f' && param !== undefined) {
          flushRun(startPos);
          state.fontId = param;
          continue;
        }
        if (word === 'fs' && param !== undefined) {
          flushRun(startPos);
          state.fontSizeHalfPt = param;
          continue;
        }
        if (word === 'b') {
          flushRun(startPos);
          state.bold = param !== 0;
          continue;
        }
        if (word === 'i') {
          flushRun(startPos);
          state.italic = param !== 0;
          continue;
        }
        if (word === 'ul') {
          flushRun(startPos);
          state.underline = param !== 0;
          continue;
        }
        if (word === 'ulnone') {
          flushRun(startPos);
          state.underline = false;
          continue;
        }
        if (word === 'plain') {
          flushRun(startPos);
          state.bold = false;
          state.italic = false;
          state.underline = false;
          state.fontId = defaultFontId;
          state.fontSizeHalfPt = 24;
          continue;
        }

        // Signed 16-bit Unicode escape \uN
        if (word === 'u' && param !== undefined) {
          let codeUnit = param;
          if (codeUnit < 0) codeUnit += 65536;
          codeUnit = codeUnit & 0xffff;

          // Handle UTF-16 surrogate pairs — mark as unicodeProtected so legacy fonts never double-convert
          if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
            pendingHighSurrogate = codeUnit;
          } else if (
            codeUnit >= 0xdc00 &&
            codeUnit <= 0xdfff &&
            pendingHighSurrogate !== null
          ) {
            const fullCp =
              0x10000 + ((pendingHighSurrogate - 0xd800) << 10) + (codeUnit - 0xdc00);
            appendChar(String.fromCodePoint(fullCp), startPos, true);
            pendingHighSurrogate = null;
          } else {
            pendingHighSurrogate = null;
            appendChar(String.fromCharCode(codeUnit), startPos, true);
          }

          unicodeSkipPending = state.ucCount;
          continue;
        }

        // Whitespace and structural breaks
        if (word === 'par' || word === 'line') {
          appendBreak('\n', startPos);
          continue;
        }
        if (word === 'tab') {
          appendChar('\t', startPos);
          continue;
        }
        if (word === 'cell') {
          appendChar('\t', startPos);
          continue;
        }
        if (word === 'row') {
          appendBreak('\n', startPos);
          continue;
        }
        if (word === 'emdash') {
          appendChar('—', startPos);
          continue;
        }
        if (word === 'endash') {
          appendChar('–', startPos);
          continue;
        }
        if (word === 'lquote') {
          appendChar('‘', startPos);
          continue;
        }
        if (word === 'rquote') {
          appendChar('’', startPos);
          continue;
        }
        if (word === 'ldblquote') {
          appendChar('“', startPos);
          continue;
        }
        if (word === 'rdblquote') {
          appendChar('”', startPos);
          continue;
        }
        if (word === 'bullet') {
          appendChar('•', startPos);
          continue;
        }
        continue;
      }

      // Unknown single control symbol: skip safely
      controlsRemovedCount++;
      i++;
      continue;
    }

    // Ordinary character
    if (unicodeSkipPending > 0 && (state.destination === 'body' || state.destination === 'fldrslt')) {
      unicodeSkipPending--;
      i++;
      continue;
    }

    appendChar(ch, i);
    i++;
  }

  flushRun(len);
  commitFontEntry();

  if (stack.length > 0) {
    malformed = true;
    warnings.push({
      code: 'UNCLOSED_RTF_GROUP',
      severity: 'warning',
      message: `RTF document ended with ${stack.length} unclosed group(s); recovered available text runs.`,
    });
  }

  const fontTable = Array.from(fontMap.values()).sort((a, b) => a.id - b.id);
  const extractedText = runs.map((r) => r.text).join('');

  if (fontTable.length === 0) {
    warnings.push({
      code: 'MISSING_FONT_TABLE',
      severity: 'info',
      message: 'RTF header had no \\fonttbl; font detection will rely on text evidence or user override.',
    });
  }

  return {
    isRtf: true,
    malformed,
    codepage,
    defaultFontId,
    fontTable,
    runs,
    extractedText,
    controlsRemovedCount,
    warnings,
  };
}
