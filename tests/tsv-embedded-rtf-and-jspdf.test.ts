import assert from 'node:assert/strict';
import test from 'node:test';
import { autoDetectDocumentEncoding, convertText } from '../converter/index';
import {
  buildPdfReportMetadata,
  containsNonLatinUnicode,
  generateUnicodePdfReport,
  sanitizePdfFilename,
} from '../src/utils/jspdfReport';

const CLINICAL_TSV_WITH_EMBEDDED_AND_PARTIAL_RTF = `\\par 
\\par \\f0  \\f2 
\\par \\f0   \\f2 
\\par }
"\tPLENTY OF FLUIDS ORALLY\t07-Oct-26\t\t400\t\t01-Nov-25\t
212688\t32397\t02-Oct-26\tGIDDINESS WEAKNESS\t130/80\tHYPOTHYROIDISM, CERV SPON, GERD\t"{\\rtf1\\ansi\\ansicpg1252\\deff0\\deflang1033{\\fonttbl{\\f0\\fnil\\fcharset0 MS Sans Serif;}{\\f1\\fnil\\fprq2\\fcharset2 Wingdings;}{\\f2\\fswiss MS Sans Serif;}{\\f3\\fswiss DevLys 020;}{\\f4\\fswiss\\fcharset0 MS Sans Serif;}{\\f5\\fswiss\\fcharset0 Century Schoolbook;}{\\f6\\fswiss\\fcharset0 DevLys 020;}}
\\viewkind4\\uc1\\pard\\f0\\fs20 TAB THYROX-75 \\f1\\fs24 G\\f2\\fs17 BEFORE BREAKFAST  \\f3\\fs28 lqcg esa\\f2\\fs17  \\f3\\fs28 [kkyh isV\\f2\\fs17  
\\par 0---\\f4 0\\f2  \\f4 CAP RABEKIND PLUS\\f2  ONE TWICE DAILY \\f3\\fs28 ,d xksyh fnu esnksckj\\f2\\fs17   x 1\\f4 0\\f2 
\\par \\f4 SYP RACIRAFT \\f2 2 TSF THRICE DAILY \\f3\\fs28 nkspEep fnu esarhu ckj\\f2\\fs17  
\\par \\f4 SPINFREE \\f1\\fs24 B\\f2\\fs17 THRICE DAILY  \\f3\\fs28 fnu esarhu ckj\\f2\\fs17   \\f5\\fs20 OOO\\f2\\fs17  \\f4  x 10
\\par TAFF GM FOR LOCAL APPL
\\par METOPAR \\f1\\fs24 A\\f2\\fs17 TWICE DAILY  \\f3\\fs28 fnu esa\\f6  \\f3 nks\\f6  \\f3 ckj\\f2\\fs17   \\f5\\fs20 OO\\f2\\fs17  \\f0\\fs20  x 5
\\par }
"\t\t07-Oct-26\tINJ META 2cc\t450\t\t03-Nov-22\t
212689\t5918\t02-Oct-26\tPAIN CHILLS\t\tEH GERD CAD? URI\t"{\\rtf1\\ansi\\ansicpg1252\\deff0\\deflang1033{\\fonttbl{\\f0\\fswiss MS Sans Serif;}{\\f1\\fswiss\\fcharset0 MS Sans Serif;}{\\f2\\fnil\\fcharset0 MS Sans Serif;}{\\f3\\fswiss DevLys 020;}{\\f4\\fnil\\fprq2\\fcharset2 Wingdings;}{\\f5\\fswiss\\fcharset0 DevLys 020;}{\\f6\\fswiss\\fcharset0 Century Schoolbook;}}`;

test('pasted TSV with leading orphan RTF tail, embedded multi-line RTF cell, and trailing truncated RTF header converts cleanly without corrupting English/dates/BP', () => {
  const res = convertText(CLINICAL_TSV_WITH_EMBEDDED_AND_PARTIAL_RTF, {
    filename: 'pasted-input.txt',
    isBrowserPaste: true,
  });

  assert.equal(res.metadata.detectedFormat, 'tsv');
  assert.equal(res.summary.unresolvedCharacters, 0);
  assert.ok(res.summary.rtfControlsRemoved > 80, 'Expected RTF control words to be parsed and removed');
  assert.ok(res.summary.legacyRunsConverted >= 8, 'Expected DevLys 020 Hindi runs to be decoded');
  assert.ok(res.summary.symbolRunsFlagged >= 5, 'Expected Wingdings & dosage symbol runs to be flagged');

  const out = res.convertedText;

  // English columns, dates, BP ratio, and medicine names MUST remain 100% intact
  for (const mustKeep of [
    'PLENTY OF FLUIDS ORALLY',
    '07-Oct-26',
    '01-Nov-25',
    '212688',
    '32397',
    '02-Oct-26',
    'GIDDINESS WEAKNESS',
    '130/80',
    'HYPOTHYROIDISM, CERV SPON, GERD',
    'TAB THYROX-75',
    'BEFORE BREAKFAST',
    'CAP RABEKIND PLUS',
    'ONE TWICE DAILY',
    'SYP RACIRAFT',
    '2 TSF THRICE DAILY',
    'SPINFREE',
    'TAFF GM FOR LOCAL APPL',
    'METOPAR',
    'INJ META 2cc',
    '212689',
    'PAIN CHILLS',
    'EH GERD CAD? URI',
  ]) {
    assert.ok(out.includes(mustKeep), `Expected output to preserve "${mustKeep}" verbatim`);
  }

  // DevLys 020 Hindi dosing instructions MUST convert accurately to Unicode Devanagari
  for (const mustDecode of [
    'सुबह में',
    'खाली पेट',
    'एक गोली दिन मेदोबार',
    'दोचम्मच दिन मेंतीन बार',
    'दिन मेंतीन बार',
    'दिन में दो बार',
  ]) {
    assert.ok(out.includes(mustDecode), `Expected output to contain decoded Hindi "${mustDecode}"`);
  }

  // Zero leaked raw RTF control tokens or corrupted English-to-Hindi gibberish
  for (const mustNotAppear of ['\\rtf1', '\\fonttbl', '\\fs28', '\\par', '02-व्बज-26', '130ध्80', 'तजि1']) {
    assert.ok(!out.includes(mustNotAppear), `Output must NOT contain leaked/corrupted token "${mustNotAppear}"`);
  }

  // Honest warnings recorded for leading orphan tail and trailing truncated RTF header
  assert.ok(res.warnings.some((w) => w.code === 'TRUNCATED_RTF_FRAGMENT'));
  assert.ok(res.warnings.some((w) => w.code === 'UNCLOSED_RTF_GROUP'));
});

test('autoDetectDocumentEncoding detects embedded RTF font table inside pasted TSV', () => {
  const report = autoDetectDocumentEncoding(CLINICAL_TSV_WITH_EMBEDDED_AND_PARTIAL_RTF);
  assert.equal(report.sourceType, 'rtf-font-table');
  assert.equal(report.recommendedProfile, 'devlys-020');
  assert.equal(report.detectedEncoding, 'ansicpg1252');
});

test('embedded RTF inside non-TSV plain text parses RTF block while keeping surrounding Latin text intact', () => {
  const input =
    'Record Header 130/80 02-Oct-26\n{\\rtf1\\ansi{\\fonttbl{\\f0 MS Sans Serif;}{\\f3 DevLys 020;}}\\f0 TAB THYROX-25 \\f3 lqcg esa [kkyh isV}\nFooter Note OK';
  const res = convertText(input, { isBrowserPaste: true });
  assert.ok(res.convertedText.includes('Record Header 130/80 02-Oct-26'));
  assert.ok(res.convertedText.includes('TAB THYROX-25 सुबह में खाली पेट'));
  assert.ok(res.convertedText.includes('Footer Note OK'));
  assert.ok(!res.convertedText.includes('\\fonttbl'));
});

test('jsPDF Unicode report generator creates valid PDF bytes and metadata with pagination', () => {
  const res = convertText(CLINICAL_TSV_WITH_EMBEDDED_AND_PARTIAL_RTF, {
    filename: 'clinical_visit_export.tsv',
    isBrowserPaste: false,
  });

  const meta = buildPdfReportMetadata(res, { title: 'Clinical Visit Recovery Report' });
  assert.equal(meta.title, 'Clinical Visit Recovery Report');
  assert.equal(meta.outputFilename, 'clinical_visit_export_unicode_report.pdf');
  assert.equal(meta.hasNonLatinUnicode, true);
  assert.equal(containsNonLatinUnicode('सुबह में खाली पेट'), true);
  assert.equal(containsNonLatinUnicode('TAB THYROX-75 130/80'), false);
  assert.equal(sanitizePdfFilename('my report (2026).rtf'), 'my_report_2026_unicode_report.pdf');

  const generated = generateUnicodePdfReport(res, {
    title: 'Clinical Visit Recovery Report',
    paperSize: 'a4',
    includeProvenance: true,
    includeWarnings: true,
  });

  assert.ok(generated.pageCount >= 1);
  const pdfBuf = Buffer.from(generated.doc.output('arraybuffer'));
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBuf.length > 1200, 'Expected non-trivial jsPDF report payload');
});
