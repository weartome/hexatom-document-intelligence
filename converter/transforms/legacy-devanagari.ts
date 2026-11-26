import { getProfile } from '../mappings/profiles';
import type {
  ConversionMode,
  LegacyFontProfileId,
  RunStatus,
  TransformationStep,
  UnresolvedSegment,
} from '../types';

export interface LegacyRunConvertOptions {
  mode?: ConversionMode;
  normalizeUnicode?: boolean;
  trackTransformations?: boolean;
}

export interface LegacyRunConvertResult {
  convertedText: string;
  originalText: string;
  mappingProfile: LegacyFontProfileId;
  profileVersion: string;
  status: RunStatus;
  warnings: string[];
  unresolvedSegments: UnresolvedSegment[];
  transformations: TransformationStep[];
}

const REPH_MARKER = '\uE001';
const SHORT_I = '\u093F';
const HALANT = '\u094D';
const NUKTA = '\u093C';

function isDevanagariConsonant(ch: string): boolean {
  if (!ch) return false;
  const code = ch.codePointAt(0) ?? 0;
  return (code >= 0x0915 && code <= 0x0939) || (code >= 0x0958 && code <= 0x095F);
}

function isDevanagariVowelOrSign(ch: string): boolean {
  if (!ch) return false;
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x0904 && code <= 0x0914) ||
    (code >= 0x093E && code <= 0x094C) ||
    code === 0x0901 ||
    code === 0x0902 ||
    code === 0x0903 ||
    code === 0x0945 ||
    code === 0x0949
  );
}

export function containsDevanagariUnicode(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * Reorders visual pre-base Short-i matra ('ि', U+093F) to logical Unicode position
 * right after the full base consonant (including any preceding half-consonant cluster
 * like क् + ष or स् + त and optional nukta).
 */
export function reorderShortIMatra(input: string): string {
  const chars = Array.from(input);
  let i = 0;

  while (i < chars.length) {
    if (chars[i] !== SHORT_I) {
      i++;
      continue;
    }

    // Check if there is a consonant cluster immediately following 'ि'
    let j = i + 1;
    if (j >= chars.length || !isDevanagariConsonant(chars[j])) {
      i++;
      continue;
    }

    // Consume consonant + optional nukta, and keep advancing across halant + consonant conjuncts
    while (j < chars.length && isDevanagariConsonant(chars[j])) {
      j++;
      if (j < chars.length && chars[j] === NUKTA) {
        j++;
      }
      if (
        j < chars.length &&
        chars[j] === HALANT &&
        j + 1 < chars.length &&
        isDevanagariConsonant(chars[j + 1])
      ) {
        j++; // consume halant and continue into next consonant
      } else {
        break;
      }
    }

    // Move SHORT_I from index i to index j - 1
    chars.splice(i, 1);
    chars.splice(j - 1, 0, SHORT_I);
    i = j;
  }

  return chars.join('');
}

/**
 * Reorders visual trailing Reph marker (REPH_MARKER, legacy 'Z') to logical
 * syllable-initial position as 'र्' (U+0930 + U+094D).
 *
 * Example:
 *  - 'इ' + Z -> 'ई' (special legacy vowel rule)
 *  - 'क' + 'म' + Z -> 'क' + 'र्' + 'म' = 'कर्म'
 *  - 'व' + 'ष' + 'ा' + Z -> 'व' + 'र्' + 'ष' + 'ा' = 'वर्षा'
 *  - 'प' + 'ू' + 'ण' + Z -> 'प' + 'ू' + 'र्' + 'ण' = 'पूर्ण'
 */
export function reorderReph(input: string): string {
  const chars = Array.from(input);
  let i = 0;

  while (i < chars.length) {
    if (chars[i] !== REPH_MARKER) {
      i++;
      continue;
    }

    // Special case: 'इ' + Z = 'ई'
    if (i > 0 && chars[i - 1] === 'इ') {
      chars.splice(i - 1, 2, 'ई');
      continue;
    }

    // Walk backward across vowel signs / anusvara / chandrabindu / nukta
    let target = i - 1;
    while (
      target >= 0 &&
      (isDevanagariVowelOrSign(chars[target]) || chars[target] === NUKTA)
    ) {
      target--;
    }

    // Now land on the base consonant (and walk back across any preceding C + halant)
    if (target >= 0 && isDevanagariConsonant(chars[target])) {
      while (
        target >= 2 &&
        chars[target - 1] === HALANT &&
        isDevanagariConsonant(chars[target - 2])
      ) {
        target -= 2;
      }
      // Remove REPH_MARKER at i and insert 'र', '्' at target
      chars.splice(i, 1);
      chars.splice(target, 0, 'र', HALANT);
      i = i + 1;
    } else {
      // Unattached reph: replace in place with 'र्' rather than dropping it
      chars.splice(i, 1, 'र', HALANT);
      i += 2;
    }
  }

  return chars.join('');
}

const sortedKeysCache = new Map<string, string[]>();

function getSortedKeys(profileId: LegacyFontProfileId, glyphMap: Record<string, string>): string[] {
  const cached = sortedKeysCache.get(profileId);
  if (cached) return cached;
  const keys = Object.keys(glyphMap).sort((a, b) => b.length - a.length);
  sortedKeysCache.set(profileId, keys);
  return keys;
}

/**
 * Deterministic legacy Hindi run converter.
 * Never silently drops characters and never double-converts existing Unicode Devanagari.
 */
export function convertLegacyRun(
  sourceText: string,
  fontProfile: LegacyFontProfileId,
  options: LegacyRunConvertOptions = {}
): LegacyRunConvertResult {
  const profile = getProfile(fontProfile);
  const warnings: string[] = [];
  const unresolvedSegments: UnresolvedSegment[] = [];
  const transformations: TransformationStep[] = [];
  const normalizeUnicode = options.normalizeUnicode !== false;

  if (!sourceText) {
    return {
      convertedText: '',
      originalText: sourceText,
      mappingProfile: fontProfile,
      profileVersion: profile.version,
      status: 'preserved',
      warnings,
      unresolvedSegments,
      transformations,
    };
  }

  // Never double-convert non-legacy profiles
  if (
    fontProfile === 'unicode-devanagari' ||
    fontProfile === 'english-ascii' ||
    fontProfile === 'windows-1252' ||
    fontProfile === 'preserve-raw'
  ) {
    const out = normalizeUnicode ? sourceText.normalize('NFC') : sourceText;
    return {
      convertedText: out,
      originalText: sourceText,
      mappingProfile: fontProfile,
      profileVersion: profile.version,
      status: 'preserved',
      warnings,
      unresolvedSegments,
      transformations,
    };
  }

  if (fontProfile === 'wingdings-symbol') {
    warnings.push(
      'Symbol/Wingdings run preserved verbatim to protect legacy prescription or dosage markers.'
    );
    return {
      convertedText: sourceText,
      originalText: sourceText,
      mappingProfile: fontProfile,
      profileVersion: profile.version,
      status: 'review_required',
      warnings,
      unresolvedSegments,
      transformations,
    };
  }

  // Guard against already-Unicode Devanagari runs passed into a legacy profile
  const devanagariMatches = sourceText.match(/[\u0900-\u097F]/g) ?? [];
  const nonSpaceChars = sourceText.replace(/\s+/g, '');
  if (nonSpaceChars.length > 0 && devanagariMatches.length / nonSpaceChars.length >= 0.4) {
    warnings.push(
      'Run already contains Unicode Devanagari; skipped legacy remapping to prevent corruption.'
    );
    return {
      convertedText: normalizeUnicode ? sourceText.normalize('NFC') : sourceText,
      originalText: sourceText,
      mappingProfile: 'unicode-devanagari',
      profileVersion: getProfile('unicode-devanagari').version,
      status: 'preserved',
      warnings,
      unresolvedSegments,
      transformations,
    };
  }

  const glyphMap = profile.glyphMap;
  if (!glyphMap) {
    warnings.push(`Mapping profile "${fontProfile}" has no legacy glyph table; original text preserved.`);
    return {
      convertedText: sourceText,
      originalText: sourceText,
      mappingProfile: fontProfile,
      profileVersion: profile.version,
      status: 'unsupported',
      warnings,
      unresolvedSegments,
      transformations,
    };
  }

  if (profile.verificationStatus === 'provisional-variant') {
    const hasHighBytes = /[^\x00-\x7F]/.test(sourceText);
    if (hasHighBytes) {
      warnings.push(
        `Profile "${profile.name}" contains extended high-byte glyphs (>0x7F) whose mapping is provisional; review recommended.`
      );
    }
  }

  const sortedKeys = getSortedKeys(fontProfile, glyphMap);

  // Step 1: Longest-match tokenization
  let out = '';
  let i = 0;
  while (i < sourceText.length) {
    const ch = sourceText[i];

    // Preserve whitespace and already-Unicode Devanagari directly
    if (/\s/.test(ch) || /[\u0900-\u097F]/.test(ch)) {
      out += ch;
      i++;
      continue;
    }

    let matched = false;
    for (const key of sortedKeys) {
      if (sourceText.startsWith(key, i)) {
        const mapped = glyphMap[key];
        out += mapped;
        if (options.trackTransformations) {
          transformations.push({ rule: 'glyph-map', from: key, to: mapped, position: i });
        }
        i += key.length;
        matched = true;
        break;
      }
    }

    if (!matched) {
      // Preserve unknown character verbatim and record forensic diagnostic
      const cp = sourceText.codePointAt(i) ?? 0;
      const hex = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
      out += ch;
      unresolvedSegments.push({
        char: ch,
        codePoint: hex,
        index: i,
        reason: `No verified ${profile.name} mapping for character "${ch}" (${hex})`,
        sourceByteHex: cp <= 0xff ? '0x' + cp.toString(16).toUpperCase().padStart(2, '0') : undefined,
      });
      i += cp > 0xffff ? 2 : 1;
    }
  }

  // Step 2: Apply ordered post-tokenization composition rules (half-letter + aa-matra, vowel combos)
  if (profile.postRules) {
    for (const [from, to] of profile.postRules) {
      if (out.includes(from)) {
        out = out.split(from).join(to);
      }
    }
  }

  // Step 3: Logical Devanagari reordering (Short-i matra, then Reph)
  out = reorderShortIMatra(out);
  out = reorderReph(out);

  // Re-run post rules once in case reph/matra movement exposed a composable pair (e.g. 'इ' + Z -> 'ई')
  if (profile.postRules) {
    for (const [from, to] of profile.postRules) {
      if (out.includes(from)) {
        out = out.split(from).join(to);
      }
    }
  }

  // Step 4: Unicode NFC normalization
  if (normalizeUnicode) {
    out = out.normalize('NFC');
  }

  if (unresolvedSegments.length > 0) {
    warnings.push(
      `${unresolvedSegments.length} unmapped character(s) preserved verbatim in ${profile.name} run.`
    );
  }

  const status: RunStatus =
    unresolvedSegments.length > 0
      ? 'partially_decoded'
      : profile.verificationStatus === 'provisional-variant' && /[^\x00-\x7F]/.test(sourceText)
      ? 'review_required'
      : 'decoded';

  return {
    convertedText: out,
    originalText: sourceText,
    mappingProfile: fontProfile,
    profileVersion: profile.version,
    status,
    warnings,
    unresolvedSegments,
    transformations,
  };
}
