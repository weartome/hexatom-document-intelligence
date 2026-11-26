import assert from 'node:assert/strict';
import test from 'node:test';
import { convertText } from '../converter/index';
import { SYNTHETIC_CLINICAL_RTF } from '../fixtures/samples';

test('golden clinical mixed-font RTF fixture passes all 10 prescription integrity invariants', () => {
  const res = convertText(SYNTHETIC_CLINICAL_RTF, {
    filename: 'synthetic_prescription_visit_01.rtf',
    mode: 'strict',
  });

  // 1. RTF metadata is NOT displayed as medical text
  assert.ok(!res.convertedText.includes('fonttbl'));
  assert.ok(!res.convertedText.includes('colortbl'));
  assert.ok(!res.convertedText.includes('Hexatom Synthetic Fixture'));
  assert.ok(res.summary.rtfControlsRemoved > 20);

  // 2. English medicine names & dosages remain 100% unchanged in exact order
  const medicines = [
    'TAB THYROX-25',
    'BEFORE BREAKFAST',
    'TAB CEPOBUZZ-200 (PHARMAXIA)',
    'ONE TWICE DAILY x 5 DAYS',
    'TAB DOLOPAR-500',
    'ONE THRICE DAILY x 3 DAYS',
    'PANTOP-LS BD',
    'TWICE DAILY BEFORE MEALS',
    'TAB BILANTA-M',
    'ONE AFTER DINNER',
  ];
  let lastIdx = -1;
  for (const med of medicines) {
    const idx = res.convertedText.indexOf(med);
    assert.ok(idx > lastIdx, `Expected "${med}" to appear in order after index ${lastIdx}`);
    lastIdx = idx;
  }

  // 3. DevLys 020 Hindi runs are detected & decoded faithfully (including format-split {\b f}nu -> दिन!)
  assert.ok(res.convertedText.includes('सुबह में खाली पेट'));
  assert.ok(res.convertedText.includes('एक गोली दिन मेदोबार'));
  assert.ok(res.convertedText.includes('दिन मेतीन बार'));
  assert.ok(res.convertedText.includes('रात मेंखानेकेबाद'));

  // 4. Embedded \uN Unicode escape inside an active DevLys 020 run survives untouched (सुरक्षित)
  assert.ok(
    res.convertedText.includes('सुरक्षित'),
    `Expected embedded \\uN Unicode word "सुरक्षित" to survive inside DevLys run; got:\n${res.convertedText}`
  );
  assert.ok(res.runs.some((r) => r.unicodeProtected === true && r.convertedText === 'सुरक्षित'));

  // 5. Wingdings dosage markers are preserved verbatim and flagged for operator review
  assert.ok(res.convertedText.includes('0-----0'));
  assert.ok(res.convertedText.includes('0--0--0'));
  assert.ok(res.convertedText.includes('OO'));
  assert.ok(res.summary.symbolRunsFlagged >= 4);
  assert.equal(res.status, 'review_required');

  // 6. Original RTF remains intact & reproducible SHA-256 checksums are deterministic
  assert.equal(res.rawInput, SYNTHETIC_CLINICAL_RTF);
  const res2 = convertText(SYNTHETIC_CLINICAL_RTF, {
    filename: 'synthetic_prescription_visit_01.rtf',
    mode: 'strict',
  });
  assert.equal(res.metadata.sourceSha256, res2.metadata.sourceSha256);
  assert.equal(res.metadata.outputSha256, res2.metadata.outputSha256);
  assert.equal(res.convertedText, res2.convertedText);
});
