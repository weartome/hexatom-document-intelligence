import type { LegacyFontProfileId, MappingProfileDefinition } from '../types';

export const ENGINE_VERSION = '1.0.0';
export const PARSER_VERSION = '1.0.0-rtf-sm';
export const MAPPING_BUNDLE_VERSION = '2026.11.1';

/**
 * Core Remington-layout Hindi glyph dictionary shared by Kruti Dev 010 and DevLys 010/020.
 * Sources verified against public Remington typewriter layout documentation, SIL TECkit
 * layout principles, Unicode Devanagari Standard (U+0900..U+097F), and clinical test corpus.
 *
 * No proprietary font binaries are stored or copied.
 */
const CORE_REMINGTON_GLYPHS: Record<string, string> = {
  // Multi-character vowel & special conjunct combinations (matched longest-first)
  'vkS': 'औ',
  'vks': 'ओ',
  'vk': 'आ',
  'v‚': 'ऑ',
  'v¡': 'अँ',
  'v': 'अ',
  'bZ': 'ई',
  'b': 'इ',
  'mQ': 'ऊ',
  'm': 'उ',
  ',s': 'ऐ',
  ',': 'ए',
  '_': 'ऋ',
  'kS': 'ौ',
  'ks': 'ो',
  'k¡': 'ाँ',
  'k‚': 'ॉ',

  // Full consonants formed by half-consonant + vertical stem ('k')
  '[k': 'ख',
  'Xk': 'ग',
  '?k': 'घ',
  'Pk': 'च',
  'Tk': 'ज',
  '>k': 'झ',
  '.k': 'ण',
  'Fk': 'थ',
  '/k': 'ध',
  'Hk': 'भ',
  "'k": 'श',
  '"k': 'ष',
  '{k': 'क्ष',
  'Rk': 'त',
  'Uk': 'न',
  'Ik': 'प',
  'Ck': 'ब',
  'Ek': 'म',
  'Yk': 'ल',
  'Ok': 'व',
  'Lk': 'स',
  'D;': 'क्य',
  '¶': 'फ्',

  // Special multi-char ligatures & conjuncts
  'Ð': 'ज्ञ',
  'K': 'ज्ञ',
  'J': 'श्र',
  '«': 'त्र',
  '=': 'त्र',
  'Ø': 'क्र',
  'ø': 'क्र',
  'æ': 'द्र',
  'ç': 'प्र',
  'Á': 'प्र',
  'Ï': 'प्र',
  'ð': 'द्ध',
  'í': 'द्द',
  'Í': 'ट्ट',
  'Î': 'ठ्ठ',
  'Ïk': 'प्र',
  'Ù': 'त्त',
  'Ùk': 'त्त',
  'Ö': 'द्म',
  '×': 'द्य',
  'Ú': 'द्ध',
  'Û': 'द्व',
  'Ü': 'श्व',
  'Ý': 'ह्न',
  'Þ': 'ह्म',
  'ß': 'ह्य',
  'à': 'ह्ल',
  'á': 'ह्व',
  'â': 'हृ',
  'ã': 'क्त',
  'ä': 'क्त',
  'å': 'क्र',
  'è': 'ध्',
  'èk': 'ध',
  'é': 'न्न',
  'ê': 'ट्ट',
  'ë': 'ड्ड',
  'ì': 'ढ्ढ',
  'î': 'द्ब',
  'ï': 'द्भ',
  'ñ': 'ञ्च',
  'ò': 'ङ्ग',
  'ó': 'ङ्क',
  'ô': 'ङ्ख',
  'õ': 'ङ्घ',
  'ö': 'ञ्च',
  '÷': '्य',
  'ù': 'रू',
  'ú': 'रु',
  ':': 'रु',
  'û': 'रू',
  'ü': 'हृ',
  'ý': 'क्त',
  'þ': 'त्र',
  'ÿ': 'श्र',

  // Extended Windows-1252 Alt-code glyphs (0x80..0xBF)
  '¡': 'ँ', // ALT+0161 Chandrabindu
  '¢': 'ं', // ALT+0162
  '£': 'ः', // ALT+0163
  '¤': 'र्', // ALT+0164
  '¥': 'द्य', // ALT+0165
  '¦': 'द्व', // ALT+0166
  '§': 'त्र', // ALT+0167
  '¨': '्र', // ALT+0168
  '©': 'त्त्', // ALT+0169
  'ª': 'र्', // ALT+0170
  '«k': 'त्र',
  '¬': '्र',
  '®': '्र',
  '¯': '्र',
  '°': '°',
  '±': '±',
  '²': '²',
  '³': '³',
  '´': '´',
  'µ': 'µ',
  '¶k': 'फ',
  '·': '·',
  '¸': '¸',
  '¹': '¹',
  'º': 'º',
  '»': '»',
  '¼': '(',
  '½': ')',
  '¾': '=',
  '¿': '{',
  'À': '}',
  'Ák': 'प्र',
  'Â': '्र',
  'Ã': '्र',
  'Ä': '्र',
  'Å': 'ृ',
  'Æ': '्र',
  'Ç': '्र',
  'È': '्र',
  'É': '्र',
  'Ê': '्र',
  'Ë': '्र',
  'Ì': '्र',
  'Ñ': 'कृ',
  'Ò': 'त्',
  'Ó': 'न्',
  'Ô': 'प्',
  'Õ': 'ब्',
  'Š': 'श',
  '‹': '‹',
  'Œ': 'Œ',
  'Ž': 'झ',
  '‘': '‘',
  '’': '’',
  '“': '“',
  '”': '”',
  '•': '•',
  '–': '–',
  '—': '—',
  '˜': '्',
  '™': '™',
  'š': 'श',
  '›': '›',
  'œ': 'œ',
  'ž': 'झ',
  'Ÿ': 'य',
  '‚': 'ॉ',
  'ƒ': 'ƒ',
  '„': '„',
  '…': '…',
  '†': '†',
  '‡': '‡',
  'ˆ': 'ˆ',
  '‰': '‰',

  // Single-character primary consonants
  'd': 'क',
  'D': 'क्',
  '[': 'ख्',
  'x': 'ग',
  'X': 'ग्',
  '?': 'घ्',
  'M': 'ड',
  'M+': 'ड़',
  'p': 'च',
  'P': 'च्',
  'N': 'छ',
  't': 'ज',
  'T': 'ज्',
  '>': 'झ्',
  'V': 'ट',
  'B': 'ठ',
  '<': 'ढ',
  '<+': 'ढ़',
  '.': 'ण्',
  'r': 'त',
  'R': 'त्',
  'F': 'थ्',
  'n': 'द',
  '/': 'ध्',
  'u': 'न',
  'U': 'न्',
  'i': 'प',
  'I': 'प्',
  'Q': 'फ',
  'c': 'ब',
  'C': 'ब्',
  'H': 'भ्',
  'e': 'म',
  'E': 'म्',
  ';': 'य',
  'j': 'र',
  'y': 'ल',
  'Y': 'ल्',
  'o': 'व',
  'O': 'व्',
  "'": 'श्',
  '"': 'ष्',
  'l': 'स',
  'L': 'स्',
  'g': 'ह',
  'G': 'ह्',
  '{': 'क्ष्',
  '~': '्',

  // Dependent vowel signs (Matras) & modifiers
  'k': 'ा',
  'f': 'ि', // Short-i matra: reordered after base consonant cluster
  'h': 'ी',
  'q': 'ु',
  'w': 'ू',
  '`': 'ृ',
  's': 'े',
  'S': 'ै',
  'a': 'ं',
  '%': 'ः',
  'W': 'ँ',
  'Z': '\uE001', // Internal placeholder for Reph (reordered to start of syllable as र्)
  'z': '्र', // Rakar (subjoined ra)
  '^': '्र',
  '+': '़', // Nukta
  '@': '/',

  // Punctuation & numerals
  'A': '।', // Devanagari Danda (Purna Viram)
  ']': ',',
  '-': '-',
  '&': '-',
  '\\': '?',
  '!': '!',
  '(': ';',
  ')': 'ः',
  '*': "'",
  '$': '+',
  '#': 'रु',
  '0': '0',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
};

/**
 * Kruti Dev 010 specific overrides compared to base Remington map.
 */
const KRUTI_DEV_010_OVERRIDES: Record<string, string> = {
  '“': 'ष्',
  '”': 'ष्',
  '‘': 'श्',
  '’': 'श्',
  '°': '०',
  '±': '१',
  '²': '२',
  '³': '३',
  '´': '४',
  'µ': '५',
  '·': '७',
  '¸': '८',
  '¹': '९',
};

/**
 * DevLys 010 specific overrides compared to base Remington map.
 * Research note: DevLys preserves straight/curly quote slots slightly differently
 * from Kruti Dev 010 in some DTP exports.
 */
const DEVLYS_010_OVERRIDES: Record<string, string> = {
  '“': '“',
  '”': '”',
  '‘': "'",
  '’': "'",
};

/**
 * DevLys 020 shares the DevLys 010 Remington code slots (010/020 differ visually
 * in weight/metrics rather than primary code assignments), marked explicitly as
 * provisional-variant until validated against an official DevLys 020 glyph chart
 * for all extended slots > 0x7F.
 */
const DEVLYS_020_OVERRIDES: Record<string, string> = {
  ...DEVLYS_010_OVERRIDES,
};

const COMMON_DEVANAGARI_POST_RULES: Array<[string, string]> = [
  // Half-letter + vertical bar ('ा') -> full consonant
  ['क्ा', 'क'],
  ['ख्ा', 'ख'],
  ['ग्ा', 'ग'],
  ['घ्ा', 'घ'],
  ['च्ा', 'च'],
  ['ज्ा', 'ज'],
  ['झ्ा', 'झ'],
  ['ण्ा', 'ण'],
  ['त्ा', 'त'],
  ['थ्ा', 'थ'],
  ['ध्ा', 'ध'],
  ['न्ा', 'न'],
  ['प्ा', 'प'],
  ['फ्ा', 'फ'],
  ['ब्ा', 'ब'],
  ['भ्ा', 'भ'],
  ['म्ा', 'म'],
  ['य्ा', 'य'],
  ['ल्ा', 'ल'],
  ['व्ा', 'व'],
  ['श्ा', 'श'],
  ['ष्ा', 'ष'],
  ['स्ा', 'स'],
  ['क्ष्ा', 'क्ष'],
  // Vowel sign compositions
  ['अा', 'आ'],
  ['आे', 'ओ'],
  ['आै', 'औ'],
  ['अे', 'ए'],
  ['एे', 'ऐ'],
  ['ाे', 'ो'],
  ['ाै', 'ौ'],
  ['ाँ', 'ाँ'],
  ['ड़', 'ड़'],
  ['ढ़', 'ढ़'],
  ['क़', 'क़'],
  ['ख़', 'ख़'],
  ['ग़', 'ग़'],
  ['ज़', 'ज़'],
  ['फ़', 'फ़'],
  // Clean redundant double halants
  ['््', '्'],
];

export const MAPPING_PROFILES: Record<LegacyFontProfileId, MappingProfileDefinition> = {
  auto: {
    id: 'auto',
    name: 'Automatic Detection',
    version: MAPPING_BUNDLE_VERSION,
    family: 'unicode',
    verificationStatus: 'standard',
    license: 'MIT',
    provenance: 'Hexatom Evidence-Priority Classifier',
    notes: 'Selects per-run profile using RTF font table metadata first, then encoding metadata, then character evidence.',
    knownLimitations: [
      'Plain text without RTF font headers cannot distinguish DevLys 010 from DevLys 020 or Kruti Dev 010 with 100% certainty; ambiguity is flagged explicitly.',
    ],
    fontNamePatterns: [],
  },
  'devlys-010': {
    id: 'devlys-010',
    name: 'DevLys 010',
    version: '1.0.0-remington',
    family: 'devlys',
    verificationStatus: 'verified-core',
    license: 'MIT (Mapping Table Only; No Proprietary Font Binary)',
    provenance: 'Public Remington Devanagari Layout + Hexatom Regression Corpus',
    notes: 'Core ASCII Remington Devanagari mapping with logical short-i matra and reph reordering.',
    knownLimitations: [
      'Rare DTP private-use glyph slots above 0xA0 may vary across third-party pirated/modified DevLys TTF builds.',
      'Missing spaces in original typist input are preserved rather than fabricated.',
    ],
    fontNamePatterns: ['devlys 010', 'devlys010', 'devlys-010', 'devlys'],
    glyphMap: { ...CORE_REMINGTON_GLYPHS, ...DEVLYS_010_OVERRIDES },
    postRules: COMMON_DEVANAGARI_POST_RULES,
  },
  'devlys-020': {
    id: 'devlys-020',
    name: 'DevLys 020 (Provisional Extended Variant)',
    version: '1.0.0-provisional',
    family: 'devlys',
    verificationStatus: 'provisional-variant',
    license: 'MIT (Mapping Table Only; No Proprietary Font Binary)',
    provenance: 'DevLys Family Remington Core + Synthetic Clinical Archive Fixture',
    notes: 'Matches DevLys 010 on verified core ASCII Remington codepoints (verified on clinic fragments such as lqcg esa, [kkyh isV, xksyh, fnu, ckj, jkr). Extended non-ASCII slots (>0x7F) are marked provisional until verified against an original DevLys 020 glyph table.',
    knownLimitations: [
      'Extended ALT-code glyph slots (>0x7F) are provisional and flagged if unmapped.',
      'Does not auto-insert missing spaces between concatenated legacy words (e.g. esnksckj -> मेदोबार).',
    ],
    fontNamePatterns: ['devlys 020', 'devlys020', 'devlys-020', 'devlys 020 bold', 'devlys 020 condensed'],
    glyphMap: { ...CORE_REMINGTON_GLYPHS, ...DEVLYS_020_OVERRIDES },
    postRules: COMMON_DEVANAGARI_POST_RULES,
  },
  'kruti-dev-010': {
    id: 'kruti-dev-010',
    name: 'Kruti Dev 010',
    version: '1.0.0-remington',
    family: 'krutidev',
    verificationStatus: 'verified-core',
    license: 'MIT (Mapping Table Only; No Proprietary Font Binary)',
    provenance: 'Public Kruti Dev 010 Remington Specification + Unicode Devanagari Standard',
    notes: 'Standard Kruti Dev 010 Remington mapping including curly-quote sibilant overrides and Devanagari numeral Alt-codes.',
    knownLimitations: [
      'Kruti Dev 040/055/710 variants may differ on specific extended conjuncts and should not be assumed identical.',
    ],
    fontNamePatterns: ['kruti dev 010', 'krutidev 010', 'kruti dev', 'krutidev010', 'kruti'],
    glyphMap: { ...CORE_REMINGTON_GLYPHS, ...KRUTI_DEV_010_OVERRIDES },
    postRules: COMMON_DEVANAGARI_POST_RULES,
  },
  'unicode-devanagari': {
    id: 'unicode-devanagari',
    name: 'Unicode Devanagari (UTF-8 / NFC)',
    version: 'Unicode-15.1',
    family: 'unicode',
    verificationStatus: 'standard',
    license: 'Unicode License v3',
    provenance: 'Unicode Consortium U+0900..U+097F',
    notes: 'Already-Unicode Devanagari text; passes through without legacy remapping and applies optional NFC normalization.',
    knownLimitations: [],
    fontNamePatterns: ['mangal', 'noto sans devanagari', 'nirmala ui', 'aparajita', 'kokila', 'utsaah', 'kohinoor devanagari'],
  },
  'unicode-myanmar': {
    id: 'unicode-myanmar',
    name: 'Unicode Myanmar (UTF-8 / NFC)',
    version: 'Unicode-17.0',
    family: 'unicode',
    verificationStatus: 'standard',
    detectionSupport: 'metadata-and-heuristics',
    conversionAvailability: 'preserve-only',
    validatedCoverage: 'Standard Unicode Myanmar & minority-script preservation (Shan, Mon, Karen)',
    license: 'Unicode License v3',
    provenance: 'Unicode Consortium U+1000..U+109F & Unicode Myanmar FAQ',
    notes: 'Preserves already-standard Unicode Myanmar text without Zawgyi remapping.',
    knownLimitations: [],
    fontNamePatterns: ['pyidaungsu', 'padauk', 'noto sans myanmar', 'myanmar text', 'myanmar3', 'tharlon'],
  },
  'myanmar-zawgyi': {
    id: 'myanmar-zawgyi',
    name: 'Myanmar Zawgyi-One',
    version: '1.0.0-zawgyi-core',
    family: 'myanmar',
    verificationStatus: 'provisional-variant',
    detectionSupport: 'metadata-and-heuristics',
    conversionAvailability: 'available',
    validatedCoverage: 'Core visual reordering (pre-base U+1031, medial ra U+103B/U+107E..U+1084, asat U+1039->U+103A, U+1033/U+1034, kinzi). Ambiguous strings preserved without guessing.',
    license: 'MIT (Inspired by Unicode Myanmar FAQ & googlei18n/myanmar-tools principles)',
    provenance: 'Unicode Myanmar FAQ & Deterministic Visual Reordering Rules',
    notes: 'International non-Hindi profile demonstrating ambiguity-aware legacy script recovery.',
    knownLimitations: [
      'Short Myanmar strings that are code-point valid in both Zawgyi and Unicode are flagged Ambiguous rather than auto-rewritten.',
      'Rare stacked PUA slots U+1060..U+1089 outside core rules are preserved verbatim and flagged.',
    ],
    fontNamePatterns: ['zawgyi-one', 'zawgyi one', 'zawgyi'],
  },
  'chanakya-legacy': {
    id: 'chanakya-legacy',
    name: 'Chanakya Legacy Devanagari',
    version: '0.1.0-identify-only',
    family: 'indic-legacy',
    verificationStatus: 'identification-only',
    detectionSupport: 'metadata-only',
    conversionAvailability: 'identify-only',
    validatedCoverage: 'Font-table identification only; conversion table intentionally disabled until independently verified.',
    license: 'MIT',
    provenance: 'Hexatom Honest Capability Registry',
    notes: 'Recognizes Chanakya font runs in RTF/DOCX so they are never silently corrupted by DevLys or Kruti Dev tables.',
    knownLimitations: ['No verified Chanakya glyph table bundled; preserves source text and flags Unsupported.'],
    fontNamePatterns: ['chanakya', 'walkman-chanakya'],
  },
  'preeti-nepali': {
    id: 'preeti-nepali',
    name: 'Preeti Legacy Nepali Devanagari',
    version: '0.1.0-identify-only',
    family: 'indic-legacy',
    verificationStatus: 'identification-only',
    detectionSupport: 'metadata-only',
    conversionAvailability: 'identify-only',
    validatedCoverage: 'Font-table identification only; distinct from Kruti Dev/DevLys (see SILConverters Preeti table).',
    license: 'MIT',
    provenance: 'Hexatom Honest Capability Registry + SILConverters Reference',
    notes: 'Identifies Preeti font runs and preserves original bytes until a verified Preeti table is installed.',
    knownLimitations: ['No Preeti mapping table bundled; preserves source text and flags Unsupported.'],
    fontNamePatterns: ['preeti', 'kantipur', 'sagarmatha'],
  },
  'english-ascii': {
    id: 'english-ascii',
    name: 'English / Latin ASCII',
    version: 'ISO-646',
    family: 'latin',
    verificationStatus: 'standard',
    detectionSupport: 'standard',
    conversionAvailability: 'preserve-only',
    validatedCoverage: 'Standard ASCII and Latin text preserved verbatim.',
    license: 'Public Standard',
    provenance: 'US-ASCII / Latin Basic',
    notes: 'Preserves English and Latin text runs unchanged.',
    knownLimitations: [],
    fontNamePatterns: ['ms sans serif', 'microsoft sans serif', 'arial', 'times new roman', 'calibri', 'century schoolbook', 'tahoma', 'verdana', 'courier new', 'segoe ui', 'helvetica', 'cambria'],
  },
  'windows-1252': {
    id: 'windows-1252',
    name: 'Windows-1252 (CP1252 Latin)',
    version: 'CP1252',
    family: 'latin',
    verificationStatus: 'standard',
    detectionSupport: 'standard',
    conversionAvailability: 'preserve-only',
    validatedCoverage: 'CP1252 0x80..0x9F byte decoding.',
    license: 'Public Standard',
    provenance: 'Microsoft ANSI Code Page 1252',
    notes: 'Decodes Windows-1252 ANSI bytes (including 0x80..0x9F punctuation) while preserving Latin text.',
    knownLimitations: [],
    fontNamePatterns: [],
  },
  'wingdings-symbol': {
    id: 'wingdings-symbol',
    name: 'Wingdings / Legacy Symbol Run',
    version: '1.0.0-preserve',
    family: 'symbol',
    verificationStatus: 'symbol-preserved',
    detectionSupport: 'metadata-and-heuristics',
    conversionAvailability: 'preserve-only',
    validatedCoverage: 'Preserves symbol font runs and flags them for operator inspection.',
    license: 'Preservation Policy',
    provenance: 'Hexatom Symbol Preservation Policy',
    notes: 'Preserves Wingdings, Webdings, and symbolic markers without inventing semantic text.',
    knownLimitations: [
      'Symbol glyph semantics depend on source document templates; automatic rewriting is disabled by design.',
    ],
    fontNamePatterns: ['wingdings', 'wingdings 2', 'wingdings 3', 'webdings', 'symbol', 'marlett'],
  },
  'preserve-raw': {
    id: 'preserve-raw',
    name: 'Preserve Raw (No Remapping)',
    version: '1.0.0',
    family: 'raw',
    verificationStatus: 'standard',
    detectionSupport: 'standard',
    conversionAvailability: 'preserve-only',
    validatedCoverage: 'Lossless pass-through.',
    license: 'MIT',
    provenance: 'Hexatom Lossless Pass-Through',
    notes: 'Extracts visible text from container formats without applying any legacy font conversion.',
    knownLimitations: [],
    fontNamePatterns: [],
  },
};

export function getProfile(id: LegacyFontProfileId): MappingProfileDefinition {
  return MAPPING_PROFILES[id] ?? MAPPING_PROFILES['preserve-raw'];
}

export function listProfiles(): MappingProfileDefinition[] {
  return Object.values(MAPPING_PROFILES);
}

export function matchFontNameToProfile(fontName: string): {
  profileId: LegacyFontProfileId;
  verificationStatus: 'verified-core' | 'provisional-variant' | 'symbol-preserved' | 'latin-preserved' | 'unsupported';
} {
  const normalized = fontName.trim().toLowerCase();
  if (!normalized) {
    return { profileId: 'auto', verificationStatus: 'unsupported' };
  }
  if (normalized.includes('devlys') && normalized.includes('020')) {
    return { profileId: 'devlys-020', verificationStatus: 'provisional-variant' };
  }
  if (normalized.includes('devlys') && normalized.includes('010')) {
    return { profileId: 'devlys-010', verificationStatus: 'verified-core' };
  }
  if (normalized.includes('devlys')) {
    return { profileId: 'devlys-010', verificationStatus: 'provisional-variant' };
  }
  if (normalized.includes('kruti')) {
    return { profileId: 'kruti-dev-010', verificationStatus: 'verified-core' };
  }
  if (normalized.includes('zawgyi')) {
    return { profileId: 'myanmar-zawgyi', verificationStatus: 'provisional-variant' };
  }
  for (const p of MAPPING_PROFILES['unicode-myanmar'].fontNamePatterns) {
    if (normalized.includes(p)) {
      return { profileId: 'unicode-myanmar', verificationStatus: 'verified-core' };
    }
  }
  if (normalized.includes('chanakya')) {
    return { profileId: 'chanakya-legacy', verificationStatus: 'unsupported' };
  }
  if (normalized.includes('preeti') || normalized.includes('kantipur')) {
    return { profileId: 'preeti-nepali', verificationStatus: 'unsupported' };
  }
  if (
    normalized.includes('wingding') ||
    normalized.includes('webding') ||
    normalized === 'symbol' ||
    normalized.includes('zapfdingbats')
  ) {
    return { profileId: 'wingdings-symbol', verificationStatus: 'symbol-preserved' };
  }
  for (const p of MAPPING_PROFILES['unicode-devanagari'].fontNamePatterns) {
    if (normalized.includes(p)) {
      return { profileId: 'unicode-devanagari', verificationStatus: 'verified-core' };
    }
  }
  for (const p of MAPPING_PROFILES['english-ascii'].fontNamePatterns) {
    if (normalized.includes(p)) {
      return { profileId: 'english-ascii', verificationStatus: 'latin-preserved' };
    }
  }
  if (
    normalized.includes('shusha') ||
    normalized.includes('aps-dv') ||
    normalized.includes('shivaji') ||
    normalized.includes('agran')
  ) {
    return { profileId: 'preserve-raw', verificationStatus: 'unsupported' };
  }
  return { profileId: 'english-ascii', verificationStatus: 'latin-preserved' };
}
