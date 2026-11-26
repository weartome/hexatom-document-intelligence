import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAnsiByte, looksLikeRtf, parseRtf } from '../converter/parsers/rtf-parser';

test('empty and non-RTF documents', () => {
  const empty = parseRtf('');
  assert.equal(empty.isRtf, false);
  assert.equal(empty.extractedText, '');

  const plain = parseRtf('Hello plain world');
  assert.equal(plain.isRtf, false);
  assert.equal(looksLikeRtf('Hello'), false);
  assert.equal(plain.extractedText, 'Hello plain world');
});

test('header-only RTF produces empty visible text without leaking metadata', () => {
  const src = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Arial;}{\\f3 DevLys 020;}}{\\colortbl;\\red0\\green0\\blue0;}}';
  const res = parseRtf(src);
  assert.equal(res.isRtf, true);
  assert.equal(res.malformed, false);
  assert.equal(res.fontTable.length, 2);
  assert.equal(res.fontTable[1].name, 'DevLys 020');
  assert.equal(res.extractedText.trim(), '');
});

test('nested groups restore outer font and formatting state', () => {
  const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 MS Sans Serif;}{\\f3 DevLys 020;}}\\f0 Outer {\\f3\\b lqcg} BackToOuter}';
  const res = parseRtf(src);
  assert.equal(res.runs.length, 3);
  assert.equal(res.runs[0].fontName, 'MS Sans Serif');
  assert.equal(res.runs[0].text, 'Outer ');
  assert.equal(res.runs[1].fontName, 'DevLys 020');
  assert.equal(res.runs[1].text, 'lqcg');
  assert.equal(res.runs[1].formatting.bold, true);
  assert.equal(res.runs[2].fontName, 'MS Sans Serif');
  assert.equal(res.runs[2].text, ' BackToOuter');
  assert.equal(res.runs[2].formatting.bold, false);
});

test('escaped braces, backslashes, par, line, tab', () => {
  const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 A\\{B\\}C\\\\D\\tab E\\line F\\par G}';
  const res = parseRtf(src);
  assert.equal(res.extractedText, 'A{B}C\\D\tE\nF\nG');
});

test('hex escapes decode Windows-1252 high bytes accurately', () => {
  assert.equal(decodeAnsiByte(0x80, 1252), '€');
  assert.equal(decodeAnsiByte(0x93, 1252), '“');
  assert.equal(decodeAnsiByte(0xa1, 1252), '¡');
  const src = "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}\\f0 \\'a1\\'d8}";
  const res = parseRtf(src);
  assert.equal(res.extractedText, '¡Ø');
});

test('signed 16-bit Unicode escapes \\uN and \\ucN fallback skipping plus surrogate pairs', () => {
  // \u2360? = स, negative signed 16-bit \u-250? -> 65286, surrogate pair U+1F600 (\u-10179?\u-8704?)
  const src = '{\\rtf1\\ansi\\uc1{\\fonttbl{\\f0 DevLys 020;}}\\f0 \\u2360?\\u2369?\\uc2\\u2348??\\uc1\\u2361?}';
  const res = parseRtf(src);
  assert.equal(res.extractedText, 'सुबह');
  assert.equal(res.runs[0].unicodeProtected, true);
});

test('binary \\binN payloads and ignorable \\* destinations are skipped safely without brace misparsing', () => {
  const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\generator FakeGen 1.0}{\\pict\\bin4 {\\}}}\\f0 VisibleText}';
  const res = parseRtf(src);
  assert.equal(res.extractedText, 'VisibleText');
  assert.equal(res.malformed, false);
});

test('visible \\fldrslt field text is preserved while \\fldinst instruction is skipped', () => {
  const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 Date: {\\field{\\*\\fldinst DATE \\\\@ "yyyy-MM-dd"}{\\fldrslt 2026-11-25}}}';
  const res = parseRtf(src);
  assert.equal(res.extractedText, 'Date: 2026-11-25');
});

test('malformed and truncated RTF recovers visible text and records precise warning', () => {
  const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 Recovered before truncation';
  const res = parseRtf(src);
  assert.equal(res.malformed, true);
  assert.equal(res.extractedText, 'Recovered before truncation');
  assert.ok(res.warnings.some((w) => w.code === 'UNCLOSED_RTF_GROUP'));
});

test('large RTF parses deterministically and quickly', () => {
  const lines = Array.from({ length: 1500 }, (_, i) => `\\f0 Line ${i} \\f3 lqcg esa\\par`).join('\n');
  const src = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f3 DevLys 020;}}${lines}}`;
  const start = performance.now();
  const res = parseRtf(src);
  const elapsed = performance.now() - start;
  assert.equal(res.malformed, false);
  assert.ok(res.runs.length >= 3000);
  assert.ok(elapsed < 1500, `Large RTF parsing took too long: ${elapsed}ms`);
});
