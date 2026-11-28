import { autoDetectDocumentEncoding } from './encoding-autodetect';
import { containsDevanagariUnicode } from '../transforms/legacy-devanagari';
import { classifyMyanmarText, containsMyanmarScript } from '../transforms/myanmar-zawgyi';
import type { EvidenceLabel, LegacyFontProfileId, SourceEncodingOption, SourceFormat } from '../types';

export interface BufferDecodeResult {
  text: string;
  detectedEncoding: string;
  evidence: EvidenceLabel;
  undecodableBytesCount: number;
  warnings: string[];
}

export interface FileMagicDetection {
  format: SourceFormat;
  supported: boolean;
  reason?: string;
}

const CP1252_BYTES: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
  0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
  0x9e: 0x017e, 0x9f: 0x0178,
};

function decodeWindows1252(buf: Uint8Array): string {
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b >= 0x80 && b <= 0x9f && CP1252_BYTES[b] !== undefined) {
      out += String.fromCodePoint(CP1252_BYTES[b]);
    } else {
      out += String.fromCodePoint(b);
    }
  }
  return out;
}

export function decodeBufferWithDetection(
  buffer: Uint8Array,
  override: SourceEncodingOption = 'auto'
): BufferDecodeResult {
  const warnings: string[] = [];

  if (buffer.length === 0) {
    return {
      text: '',
      detectedEncoding: 'utf-8',
      evidence: 'Preserved Unchanged',
      undecodableBytesCount: 0,
      warnings,
    };
  }

  // Explicit override
  if (override !== 'auto') {
    if (override === 'windows-1252') {
      return {
        text: decodeWindows1252(buffer),
        detectedEncoding: 'windows-1252',
        evidence: 'Verified Profile Match',
        undecodableBytesCount: 0,
        warnings,
      };
    }
    if (override === 'utf-16le') {
      const text = new TextDecoder('utf-16le').decode(buffer).replace(/^\uFEFF/, '');
      return { text, detectedEncoding: 'utf-16le', evidence: 'Verified Profile Match', undecodableBytesCount: 0, warnings };
    }
    if (override === 'utf-16be') {
      const text = new TextDecoder('utf-16be').decode(buffer).replace(/^\uFEFF/, '');
      return { text, detectedEncoding: 'utf-16be', evidence: 'Verified Profile Match', undecodableBytesCount: 0, warnings };
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer).replace(/^\uFEFF/, '');
    const replacements = (text.match(/\uFFFD/g) ?? []).length;
    if (replacements > 0) {
      warnings.push(`${replacements} byte sequence(s) were not valid ${override}; replacement characters recorded.`);
    }
    return {
      text,
      detectedEncoding: override,
      evidence: replacements > 0 ? 'Requires Review' : 'Verified Profile Match',
      undecodableBytesCount: replacements,
      warnings,
    };
  }

  // Auto-detect BOMs first
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer.subarray(3));
    return {
      text,
      detectedEncoding: 'utf-8-bom',
      evidence: 'Verified Profile Match',
      undecodableBytesCount: (text.match(/\uFFFD/g) ?? []).length,
      warnings,
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    const text = new TextDecoder('utf-16le').decode(buffer.subarray(2));
    return {
      text,
      detectedEncoding: 'utf-16le',
      evidence: 'Verified Profile Match',
      undecodableBytesCount: 0,
      warnings,
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const text = new TextDecoder('utf-16be').decode(buffer.subarray(2));
    return {
      text,
      detectedEncoding: 'utf-16be',
      evidence: 'Verified Profile Match',
      undecodableBytesCount: 0,
      warnings,
    };
  }

  // Attempt strict UTF-8
  try {
    const strictUtf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    const hasNonAscii = /[^\x00-\x7F]/.test(strictUtf8);
    return {
      text: strictUtf8,
      detectedEncoding: hasNonAscii ? 'utf-8' : 'ascii/utf-8',
      evidence: 'Verified Profile Match',
      undecodableBytesCount: 0,
      warnings,
    };
  } catch {
    // Fallback to Windows-1252 (common for legacy Access/RTF/CSV exports)
    warnings.push('File contained non-UTF-8 bytes; decoded using Windows-1252 (CP1252).');
    return {
      text: decodeWindows1252(buffer),
      detectedEncoding: 'windows-1252',
      evidence: 'Probable Match',
      undecodableBytesCount: 0,
      warnings,
    };
  }
}

/**
 * Magic-byte + extension file format detection.
 * Never trusts filename extension blindly for binary containers.
 */
export function detectFileFormat(buffer: Uint8Array, filename = ''): FileMagicDetection {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const headAscii = Buffer.from(buffer.subarray(0, 32)).toString('ascii');

  // SQLite 3 magic header: "SQLite format 3\0"
  if (headAscii.startsWith('SQLite format 3')) {
    return { format: 'sqlite', supported: true };
  }

  // RTF magic header
  if (headAscii.trimStart().startsWith('{\\rtf')) {
    return { format: 'rtf', supported: true };
  }

  // PDF magic header
  if (headAscii.startsWith('%PDF-')) {
    return {
      format: 'pdf',
      supported: false,
      reason: 'PDF extraction requires an external PDF/OCR adapter not bundled in deterministic core; scanned PDFs must never be confused with verified source bytes.',
    };
  }

  // Microsoft Access JET / ACE database header (native pure-JS read-only support via mdb-reader)
  if (headAscii.includes('Standard Jet DB') || headAscii.includes('Standard ACE DB')) {
    return {
      format: 'mdb',
      supported: true,
    };
  }

  // OLE2 Compound Document (.doc / .xls legacy binary)
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    if (ext === 'xls') {
      return { format: 'xls', supported: true };
    }
    return {
      format: 'doc',
      supported: false,
      reason: 'Legacy binary Word (.doc OLE2) is unsupported without LibreOffice/antiword; save as .rtf or .docx to preserve font-run metadata.',
    };
  }

  // ZIP-based OpenXML containers (.docx, .xlsx, .zip)
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (ext === 'docx') return { format: 'docx', supported: true };
    if (ext === 'xlsx') return { format: 'xlsx', supported: true };
    return { format: 'zip', supported: true };
  }

  // Text-based formats by extension & content inspection
  if (ext === 'rtf') return { format: 'rtf', supported: true };
  if (ext === 'csv') return { format: 'csv', supported: true };
  if (ext === 'tsv') return { format: 'tsv', supported: true };
  if (ext === 'json') return { format: 'json', supported: true };
  if (ext === 'jsonl' || ext === 'ndjson') return { format: 'jsonl', supported: true };
  if (ext === 'html' || ext === 'htm') return { format: 'html', supported: true };
  if (ext === 'md' || ext === 'markdown') return { format: 'md', supported: true };
  if (ext === 'txt' || ext === '') return { format: 'txt', supported: true };
  if (ext === 'sqlite' || ext === 'db') {
    return {
      format: 'sqlite',
      supported: false,
      reason: 'File extension is .sqlite/.db but file does not have a valid SQLite 3 magic header.',
    };
  }
  if (ext === 'mdb' || ext === 'accdb') {
    return {
      format: 'mdb',
      supported: false,
      reason: 'File extension is .mdb/.accdb but file does not contain a valid Microsoft Access Jet/ACE database header.',
    };
  }
  if (ext === 'pdf' || ext === 'doc') {
    return {
      format: ext as SourceFormat,
      supported: false,
      reason: `Format ".${ext}" requires an external adapter and cannot be safely decoded as plain text.`,
    };
  }

  return { format: 'txt', supported: true };
}

/**
 * Common general-purpose English/Latin stopwords and patterns used strictly as
 * domain-agnostic structural evidence when font metadata is absent.
 * No clinic-specific brand names or medical schemas belong in the core detector.
 */
const GENERAL_ENGLISH_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'have', 'after', 'before',
  'daily', 'once', 'twice', 'thrice', 'days', 'day', 'week', 'weeks', 'month',
  'morning', 'evening', 'night', 'breakfast', 'lunch', 'dinner', 'meals', 'meal',
  'one', 'two', 'three', 'half', 'name', 'date', 'note', 'notes', 'report', 'summary',
  'total', 'page', 'section', 'table', 'document', 'archive', 'record', 'records',
  'valid', 'file', 'column', 'columns', 'text', 'unicode', 'legacy', 'without',
  'export', 'review', 'instruction', 'instructions', 'contains', 'containing',
  'already', 'must', 'prior', 'broken', 'flagged', 'space', 'phrase', 'ascii',
]);

/**
 * Detects probable UTF-8 bytes that were previously mis-decoded as Windows-1252/Latin-1
 * (e.g. "Ã©", "â€”", "à¤¸à¥à¤¬à¤¹").
 */
export function looksLikeUtf8Mojibake(text: string): boolean {
  return /(?:Ã[\x80-\xBF]|â€[™“”–—•]|à¤[\x80-\xBF]|à¥[\x80-\xBF]|Â[\xA0-\xBF])/.test(text);
}

/**
 * Symbolic / repeated visual markers (e.g. "0-----0", "0--0--0", "O", "OO", bullets).
 */
export function isDosageSymbolMarker(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^[0oO\-\s]+$/.test(t) && (t.includes('--') || /^[O0]{1,3}$/.test(t))) {
    return true;
  }
  if (/^[•●○■□◆◇★☆➢➤►]+$/.test(t)) {
    return true;
  }
  return false;
}

export interface PlainTextProfileClassification {
  profileId: LegacyFontProfileId;
  evidenceLabel: EvidenceLabel;
  ambiguous: boolean;
  isMojibake?: boolean;
  reason: string;
}

/**
 * Classifies plain text (when no explicit RTF/DOCX font metadata is available).
 * Strictly honest: never claims exact DevLys 010 vs 020 vs Kruti Dev 010 certainty
 * from plain ASCII alone — marks ambiguity transparently.
 */
export function classifyPlainTextSegment(text: string): PlainTextProfileClassification {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      profileId: 'english-ascii',
      evidenceLabel: 'Preserved Unchanged',
      ambiguous: false,
      reason: 'Whitespace-only segment.',
    };
  }

  if (containsDevanagariUnicode(trimmed)) {
    return {
      profileId: 'unicode-devanagari',
      evidenceLabel: 'Verified Profile Match',
      ambiguous: false,
      reason: 'Contains Unicode Devanagari code points (U+0900..U+097F).',
    };
  }

  if (containsMyanmarScript(trimmed)) {
    const mm = classifyMyanmarText(trimmed);
    if (mm.script === 'unicode-myanmar') {
      return {
        profileId: 'unicode-myanmar',
        evidenceLabel: mm.evidenceLabel,
        ambiguous: false,
        reason: mm.reason,
      };
    }
    if (mm.script === 'myanmar-zawgyi') {
      return {
        profileId: 'myanmar-zawgyi',
        evidenceLabel: mm.evidenceLabel,
        ambiguous: false,
        reason: mm.reason,
      };
    }
    return {
      profileId: 'myanmar-zawgyi',
      evidenceLabel: 'Ambiguous',
      ambiguous: true,
      reason: mm.reason,
    };
  }

  if (looksLikeUtf8Mojibake(trimmed)) {
    return {
      profileId: 'preserve-raw',
      evidenceLabel: 'Requires Review',
      ambiguous: false,
      isMojibake: true,
      reason: 'Probable mojibake (UTF-8 bytes previously mis-decoded as Latin-1/Windows-1252); preserved for inspection.',
    };
  }

  if (isDosageSymbolMarker(trimmed)) {
    return {
      profileId: 'wingdings-symbol',
      evidenceLabel: 'Requires Review',
      ambiguous: false,
      reason: 'Matches symbolic visual marker pattern (e.g. 0-----0, 0--0--0, O, OO).',
    };
  }

  // Guard pure numbers, dates (02-Oct-26, 2026-10-02, 02/10/2026), ratios (130/80), and numeric unit tokens (2cc, 500mg, x 10)
  if (
    /^[+-]?\d+(?:[.,:/-]\d+)*(?:\s*(?:cc|ml|mg|gm|g|kg|mcg|iu|cm|mm|%|x\s*\d+))?$/i.test(trimmed) ||
    /^\d{1,2}[-/\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[-/\s]\d{2,4}$/i.test(trimmed) ||
    /^(?:x\s*\d+|\d+\s*(?:cc|ml|mg|gm|tsf|tabs?|caps?))$/i.test(trimmed)
  ) {
    return {
      profileId: 'english-ascii',
      evidenceLabel: 'Preserved Unchanged',
      ambiguous: false,
      reason: 'Numeric value, ratio, date, or dosage unit preserved verbatim.',
    };
  }

  // Never feed raw unparsed RTF control sequences into legacy Devanagari remapping
  if (/\\(?:rtf\d*|fonttbl|ansicpg\d*|viewkind\d*|pard\b|par\b|f\d+\b|fs\d+\b)/.test(trimmed)) {
    return {
      profileId: 'preserve-raw',
      evidenceLabel: 'Requires Review',
      ambiguous: false,
      reason: 'Contains raw RTF control words; preserved verbatim instead of legacy remapping.',
    };
  }

  // Domain-agnostic Latin/English evidence: ALL-CAPS codes (e.g. ITEM-25, CODE-500, GIDDINESS WEAKNESS) or common English words
  const words = trimmed.split(/[\s,()/:;?]+/).filter(Boolean);
  let englishHits = 0;
  let upperCodeHits = 0;
  const UNIT_ABBREVS = new Set(['cc', 'ml', 'mg', 'gm', 'kg', 'mcg', 'cm', 'mm', 'iu', 'hr', 'hrs', 'min', 'sec', 'od', 'bd', 'tds', 'qid', 'sos', 'hs']);
  let nonUnitLowerWords = 0;
  for (const w of words) {
    const clean = w.toLowerCase().replace(/[^a-z]/g, '');
    if (GENERAL_ENGLISH_WORDS.has(clean)) englishHits++;
    if (/^[A-Z]{2,}(?:[-/][A-Z0-9]+)*$/.test(w)) upperCodeHits++;
    if (/[a-z]{2,}/.test(w) && !UNIT_ABBREVS.has(clean)) nonUnitLowerWords++;
  }
  const hasStrongRemingtonSyntax = /\[k|xks|fnu|lqcg|isV|ckj|\besa\b|jkr|ks[a-z]|,d\b|\{k/.test(trimmed);

  if (
    (englishHits >= 1 || (upperCodeHits >= 1 && nonUnitLowerWords === 0)) &&
    !hasStrongRemingtonSyntax
  ) {
    return {
      profileId: 'english-ascii',
      evidenceLabel: 'Probable Match',
      ambiguous: false,
      reason: 'Matches standard Latin/English text or uppercase alphanumeric identifier.',
    };
  }

  // Discriminative Kruti Dev 010 vs DevLys 010 vs DevLys 020 auto-detection
  const autoReport = autoDetectDocumentEncoding(trimmed);
  if (
    autoReport.recommendedProfile === 'kruti-dev-010' ||
    autoReport.recommendedProfile === 'devlys-010' ||
    autoReport.recommendedProfile === 'devlys-020'
  ) {
    return {
      profileId: autoReport.recommendedProfile,
      evidenceLabel: autoReport.evidenceLabel,
      ambiguous: autoReport.ambiguous,
      reason: autoReport.summary,
    };
  }

  return {
    profileId: 'english-ascii',
    evidenceLabel: 'Probable Match',
    ambiguous: false,
    reason: 'Standard ASCII/Latin text without strong legacy script indicators.',
  };
}
