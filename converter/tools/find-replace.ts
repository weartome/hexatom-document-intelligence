export interface FindReplaceOptions {
  query: string;
  replacement: string;
  useRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface FindMatchItem {
  index: number;
  start: number;
  end: number;
  matchedText: string;
  replacementPreview: string;
  lineNumber: number;
  contextBefore: string;
  contextAfter: string;
}

export interface FindMatchesResult {
  matches: FindMatchItem[];
  totalMatches: number;
  truncated: boolean;
  regexError: string | null;
}

export interface ReplaceResult {
  updatedText: string;
  replacedCount: number;
  regexError: string | null;
}

export interface LegacyReplacementPreset {
  id: string;
  label: string;
  category: 'ligature' | 'matra' | 'legacy-glyph' | 'myanmar' | 'corruption';
  description: string;
  query: string;
  replacement: string;
  useRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  exampleBefore: string;
  exampleAfter: string;
}

export const LEGACY_REPLACEMENT_PRESETS: LegacyReplacementPreset[] = [
  {
    id: 'devanagari_ksha_ligature',
    label: 'Broken क्ष Ligature (क ् ष -> क्ष)',
    category: 'ligature',
    description: 'Rejoins split Devanagari Ksha conjuncts separated by spaces or stray ZWNJ around halant.',
    query: 'क[\\s\\u200C]*्[\\s\\u200C]*ष',
    replacement: 'क्ष',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'क ् षमा',
    exampleAfter: 'क्षमा',
  },
  {
    id: 'devanagari_tra_ligature',
    label: 'Broken त्र Ligature (त ् र -> त्र)',
    category: 'ligature',
    description: 'Rejoins split Devanagari Tra conjuncts broken during legacy RTF or OCR conversion.',
    query: 'त[\\s\\u200C]*्[\\s\\u200C]*र',
    replacement: 'त्र',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'प त ् र',
    exampleAfter: 'प त्र',
  },
  {
    id: 'devanagari_gya_ligature',
    label: 'Broken ज्ञ Ligature (ज ् ञ -> ज्ञ)',
    category: 'ligature',
    description: 'Repairs separated Devanagari Gya conjunct sequences into proper Unicode ज्ञ.',
    query: 'ज[\\s\\u200C]*्[\\s\\u200C]*ञ',
    replacement: 'ज्ञ',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'वि ज ् ञान',
    exampleAfter: 'वि ज्ञान',
  },
  {
    id: 'devanagari_shra_ligature',
    label: 'Broken श्र Ligature (श ् र -> श्र)',
    category: 'ligature',
    description: 'Repairs separated Devanagari Shra conjuncts into proper Unicode श्र.',
    query: 'श[\\s\\u200C]*्[\\s\\u200C]*र',
    replacement: 'श्र',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'श ् री',
    exampleAfter: 'श्री',
  },
  {
    id: 'devanagari_short_i_order',
    label: 'Misplaced Short-i Matra (ि + consonant)',
    category: 'matra',
    description: 'Reorders legacy pre-base short-i (ि) that remained before a Devanagari consonant.',
    query: 'ि([क-हक़-य़])',
    replacement: '$1ि',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'िदन',
    exampleAfter: 'दिन',
  },
  {
    id: 'devanagari_double_halant',
    label: 'Duplicate Virama / Halant (्् -> ्)',
    category: 'ligature',
    description: 'Collapses double Devanagari virama signs that prevent proper conjunct ligature rendering.',
    query: '्{2,}',
    replacement: '्',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'शब््द',
    exampleAfter: 'शब्द',
  },
  {
    id: 'devanagari_spaced_matra',
    label: 'Stray Space Before Vowel Sign / Matra',
    category: 'matra',
    description: 'Removes accidental spaces inserted before Devanagari matras, anusvara, or chandrabindu.',
    query: '[ \\t]+([\\u0901-\\u0903\\u093E-\\u094D])',
    replacement: '$1',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'दवा इयाँ',
    exampleAfter: 'दवाइयाँ',
  },
  {
    id: 'kruti_unconverted_sha',
    label: 'Unconverted Kruti Dev “k / ‘k -> श',
    category: 'legacy-glyph',
    description: 'Replaces leftover Kruti Dev curly-quote sibilant pairs with Unicode Devanagari श.',
    query: '[“”‘’]k',
    replacement: 'श',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: '“kब्द',
    exampleAfter: 'शब्द',
  },
  {
    id: 'remington_unconverted_kha',
    label: 'Unconverted Remington [k -> ख',
    category: 'legacy-glyph',
    description: 'Replaces leftover DevLys/Kruti Dev [k half-kha + aa clusters with Unicode ख.',
    query: '[k',
    replacement: 'ख',
    useRegex: false,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: '[kाली पेट',
    exampleAfter: 'खाली पेट',
  },
  {
    id: 'myanmar_e_vowel_order',
    label: 'Myanmar Visual E-Vowel (ေ + cons -> cons + ေ)',
    category: 'myanmar',
    description: 'Reorders Zawgyi visual pre-base E vowel sign (U+1031) after the Myanmar base consonant.',
    query: '\\u1031([\\u1000-\\u1021])',
    replacement: '$1\\u1031',
    useRegex: true,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'ေဆး',
    exampleAfter: 'ဆေး',
  },
  {
    id: 'unicode_replacement_char',
    label: 'Strip Corruption Marker (U+FFFD )',
    category: 'corruption',
    description: 'Locates and strips Unicode replacement characters () introduced by mismatched charsets.',
    query: '\uFFFD',
    replacement: '',
    useRegex: false,
    caseSensitive: true,
    wholeWord: false,
    exampleBefore: 'सुबह  में',
    exampleAfter: 'सुबह  में',
  },
];

const MAX_LISTED_MATCHES = 2000;

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unescapeReplacementControl(replacement: string, useRegex: boolean): string {
  if (!useRegex) return replacement;
  return replacement.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

export function buildSearchRegex(
  options: Pick<FindReplaceOptions, 'query' | 'useRegex' | 'caseSensitive' | 'wholeWord'>
): { regex: RegExp | null; error: string | null } {
  if (!options.query) return { regex: null, error: null };
  let pattern = options.useRegex ? options.query : escapeRegexLiteral(options.query);
  if (options.wholeWord) {
    pattern = `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
  }
  const flags = `gu${options.caseSensitive ? '' : 'i'}`;
  try {
    return { regex: new RegExp(pattern, flags), error: null };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : 'Invalid regular expression.',
    };
  }
}

function computeLineNumber(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Finds all matches in the given text with line numbers, surrounding context, and replacement previews.
 */
export function findMatchesInText(text: string, options: FindReplaceOptions): FindMatchesResult {
  if (!options.query) {
    return { matches: [], totalMatches: 0, truncated: false, regexError: null };
  }

  const { regex, error } = buildSearchRegex(options);
  if (error || !regex) {
    return { matches: [], totalMatches: 0, truncated: false, regexError: error };
  }

  const effectiveReplacement = unescapeReplacementControl(options.replacement, options.useRegex);
  const matches: FindMatchItem[] = [];
  let totalMatches = 0;
  let truncated = false;

  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const matchedText = m[0];
    const start = m.index;
    const end = start + matchedText.length;

    // Prevent infinite loop on zero-width regex matches
    if (matchedText.length === 0) {
      regex.lastIndex = start + 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }

    totalMatches += 1;
    if (matches.length < MAX_LISTED_MATCHES) {
      const replacementPreview = options.useRegex
        ? matchedText.replace(new RegExp(regex.source, regex.flags.replace('g', '')), effectiveReplacement)
        : effectiveReplacement;

      const beforeStart = Math.max(0, start - 22);
      const afterEnd = Math.min(text.length, end + 22);
      matches.push({
        index: totalMatches - 1,
        start,
        end,
        matchedText,
        replacementPreview,
        lineNumber: computeLineNumber(text, start),
        contextBefore: text.slice(beforeStart, start).replace(/\r?\n/g, ' '),
        contextAfter: text.slice(end, afterEnd).replace(/\r?\n/g, ' '),
      });
    } else {
      truncated = true;
    }
  }

  return { matches, totalMatches, truncated, regexError: null };
}

/**
 * Replaces a single match at `matchIndex` (0-based) cleanly without altering other matches.
 */
export function replaceSingleMatch(
  text: string,
  matchIndex: number,
  options: FindReplaceOptions
): ReplaceResult {
  const found = findMatchesInText(text, options);
  if (found.regexError) {
    return { updatedText: text, replacedCount: 0, regexError: found.regexError };
  }
  const target = found.matches[matchIndex];
  if (!target) {
    return { updatedText: text, replacedCount: 0, regexError: null };
  }
  const updatedText =
    text.slice(0, target.start) + target.replacementPreview + text.slice(target.end);
  return { updatedText, replacedCount: 1, regexError: null };
}

/**
 * Replaces all matches across the document in a single deterministic pass.
 */
export function replaceAllMatches(text: string, options: FindReplaceOptions): ReplaceResult {
  if (!options.query) {
    return { updatedText: text, replacedCount: 0, regexError: null };
  }
  const { regex, error } = buildSearchRegex(options);
  if (error || !regex) {
    return { updatedText: text, replacedCount: 0, regexError: error };
  }

  const effectiveReplacement = unescapeReplacementControl(options.replacement, options.useRegex);
  let replacedCount = 0;

  const updatedText = text.replace(regex, (...args) => {
    const matched = args[0] as string;
    if (!matched) return matched;
    replacedCount += 1;
    if (!options.useRegex) {
      return effectiveReplacement;
    }
    return matched.replace(
      new RegExp(regex.source, regex.flags.replace('g', '')),
      effectiveReplacement
    );
  });

  return { updatedText, replacedCount, regexError: null };
}

/**
 * Scans all curated legacy mapping & missing ligature presets against `text` and returns live hit counts.
 */
export function scanLegacyPresetHits(
  text: string
): Array<{ preset: LegacyReplacementPreset; hits: number }> {
  if (!text) {
    return LEGACY_REPLACEMENT_PRESETS.map((preset) => ({ preset, hits: 0 }));
  }
  return LEGACY_REPLACEMENT_PRESETS.map((preset) => {
    const res = findMatchesInText(text, {
      query: preset.query,
      replacement: preset.replacement,
      useRegex: preset.useRegex,
      caseSensitive: preset.caseSensitive,
      wholeWord: preset.wholeWord,
    });
    return { preset, hits: res.totalMatches };
  });
}
