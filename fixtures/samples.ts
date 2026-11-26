/**
 * Synthetic, de-identified golden fixtures for testing and interactive workbench exploration.
 * Kept strictly separate from the domain-agnostic conversion engine (converter/).
 * Zero real patient records or clinical production data exist here.
 */

export interface WorkbenchSample {
  id: string;
  title: string;
  subtitle: string;
  category: 'clinical-rtf' | 'international-myanmar' | 'mixed-csv' | 'unsupported-font';
  filename: string;
  format: 'rtf' | 'txt' | 'csv';
  content: string;
}

/**
 * Synthetic historical clinical visit RTF matching the exact mixed-font challenge:
 * - \f0 MS Sans Serif (English medicine names & instructions)
 * - \f1 Century Schoolbook (Header / clinic notes)
 * - \f3 DevLys 020 (Legacy Hindi dosage instructions including exact owner fragments & missing spaces)
 * - \f5 Wingdings (Legacy dosage markers: 0-----0, 0--0--0, O, OO)
 * - Embedded \uN Unicode escape inside an active DevLys 020 run (must survive untouched!)
 * - Format-only bold split inside a DevLys cluster ({\b f}nu -> दिन)
 */
export const SYNTHETIC_CLINICAL_RTF = [
  '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1',
  '{\\fonttbl',
  '{\\f0\\fswiss\\fcharset0 MS Sans Serif;}',
  '{\\f1\\froman\\fcharset0 Century Schoolbook;}',
  '{\\f3\\fnil\\fcharset0 DevLys 020;}',
  '{\\f5\\ftech\\fcharset2 Wingdings;}',
  '}',
  '{\\colortbl;\\red24\\green27\\blue24;\\red27\\green94\\blue63;}',
  '{\\*\\generator Hexatom Synthetic Fixture 1.0;}',
  '\\f1\\fs24\\b SYNTHETIC PRESCRIPTION FIXTURE (DE-IDENTIFIED) - VISIT #SYN-2026-01\\b0\\par',
  '\\f0\\fs20 1. TAB THYROX-25  \\f5 0-----0  \\f0 BEFORE BREAKFAST  \\f3 lqcg esa [kkyh isV\\par',
  '\\f0 2. TAB CEPOBUZZ-200 (PHARMAXIA)  \\f5 O  \\f0 ONE TWICE DAILY x 5 DAYS  \\f3 ,d xksyh {\\b f}nu esnksckj\\par',
  '\\f0 3. TAB DOLOPAR-500  \\f5 0--0--0  \\f0 ONE THRICE DAILY x 3 DAYS  \\f3 fnu esrhu ckj\\par',
  '\\f0 4. PANTOP-LS BD  \\f5 OO  \\f0 TWICE DAILY BEFORE MEALS  \\f3 [kkyh isV\\par',
  '\\f0 5. TAB BILANTA-M  \\f0 ONE AFTER DINNER  \\f3 jkr esa[kkusdsckn \\u2360?\\u2369?\\u2352?\\u2325?\\u2381?\\u2359?\\u2367?\\u2340?\\par',
  '}',
].join('\n');

/**
 * International non-Hindi acceptance case: Myanmar Zawgyi vs Standard Unicode + Ambiguous string.
 * Demonstrates global extensibility outside Devanagari and healthcare.
 */
export const INTERNATIONAL_MYANMAR_SAMPLE = [
  'Archive Record: Yangon Municipal Ledger 2012 (Mixed Myanmar Encodings)',
  'Line 1 (Zawgyi visual order): \u1031\u1019\u101C\u1039 \u1031\u101E\u102C\u1000\u1039\u101B\u1014\u1039',
  'Line 2 (Standard Unicode Myanmar - must preserve): \u1019\u103C\u1014\u103A\u1019\u102C\u1005\u102C \u101A\u1030\u1014\u102E\u1000\u102F\u1012\u103A',
  'Line 3 (Ambiguous - valid in both Zawgyi and Unicode): \u1019\u1004\u101C\u102C',
].join('\n');

/**
 * Valid UTF-8 CSV containing four completely different encodings across neighboring cells:
 * - Legacy DevLys ASCII
 * - Prior-export UTF-8 mojibake ("à¤¸à¥à¤¬à¤¹")
 * - Valid Unicode Devanagari
 * - English medicine + Wingdings marker
 */
export const MIXED_ENCODING_CSV = [
  'record_id,patient_code,medication,instruction_raw,dosage_marker,notes',
  'REC-1001,SYN-A01,"TAB THYROX-25","lqcg esa [kkyh isV","0-----0","Valid UTF-8 file containing DevLys ASCII in instruction column"',
  'REC-1002,SYN-A02,"TAB CEPOBUZZ-200 (PHARMAXIA)",",d xksyh fnu esnksckj","O","Contains concatenated legacy phrase without space"',
  'REC-1003,SYN-A03,"TAB DOLOPAR-500","दिन में तीन बार","0--0--0","Already valid Unicode Devanagari — must not double-convert"',
  'REC-1004,SYN-A04,"PANTOP-LS BD","Ã© â€” à¤¸à¥à¤¬à¤¹","OO","Mojibake from broken prior export — flagged for review"',
  'REC-1005,SYN-A05,"TAB BILANTA-M","jkr esa[kkusdsckn","O","Legacy DevLys night instruction"',
].join('\n');

/**
 * Unsupported legacy font RTF fixture proving honest identification without corruption.
 */
export const UNSUPPORTED_FONT_RTF = [
  '{\\rtf1\\ansi\\ansicpg1252\\deff0',
  '{\\fonttbl',
  '{\\f0\\fswiss Arial;}',
  '{\\f1\\fnil Chanakya;}',
  '{\\f2\\fnil Preeti;}',
  '}',
  '\\f0 Document Header (English preserved)\\par',
  '\\f1 çkFkZuk i= (Chanakya font run - must NOT be corrupted with DevLys)\\par',
  '\\f2 g]kfnL n]v (Preeti Nepali font run - identification only)\\par',
  '}',
].join('\n');

export const WORKBENCH_SAMPLES: WorkbenchSample[] = [
  {
    id: 'clinical-rtf',
    title: 'Mixed-Font Clinical RTF (DevLys 020 + English + Wingdings)',
    subtitle: 'Synthetic prescription with font switches, Wingdings markers, format split, and embedded \\uN Unicode escape.',
    category: 'clinical-rtf',
    filename: 'synthetic_prescription_visit_01.rtf',
    format: 'rtf',
    content: SYNTHETIC_CLINICAL_RTF,
  },
  {
    id: 'international-myanmar',
    title: 'Myanmar Zawgyi vs Unicode (International Case)',
    subtitle: 'Demonstrates visual-to-logical Zawgyi recovery, Unicode preservation, and honest ambiguity flagging.',
    category: 'international-myanmar',
    filename: 'yangon_ledger_2012.txt',
    format: 'txt',
    content: INTERNATIONAL_MYANMAR_SAMPLE,
  },
  {
    id: 'mixed-csv',
    title: 'Mixed-Encoding Spreadsheet CSV (Cell-Level)',
    subtitle: 'Single valid UTF-8 CSV containing DevLys ASCII, valid Unicode Hindi, and prior-export mojibake in neighboring rows.',
    category: 'mixed-csv',
    filename: 'mixed_clinic_export.csv',
    format: 'csv',
    content: MIXED_ENCODING_CSV,
  },
  {
    id: 'unsupported-font',
    title: 'Unsupported Legacy Fonts (Chanakya & Preeti)',
    subtitle: 'Proves honest identification-only handling: recognized fonts are preserved verbatim rather than corrupted.',
    category: 'unsupported-font',
    filename: 'chanakya_preeti_sample.rtf',
    format: 'rtf',
    content: UNSUPPORTED_FONT_RTF,
  },
];
