import { getProfile, matchFontNameToProfile } from '../mappings/profiles';
import { looksLikeRtf, parseRtf } from '../parsers/rtf-parser';
import { containsDevanagariUnicode, convertLegacyRun } from '../transforms/legacy-devanagari';
import { classifyMyanmarText, containsMyanmarScript, convertZawgyiRun } from '../transforms/myanmar-zawgyi';
import type { EvidenceLabel, LegacyFontProfileId, SourceEncodingOption } from '../types';

export interface DetectionSignal {
  id: string;
  label: string;
  detail: string;
  profileId: LegacyFontProfileId;
  weight: number;
  sampleMatch?: string;
}

export interface AutoDetectCandidate {
  profileId: LegacyFontProfileId;
  profileName: string;
  score: number; // 0..100
  preview: string;
  reason: string;
  warningsCount: number;
}

export interface AutoDetectionReport {
  recommendedProfile: LegacyFontProfileId;
  recommendedProfileName: string;
  confidence: number; // 0..100
  evidenceLabel: EvidenceLabel;
  ambiguous: boolean;
  sharedRemingtonEquivalent: boolean;
  sourceType: 'rtf-font-table' | 'unicode-script' | 'heuristic-fingerprint' | 'mojibake' | 'symbol' | 'plain-ascii';
  detectedEncoding: string;
  summary: string;
  distinguishingSignals: DetectionSignal[];
  candidates: AutoDetectCandidate[];
}

export interface AutoDetectOptions {
  filename?: string;
  sourceEncoding?: SourceEncodingOption;
}

const GENERAL_ENGLISH_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'have', 'after', 'before',
  'daily', 'once', 'twice', 'thrice', 'days', 'day', 'week', 'weeks', 'month',
  'morning', 'evening', 'night', 'breakfast', 'lunch', 'dinner', 'meals', 'meal',
  'one', 'two', 'three', 'half', 'name', 'date', 'note', 'notes', 'report', 'summary',
  'total', 'page', 'section', 'table', 'document', 'archive', 'record', 'records',
  'valid', 'file', 'column', 'columns', 'text', 'unicode', 'legacy', 'without',
  'export', 'review', 'instruction', 'instructions', 'contains', 'containing',
  'already', 'must', 'prior', 'broken', 'flagged', 'space', 'phrase', 'ascii',
  'patient', 'doctor', 'hospital', 'clinic', 'tablet', 'capsule', 'syrup', 'prescription',
]);

function looksLikeMojibakeText(text: string): boolean {
  return /(?:Ã[\x80-\xBF]|â€[™“”–—•]|à¤[\x80-\xBF]|à¥[\x80-\xBF]|Â[\xA0-\xBF])/.test(text);
}

function isSymbolMarkerText(text: string): boolean {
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

function detectStringEncodingHint(text: string, override?: SourceEncodingOption): string {
  if (override && override !== 'auto') return override;
  if (/^\uFEFF/.test(text)) return 'utf-8-bom';
  if (/[^\x00-\x7F]/.test(text)) return 'utf-8';
  return 'ascii/utf-8';
}

function makeSnippet(text: string, maxLen = 150): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
}

/**
 * Evaluates discriminative glyph evidence separating Kruti Dev 010, DevLys 010, and DevLys 020
 * on plain text (or extracted text without RTF font headers).
 */
function scoreRemingtonVariants(text: string): {
  remingtonEvidenceCount: number;
  englishHits: number;
  krutiScore: number;
  devlys010Score: number;
  devlys020Score: number;
  signals: DetectionSignal[];
} {
  const signals: DetectionSignal[] = [];

  // Shared Remington Devanagari patterns
  const sharedPatterns: Array<{ re: RegExp; label: string; weight: number }> = [
    { re: /\[k/g, label: 'Remington half-kha + aa ([k -> ख)', weight: 3 },
    { re: /\blqcg\b/g, label: 'Remington word "lqcg" (सुबह)', weight: 4 },
    { re: /\besa\b/g, label: 'Remington postposition "esa" (में)', weight: 3 },
    { re: /\bfnu\b/g, label: 'Remington short-i cluster "fnu" (दिन)', weight: 4 },
    { re: /\bckj\b/g, label: 'Remington word "ckj" (बार)', weight: 3 },
    { re: /\bisV\b/g, label: 'Remington word "isV" (पेट)', weight: 4 },
    { re: /\bjkr\b/g, label: 'Remington word "jkr" (रात)', weight: 3 },
    { re: /xksyh/g, label: 'Remington word "xksyh" (गोली)', weight: 4 },
    { re: /,d\b/g, label: 'Remington numeral ",d" (एक)', weight: 3 },
    { re: /\{k/g, label: 'Remington conjunct "{k" (क्ष)', weight: 4 },
    { re: /\bvk[a-z]/g, label: 'Remington long-aa prefix "vk..." (आ...)', weight: 3 },
    { re: /[a-z]ks[a-z]/g, label: 'Remington o-matra pattern "...ks..."', weight: 2 },
    { re: /[a-z]kS/g, label: 'Remington au-matra pattern "...kS"', weight: 3 },
    { re: /\bf[a-zA-Z]{2,}/g, label: 'Pre-base short-i matra prefix "f..."', weight: 2 },
    { re: /[a-z]A(\s|$)/g, label: 'Devanagari danda terminator "...A"', weight: 3 },
    { re: /k[syh]/g, label: 'Remington aa+vowel combo', weight: 1.5 },
  ];

  let remingtonEvidenceCount = 0;
  for (const p of sharedPatterns) {
    const matches = text.match(p.re);
    if (matches && matches.length > 0) {
      remingtonEvidenceCount += matches.length * p.weight;
      if (signals.length < 4) {
        signals.push({
          id: `rem_${signals.length}`,
          label: p.label,
          detail: `${matches.length} occurrence(s) matched`,
          profileId: 'devlys-010',
          weight: matches.length * p.weight,
          sampleMatch: matches[0],
        });
      }
    }
  }

  // Count English words to prevent false positives on pure Latin prose
  const words = text.split(/[\s,()/:;]+/).filter(Boolean);
  let englishHits = 0;
  for (const w of words) {
    const clean = w.toLowerCase().replace(/[^a-z]/g, '');
    if (GENERAL_ENGLISH_WORDS.has(clean)) englishHits++;
  }

  // Discriminative Kruti Dev 010 markers
  let krutiScore = 0;
  let devlys010Score = 0;
  let devlys020Score = 0;

  // 1. Kruti Dev curly-quote sibilants (“k / ”k -> ष, ‘k / ’k -> श, “V -> ष्ट, f“k -> षि, f‘k -> शि)
  const krutiCurlySibilants = text.match(/[“”‘’](?:k|V|B|j|p|o|y|u|d|r|i)|f[“”‘’]k/g);
  if (krutiCurlySibilants && krutiCurlySibilants.length > 0) {
    const w = krutiCurlySibilants.length * 36;
    krutiScore += w;
    remingtonEvidenceCount += krutiCurlySibilants.length * 5;
    signals.unshift({
      id: 'kruti_curly_sibilants',
      label: 'Kruti Dev curly-quote sibilants (“k / ‘k)',
      detail: `Found ${krutiCurlySibilants.length} Kruti Dev 010 sibilant slot(s) (${krutiCurlySibilants.slice(0, 3).join(', ')}); DevLys keeps curly quotes literal.`,
      profileId: 'kruti-dev-010',
      weight: w,
      sampleMatch: krutiCurlySibilants[0],
    });
  } else if (/[“”‘’]/.test(text) && remingtonEvidenceCount >= 2) {
    // Check if curly quotes look like standalone Kruti Dev half-consonants (attached to lowercase Remington letters) vs literal quotation marks
    const attachedCurly = text.match(/[a-z][“”‘’][a-z]|[“”‘’][a-z]{2,}/g);
    if (attachedCurly && attachedCurly.length > 0 && !/“[^”]{3,}”/.test(text)) {
      const w = attachedCurly.length * 24;
      krutiScore += w;
      signals.unshift({
        id: 'kruti_curly_half',
        label: 'Kruti Dev curly-quote half-sibilant',
        detail: `Found curly quote inside legacy word (${attachedCurly[0]}), characteristic of Kruti Dev 010.`,
        profileId: 'kruti-dev-010',
        weight: w,
        sampleMatch: attachedCurly[0],
      });
    }
  }

  // 2. Kruti Dev Devanagari Alt-numeral slots (° ± ² ³ ´ µ · ¸ ¹)
  const krutiNumerals = text.match(/[°±²³´µ·¸¹]{1,}/g);
  if (krutiNumerals && krutiNumerals.length > 0) {
    const totalChars = krutiNumerals.join('').length;
    // Require either multiple Kruti numeral chars or co-occurrence with Remington syntax so a lone degree symbol (25°) isn't misread
    if (totalChars >= 2 || (remingtonEvidenceCount >= 2 && /[±²³´µ·¸¹]/.test(text))) {
      const w = totalChars * 24;
      krutiScore += w;
      remingtonEvidenceCount += totalChars * 4;
      signals.unshift({
        id: 'kruti_alt_numerals',
        label: 'Kruti Dev Devanagari Alt-numerals (°±²³´µ)',
        detail: `Detected ${totalChars} Kruti Dev numeral code slot(s) (${krutiNumerals.slice(0, 3).join(', ')}).`,
        profileId: 'kruti-dev-010',
        weight: w,
        sampleMatch: krutiNumerals[0],
      });
    }
  }

  // 3. Kruti Dev extended conjunct Alt-codes
  const krutiExtendedConjuncts = text.match(/[ÐÙÛÜÝÞßàáâãäåèéêëìíîïñòóôõöùúûüýþÿÑÒÓÔÕØæç]/g);
  if (krutiExtendedConjuncts && krutiExtendedConjuncts.length > 0) {
    const w = Math.min(36, krutiExtendedConjuncts.length * 10);
    krutiScore += w;
    remingtonEvidenceCount += krutiExtendedConjuncts.length * 3;
    signals.push({
      id: 'rem_extended_alt',
      label: 'Extended Remington Alt-code ligatures',
      detail: `Found ${krutiExtendedConjuncts.length} Windows-1252 Alt-code conjunct(s) (${Array.from(new Set(krutiExtendedConjuncts)).slice(0, 4).join(' ')}).`,
      profileId: 'kruti-dev-010',
      weight: w,
      sampleMatch: krutiExtendedConjuncts[0],
    });
  }

  // 4. DevLys straight ASCII quote sibilants ('k -> श, "k -> ष, f'k -> शि, f"k -> षि)
  const devlysStraightSibilants = text.match(/['"](?:k|V|B|j|p|o|y|u|d|r|i)|f['"]k/g);
  if (devlysStraightSibilants && devlysStraightSibilants.length > 0) {
    const w = devlysStraightSibilants.length * 32;
    devlys010Score += w;
    devlys020Score += Math.round(w * 0.85);
    remingtonEvidenceCount += devlysStraightSibilants.length * 5;
    signals.unshift({
      id: 'devlys_straight_sibilants',
      label: 'DevLys straight-quote sibilants (\'k / "k)',
      detail: `Found ${devlysStraightSibilants.length} straight-quote sibilant slot(s) (${devlysStraightSibilants.slice(0, 3).join(', ')}), standard in DevLys 010/020.`,
      profileId: 'devlys-010',
      weight: w,
      sampleMatch: devlysStraightSibilants[0],
    });
  }

  // 5. DevLys literal paired curly quotes co-occurring with Remington text
  if ((/“[^”]{2,}”/.test(text) || /‘[^’]{2,}’/.test(text)) && remingtonEvidenceCount >= 2) {
    devlys010Score += 28;
    devlys020Score += 24;
    signals.unshift({
      id: 'devlys_literal_quotes',
      label: 'Literal paired curly quotes with Remington syntax',
      detail: 'Paired quotation marks indicate DevLys (Kruti Dev remaps curly quotes to ष्/श्).',
      profileId: 'devlys-010',
      weight: 28,
    });
  }

  // 6. Explicit inline font hints (e.g., CSS font-family or document header note mentioning Kruti Dev / DevLys)
  const lower = text.toLowerCase();
  if (lower.includes('kruti dev') || lower.includes('krutidev')) {
    krutiScore += 60;
    remingtonEvidenceCount += 6;
    signals.unshift({
      id: 'inline_font_kruti',
      label: 'Explicit Kruti Dev font reference',
      detail: 'Document text or markup explicitly references Kruti Dev.',
      profileId: 'kruti-dev-010',
      weight: 60,
    });
  } else if (lower.includes('devlys 020') || lower.includes('devlys020')) {
    devlys020Score += 65;
    remingtonEvidenceCount += 6;
    signals.unshift({
      id: 'inline_font_devlys020',
      label: 'Explicit DevLys 020 font reference',
      detail: 'Document text or markup explicitly references DevLys 020.',
      profileId: 'devlys-020',
      weight: 65,
    });
  } else if (lower.includes('devlys 010') || lower.includes('devlys010') || lower.includes('devlys')) {
    devlys010Score += 60;
    remingtonEvidenceCount += 6;
    signals.unshift({
      id: 'inline_font_devlys010',
      label: 'Explicit DevLys 010 font reference',
      detail: 'Document text or markup explicitly references DevLys 010.',
      profileId: 'devlys-010',
      weight: 60,
    });
  }

  return {
    remingtonEvidenceCount,
    englishHits,
    krutiScore,
    devlys010Score,
    devlys020Score,
    signals,
  };
}

function buildRemingtonCandidates(
  sampleText: string,
  scores: { kruti: number; devlys010: number; devlys020: number }
): { candidates: AutoDetectCandidate[]; allOutputsIdentical: boolean } {
  const snippetInput = sampleText.slice(0, 600);
  const profiles: Array<{ id: LegacyFontProfileId; score: number; reason: string }> = [
    {
      id: 'kruti-dev-010',
      score: scores.kruti,
      reason: 'Curly-quote sibilants (“/‘) & Alt-code Devanagari numerals (°±²³).',
    },
    {
      id: 'devlys-010',
      score: scores.devlys010,
      reason: 'Verified core Remington ASCII slots with straight-quote sibilants (\'k/"k).',
    },
    {
      id: 'devlys-020',
      score: scores.devlys020,
      reason: 'DevLys 020 Remington family variant (clinical & DTP archives).',
    },
  ];

  const evaluated = profiles.map((p) => {
    const def = getProfile(p.id);
    const res = convertLegacyRun(snippetInput, p.id, { normalizeUnicode: true });
    return {
      profileId: p.id,
      profileName: def.name,
      score: Math.max(1, Math.min(99, Math.round(p.score))),
      preview: makeSnippet(res.convertedText),
      reason: p.reason,
      warningsCount: res.warnings.length + res.unresolvedSegments.length,
    };
  });

  evaluated.sort((a, b) => b.score - a.score);
  const firstPreview = evaluated[0]?.preview ?? '';
  const allOutputsIdentical = evaluated.every((c) => c.preview === firstPreview);

  return { candidates: evaluated, allOutputsIdentical };
}

/**
 * Authoritative Encoding & Mapping Profile Auto-Detector.
 * Zero Node-only dependencies — safe for live browser feedback AND server-side pipelines.
 * Automatically distinguishes Kruti Dev 010, DevLys 010, DevLys 020, Unicode Devanagari,
 * Myanmar Zawgyi/Unicode, UTF-8 Mojibake, Wingdings Symbols, and English ASCII.
 */
export function autoDetectDocumentEncoding(
  source: string,
  options: AutoDetectOptions = {}
): AutoDetectionReport {
  const trimmed = source.trim();
  const detectedEncoding = detectStringEncodingHint(source, options.sourceEncoding);

  if (!trimmed) {
    return {
      recommendedProfile: 'auto',
      recommendedProfileName: getProfile('auto').name,
      confidence: 0,
      evidenceLabel: 'Preserved Unchanged',
      ambiguous: false,
      sharedRemingtonEquivalent: false,
      sourceType: 'plain-ascii',
      detectedEncoding,
      summary: 'Enter text, upload a legacy file, or scan an image to auto-detect encoding.',
      distinguishingSignals: [],
      candidates: [],
    };
  }

  // 1. RTF Container (standalone or embedded inside pasted TSV/CSV) with explicit \fonttbl declarations
  const embeddedRtfIdx = !looksLikeRtf(source) ? source.indexOf('{\\rtf') : -1;
  if (looksLikeRtf(source) || embeddedRtfIdx >= 0) {
    const rtfSlice = embeddedRtfIdx >= 0 ? source.slice(embeddedRtfIdx) : source;
    const parsed = parseRtf(rtfSlice);
    const rtfEncoding = `ansicpg${parsed.codepage}`;
    const signals: DetectionSignal[] = [];

    const legacyFonts = parsed.fontTable.filter((f) => {
      const m = matchFontNameToProfile(f.name);
      return (
        m.profileId === 'kruti-dev-010' ||
        m.profileId === 'devlys-010' ||
        m.profileId === 'devlys-020' ||
        m.profileId === 'myanmar-zawgyi' ||
        m.profileId === 'chanakya-legacy' ||
        m.profileId === 'preeti-nepali'
      );
    });

    for (const f of parsed.fontTable) {
      signals.push({
        id: `rtf_f${f.id}`,
        label: `RTF \\f${f.id}: ${f.name}`,
        detail: `Maps to ${getProfile(f.mappedProfile).name} (${f.verificationStatus})`,
        profileId: f.mappedProfile,
        weight: legacyFonts.includes(f) ? 95 : 20,
      });
    }

    const primaryFont = legacyFonts[0] ?? parsed.fontTable[0];
    const recommendedProfile: LegacyFontProfileId = primaryFont?.mappedProfile ?? 'english-ascii';
    const def = getProfile(recommendedProfile);
    const isUnsupported =
      recommendedProfile === 'chanakya-legacy' || recommendedProfile === 'preeti-nepali';

    const candidates: AutoDetectCandidate[] = [];
    if (
      recommendedProfile === 'kruti-dev-010' ||
      recommendedProfile === 'devlys-010' ||
      recommendedProfile === 'devlys-020'
    ) {
      const { candidates: remCands } = buildRemingtonCandidates(parsed.extractedText, {
        kruti: recommendedProfile === 'kruti-dev-010' ? 98 : 42,
        devlys010: recommendedProfile === 'devlys-010' ? 98 : 48,
        devlys020: recommendedProfile === 'devlys-020' ? 98 : 50,
      });
      candidates.push(...remCands);
    } else {
      candidates.push({
        profileId: recommendedProfile,
        profileName: def.name,
        score: 98,
        preview: makeSnippet(parsed.extractedText),
        reason: `Declared directly in RTF \\fonttbl (${primaryFont?.name ?? 'default'}).`,
        warningsCount: parsed.warnings.length,
      });
    }

    return {
      recommendedProfile,
      recommendedProfileName: def.name,
      confidence: isUnsupported ? 96 : 99,
      evidenceLabel: isUnsupported
        ? 'Unsupported'
        : primaryFont?.verificationStatus === 'provisional-variant'
        ? 'Probable Match'
        : 'Verified Profile Match',
      ambiguous: false,
      sharedRemingtonEquivalent: false,
      sourceType: 'rtf-font-table',
      detectedEncoding: rtfEncoding,
      summary: primaryFont
        ? `RTF font table explicitly declares "${primaryFont.name}" (${rtfEncoding}) -> routed to ${def.name}.`
        : `RTF container detected (${rtfEncoding}) with no legacy font declarations.`,
      distinguishingSignals: signals.slice(0, 6),
      candidates,
    };
  }

  // 2. Unicode Devanagari (already Unicode — never double-convert!)
  if (containsDevanagariUnicode(trimmed)) {
    const devChars = (trimmed.match(/[\u0900-\u097F]/g) ?? []).length;
    const nonSpace = trimmed.replace(/\s+/g, '').length;
    const ratio = nonSpace > 0 ? devChars / nonSpace : 0;
    // If predominantly Unicode Devanagari (or mixed Unicode Devanagari without strong Remington legacy clusters)
    const remCheck = scoreRemingtonVariants(trimmed);
    if (ratio >= 0.25 || remCheck.remingtonEvidenceCount < 4) {
      return {
        recommendedProfile: 'unicode-devanagari',
        recommendedProfileName: getProfile('unicode-devanagari').name,
        confidence: Math.min(99, Math.max(88, Math.round(80 + ratio * 20))),
        evidenceLabel: 'Verified Profile Match',
        ambiguous: false,
        sharedRemingtonEquivalent: false,
        sourceType: 'unicode-script',
        detectedEncoding: 'utf-8',
        summary: `Already standard Unicode Devanagari (${devChars} code points in U+0900..U+097F); preserved without legacy remapping.`,
        distinguishingSignals: [
          {
            id: 'unicode_dev_block',
            label: 'Unicode Devanagari Block (U+0900..U+097F)',
            detail: `${devChars} Unicode Devanagari characters detected (${Math.round(ratio * 100)}% of non-space text).`,
            profileId: 'unicode-devanagari',
            weight: 98,
          },
        ],
        candidates: [
          {
            profileId: 'unicode-devanagari',
            profileName: getProfile('unicode-devanagari').name,
            score: 99,
            preview: makeSnippet(trimmed.normalize('NFC')),
            reason: 'Standard UTF-8 Unicode Devanagari (NFC normalized).',
            warningsCount: 0,
          },
        ],
      };
    }
  }

  // 3. Myanmar Script (Zawgyi vs Unicode Myanmar)
  if (containsMyanmarScript(trimmed)) {
    const mm = classifyMyanmarText(trimmed);
    if (mm.script === 'unicode-myanmar') {
      return {
        recommendedProfile: 'unicode-myanmar',
        recommendedProfileName: getProfile('unicode-myanmar').name,
        confidence: 96,
        evidenceLabel: mm.evidenceLabel,
        ambiguous: false,
        sharedRemingtonEquivalent: false,
        sourceType: 'unicode-script',
        detectedEncoding: 'utf-8',
        summary: mm.reason,
        distinguishingSignals: [
          {
            id: 'myanmar_unicode',
            label: 'Standard Unicode Myanmar Order',
            detail: mm.reason,
            profileId: 'unicode-myanmar',
            weight: 95,
          },
        ],
        candidates: [
          {
            profileId: 'unicode-myanmar',
            profileName: getProfile('unicode-myanmar').name,
            score: 96,
            preview: makeSnippet(trimmed.normalize('NFC')),
            reason: 'Standard Unicode Myanmar.',
            warningsCount: 0,
          },
        ],
      };
    }
    const zawgyiRes = convertZawgyiRun(trimmed.slice(0, 600), true);
    const isAmb = mm.script === 'ambiguous-myanmar';
    return {
      recommendedProfile: 'myanmar-zawgyi',
      recommendedProfileName: getProfile('myanmar-zawgyi').name,
      confidence: isAmb ? 55 : 94,
      evidenceLabel: isAmb ? 'Ambiguous' : mm.evidenceLabel,
      ambiguous: isAmb,
      sharedRemingtonEquivalent: false,
      sourceType: 'unicode-script',
      detectedEncoding: 'utf-8',
      summary: mm.reason,
      distinguishingSignals: [
        {
          id: 'myanmar_zawgyi',
          label: isAmb ? 'Ambiguous Myanmar Sequence' : 'Zawgyi-One Visual Encoding',
          detail: mm.reason,
          profileId: 'myanmar-zawgyi',
          weight: isAmb ? 50 : 94,
        },
      ],
      candidates: [
        {
          profileId: 'myanmar-zawgyi',
          profileName: getProfile('myanmar-zawgyi').name,
          score: isAmb ? 55 : 94,
          preview: makeSnippet(zawgyiRes.convertedText),
          reason: 'Myanmar Zawgyi visual-to-logical Unicode reordering.',
          warningsCount: zawgyiRes.warnings.length,
        },
      ],
    };
  }

  // 4. UTF-8 Mojibake (previously mis-decoded as Latin-1 / CP1252)
  if (looksLikeMojibakeText(trimmed)) {
    return {
      recommendedProfile: 'preserve-raw',
      recommendedProfileName: getProfile('preserve-raw').name,
      confidence: 92,
      evidenceLabel: 'Requires Review',
      ambiguous: false,
      sharedRemingtonEquivalent: false,
      sourceType: 'mojibake',
      detectedEncoding: 'windows-1252 (suspected UTF-8 mojibake)',
      summary: 'Probable UTF-8 mojibake bytes (e.g. Ã© or à¤¸à¥); preserved raw for safe inspection.',
      distinguishingSignals: [
        {
          id: 'mojibake_seq',
          label: 'Mojibake UTF-8 Byte Signature',
          detail: 'Text contains UTF-8 multi-byte sequences decoded as Windows-1252/Latin-1.',
          profileId: 'preserve-raw',
          weight: 92,
        },
      ],
      candidates: [
        {
          profileId: 'preserve-raw',
          profileName: getProfile('preserve-raw').name,
          score: 92,
          preview: makeSnippet(trimmed),
          reason: 'Preserves corrupted byte sequences without further remapping.',
          warningsCount: 1,
        },
      ],
    };
  }

  // 5. Symbolic dosage markers (Wingdings / visual dosage markers)
  if (isSymbolMarkerText(trimmed)) {
    return {
      recommendedProfile: 'wingdings-symbol',
      recommendedProfileName: getProfile('wingdings-symbol').name,
      confidence: 90,
      evidenceLabel: 'Requires Review',
      ambiguous: false,
      sharedRemingtonEquivalent: false,
      sourceType: 'symbol',
      detectedEncoding,
      summary: 'Matches symbolic visual marker pattern (e.g. 0-----0, O, OO); preserved verbatim.',
      distinguishingSignals: [
        {
          id: 'symbol_dosage',
          label: 'Dosage / Symbol Marker Pattern',
          detail: 'Symbolic sequence preserved verbatim for manual review.',
          profileId: 'wingdings-symbol',
          weight: 90,
        },
      ],
      candidates: [
        {
          profileId: 'wingdings-symbol',
          profileName: getProfile('wingdings-symbol').name,
          score: 90,
          preview: makeSnippet(trimmed),
          reason: 'Symbol preservation policy.',
          warningsCount: 1,
        },
      ],
    };
  }

  // 6. Discriminative Remington Legacy Analysis (Kruti Dev 010 vs DevLys 010 vs DevLys 020 vs English)
  const scored = scoreRemingtonVariants(trimmed);
  const netLegacyScore = scored.remingtonEvidenceCount - scored.englishHits * 2.5;

  if (netLegacyScore >= 2 || scored.krutiScore >= 24 || scored.devlys010Score >= 24 || scored.devlys020Score >= 24) {
    // Case A: Clear Kruti Dev 010 discriminative evidence wins
    if (scored.krutiScore > scored.devlys010Score && scored.krutiScore > scored.devlys020Score && scored.krutiScore >= 20) {
      const confidence = Math.min(96, Math.max(82, 74 + Math.round(scored.krutiScore * 0.35)));
      const { candidates, allOutputsIdentical } = buildRemingtonCandidates(trimmed, {
        kruti: confidence,
        devlys010: Math.max(35, confidence - 28),
        devlys020: Math.max(32, confidence - 32),
      });
      return {
        recommendedProfile: 'kruti-dev-010',
        recommendedProfileName: getProfile('kruti-dev-010').name,
        confidence,
        evidenceLabel: 'Probable Match',
        ambiguous: false,
        sharedRemingtonEquivalent: allOutputsIdentical,
        sourceType: 'heuristic-fingerprint',
        detectedEncoding,
        summary: `Auto-detected Kruti Dev 010 (${confidence}% confidence) based on Kruti Dev-specific glyph slots (curly-quote sibilants / Alt-numerals / conjunct codes).`,
        distinguishingSignals: scored.signals.slice(0, 5),
        candidates,
      };
    }

    // Case B: Clear DevLys 020 explicit cue
    if (scored.devlys020Score > scored.devlys010Score && scored.devlys020Score > scored.krutiScore && scored.devlys020Score >= 24) {
      const confidence = Math.min(95, Math.max(82, 74 + Math.round(scored.devlys020Score * 0.35)));
      const { candidates, allOutputsIdentical } = buildRemingtonCandidates(trimmed, {
        kruti: Math.max(35, confidence - 30),
        devlys010: Math.max(58, confidence - 14),
        devlys020: confidence,
      });
      return {
        recommendedProfile: 'devlys-020',
        recommendedProfileName: getProfile('devlys-020').name,
        confidence,
        evidenceLabel: 'Probable Match',
        ambiguous: false,
        sharedRemingtonEquivalent: allOutputsIdentical,
        sourceType: 'heuristic-fingerprint',
        detectedEncoding,
        summary: `Auto-detected DevLys 020 (${confidence}% confidence) from DevLys 020 fingerprint cues.`,
        distinguishingSignals: scored.signals.slice(0, 5),
        candidates,
      };
    }

    // Case C: Clear DevLys 010 discriminative evidence (straight-quote sibilants 'k / "k or literal curly quotes)
    if (scored.devlys010Score > scored.krutiScore && scored.devlys010Score >= 20) {
      const confidence = Math.min(95, Math.max(82, 74 + Math.round(scored.devlys010Score * 0.35)));
      const { candidates, allOutputsIdentical } = buildRemingtonCandidates(trimmed, {
        kruti: Math.max(36, confidence - 26),
        devlys010: confidence,
        devlys020: Math.max(66, confidence - 10),
      });
      return {
        recommendedProfile: 'devlys-010',
        recommendedProfileName: getProfile('devlys-010').name,
        confidence,
        evidenceLabel: 'Probable Match',
        ambiguous: false,
        sharedRemingtonEquivalent: allOutputsIdentical,
        sourceType: 'heuristic-fingerprint',
        detectedEncoding,
        summary: `Auto-detected DevLys 010 (${confidence}% confidence) based on straight-quote sibilants ('k / "k) and DevLys Remington glyph structure.`,
        distinguishingSignals: scored.signals.slice(0, 5),
        candidates,
      };
    }

    // Case D: Shared Remington ASCII core (DevLys 010, DevLys 020, and Kruti Dev 010 all match core syntax)
    const { candidates, allOutputsIdentical } = buildRemingtonCandidates(trimmed, {
      devlys020: 76,
      devlys010: 74,
      kruti: 72,
    });
    return {
      recommendedProfile: 'devlys-020',
      recommendedProfileName: getProfile('devlys-020').name,
      confidence: allOutputsIdentical ? 78 : 68,
      evidenceLabel: 'Ambiguous',
      ambiguous: true,
      sharedRemingtonEquivalent: allOutputsIdentical,
      sourceType: 'heuristic-fingerprint',
      detectedEncoding,
      summary: allOutputsIdentical
        ? 'Shared Remington legacy Hindi detected — DevLys 010, DevLys 020, and Kruti Dev 010 produce identical Unicode output for this text.'
        : 'Plain text exhibits Remington legacy Devanagari patterns without font metadata; DevLys 010, DevLys 020, and Kruti Dev 010 are plausible candidates.',
      distinguishingSignals: scored.signals.slice(0, 5),
      candidates,
    };
  }

  // 7. Standard English / Latin ASCII
  return {
    recommendedProfile: 'english-ascii',
    recommendedProfileName: getProfile('english-ascii').name,
    confidence: 92,
    evidenceLabel: 'Probable Match',
    ambiguous: false,
    sharedRemingtonEquivalent: false,
    sourceType: 'plain-ascii',
    detectedEncoding,
    summary: 'Standard Latin/English ASCII text without legacy Indic glyph indicators.',
    distinguishingSignals: [
      {
        id: 'latin_ascii',
        label: 'Standard Latin / ASCII Text',
        detail:
          scored.englishHits > 0
            ? `Recognized ${scored.englishHits} standard English word(s) with no Remington legacy clusters.`
            : 'ASCII text without legacy font clusters.',
        profileId: 'english-ascii',
        weight: 90,
      },
    ],
    candidates: [
      {
        profileId: 'english-ascii',
        profileName: getProfile('english-ascii').name,
        score: 92,
        preview: makeSnippet(trimmed),
        reason: 'Preserved verbatim as standard Latin text.',
        warningsCount: 0,
      },
    ],
  };
}
