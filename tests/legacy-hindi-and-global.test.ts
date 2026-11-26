import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyMyanmarText,
  convertLegacyRun,
  convertText,
  convertZawgyiRun,
  reorderReph,
  reorderShortIMatra,
} from '../converter/index';
import { INTERNATIONAL_MYANMAR_SAMPLE, UNSUPPORTED_FONT_RTF } from '../fixtures/samples';

test('owner legacy DevLys 020 clinical fragments convert faithfully without fabricating missing spaces', () => {
  assert.equal(convertLegacyRun('lqcg esa', 'devlys-020').convertedText, 'सुबह में');
  assert.equal(convertLegacyRun('[kkyh isV', 'devlys-020').convertedText, 'खाली पेट');
  assert.equal(convertLegacyRun(',d xksyh fnu esnksckj', 'devlys-020').convertedText, 'एक गोली दिन मेदोबार');
  assert.equal(convertLegacyRun('fnu esrhu ckj', 'devlys-020').convertedText, 'दिन मेतीन बार');
  assert.equal(convertLegacyRun('jkr esa[kkusdsckn', 'devlys-020').convertedText, 'रात मेंखानेकेबाद');
});

test('short-i matra reorders across single consonants and conjunct clusters', () => {
  assert.equal(reorderShortIMatra('िदन'), 'दिन');
  assert.equal(reorderShortIMatra('िस्त'), 'स्ति');
  assert.equal(reorderShortIMatra('िक्ष'), 'क्षि');
  assert.equal(convertLegacyRun('fLFkfr', 'devlys-010').convertedText, 'स्थिति');
});

test('reph (Z) reorders accurately to syllable-initial र् and special ई vowel', () => {
  assert.equal(reorderReph('कम\uE001'), 'कर्म');
  assert.equal(reorderReph('वषा\uE001'), 'वर्षा');
  assert.equal(convertLegacyRun('deZ', 'kruti-dev-010').convertedText, 'कर्म');
  assert.equal(convertLegacyRun('bZ', 'kruti-dev-010').convertedText, 'ई');
  assert.equal(convertLegacyRun('o"kkZ', 'kruti-dev-010').convertedText, 'वर्षा');
});

test('Kruti Dev 010 vs DevLys 010 explicit glyph differences are preserved', () => {
  // Curly double quote maps to half-sha (ष्) in Kruti Dev 010, preserved in DevLys 010
  const kruti = convertLegacyRun('“k', 'kruti-dev-010');
  const devlys = convertLegacyRun('“k', 'devlys-010');
  assert.equal(kruti.convertedText, 'ष');
  assert.notEqual(kruti.convertedText, devlys.convertedText);
});

test('already-Unicode Devanagari is never double-converted or corrupted', () => {
  const input = 'सुबह में खाली पेट एक गोली दिन में दो बार';
  const res = convertLegacyRun(input, 'devlys-020');
  assert.equal(res.convertedText, input);
  assert.equal(res.mappingProfile, 'unicode-devanagari');
  assert.equal(res.status, 'preserved');
});

test('unknown characters are preserved verbatim and flagged in unresolvedSegments', () => {
  const res = convertLegacyRun('lqcg ☃ esa', 'devlys-010');
  assert.ok(res.convertedText.includes('☃'));
  assert.equal(res.status, 'partially_decoded');
  assert.equal(res.unresolvedSegments.length, 1);
  assert.equal(res.unresolvedSegments[0].codePoint, 'U+2603');
});

test('international case: Myanmar Zawgyi converts, standard Unicode preserves, ambiguous is flagged', () => {
  // Zawgyi visual pre-base U+1031 + asat U+1039
  const zawgyi = '\u1031\u1019\u101C\u1039';
  assert.equal(classifyMyanmarText(zawgyi).script, 'myanmar-zawgyi');
  const zRes = convertZawgyiRun(zawgyi);
  assert.equal(zRes.status, 'decoded');
  assert.equal(zRes.convertedText, '\u1019\u1031\u101C\u103A');

  // Standard Unicode Myanmar must be preserved untouched
  const uni = '\u1019\u103C\u1014\u103A\u1019\u102C\u1005\u102C';
  assert.equal(classifyMyanmarText(uni).script, 'unicode-myanmar');
  assert.equal(convertZawgyiRun(uni).convertedText, uni);

  // Ambiguous string (valid in both Zawgyi and Unicode) must be flagged Ambiguous and preserved
  const ambig = '\u1019\u1004\u101C\u102C';
  assert.equal(classifyMyanmarText(ambig).script, 'ambiguous-myanmar');
  const aRes = convertZawgyiRun(ambig);
  assert.equal(aRes.status, 'ambiguous');
  assert.equal(aRes.convertedText, ambig);

  // Full pipeline check on international sample
  const full = convertText(INTERNATIONAL_MYANMAR_SAMPLE, { filename: 'yangon_ledger_2012.txt' });
  assert.ok(full.convertedText.includes('\u1019\u103C\u1014\u103A\u1019\u102C\u1005\u102C'));
  assert.ok(full.summary.ambiguousRuns >= 1);
});

test('unsupported legacy fonts (Chanakya, Preeti) are identified honestly and never corrupted', () => {
  const res = convertText(UNSUPPORTED_FONT_RTF, { filename: 'chanakya_preeti_sample.rtf' });
  assert.equal(res.status, 'unsupported');
  assert.ok(res.convertedText.includes('çkFkZuk i='));
  assert.ok(res.convertedText.includes('g]kfnL n]v'));
  assert.ok(res.runs.some((r) => r.mappingProfile === 'chanakya-legacy' && r.status === 'unsupported'));
  assert.ok(res.runs.some((r) => r.mappingProfile === 'preeti-nepali' && r.status === 'unsupported'));
});
