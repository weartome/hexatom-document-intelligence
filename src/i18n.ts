export type UiLang = 'en' | 'hi';

export const UI_COPY: Record<
  UiLang,
  {
    brandSub: string;
    navConverter: string;
    navStudio: string;
    navBatch: string;
    navProfiles: string;
    navReview: string;
    navHistory: string;
    navDocs: string;
    localPrivate: string;
    convertAction: string;
    converting: string;
    clearAction: string;
    pasteTab: string;
    uploadTab: string;
    samplesTab: string;
    sourceHeading: string;
    pipelineHeading: string;
    resultsHeading: string;
    encodingLabel: string;
    profileLabel: string;
    modeLabel: string;
    strictMode: string;
    readabilityMode: string;
    tabClean: string;
    tabOriginal: string;
    tabExtracted: string;
    tabComparison: string;
    tabStructured: string;
    tabWarnings: string;
    emptyResultsTitle: string;
    emptyResultsBody: string;
    copyAction: string;
    copiedAction: string;
    charInspector: string;
    fontTableHeading: string;
    batchHeading: string;
    batchSub: string;
    runBatchAction: string;
    loadMixedCsvSample: string;
    reviewHeading: string;
    historyHeading: string;
    profilesHeading: string;
    docsHeading: string;
    privacyFooter: string;
  }
> = {
  en: {
    brandSub: 'Universal Document Intelligence',
    navConverter: 'Converter',
    navStudio: 'PDF & AI Cleaner',
    navBatch: 'Batch & Excel',
    navProfiles: 'Profiles',
    navReview: 'Review Queue',
    navHistory: 'History',
    navDocs: 'API & CLI',
    localPrivate: 'Local processing only',
    convertAction: 'Convert Document',
    converting: 'Converting...',
    clearAction: 'Clear',
    pasteTab: 'Paste Text / RTF',
    uploadTab: 'Upload File',
    samplesTab: 'Samples',
    sourceHeading: 'Source Input',
    pipelineHeading: 'Pipeline Stages',
    resultsHeading: 'Conversion Output',
    encodingLabel: 'Source Encoding',
    profileLabel: 'Font Profile',
    modeLabel: 'Cleanup Mode',
    strictMode: 'Strict (Lossless / Medical)',
    readabilityMode: 'Readability',
    tabClean: 'Clean Unicode',
    tabOriginal: 'Source',
    tabExtracted: 'Extracted',
    tabComparison: 'Comparison',
    tabStructured: 'JSON',
    tabWarnings: 'Warnings',
    emptyResultsTitle: 'Ready to inspect and convert',
    emptyResultsBody:
      'Paste raw RTF or legacy text, upload a document or spreadsheet, or load the synthetic clinical RTF fixture on the left.',
    copyAction: 'Copy',
    copiedAction: 'Copied',
    charInspector: 'Character Inspector',
    fontTableHeading: 'Detected Font Table',
    batchHeading: 'Batch Processing & Spreadsheet Recovery',
    batchSub:
      'Process Excel workbooks, CSV exports, SQLite snapshots (read-only), ZIP archives, or folders of RTF files with per-cell encoding preservation.',
    runBatchAction: 'Run Batch Conversion',
    loadMixedCsvSample: 'Run Sample Clinic CSV',
    reviewHeading: 'Human Review Queue',
    historyHeading: 'Session Conversion History',
    profilesHeading: 'Global Mapping Profiles & Comparator',
    docsHeading: 'Pipeline API, CLI & Python SDK',
    privacyFooter:
      'Local-first deterministic conversion. Zero external AI calls, zero telemetry, original source bytes preserved.',
  },
  hi: {
    brandSub: 'यूनिवर्सल डॉक्यूमेंट इंटेलिजेंस',
    navConverter: 'कन्वर्टर',
    navStudio: 'PDF व AI क्लीनर',
    navBatch: 'बैच व एक्सेल',
    navProfiles: 'प्रोफाइल',
    navReview: 'समीक्षा कतार',
    navHistory: 'इतिहास',
    navDocs: 'एपीआई व सीएलआई',
    localPrivate: 'केवल स्थानीय प्रोसेसिंग',
    convertAction: 'दस्तावेज़ कन्वर्ट करें',
    converting: 'कन्वर्ट हो रहा है...',
    clearAction: 'साफ़ करें',
    pasteTab: 'टेक्स्ट / RTF पेस्ट करें',
    uploadTab: 'फ़ाइल अपलोड करें',
    samplesTab: 'नमूने',
    sourceHeading: 'मूल स्रोत इनपुट',
    pipelineHeading: 'पाइपलाइन चरण',
    resultsHeading: 'कन्वर्ज़न परिणाम',
    encodingLabel: 'स्रोत एन्कोडिंग',
    profileLabel: 'फ़ॉन्ट प्रोफ़ाइल',
    modeLabel: 'सफ़ाई मोड',
    strictMode: 'सख्त (मेडिकल / लॉसलेस)',
    readabilityMode: 'पठनीयता मोड',
    tabClean: 'यूनिकोड',
    tabOriginal: 'मूल स्रोत',
    tabExtracted: 'निकाला टेक्स्ट',
    tabComparison: 'तुलना',
    tabStructured: 'JSON',
    tabWarnings: 'चेतावनियाँ',
    emptyResultsTitle: 'जाँच और कन्वर्ज़न के लिए तैयार',
    emptyResultsBody:
      'बाईं ओर कच्चा RTF या लेगेसी टेक्स्ट पेस्ट करें, फ़ाइल अपलोड करें, या मेडिकल RTF नमूना लोड करें।',
    copyAction: 'कॉपी करें',
    copiedAction: 'कॉपी हुआ',
    charInspector: 'अक्षर निरीक्षक',
    fontTableHeading: 'पहचानी गई फ़ॉन्ट तालिका',
    batchHeading: 'बैच प्रोसेसिंग व एक्सेल / डेटाबेस रिकवरी',
    batchSub:
      'एक्सेल, CSV, SQLite (रीड-ओनली), ZIP या अनेक RTF फ़ाइलों को कॉलम-वार सुरक्षित रूप से यूनिकोड में बदलें।',
    runBatchAction: 'बैच कन्वर्ज़न चलाएँ',
    loadMixedCsvSample: 'नमूना क्लिनिक CSV चलाएँ',
    reviewHeading: 'मानवीय समीक्षा कतार',
    historyHeading: 'सत्र कन्वर्ज़न इतिहास',
    profilesHeading: 'वैश्विक मैपिंग प्रोफ़ाइल व तुलना',
    docsHeading: 'पाइपलाइन API, CLI व Python SDK',
    privacyFooter:
      'पूर्णतः स्थानीय और निजी प्रोसेसिंग। कोई बाहरी AI कॉल नहीं, मूल स्रोत सुरक्षित।',
  },
};
