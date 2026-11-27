import { autoDetectDocumentEncoding, type AutoDetectionReport } from './encoding-autodetect';
import { getProfile } from '../mappings/profiles';
import type { LegacyFontProfileId, SourceEncodingOption } from '../types';

export interface HeuristicPatternMatch {
  id: string;
  patternName: string;
  category: 'legacy-font' | 'unicode-script' | 'encoding-anomaly' | 'language-syntax';
  hits: number;
  sample: string;
  indicatesLanguage: string;
  indicatesProfile: LegacyFontProfileId;
}

export interface LanguageHeuristicAlternative {
  language: string;
  profileId: LegacyFontProfileId;
  profileName: string;
  confidence: number;
  preview: string;
}

export interface LanguageDetectionReport {
  detectedLanguage: string;
  detectedScript: string;
  recommendedProfile: LegacyFontProfileId;
  recommendedProfileName: string;
  recommendedEncoding: SourceEncodingOption;
  confidence: number;
  heuristicSummary: string;
  matchedPatterns: HeuristicPatternMatch[];
  characterStats: {
    totalChars: number;
    asciiPercent: number;
    devanagariPercent: number;
    myanmarPercent: number;
    highBytePercent: number;
  };
  alternatives: LanguageHeuristicAlternative[];
  autoDetectReport: AutoDetectionReport;
}

function profileToLanguageMeta(
  profileId: LegacyFontProfileId,
  sourceType: AutoDetectionReport['sourceType']
): { language: string; script: string; encoding: SourceEncodingOption } {
  switch (profileId) {
    case 'kruti-dev-010':
      return {
        language: 'Hindi (Devanagari)',
        script: 'Legacy Remington — Kruti Dev 010',
        encoding: sourceType === 'rtf-font-table' ? 'windows-1252' : 'auto',
      };
    case 'devlys-010':
      return {
        language: 'Hindi (Devanagari)',
        script: 'Legacy Remington — DevLys 010',
        encoding: sourceType === 'rtf-font-table' ? 'windows-1252' : 'auto',
      };
    case 'devlys-020':
      return {
        language: 'Hindi (Devanagari)',
        script: 'Legacy Remington — DevLys 020',
        encoding: sourceType === 'rtf-font-table' ? 'windows-1252' : 'auto',
      };
    case 'unicode-devanagari':
      return {
        language: 'Hindi / Devanagari',
        script: 'Standard Unicode Devanagari (U+0900..U+097F)',
        encoding: 'utf-8',
      };
    case 'myanmar-zawgyi':
      return {
        language: 'Burmese (Myanmar)',
        script: 'Legacy Zawgyi-One Visual Encoding',
        encoding: 'utf-8',
      };
    case 'unicode-myanmar':
      return {
        language: 'Burmese (Myanmar)',
        script: 'Standard Unicode Myanmar (U+1000..U+109F)',
        encoding: 'utf-8',
      };
    case 'preeti-nepali':
      return {
        language: 'Nepali (Devanagari)',
        script: 'Legacy Preeti / Kantipur Font Encoding',
        encoding: 'windows-1252',
      };
    case 'chanakya-legacy':
      return {
        language: 'Hindi (Devanagari)',
        script: 'Legacy Chanakya Font Encoding (Identify-Only)',
        encoding: 'windows-1252',
      };
    case 'wingdings-symbol':
      return {
        language: 'Symbolic / Clinical Notation',
        script: 'Wingdings / Visual Dosage Markers',
        encoding: 'auto',
      };
    case 'preserve-raw':
      return {
        language: 'Corrupted / Multi-Encoded Text',
        script: 'Suspected UTF-8 Mojibake (Preserve Raw)',
        encoding: 'windows-1252',
      };
    default:
      return {
        language: 'English / Latin',
        script: 'Standard ASCII / Latin Text',
        encoding: 'utf-8',
      };
  }
}

/**
 * Heuristic Language & Legacy Encoding Detector for the ConverterWorkbench.
 * Pure TypeScript (zero Node imports) so it runs instantaneously in browser and server.
 */
export function detectLanguageAndEncodingHeuristics(
  source: string,
  sourceEncoding: SourceEncodingOption = 'auto'
): LanguageDetectionReport {
  const sample = source.slice(0, 60_000);
  const trimmed = sample.trim();
  const autoDetectReport = autoDetectDocumentEncoding(sample, { sourceEncoding });

  // Compute script/byte composition statistics
  const nonWs = trimmed.replace(/\s+/g, '');
  const totalChars = nonWs.length;
  let asciiCount = 0;
  let devanagariCount = 0;
  let myanmarCount = 0;
  let highByteCount = 0;

  for (const ch of nonWs) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x7f) asciiCount++;
    else if (cp >= 0x0900 && cp <= 0x097f) devanagariCount++;
    else if (cp >= 0x1000 && cp <= 0x109f) myanmarCount++;
    else if (cp >= 0x80 && cp <= 0xff) highByteCount++;
  }

  const pct = (n: number) => (totalChars > 0 ? Math.round((n / totalChars) * 100) : 0);
  const characterStats = {
    totalChars,
    asciiPercent: pct(asciiCount),
    devanagariPercent: pct(devanagariCount),
    myanmarPercent: pct(myanmarCount),
    highBytePercent: pct(highByteCount),
  };

  if (!trimmed) {
    return {
      detectedLanguage: 'No text provided',
      detectedScript: 'Awaiting input',
      recommendedProfile: 'auto',
      recommendedProfileName: getProfile('auto').name,
      recommendedEncoding: 'auto',
      confidence: 0,
      heuristicSummary: 'Paste legacy text, upload a document, or run OCR to analyze language and encoding heuristics.',
      matchedPatterns: [],
      characterStats,
      alternatives: [],
      autoDetectReport,
    };
  }

  const matchedPatterns: HeuristicPatternMatch[] = [];

  // Explicit heuristic pattern probes
  const probes: Array<{
    id: string;
    name: string;
    category: HeuristicPatternMatch['category'];
    re: RegExp;
    language: string;
    profileId: LegacyFontProfileId;
  }> = [
    {
      id: 'kruti_curly_sibilant',
      name: 'Kruti Dev curly-quote sibilants (“k / ‘k / f“k)',
      category: 'legacy-font',
      re: /[“”‘’](?:k|V|B|j|p|o|y|u|d|r|i)|f[“”‘’]k/g,
      language: 'Hindi (Devanagari)',
      profileId: 'kruti-dev-010',
    },
    {
      id: 'kruti_alt_numerals',
      name: 'Kruti Dev Alt-code Devanagari numerals (°±²³´µ·¸¹)',
      category: 'legacy-font',
      re: /[±²³´µ·¸¹]+|[°±²³´µ·¸¹]{2,}/g,
      language: 'Hindi (Devanagari)',
      profileId: 'kruti-dev-010',
    },
    {
      id: 'devlys_straight_sibilant',
      name: 'DevLys straight-quote sibilants (\'k / "k / f\'k)',
      category: 'legacy-font',
      re: /['"](?:k|V|B|j|p|o|y|u|d|r|i)|f['"]k/g,
      language: 'Hindi (Devanagari)',
      profileId: 'devlys-010',
    },
    {
      id: 'remington_core_clusters',
      name: 'Remington Hindi core tokens ([k, lqcg, esa, fnu, isV, xksyh)',
      category: 'legacy-font',
      re: /\[k|\blqcg\b|\besa\b|\bfnu\b|\bckj\b|\bisV\b|\bjkr\b|xksyh|,d\b|\{k/g,
      language: 'Hindi (Devanagari)',
      profileId: autoDetectReport.recommendedProfile === 'kruti-dev-010' ? 'kruti-dev-010' : 'devlys-010',
    },
    {
      id: 'remington_short_i',
      name: 'Pre-base short-i matra cluster (f + consonant)',
      category: 'legacy-font',
      re: /\bf[a-zA-Z]{2,}/g,
      language: 'Hindi (Devanagari)',
      profileId: autoDetectReport.recommendedProfile === 'kruti-dev-010' ? 'kruti-dev-010' : 'devlys-020',
    },
    {
      id: 'unicode_devanagari',
      name: 'Unicode Devanagari characters (U+0900..U+097F)',
      category: 'unicode-script',
      re: /[\u0900-\u097F]+/g,
      language: 'Hindi / Devanagari',
      profileId: 'unicode-devanagari',
    },
    {
      id: 'myanmar_script',
      name: 'Myanmar / Burmese code points (U+1000..U+109F)',
      category: 'unicode-script',
      re: /[\u1000-\u109F]+/g,
      language: 'Burmese (Myanmar)',
      profileId:
        autoDetectReport.recommendedProfile === 'unicode-myanmar'
          ? 'unicode-myanmar'
          : 'myanmar-zawgyi',
    },
    {
      id: 'utf8_mojibake',
      name: 'UTF-8 Mojibake mis-decoded byte patterns (Ã©, à¤¸)',
      category: 'encoding-anomaly',
      re: /(?:Ã[\x80-\xBF]|â€[™“”–—•]|à¤[\x80-\xBF]|à¥[\x80-\xBF])/g,
      language: 'Corrupted UTF-8 Bytes',
      profileId: 'preserve-raw',
    },
    {
      id: 'rtf_fonttbl',
      name: 'RTF font table header declarations (\\fonttbl)',
      category: 'legacy-font',
      re: /\\f\d+\\f[a-z]+[^;}]*;/g,
      language: 'Rich Text Container',
      profileId: autoDetectReport.recommendedProfile,
    },
    {
      id: 'english_latin_words',
      name: 'Standard English / Latin vocabulary',
      category: 'language-syntax',
      re: /\b(?:the|and|for|with|from|after|before|daily|twice|thrice|tablet|patient|report|summary|document|morning|evening|night)\b/gi,
      language: 'English / Latin',
      profileId: 'english-ascii',
    },
  ];

  for (const p of probes) {
    const matches = trimmed.match(p.re);
    if (matches && matches.length > 0) {
      matchedPatterns.push({
        id: p.id,
        patternName: p.name,
        category: p.category,
        hits: matches.length,
        sample: matches.slice(0, 3).join(', ').slice(0, 48),
        indicatesLanguage: p.language,
        indicatesProfile: p.profileId,
      });
    }
  }

  // Sort matched patterns by relevance (legacy-font / unicode-script / anomaly first, then hits)
  const categoryRank: Record<HeuristicPatternMatch['category'], number> = {
    'legacy-font': 0,
    'unicode-script': 1,
    'encoding-anomaly': 2,
    'language-syntax': 3,
  };
  matchedPatterns.sort((a, b) => categoryRank[a.category] - categoryRank[b.category] || b.hits - a.hits);

  const meta = profileToLanguageMeta(autoDetectReport.recommendedProfile, autoDetectReport.sourceType);
  // Check if mixed Hindi + English
  const hasEnglishHits = matchedPatterns.some((m) => m.id === 'english_latin_words' && m.hits >= 2);
  const detectedLanguage =
    hasEnglishHits && meta.language.startsWith('Hindi')
      ? 'Mixed Hindi (Devanagari) & English'
      : meta.language;

  const alternatives: LanguageHeuristicAlternative[] = autoDetectReport.candidates.map((c) => {
    const altMeta = profileToLanguageMeta(c.profileId, autoDetectReport.sourceType);
    return {
      language: altMeta.language,
      profileId: c.profileId,
      profileName: c.profileName,
      confidence: c.score,
      preview: c.preview,
    };
  });

  return {
    detectedLanguage,
    detectedScript: meta.script,
    recommendedProfile: autoDetectReport.recommendedProfile,
    recommendedProfileName: autoDetectReport.recommendedProfileName,
    recommendedEncoding: meta.encoding,
    confidence: autoDetectReport.confidence,
    heuristicSummary: autoDetectReport.summary,
    matchedPatterns,
    characterStats,
    alternatives,
    autoDetectReport,
  };
}
