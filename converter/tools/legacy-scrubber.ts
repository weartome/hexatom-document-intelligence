import { sanitizeAiText } from './ai-text-sanitizer';

export interface LegacyScrubOptions {
  removeHiddenNonPrinting: boolean;
  removeMetadata: boolean;
  removeWatermarks: boolean;
  preserveIndicJoiners: boolean;
  customWatermarkText?: string;
}

export const DEFAULT_LEGACY_SCRUB_OPTIONS: LegacyScrubOptions = {
  removeHiddenNonPrinting: true,
  removeMetadata: true,
  removeWatermarks: true,
  preserveIndicJoiners: true,
  customWatermarkText: '',
};

export interface LegacyScrubFinding {
  category: 'hidden_char' | 'metadata' | 'watermark';
  label: string;
  detail: string;
  count: number;
}

export interface LegacyScrubResult {
  originalText: string;
  cleanedText: string;
  changed: boolean;
  hiddenCharsRemoved: number;
  metadataRemoved: number;
  watermarksRemoved: number;
  totalRemoved: number;
  decodedTagPayload: string | null;
  cleanlinessScore: number;
  findings: LegacyScrubFinding[];
}

const RTF_METADATA_DESTINATIONS = new Set([
  'info',
  'generator',
  'userprops',
  'company',
  'doccomm',
  'author',
  'operator',
  'creatim',
  'revtim',
  'printim',
  'buptim',
  'manager',
  'category',
  'keywords',
  'subject',
  'hlinkbase',
  'rsidtbl',
  'mmathpr',
  'datastore',
  'xmlnstbl',
  'latentstyles',
]);

const DEFAULT_WATERMARK_LINE_REGEX =
  /^\s*(?:\[|\(|---+|===+|\*{2,})?\s*(?:CONFIDENTIAL|STRICTLY CONFIDENTIAL|DRAFT|DRAFT COPY|DO NOT COPY|DO NOT DISTRIBUTE|SAMPLE ONLY|SAMPLE DOCUMENT|WATERMARK|INTERNAL USE ONLY|UNCONTROLLED COPY|FOR REVIEW ONLY|COPY ONLY|NOT FOR DISTRIBUTION)\s*(?:\]|\)|---+|===+|\*{2,})?\s*$/gim;

const INLINE_BRACKET_WATERMARK_REGEX =
  /\[\s*(?:WATERMARK|CONFIDENTIAL|DRAFT|DO NOT COPY|SAMPLE ONLY|INTERNAL USE ONLY)(?:\s*:\s*[^\]\n]{1,60})?\s*\]/gi;

const RTF_WATERMARK_STAMP_REGEX =
  /(?<=\\[a-zA-Z]+\d*[ \t]+|[{}][ \t]*)(?:CONFIDENTIAL|STRICTLY CONFIDENTIAL|DRAFT|DRAFT COPY|DO NOT COPY|DO NOT DISTRIBUTE|SAMPLE ONLY|SAMPLE DOCUMENT|WATERMARK|INTERNAL USE ONLY)(?=[ \t]*(?:\\par\b|\\line\b|\r?\n|}|$))/g;

const PLAIN_METADATA_HEADER_REGEX =
  /^(?:Author|Creator|Producer|Generator|Company|Last-Modified-By|Created-By|Modified-By|Document-ID|X-Generator|X-Author|RTF-Generator)\s*:\s*[^\n]{1,180}(?:\r?\n|$)/gim;

const HTML_META_TAG_REGEX = /<meta\b[^>]*>/gi;

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips balanced RTF destination groups whose header control word matches
 * known metadata groups (e.g., {\info ...}, {\*\generator ...}, {\author ...})
 * while preserving the rest of the RTF document structure intact.
 */
function stripRtfMetadataGroups(input: string): { text: string; removedGroups: string[] } {
  if (!input.includes('{\\')) {
    return { text: input, removedGroups: [] };
  }

  const removedGroups: string[] = [];
  let out = '';
  let i = 0;

  while (i < input.length) {
    if (input[i] === '{' && (i === 0 || input[i - 1] !== '\\')) {
      const lookahead = input.slice(i + 1, i + 40);
      const match = /^(?:\\\*\s*)?\\([a-zA-Z]+)/.exec(lookahead);
      if (match && RTF_METADATA_DESTINATIONS.has(match[1].toLowerCase())) {
        // Walk forward until matching closing brace (respecting escapes)
        let depth = 0;
        let j = i;
        while (j < input.length) {
          const ch = input[j];
          if (ch === '\\') {
            j += 2;
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              j++;
              break;
            }
          }
          j++;
        }
        removedGroups.push(`{\\${match[1]}}`);
        // Preserve control-word boundary if stripping a metadata group would glue a preceding \word to a following letter
        if (/[a-zA-Z0-9]$/.test(out) && j < input.length && /[a-zA-Z]/.test(input[j])) {
          out += ' ';
        }
        i = j;
        continue;
      }
    }
    out += input[i];
    i++;
  }

  return { text: out, removedGroups };
}

/**
 * Removes C0/C1 non-printing control characters (excluding \t, \n, \r) that
 * frequently corrupt legacy exports from Access, FoxPro, and old Windows editors.
 */
function stripNonPrintingControlChars(input: string): { text: string; removedCount: number } {
  let removedCount = 0;
  // C0: 0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F; DEL: 0x7F; C1: 0x80-0x9F
  const cleaned = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, () => {
    removedCount++;
    return '';
  });
  return { text: cleaned, removedCount };
}

/**
 * Pure deterministic legacy document scrubber used both before and after conversion
 * in the ConverterWorkbench. Detects and removes hidden non-printing characters,
 * embedded legacy metadata, and unwanted textual/steganographic watermarks.
 */
export function scrubLegacyDocument(
  input: string,
  partialOptions: Partial<LegacyScrubOptions> = {}
): LegacyScrubResult {
  const options: LegacyScrubOptions = { ...DEFAULT_LEGACY_SCRUB_OPTIONS, ...partialOptions };
  const findings: LegacyScrubFinding[] = [];

  let working = input;
  let hiddenCharsRemoved = 0;
  let metadataRemoved = 0;
  let watermarksRemoved = 0;

  // 1. Metadata stripping (RTF destination groups, HTML <meta>, plain metadata headers)
  if (options.removeMetadata) {
    const rtfRes = stripRtfMetadataGroups(working);
    if (rtfRes.removedGroups.length > 0) {
      working = rtfRes.text;
      metadataRemoved += rtfRes.removedGroups.length;
      findings.push({
        category: 'metadata',
        label: 'RTF Embedded Metadata Groups',
        detail: Array.from(new Set(rtfRes.removedGroups)).slice(0, 6).join(', '),
        count: rtfRes.removedGroups.length,
      });
    }

    let htmlMetaCount = 0;
    working = working.replace(HTML_META_TAG_REGEX, () => {
      htmlMetaCount++;
      return '';
    });
    if (htmlMetaCount > 0) {
      metadataRemoved += htmlMetaCount;
      findings.push({
        category: 'metadata',
        label: 'HTML <meta> Tags',
        detail: 'Stripped embedded document <meta> declarations',
        count: htmlMetaCount,
      });
    }

    let headerMetaCount = 0;
    working = working.replace(PLAIN_METADATA_HEADER_REGEX, () => {
      headerMetaCount++;
      return '';
    });
    if (headerMetaCount > 0) {
      metadataRemoved += headerMetaCount;
      findings.push({
        category: 'metadata',
        label: 'Legacy Metadata Header Lines',
        detail: 'Removed Author / Creator / Generator / Document-ID lines',
        count: headerMetaCount,
      });
    }
  }

  // 2. C0 / C1 non-printing control bytes (NUL, BEL, VT, FF, DEL, C1)
  if (options.removeHiddenNonPrinting) {
    const ctrlRes = stripNonPrintingControlChars(working);
    if (ctrlRes.removedCount > 0) {
      working = ctrlRes.text;
      hiddenCharsRemoved += ctrlRes.removedCount;
      findings.push({
        category: 'hidden_char',
        label: 'C0/C1 Non-Printing Control Bytes',
        detail: 'Removed invisible control bytes (NUL/BEL/FF/DEL/C1) while preserving tabs & newlines',
        count: ctrlRes.removedCount,
      });
    }
  }

  // 3. Invisible Unicode watermarks, Zero-Width, Bidi overrides, Homoglyphs & Hidden HTML traps
  const aiRes = sanitizeAiText(working, {
    removeZeroWidth: options.removeHiddenNonPrinting,
    preserveIndicJoiners: options.preserveIndicJoiners,
    stripBidiOverrides: options.removeHiddenNonPrinting,
    normalizeSpaces: options.removeHiddenNonPrinting,
    stripUnicodeTags: options.removeWatermarks || options.removeHiddenNonPrinting,
    repairHomoglyphs: options.removeWatermarks,
    stripHiddenHtml: options.removeMetadata || options.removeWatermarks,
    normalizeTypography: false,
  });
  working = aiRes.cleanedText;

  if (options.removeHiddenNonPrinting) {
    const zwAndBidi =
      aiRes.categoryCounts.zero_width +
      aiRes.categoryCounts.bidi_control +
      aiRes.categoryCounts.unusual_space;
    if (zwAndBidi > 0) {
      hiddenCharsRemoved += zwAndBidi;
      const parts: string[] = [];
      if (aiRes.categoryCounts.zero_width > 0) parts.push(`${aiRes.categoryCounts.zero_width} zero-width`);
      if (aiRes.categoryCounts.bidi_control > 0) parts.push(`${aiRes.categoryCounts.bidi_control} bidi controls`);
      if (aiRes.categoryCounts.unusual_space > 0) parts.push(`${aiRes.categoryCounts.unusual_space} non-standard spaces`);
      findings.push({
        category: 'hidden_char',
        label: 'Invisible Unicode & Spacing Artifacts',
        detail: parts.join(', '),
        count: zwAndBidi,
      });
    }
  }

  if (aiRes.categoryCounts.unicode_tag > 0 && (options.removeWatermarks || options.removeHiddenNonPrinting)) {
    watermarksRemoved += aiRes.categoryCounts.unicode_tag;
    findings.push({
      category: 'watermark',
      label: 'Unicode Tag Steganography Watermark',
      detail: aiRes.decodedTagPayload
        ? `Decoded hidden tag payload: "${aiRes.decodedTagPayload}"`
        : 'Stripped invisible U+E0000 tag sequence',
      count: aiRes.categoryCounts.unicode_tag,
    });
  }

  if (aiRes.categoryCounts.homoglyph > 0 && options.removeWatermarks) {
    watermarksRemoved += aiRes.categoryCounts.homoglyph;
    findings.push({
      category: 'watermark',
      label: 'Confusable Homoglyph Spoofing',
      detail: 'Repaired Cyrillic/Greek characters embedded inside Latin words',
      count: aiRes.categoryCounts.homoglyph,
    });
  }

  if (aiRes.categoryCounts.hidden_html > 0 && (options.removeMetadata || options.removeWatermarks)) {
    const hiddenHtmlCount = aiRes.categoryCounts.hidden_html;
    metadataRemoved += hiddenHtmlCount;
    findings.push({
      category: 'metadata',
      label: 'Hidden HTML Comments / Invisible Spans',
      detail: aiRes.hiddenHtmlTraps.map((t) => t.reason).slice(0, 3).join('; '),
      count: hiddenHtmlCount,
    });
  }

  // 4. Textual legacy watermarks (CONFIDENTIAL / DRAFT / DO NOT COPY + optional custom phrase)
  if (options.removeWatermarks) {
    let textWmCount = 0;
    working = working.replace(DEFAULT_WATERMARK_LINE_REGEX, () => {
      textWmCount++;
      return '';
    });
    working = working.replace(INLINE_BRACKET_WATERMARK_REGEX, () => {
      textWmCount++;
      return '';
    });
    if (working.includes('{\\rtf') || working.includes('\\par')) {
      working = working.replace(RTF_WATERMARK_STAMP_REGEX, () => {
        textWmCount++;
        return '';
      });
    }
    if (textWmCount > 0) {
      watermarksRemoved += textWmCount;
      findings.push({
        category: 'watermark',
        label: 'Legacy Document Watermark Stamps',
        detail: 'Removed standalone DRAFT / CONFIDENTIAL / DO NOT COPY / WATERMARK markers',
        count: textWmCount,
      });
    }

    const customPhrase = (options.customWatermarkText ?? '').trim();
    if (customPhrase.length >= 2 && customPhrase.length <= 120) {
      const customRe = new RegExp(escapeRegexLiteral(customPhrase), 'gi');
      let customCount = 0;
      working = working.replace(customRe, () => {
        customCount++;
        return '';
      });
      if (customCount > 0) {
        watermarksRemoved += customCount;
        findings.push({
          category: 'watermark',
          label: 'Custom Watermark Phrase',
          detail: `Removed "${customPhrase}"`,
          count: customCount,
        });
      }
    }

    // Collapse excessive blank lines left behind by removed standalone watermark/metadata lines
    if (textWmCount > 0 || metadataRemoved > 0) {
      working = working.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
    }
  }

  const totalRemoved = hiddenCharsRemoved + metadataRemoved + watermarksRemoved;
  const cleanlinessScore = Math.max(
    0,
    Math.min(100, 100 - hiddenCharsRemoved * 4 - metadataRemoved * 12 - watermarksRemoved * 10)
  );

  return {
    originalText: input,
    cleanedText: working,
    changed: working !== input,
    hiddenCharsRemoved,
    metadataRemoved,
    watermarksRemoved,
    totalRemoved,
    decodedTagPayload: aiRes.decodedTagPayload,
    cleanlinessScore,
    findings,
  };
}
