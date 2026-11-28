import assert from 'node:assert/strict';
import test from 'node:test';
import { convertText } from '../converter/index';
import {
  buildDataInspectorPayload,
  buildRtfSnapshotStats,
  computeRtfBraceDelta,
  selectInspectorSection,
} from '../src/utils/dataInspectorState';

const DEFAULT_SETTINGS = {
  sourceEncoding: 'auto' as const,
  legacyFont: 'auto' as const,
  mode: 'strict' as const,
  normalizeUnicode: true,
  preserveLineBreaks: true,
  preserveSymbolRuns: true,
};

test('computeRtfBraceDelta detects balanced, unclosed, and escaped RTF braces accurately', () => {
  assert.equal(computeRtfBraceDelta('{\\rtf1\\ansi Hello}'), 0);
  assert.equal(computeRtfBraceDelta('{\\rtf1\\ansi {\\f3 lqcg esa'), 2);
  assert.equal(computeRtfBraceDelta('\\par }\\par }'), -2);
  // Escaped braces \{ and \} must not affect structural balance
  assert.equal(computeRtfBraceDelta('{\\rtf1\\ansi \\{literal\\}}'), 0);
});

test('buildDataInspectorPayload works pre-conversion on malformed RTF and post-conversion with full intermediate runs', () => {
  const malformedRtf =
    '{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 MS Sans Serif;}{\\f3 DevLys 020;}}\\pard\\f0 TAB THYROX-75 \\f3 lqcg esa [kkyh isV';

  // 1. Pre-conversion live preview (result = null)
  const prePayload = buildDataInspectorPayload({
    sourceText: malformedRtf,
    filename: 'broken_rx.rtf',
    settings: DEFAULT_SETTINGS,
    result: null,
  });

  assert.equal(prePayload.inspectorMeta.temporaryDiagnostic, true);
  assert.equal(prePayload.inspectorMeta.sourceState, 'pre-conversion-live-preview');
  assert.equal(prePayload.rawInput.unbalancedBraceDelta, 1);
  assert.equal(prePayload.rawInput.hasRtfSignature, true);
  assert.ok(prePayload.intermediateState.fontTable.some((f) => f.name === 'DevLys 020'));
  assert.ok(prePayload.intermediateState.warnings.some((w) => w.code === 'UNCLOSED_RTF_GROUP'));
  assert.ok(prePayload.intermediateState.intermediateRuns.length >= 2);

  // 2. Post-conversion full state
  const conversionResult = convertText(malformedRtf, { filename: 'broken_rx.rtf' });
  const postPayload = buildDataInspectorPayload({
    sourceText: malformedRtf,
    filename: 'broken_rx.rtf',
    settings: DEFAULT_SETTINGS,
    result: conversionResult,
  });

  assert.equal(postPayload.inspectorMeta.sourceState, 'post-conversion');
  assert.equal(postPayload.intermediateState.detectedFormat, 'rtf');
  assert.equal(postPayload.intermediateState.pipelineStages.length, 7);
  assert.ok(
    postPayload.intermediateState.intermediateRuns.some((r) =>
      r.convertedText.includes('सुबह में खाली पेट')
    )
  );
  assert.ok(postPayload.intermediateState.metadata?.sourceSha256);

  // Section slicing produces valid JSON slices
  for (const section of ['all', 'raw', 'runs', 'stages', 'warnings'] as const) {
    const sliced = selectInspectorSection(postPayload, section);
    const serialized = JSON.stringify(sliced, null, 2);
    assert.ok(serialized.length > 20);
    assert.doesNotThrow(() => JSON.parse(serialized));
  }
});

test('buildRtfSnapshotStats computes raw RTF metrics and parsed Devanagari character counts', () => {
  const raw =
    '{\\rtf1\\ansi{\\fonttbl{\\f3 DevLys 020;}}\\pard\\f3 lqcg esa [kkyh isV\\par}';
  const res = convertText(raw, { filename: 'snap.rtf' });
  const stats = buildRtfSnapshotStats(res.rawInput, res.convertedText);

  assert.equal(stats.hasRtfHeader, true);
  assert.equal(stats.braceDelta, 0);
  assert.ok(stats.rtfControlWordCount >= 5);
  assert.ok(stats.devanagariCharCount >= 10);
  assert.equal(stats.rawChars, raw.length);
  assert.equal(stats.convertedChars, res.convertedText.length);
});
