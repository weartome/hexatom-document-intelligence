import type { EvidenceLabel, LegacyFontProfileId, RunStatus, UnresolvedSegment } from '../types';

export interface MyanmarClassification {
  script: 'unicode-myanmar' | 'myanmar-zawgyi' | 'ambiguous-myanmar' | 'not-myanmar';
  evidenceLabel: EvidenceLabel;
  reason: string;
}

/**
 * Checks whether a string contains Myanmar block characters (U+1000..U+109F).
 */
export function containsMyanmarScript(text: string): boolean {
  return /[\u1000-\u109F]/.test(text);
}

/**
 * Deterministic Zawgyi vs Unicode Myanmar classifier based on Unicode Myanmar FAQ
 * and googlei18n/myanmar-tools structural invariants:
 * - Exclusive Zawgyi code points: U+105A, U+1060..U+1097 (except Shan/Mon/Karen standard ranges where contextually distinct),
 *   visual pre-base medial ra (U+103B/U+107E..U+1084) before consonant, U+1031 (e-vowel) typed BEFORE consonant,
 *   multiple U+103A/U+1039 usage, U+103D/U+103E ordering.
 * - Exclusive Standard Unicode patterns: U+1031 AFTER consonant/medial, U+103C medial ra after consonant,
 *   U+102B..U+102C after U+1031, U+1039 virama followed by consonant (standard subjoined stack),
 *   minority-language markers (Shan/Mon/Karen tone marks when paired with valid Unicode syllable structure).
 * - Ambiguous strings: short Myanmar strings like "မင်္ဂလာ" or "က" / "မ" / "န" / "စာ" that have identical
 *   code points in both Zawgyi and Unicode!
 */
export function classifyMyanmarText(text: string): MyanmarClassification {
  if (!containsMyanmarScript(text)) {
    return {
      script: 'not-myanmar',
      evidenceLabel: 'Preserved Unchanged',
      reason: 'No Myanmar code points present.',
    };
  }

  let zawgyiEvidence = 0;
  let unicodeEvidence = 0;

  // 1. Strong Zawgyi-only visual code points (U+1060..U+1097 visual stacked/medial glyphs)
  if (/[\u1060-\u1097]/.test(text)) zawgyiEvidence += 4;
  // 2. Zawgyi visual ordering: U+1031 (ေ) BEFORE a Myanmar consonant (U+1000..U+1021)
  if (/\u1031[\u1000-\u1021]/.test(text)) zawgyiEvidence += 4;
  // 3. Zawgyi visual medial ra U+103B before consonant
  if (/\u103B[\u1000-\u1021]/.test(text)) zawgyiEvidence += 3;
  // 4. Zawgyi tall-aa U+102B after non-standard consonant or U+1033/U+1034 (used as u/uu in Zawgyi)
  if (/[\u1033\u1034]/.test(text)) zawgyiEvidence += 3;
  // 5. Zawgyi uses U+1039 as visible asat (killer) at end of syllable without following consonant
  if (/\u1039(?![\u1000-\u1021])/.test(text)) zawgyiEvidence += 4;

  // 6. Standard Unicode ordering: consonant followed by U+1031 (ေ)
  if (/[\u1000-\u1021][\u103B-\u103E]*\u1031/.test(text)) unicodeEvidence += 4;
  // 7. Standard Unicode visible asat U+103A
  if (/\u103A/.test(text)) unicodeEvidence += 4;
  // 8. Standard Unicode medial ra U+103C after consonant
  if (/[\u1000-\u1021]\u103C/.test(text)) unicodeEvidence += 4;
  // 9. Standard Unicode stacked virama U+1039 followed directly by consonant + asat elsewhere
  if (/\u1039[\u1000-\u1021]/.test(text) && /\u103A/.test(text)) unicodeEvidence += 3;

  if (zawgyiEvidence > 0 && unicodeEvidence === 0) {
    return {
      script: 'myanmar-zawgyi',
      evidenceLabel: 'Probable Match',
      reason: 'Contains Zawgyi-specific visual code points or pre-base U+1031/asat U+1039 ordering.',
    };
  }

  if (unicodeEvidence > 0 && zawgyiEvidence === 0) {
    return {
      script: 'unicode-myanmar',
      evidenceLabel: 'Verified Profile Match',
      reason: 'Follows standard Unicode Myanmar logical ordering (post-base U+1031, U+103A asat, U+103C medial ra).',
    };
  }

  if (zawgyiEvidence > 0 && unicodeEvidence > 0) {
    return {
      script: 'ambiguous-myanmar',
      evidenceLabel: 'Ambiguous',
      reason: 'Mixed Zawgyi and standard Unicode Myanmar markers detected in the same run; requires operator review.',
    };
  }

  // Zero exclusive evidence on either side -> valid in BOTH Zawgyi and Unicode!
  return {
    script: 'ambiguous-myanmar',
    evidenceLabel: 'Ambiguous',
    reason:
      'String is code-point valid in both Zawgyi and standard Myanmar Unicode (per Unicode Myanmar FAQ); preserved without speculative rewriting.',
  };
}

/**
 * Deterministic Zawgyi-to-Unicode converter for core verified Zawgyi sequences.
 * Implements visual-to-logical reordering for pre-base U+1031 (ေ) and medial ra
 * (U+103B / U+107E..U+1084), asat U+1039 -> U+103A, and common Zawgyi glyphs.
 * Never mutates strings already classified as standard Unicode or ambiguous!
 */
export function convertZawgyiRun(
  sourceText: string,
  forceConvert = false
): {
  convertedText: string;
  originalText: string;
  mappingProfile: LegacyFontProfileId;
  profileVersion: string;
  status: RunStatus;
  warnings: string[];
  unresolvedSegments: UnresolvedSegment[];
} {
  const classification = classifyMyanmarText(sourceText);
  const warnings: string[] = [];
  const unresolvedSegments: UnresolvedSegment[] = [];

  if (!forceConvert && classification.script === 'unicode-myanmar') {
    return {
      convertedText: sourceText.normalize('NFC'),
      originalText: sourceText,
      mappingProfile: 'unicode-myanmar',
      profileVersion: 'Unicode-17.0',
      status: 'preserved',
      warnings,
      unresolvedSegments,
    };
  }

  if (!forceConvert && classification.script === 'ambiguous-myanmar') {
    warnings.push(classification.reason);
    return {
      convertedText: sourceText,
      originalText: sourceText,
      mappingProfile: 'myanmar-zawgyi',
      profileVersion: '1.0.0-zawgyi-core',
      status: 'ambiguous',
      warnings,
      unresolvedSegments,
    };
  }

  let out = sourceText;

  // 1. Replace Zawgyi visual medial-ra variants (U+107E..U+1084) with placeholder + U+103C
  out = out.replace(/([\u107E-\u1084])([\u1000-\u1021])/g, '$2\u103C');
  // 2. Reorder pre-base U+1031 (ေ) after base consonant + medials
  out = out.replace(/\u1031([\u1000-\u1021][\u103B-\u103E]*)/g, '$1\u1031');
  // 3. Reorder Zawgyi visual medial ra U+103B before consonant -> consonant + U+103C
  out = out.replace(/\u103B([\u1000-\u1021])/g, '$1\u103C');
  // 4. Zawgyi U+103A (medial ya in Zawgyi) vs U+1039 (visible asat in Zawgyi)
  out = out.replace(/\u1039(?![\u1000-\u1021])/g, '\u103A');
  // 5. Zawgyi U+1033 -> U+102F (u), U+1034 -> U+1030 (uu)
  out = out.replace(/\u1033/g, '\u102F').replace(/\u1034/g, '\u1030');
  // 6. Common Zawgyi kinzi / stacked glyphs
  out = out
    .replace(/\u1064/g, '\u1004\u103A\u1039')
    .replace(/\u108F/g, '\u1014')
    .replace(/\u1090/g, '\u101B')
    .replace(/\u108A/g, '\u103D\u103E')
    .replace(/\u108B/g, '\u1004\u103A\u1039\u102D')
    .replace(/\u108C/g, '\u1004\u103A\u1039\u102E')
    .replace(/\u108D/g, '\u1004\u103A\u1039\u1036')
    .replace(/\u108E/g, '\u102D\u1036');

  // Check if any unhandled Zawgyi PUA/legacy slots remain (U+1060..U+1089)
  const chars = Array.from(out);
  for (let idx = 0; idx < chars.length; idx++) {
    const cp = chars[idx].codePointAt(0) ?? 0;
    if (cp >= 0x1060 && cp <= 0x1089) {
      const hex = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
      unresolvedSegments.push({
        char: chars[idx],
        codePoint: hex,
        index: idx,
        reason: `Unmapped Zawgyi stacked glyph ${hex} preserved verbatim for manual review.`,
      });
    }
  }

  if (unresolvedSegments.length > 0) {
    warnings.push(`${unresolvedSegments.length} stacked Zawgyi glyph(s) require manual review.`);
  }

  return {
    convertedText: out.normalize('NFC'),
    originalText: sourceText,
    mappingProfile: 'myanmar-zawgyi',
    profileVersion: '1.0.0-zawgyi-core',
    status: unresolvedSegments.length > 0 ? 'partially_decoded' : 'decoded',
    warnings,
    unresolvedSegments,
  };
}
