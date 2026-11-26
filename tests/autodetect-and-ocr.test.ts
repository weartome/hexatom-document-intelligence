import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { after } from 'node:test';
import {
  autoDetectDocumentEncoding,
  convertText,
  detectTextMetadata,
  extractTextFromImageBuffer,
  terminateOcrWorkers,
  validateOcrImageBuffer,
} from '../converter/index';
import { createApp } from '../server';

after(async () => {
  await terminateOcrWorkers();
});

test('autoDetectDocumentEncoding distinguishes Kruti Dev 010 from DevLys 010 on plain text automatically', () => {
  // Kruti Dev 010 uses curly quotes “/‘ for ष्/श् and Alt-codes °±²³ for Devanagari numerals
  const krutiSample = '‘kCn “kV lqcg esa ±²³';
  const krutiReport = autoDetectDocumentEncoding(krutiSample);
  assert.equal(krutiReport.recommendedProfile, 'kruti-dev-010');
  assert.equal(krutiReport.ambiguous, false);
  assert.ok(krutiReport.confidence >= 82);
  assert.ok(krutiReport.distinguishingSignals.some((s) => s.profileId === 'kruti-dev-010'));
  assert.equal(krutiReport.candidates[0]?.profileId, 'kruti-dev-010');

  // Verify automatic conversion picks Kruti Dev 010 without manual profile selection
  const krutiConv = convertText(krutiSample, { legacyFont: 'auto' });
  assert.ok(krutiConv.convertedText.includes('शब्द'));
  assert.ok(krutiConv.convertedText.includes('१२३'));

  // DevLys 010 uses straight quotes 'k/"k for श/ष while preserving literal curly quotes
  const devlysSample = '\'kjhj Hkk"kk lqcg esa [kkyh isV';
  const devlysReport = autoDetectDocumentEncoding(devlysSample);
  assert.equal(devlysReport.recommendedProfile, 'devlys-010');
  assert.equal(devlysReport.ambiguous, false);
  assert.ok(devlysReport.confidence >= 82);
  assert.ok(devlysReport.distinguishingSignals.some((s) => s.profileId === 'devlys-010'));

  const devlysConv = convertText(devlysSample, { legacyFont: 'auto' });
  assert.ok(devlysConv.convertedText.includes('शरीर'));
  assert.ok(devlysConv.convertedText.includes('भाषा'));
  assert.ok(devlysConv.convertedText.includes('सुबह'));
});

test('autoDetectDocumentEncoding detects shared Remington equivalence, RTF font headers, Unicode, and Mojibake', () => {
  // Shared core Remington text (identical in Kruti Dev 010, DevLys 010, DevLys 020)
  const shared = autoDetectDocumentEncoding('lqcg esa [kkyh isV');
  assert.equal(shared.ambiguous, true);
  assert.equal(shared.sharedRemingtonEquivalent, true);
  assert.equal(shared.candidates.length, 3);
  assert.equal(shared.candidates[0]?.preview, 'सुबह में खाली पेट');

  // RTF font table declaring Kruti Dev 010
  const rtfKruti = '{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Kruti Dev 010;}}\\f0 lqcg esa [kkyh isV}';
  const rtfReport = autoDetectDocumentEncoding(rtfKruti);
  assert.equal(rtfReport.sourceType, 'rtf-font-table');
  assert.equal(rtfReport.recommendedProfile, 'kruti-dev-010');
  assert.equal(rtfReport.confidence, 99);

  // Already Unicode Devanagari
  const uni = autoDetectDocumentEncoding('सुबह में खाली पेट एक गोली लें');
  assert.equal(uni.recommendedProfile, 'unicode-devanagari');
  assert.equal(uni.ambiguous, false);

  // UTF-8 Mojibake
  const moji = autoDetectDocumentEncoding('à¤¸à¥ à¤¬à¤¹ Ã©');
  assert.equal(moji.recommendedProfile, 'preserve-raw');
  assert.equal(moji.sourceType, 'mojibake');

  // detectTextMetadata exposes autoDetect payload cleanly
  const meta = detectTextMetadata('‘kCn “kV ±²³');
  assert.equal(meta.autoDetect.recommendedProfile, 'kruti-dev-010');
});

test('validateOcrImageBuffer checks image magic bytes and extractTextFromImageBuffer runs local Tesseract OCR', async () => {
  assert.equal(validateOcrImageBuffer(Buffer.from('not an image file')).valid, false);
  assert.equal(validateOcrImageBuffer(Buffer.alloc(4)).valid, false);

  // Verify JPEG and WebP magic headers are accepted
  const fakeJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
  assert.equal(validateOcrImageBuffer(fakeJpeg).format, 'jpeg');

  const pngPath = path.resolve(process.cwd(), 'docs/screenshots/api-cli-view.png');
  const pngBuffer = fs.readFileSync(pngPath);
  const check = validateOcrImageBuffer(pngBuffer);
  assert.equal(check.valid, true);
  assert.equal(check.format, 'png');

  const ocr = await extractTextFromImageBuffer(pngBuffer, {
    language: 'eng',
    filename: 'api-cli-view.png',
  });
  assert.equal(ocr.imageFormat, 'png');
  assert.ok(ocr.extractedText.toLowerCase().includes('hexatom'));
  assert.ok(ocr.confidence > 40);
  assert.ok(ocr.wordCount >= 5);
  assert.equal(ocr.autoDetection.recommendedProfile, 'english-ascii');
});

test('Express REST API /api/detect and /api/ocr/image handle valid scans and reject spoofed uploads', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. POST /api/detect returns Kruti Dev auto-detection report
    const detRes = await fetch(`${baseUrl}/api/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: '‘kCn “kV ±²³' }),
    });
    assert.equal(detRes.status, 200);
    const detJson = await detRes.json();
    assert.equal(detJson.autoDetect.recommendedProfile, 'kruti-dev-010');

    // 2. POST /api/ocr/image rejects non-image file with 400 INVALID_IMAGE
    const badForm = new FormData();
    badForm.append('image', new Blob(['fake-binary-text'], { type: 'image/png' }), 'spoof.png');
    const badRes = await fetch(`${baseUrl}/api/ocr/image`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.equal(badJson.error.code, 'INVALID_IMAGE');

    // 3. POST /api/ocr/image extracts real PNG and runs conversion pipeline when autoConvert=true
    const pngPath = path.resolve(process.cwd(), 'docs/screenshots/api-cli-view.png');
    const pngBuffer = fs.readFileSync(pngPath);
    const okForm = new FormData();
    okForm.append('image', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), 'api-cli-view.png');
    okForm.append('language', 'eng');
    okForm.append('legacyFont', 'auto');
    okForm.append('autoConvert', 'true');

    const okRes = await fetch(`${baseUrl}/api/ocr/image`, { method: 'POST', body: okForm });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.ok(okJson.ocr.extractedText.toLowerCase().includes('hexatom'));
    assert.ok(okJson.conversion);
    assert.ok(okJson.conversion.convertedText.toLowerCase().includes('hexatom'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
