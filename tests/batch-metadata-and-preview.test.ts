import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  LocalBatchManager,
  batchManager,
  buildBatchMetadataCsv,
  buildBatchPreprocessPreview,
} from '../converter/index';
import { createApp } from '../server';

describe('Batch Metadata CSV Export', () => {
  it('generates UTF-8 BOM CSV with original file name, detected encoding, and final conversion timestamp for all batch items', async () => {
    const manager = new LocalBatchManager();
    const job = await manager.runJobSync([
      {
        filename: 'clinic_notes_01.txt',
        buffer: new Uint8Array(Buffer.from('lqcg esa [kkyh isV\nfnu esa nks ckj', 'utf-8')),
      },
      {
        filename: '=formula_named,file.csv',
        buffer: new Uint8Array(Buffer.from('id,note\n1,lqcg esa [kkyh isV\n', 'utf-8')),
      },
    ]);

    const csv = buildBatchMetadataCsv(job);
    assert.ok(csv.filename.endsWith('.csv'));
    assert.equal(csv.rows.length, 2);
    assert.ok(csv.content.startsWith('\uFEFForiginal_file_name,detected_encoding,final_conversion_timestamp'));

    const lines = csv.content.replace(/^\uFEFF/, '').trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[1].startsWith('clinic_notes_01.txt,'));
    assert.ok(csv.rows[0].detectedEncoding.length > 0);
    assert.match(csv.rows[0].finalConversionTimestamp, /^\d{4}-\d{2}-\d{2}T/);

    // Formula-injection guard + RFC-4180 comma quoting on the second filename
    assert.ok(lines[2].startsWith('"\'=formula_named,file.csv",'));
  });
});

describe('Batch Pre-Processing 50-Line Side-by-Side Preview', () => {
  it('caps preview to the first 50 lines and converts legacy DevLys lines side-by-side', async () => {
    const rawLines = Array.from({ length: 75 }, (_, i) => `Line ${i + 1}: lqcg esa [kkyh isV`);
    const buf = new Uint8Array(Buffer.from(rawLines.join('\n'), 'utf-8'));

    const preview = await buildBatchPreprocessPreview(buf, 'long_legacy_doc.txt', {
      legacyFont: 'devlys-010',
      maxLines: 50,
    });

    assert.equal(preview.filename, 'long_legacy_doc.txt');
    assert.equal(preview.totalLinesInDocument, 75);
    assert.equal(preview.previewedLineCount, 50);
    assert.equal(preview.truncated, true);
    assert.equal(preview.lines.length, 50);
    assert.equal(preview.lines[0].lineNumber, 1);
    assert.equal(preview.lines[49].lineNumber, 50);
    assert.ok(preview.lines[0].rawLegacy.includes('lqcg esa [kkyh isV'));
    assert.ok(preview.lines[0].predictedUnicode.includes('सुबह'));
    assert.equal(preview.lines[0].changed, true);
    assert.equal(preview.changedLineCount, 50);
  });

  it('extracts font-tagged RTF runs and raw RTF lines side-by-side', async () => {
    const rtf =
      '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}{\\f1 DevLys 010;}}\\f1 lqcg esa [kkyh isV\\par fnu esa nks ckj}';
    const buf = new Uint8Array(Buffer.from(rtf, 'utf-8'));

    const preview = await buildBatchPreprocessPreview(buf, 'rx_sample.rtf', {
      legacyFont: 'auto',
      maxLines: 50,
    });

    assert.equal(preview.format, 'rtf');
    assert.ok(preview.detectedFontProfile.includes('DevLys'));
    assert.ok(preview.rawRtfLines && preview.rawRtfLines.length >= 1);
    assert.ok(preview.lines.some((l) => l.predictedUnicode.includes('सुबह')));
  });
});

describe('Express Integration: /api/jobs/:id/metadata-csv & /api/jobs/preview', () => {
  it('serves metadata CSV for an active batch job and 50-line pre-processing preview via REST API', async () => {
    const job = await batchManager.runJobSync([
      {
        filename: 'batch_item_alpha.txt',
        buffer: new Uint8Array(Buffer.from('lqcg esa [kkyh isV', 'utf-8')),
      },
    ]);

    const app = createApp();
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      // 1. GET /api/jobs/:id/metadata-csv
      const metaResp = await fetch(`http://127.0.0.1:${port}/api/jobs/${encodeURIComponent(job.id)}/metadata-csv`);
      assert.equal(metaResp.status, 200);
      assert.ok((metaResp.headers.get('content-type') || '').includes('text/csv'));
      assert.equal(metaResp.headers.get('x-hexatom-metadata-rows'), '1');
      const csvText = await metaResp.text();
      assert.ok(csvText.includes('original_file_name,detected_encoding,final_conversion_timestamp'));
      assert.ok(csvText.includes('batch_item_alpha.txt'));

      // 2. 404 on unknown job
      const missingResp = await fetch(`http://127.0.0.1:${port}/api/jobs/job_does_not_exist/metadata-csv`);
      assert.equal(missingResp.status, 404);

      // 3. POST /api/jobs/preview with sampleId=mixed-csv
      const form = new FormData();
      form.append('sampleId', 'mixed-csv');
      form.append('legacyFont', 'auto');
      form.append('sourceEncoding', 'auto');
      form.append('mode', 'strict');
      form.append('maxLines', '50');
      const prevResp = await fetch(`http://127.0.0.1:${port}/api/jobs/preview`, {
        method: 'POST',
        body: form,
      });
      assert.equal(prevResp.status, 200);
      const prevJson = (await prevResp.json()) as {
        filename: string;
        lines: Array<{ lineNumber: number; rawLegacy: string; predictedUnicode: string; changed: boolean }>;
        changedLineCount: number;
      };
      assert.equal(prevJson.filename, 'mixed_encoding_clinic_sample.csv');
      assert.ok(prevJson.lines.length >= 2);
      assert.ok(prevJson.changedLineCount >= 1);

      // 4. POST /api/jobs/preview with uploaded 65-line file (verifies 50-line cap)
      const bigForm = new FormData();
      const bigBody = Array.from({ length: 65 }, (_, i) => `R${i + 1}: lqcg esa [kkyh isV`).join('\n');
      bigForm.append('file', new Blob([bigBody], { type: 'text/plain' }), 'sixty_five_lines.txt');
      bigForm.append('legacyFont', 'devlys-010');
      const bigResp = await fetch(`http://127.0.0.1:${port}/api/jobs/preview`, {
        method: 'POST',
        body: bigForm,
      });
      assert.equal(bigResp.status, 200);
      const bigJson = (await bigResp.json()) as {
        totalLinesInDocument: number;
        previewedLineCount: number;
        truncated: boolean;
      };
      assert.equal(bigJson.totalLinesInDocument, 65);
      assert.equal(bigJson.previewedLineCount, 50);
      assert.equal(bigJson.truncated, true);

      // 5. POST /api/jobs/preview without file or sampleId -> 400
      const emptyForm = new FormData();
      const badResp = await fetch(`http://127.0.0.1:${port}/api/jobs/preview`, {
        method: 'POST',
        body: emptyForm,
      });
      assert.equal(badResp.status, 400);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
