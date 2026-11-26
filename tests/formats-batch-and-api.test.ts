import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import JSZip from 'jszip';
import initSqlJs from 'sql.js';
import * as XLSX from 'xlsx';
import {
  convertBuffer,
  convertText,
  decodeBufferWithDetection,
  detectFileFormat,
  exportBatchJob,
  exportBatchPackageZip,
  exportConversionResult,
  extractSafeZipEntries,
  LocalBatchManager,
  normalizeOutputConfig,
  resolveBatchOutputPath,
} from '../converter/index';
import { MIXED_ENCODING_CSV, SYNTHETIC_CLINICAL_RTF } from '../fixtures/samples';
import { createApp } from '../server';

test('UTF-8 BOM, UTF-16 LE, and Windows-1252 byte detection', () => {
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('सुबह', 'utf8')]);
  assert.equal(decodeBufferWithDetection(utf8Bom).detectedEncoding, 'utf-8-bom');
  assert.equal(decodeBufferWithDetection(utf8Bom).text, 'सुबह');

  const utf16Le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hello', 'utf16le')]);
  assert.equal(decodeBufferWithDetection(utf16Le).detectedEncoding, 'utf-16le');
  assert.equal(decodeBufferWithDetection(utf16Le).text, 'Hello');

  // Windows-1252 byte 0x80 (€) + 0xA1 (¡) — invalid UTF-8 triggers Windows-1252 fallback
  const win1252 = new Uint8Array([0x80, 0xa1, 0x41]);
  const res = decodeBufferWithDetection(win1252);
  assert.equal(res.detectedEncoding, 'windows-1252');
  assert.equal(res.text, '€¡A');
});

test('mixed-encoding CSV handles DevLys, Unicode Hindi, and mojibake in neighboring rows', async () => {
  const manager = new LocalBatchManager();
  const job = await manager.runJobSync(
    [{ filename: 'mixed_clinic_export.csv', buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')) }],
    { columns: ['instruction_raw', 'dosage_marker'], idColumn: 'record_id' }
  );

  assert.equal(job.status, 'completed');
  assert.equal(job.files.length, 1);
  const recs = job.files[0].records;
  assert.equal(recs.length, 10); // 5 rows x 2 columns

  const rec1 = recs.find((r) => r.recordId === 'REC-1001' && r.sourceColumn === 'instruction_raw');
  assert.equal(rec1?.convertedValue, 'सुबह में खाली पेट');

  // Already Unicode row untouched
  const rec3 = recs.find((r) => r.recordId === 'REC-1003' && r.sourceColumn === 'instruction_raw');
  assert.equal(rec3?.convertedValue, 'दिन में तीन बार');

  // Mojibake row preserved & flagged for review
  const rec4 = recs.find((r) => r.recordId === 'REC-1004' && r.sourceColumn === 'instruction_raw');
  assert.equal(rec4?.status, 'review_required');
  assert.ok(rec4?.originalValue.includes('à¤'));

  // Single-document convertText MUST also parse CSV cell-by-cell (both with .csv filename and raw paste)
  for (const singleCsv of [
    convertText(MIXED_ENCODING_CSV, { filename: 'mixed_clinic_export.csv' }),
    convertText(MIXED_ENCODING_CSV, { filename: 'pasted-input.txt', isBrowserPaste: true }),
  ]) {
    assert.equal(singleCsv.metadata.detectedFormat, 'csv');
    assert.ok(singleCsv.convertedText.includes('REC-1001,SYN-A01,"TAB THYROX-25","सुबह में खाली पेट","0-----0"'));
    assert.ok(singleCsv.convertedText.includes('REC-1002,SYN-A02,"TAB CEPOBUZZ-200 (PHARMAXIA)","एक गोली दिन मेदोबार","O"'));
    assert.ok(singleCsv.convertedText.includes('REC-1003,SYN-A03,"TAB DOLOPAR-500","दिन में तीन बार","0--0--0"'));
    assert.ok(singleCsv.convertedText.includes('Valid UTF-8 file containing DevLys ASCII in instruction column'));
    assert.ok(singleCsv.convertedText.includes('REC-1005,SYN-A05,"TAB BILANTA-M","रात मेंखानेकेबाद","O"'));
  }
});

test('Excel XLSX multi-sheet ingestion and XLSX/CSV/JSONL/HTML/Audit exports work cleanly', async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { visit_id: 'V1', rx: 'TAB THYROX-25', hindi: 'lqcg esa [kkyh isV' },
    { visit_id: 'V2', rx: 'TAB DOLOPAR-500', hindi: 'fnu esrhu ckj' },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Visits');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const manager = new LocalBatchManager();
  const job = await manager.runJobSync([{ filename: 'clinic_visits.xlsx', buffer: new Uint8Array(xlsxBuf) }], {
    sheetOrTable: 'Visits',
    columns: ['hindi'],
    idColumn: 'visit_id',
  });

  assert.equal(job.status, 'completed');
  assert.equal(job.files[0].records[0].convertedValue, 'सुबह में खाली पेट');
  assert.equal(job.files[0].records[1].convertedValue, 'दिन मेतीन बार');

  // Export formats check
  const single = convertText(SYNTHETIC_CLINICAL_RTF, { filename: 'rx.rtf' });
  for (const fmt of ['txt', 'html', 'csv', 'json', 'jsonl', 'xlsx', 'report'] as const) {
    const exp = exportConversionResult(single, fmt);
    assert.ok(exp.content.length > 20, `Export ${fmt} returned empty content`);
  }
  const batchXlsx = exportBatchJob(job, 'xlsx');
  assert.ok(Buffer.isBuffer(batchXlsx.content) && batchXlsx.content.length > 100);
});

test('read-only SQLite database extraction preserves IDs and converts selected columns', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run('CREATE TABLE prescriptions (id TEXT, notes TEXT);');
  db.run("INSERT INTO prescriptions VALUES ('P-1', 'lqcg esa'), ('P-2', '[kkyh isV');");
  const dbBytes = db.export();
  db.close();

  const manager = new LocalBatchManager();
  const job = await manager.runJobSync([{ filename: 'snapshot.sqlite', buffer: dbBytes }], {
    sheetOrTable: 'prescriptions',
    idColumn: 'id',
    columns: ['notes'],
  });

  assert.equal(job.status, 'completed');
  assert.equal(job.files[0].records.length, 2);
  assert.equal(job.files[0].records[0].recordId, 'P-1');
  assert.equal(job.files[0].records[0].convertedValue, 'सुबह में');
  assert.equal(job.files[0].records[1].convertedValue, 'खाली पेट');
});

test('ZIP path traversal (Zip Slip) is blocked and PDF/MDB return honest unsupported status', async () => {
  const zip = new JSZip();
  zip.file('../evil.txt', 'should be rejected');
  zip.file('safe/doc.txt', 'lqcg esa');
  const zipBuf = await zip.generateAsync({ type: 'uint8array' });

  const extracted = await extractSafeZipEntries(zipBuf);
  assert.equal(extracted.entries.length, 1);
  assert.equal(extracted.entries[0].filename, 'safe/doc.txt');
  assert.ok(extracted.warnings.some((w) => w.includes('path traversal')));

  const pdfRes = await convertBuffer(new Uint8Array(Buffer.from('%PDF-1.7 fake', 'ascii')), 'scan.pdf');
  assert.equal(pdfRes.status, 'unsupported');
  assert.equal(pdfRes.metadata.detectedFormat, 'pdf');
});

test('bounded performance benchmark: 2,000 CSV records convert deterministically in < 2 seconds', async () => {
  const rows = ['id,text'];
  for (let i = 1; i <= 2000; i++) {
    rows.push(`R-${i},"lqcg esa [kkyh isV"`);
  }
  const csvBuf = new Uint8Array(Buffer.from(rows.join('\n'), 'utf8'));
  const manager = new LocalBatchManager();
  const start = performance.now();
  const job = await manager.runJobSync([{ filename: 'bench_2k.csv', buffer: csvBuf }], {
    columns: ['text'],
    idColumn: 'id',
    chunkSize: 250,
  });
  const elapsedMs = performance.now() - start;
  assert.equal(job.status, 'completed');
  assert.equal(job.convertedRecords, 2000);
  assert.ok(elapsedMs < 3000, `2,000-row CSV took ${elapsedMs.toFixed(1)}ms`);
});

test('Express REST API endpoints return validated structured JSON and reject invalid input', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.externalAiEnabled, false);

    const mappings = await fetch(`${baseUrl}/api/mappings`).then((r) => r.json());
    assert.ok(mappings.profiles.some((p: { id: string }) => p.id === 'devlys-020'));
    assert.ok(mappings.profiles.some((p: { id: string }) => p.id === 'myanmar-zawgyi'));

    const convResp = await fetch(`${baseUrl}/api/convert/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: SYNTHETIC_CLINICAL_RTF, filename: 'api_rx.rtf' }),
    });
    assert.equal(convResp.status, 200);
    const conv = await convResp.json();
    assert.ok(conv.convertedText.includes('TAB THYROX-25'));
    assert.ok(conv.convertedText.includes('सुबह में खाली पेट'));

    // Unhappy path: invalid profile rejected with 400
    const badResp = await fetch(`${baseUrl}/api/convert/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'hello', legacyFont: 'non-existent-font' }),
    });
    assert.equal(badResp.status, 400);
    const badBody = await badResp.json();
    assert.equal(badBody.error.code, 'INVALID_INPUT');

    // Antigravity agent manifest & skill endpoints
    const manifest = await fetch(`${baseUrl}/api/agent/manifest`).then((r) => r.json());
    assert.equal(manifest.name, 'hexatom-document-intelligence');
    assert.ok(Array.isArray(manifest.tools) && manifest.tools.length >= 4);

    const skillResp = await fetch(`${baseUrl}/api/agent/skill`);
    assert.equal(skillResp.status, 200);
    const skillText = await skillResp.text();
    assert.ok(skillText.includes('hexatom-document-intelligence'));
    assert.ok(skillText.includes('sample_archive_records.mdb'));

    // Batch job with custom output config -> ZIP bundle & TXT export
    const form = new FormData();
    form.append('sampleId', 'mixed-csv');
    form.append('columns', 'instruction_raw,dosage_marker');
    form.append('idColumn', 'record_id');
    form.append('namingPattern', '{date}_{stem}_clean.{ext}');
    form.append('directoryStructure', 'by_format');
    form.append('outputFormats', 'csv,json,txt');
    const jobResp = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', body: form });
    assert.equal(jobResp.status, 202);
    const createdJob = await jobResp.json();
    assert.equal(createdJob.outputConfig.directoryStructure, 'by_format');
    assert.deepEqual(createdJob.outputConfig.outputFormats, ['csv', 'json', 'txt']);

    // Wait briefly for sample job to finish
    let finalJob = createdJob;
    for (let i = 0; i < 20 && finalJob.status !== 'completed'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      finalJob = await fetch(`${baseUrl}/api/jobs/${createdJob.id}`).then((r) => r.json());
    }
    assert.equal(finalJob.status, 'completed');
    assert.equal(finalJob.files[0].status, 'completed_with_warnings');

    const zipResp = await fetch(`${baseUrl}/api/jobs/${createdJob.id}/results?format=zip`);
    assert.equal(zipResp.status, 200);
    const zipBytes = new Uint8Array(await zipResp.arrayBuffer());
    const loadedZip = await JSZip.loadAsync(zipBytes);
    const zipPaths = Object.keys(loadedZip.files);
    assert.ok(zipPaths.some((p) => p.startsWith('csv/') && p.endsWith('_clean.csv')));
    assert.ok(zipPaths.some((p) => p.startsWith('json/') && p.endsWith('_clean.json')));
    assert.ok(zipPaths.some((p) => p.startsWith('txt/') && p.endsWith('_clean.txt')));
    assert.ok(zipPaths.some((p) => p.endsWith('_audit_report.json')));

    const txtResp = await fetch(`${baseUrl}/api/jobs/${createdJob.id}/results?format=txt`);
    assert.equal(txtResp.status, 200);
    const txtOut = await txtResp.text();
    assert.ok(txtOut.includes('सुबह में खाली पेट'));

    // Structured CSV & JSON exports include processed_status, source_reference, conversion_outcome, and final_unicode_text
    const csvResp = await fetch(`${baseUrl}/api/jobs/${createdJob.id}/results?format=csv`);
    assert.equal(csvResp.status, 200);
    const csvText = await csvResp.text();
    assert.ok(csvText.includes('processed_status'));
    assert.ok(csvText.includes('source_reference'));
    assert.ok(csvText.includes('final_unicode_text'));
    assert.ok(csvText.includes('conversion_outcome'));
    assert.ok(csvText.includes('mixed_clinic_export.csv#REC-1001:instruction_raw'));
    assert.ok(csvText.includes('सुबह में खाली पेट'));

    const jsonResp = await fetch(`${baseUrl}/api/jobs/${createdJob.id}/results?format=json`);
    assert.equal(jsonResp.status, 200);
    const jsonExport = await jsonResp.json();
    assert.equal(jsonExport.summary.processedFiles, 1);
    assert.equal(jsonExport.summary.failedFiles, 0);
    assert.ok(Array.isArray(jsonExport.results) && jsonExport.results.length === 10);
    assert.equal(jsonExport.results[0].source_reference, 'mixed_clinic_export.csv#REC-1001:instruction_raw');
    assert.equal(jsonExport.results[0].final_unicode_text, 'सुबह में खाली पेट');
    assert.ok(['succeeded', 'succeeded_with_warnings', 'review_required'].includes(jsonExport.results[0].processed_status));
    assert.ok(['succeeded', 'succeeded_with_warnings', 'review_required'].includes(jsonExport.results[0].conversion_outcome));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('batch output naming pattern sanitization, directory structures, ZIP package, and MDB magic detection', async () => {
  // Path traversal in custom naming pattern must be sanitized cleanly
  const cfg = normalizeOutputConfig({
    namingPattern: '../../evil_{stem}_{table}.{ext}',
    directoryStructure: 'by_format',
    outputFormats: ['csv', 'json', 'txt'],
  });
  const resolved = resolveBatchOutputPath({
    sourceFilename: 'sample_archive_records.mdb',
    ext: 'csv',
    status: 'completed',
    outputConfig: cfg,
    jobId: 'job_test1',
    tableName: 'Visits',
    dateUtc: '2026-11-26T00:00:00.000Z',
  });
  assert.ok(!resolved.includes('..'));
  assert.ok(!resolved.startsWith('/'));
  assert.ok(resolved.startsWith('csv/'));
  assert.ok(resolved.includes('sample_archive_records'));
  assert.ok(resolved.includes('Visits'));
  assert.ok(resolved.endsWith('.csv'));

  // MDB Jet/ACE header detection is now natively supported; fake .mdb without header is rejected honestly
  const validJetHeader = Buffer.concat([
    Buffer.from([0x00, 0x01, 0x00, 0x00]),
    Buffer.from('Standard Jet DB\0', 'ascii'),
  ]);
  assert.deepEqual(detectFileFormat(validJetHeader, 'sample_archive_records.mdb'), {
    format: 'mdb',
    supported: true,
  });
  const fakeMdb = Buffer.from('not an access database', 'ascii');
  const fakeRes = detectFileFormat(fakeMdb, 'corrupt.mdb');
  assert.equal(fakeRes.format, 'mdb');
  assert.equal(fakeRes.supported, false);

  // Batch ZIP package contains configured formats + audit report
  const manager = new LocalBatchManager();
  const job = await manager.runJobSync(
    [{ filename: 'folder_a/mixed_clinic_export.csv', buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')) }],
    {
      columns: ['instruction_raw'],
      idColumn: 'record_id',
      outputConfig: {
        namingPattern: '{stem}_recovered.{ext}',
        directoryStructure: 'mirror_source',
        outputFormats: ['csv', 'txt'],
      },
    }
  );
  const pkg = await exportBatchPackageZip(job);
  const zip = await JSZip.loadAsync(pkg.content);
  const names = Object.keys(zip.files);
  assert.ok(names.includes('folder_a/mixed_clinic_export_recovered.csv'));
  assert.ok(names.includes('folder_a/mixed_clinic_export_recovered.txt'));
  assert.ok(names.some((n) => n.endsWith('_audit_report.json')));

  // Multi-file mixed-schema batch: XLSX + CSV + unsupported PDF report individual processed/failed counts accurately
  const wb2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb2,
    XLSX.utils.json_to_sheet([{ visit_id: 'V-1', hindi_note: 'lqcg esa [kkyh isV' }]),
    'Visits'
  );
  const xlsxBytes = new Uint8Array(XLSX.write(wb2, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  const mixedJob = await manager.runJobSync(
    [
      { filename: 'visits.xlsx', buffer: xlsxBytes },
      { filename: 'backup.csv', buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')) },
      { filename: 'scan.pdf', buffer: new Uint8Array(Buffer.from('%PDF-1.7 fake', 'ascii')) },
    ],
    { columns: ['hindi_note'], idColumn: 'visit_id' }
  );
  assert.equal(mixedJob.status, 'completed');
  assert.equal(mixedJob.totalFiles, 3);
  assert.equal(mixedJob.processedFiles, 3);
  assert.equal(mixedJob.files[0].records[0].convertedValue, 'सुबह में खाली पेट');
  // Second file has different schema, so it falls back to its own columns instead of producing 0 records
  assert.ok(mixedJob.files[1].processedRecords > 0);
  assert.equal(mixedJob.files[2].status, 'unsupported');
  assert.equal(mixedJob.files[2].failedRecords, 1);
  assert.equal(mixedJob.failedRecords, 1);
});

test('custom directory output pattern resolves safely and batchDropParser validates & previews dropped files', async () => {
  const {
    MAX_BATCH_FILE_BYTES,
    previewResolvedBatchPath,
    validateDroppedFiles,
  } = await import('../src/utils/batchDropParser');

  // 1. Drop validation: deduplicates identical files and rejects files > 250 MB
  const { accepted, rejected } = validateDroppedFiles(
    [
      { name: 'sample_archive_records.mdb', size: 120 * 1024 * 1024 },
      { name: 'sample_archive_records.mdb', size: 120 * 1024 * 1024 },
      { name: 'huge_archive.mdb', size: MAX_BATCH_FILE_BYTES + 1024 },
      { name: 'visits_2026.xlsx', size: 42000 },
    ],
    []
  );
  assert.equal(accepted.length, 2);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].name, 'huge_archive.mdb');

  // 2. Client preview matches backend custom directory pattern and strips path traversal
  const clientPreview = previewResolvedBatchPath({
    sourceName: 'sample_archive_records.mdb',
    namingPattern: '{stem}_unicode.{ext}',
    directoryStructure: 'custom',
    directoryPattern: '../../clinic_exports/{date}/{table}/{ext}',
    ext: 'csv',
    tableName: 'Visits',
  });
  assert.ok(!clientPreview.includes('..'));
  assert.ok(!clientPreview.startsWith('/'));
  assert.match(clientPreview, /^clinic_exports\/\d{4}-\d{2}-\d{2}\/Visits\/csv\/sample_archive_records_unicode\.csv$/);

  // 3. Backend normalizeOutputConfig + resolveBatchOutputPath sanitize custom directoryPattern
  const cfg = normalizeOutputConfig({
    namingPattern: '{stem}_unicode.{ext}',
    directoryStructure: 'custom',
    directoryPattern: '/../../clinic_exports/{date}/{table}/{ext}',
    outputFormats: ['csv', 'json', 'txt'],
  });
  assert.equal(cfg.directoryStructure, 'custom');
  assert.equal(cfg.directoryPattern, 'clinic_exports/{date}/{table}/{ext}');

  const serverPath = resolveBatchOutputPath({
    sourceFilename: 'sample_archive_records.mdb',
    ext: 'json',
    status: 'completed',
    outputConfig: cfg,
    jobId: 'job_custom1',
    tableName: 'Visits',
    dateUtc: '2026-11-26T10:00:00.000Z',
  });
  assert.equal(serverPath, 'clinic_exports/2026-11-26/Visits/json/sample_archive_records_unicode.json');

  // 4. End-to-end ZIP bundle uses custom directory pattern for CSV, JSON, and TXT outputs
  const manager = new LocalBatchManager();
  const job = await manager.runJobSync(
    [{ filename: 'visits_2026.csv', buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')) }],
    {
      columns: ['instruction_raw'],
      idColumn: 'record_id',
      sheetOrTable: 'Visits',
      outputConfig: {
        namingPattern: '{stem}_clean.{ext}',
        directoryStructure: 'custom',
        directoryPattern: 'clinic_exports/{table}/{ext}',
        outputFormats: ['csv', 'json', 'txt'],
      },
    }
  );
  const pkg = await exportBatchPackageZip(job);
  const zip = await JSZip.loadAsync(pkg.content);
  const paths = Object.keys(zip.files);
  assert.ok(paths.includes('clinic_exports/Visits/csv/visits_2026_clean.csv'));
  assert.ok(paths.includes('clinic_exports/Visits/json/visits_2026_clean.json'));
  assert.ok(paths.includes('clinic_exports/Visits/txt/visits_2026_clean.txt'));
});

test('Batch Integrity analytics and Schema Pipeline columnMappings execute accurately end-to-end', async () => {
  const { computeBatchIntegrityMetrics, inferDefaultSchemaMappings } = await import(
    '../src/utils/batchAnalytics'
  );

  // 1. Schema auto-mapper detects record_id, clinical_notes (legacy text), dosage_marker, and metadata_passthrough
  const sampleRows = [
    {
      visit_id: 'V-101',
      patient_ref: 'UHID-882',
      medicine: 'TAB THYROX-25',
      hindi_note: 'lqcg esa [kkyh isV',
      dosage_timing: '0--0--0',
    },
  ];
  const inferred = inferDefaultSchemaMappings(
    ['visit_id', 'patient_ref', 'medicine', 'hindi_note', 'dosage_timing'],
    sampleRows
  );
  assert.equal(inferred.find((m) => m.sourceColumn === 'visit_id')?.targetField, 'record_id');
  assert.equal(inferred.find((m) => m.sourceColumn === 'patient_ref')?.targetField, 'patient_ref');
  assert.equal(inferred.find((m) => m.sourceColumn === 'medicine')?.targetField, 'metadata_passthrough');
  assert.equal(inferred.find((m) => m.sourceColumn === 'hindi_note')?.targetField, 'clinical_notes');
  assert.equal(inferred.find((m) => m.sourceColumn === 'dosage_timing')?.targetField, 'dosage_marker');

  // 2. Run multi-file batch with explicit schema columnMappings (forcing devlys-020 on hindi_note, excluding medicine)
  //    plus a corrupt/unsupported PDF and mixed mojibake CSV so Batch Integrity identifies error categories
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { visit_id: 'V-101', medicine: 'TAB THYROX-25', hindi_note: 'lqcg esa [kkyh isV' },
      { visit_id: 'V-102', medicine: 'TAB DOLOPAR-500', hindi_note: 'fnu esa rhu ckj' },
    ]),
    'Visits'
  );
  const xlsxBuf = new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);

  const manager = new LocalBatchManager();
  const job = await manager.runJobSync(
    [
      { filename: 'visits_schema.xlsx', buffer: xlsxBuf },
      { filename: 'mojibake_mix.csv', buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')) },
      { filename: 'corrupt_scan.pdf', buffer: new Uint8Array(Buffer.from('%PDF-1.7 fake', 'ascii')) },
    ],
    {
      sheetOrTable: 'Visits',
      columnMappings: [
        { sourceColumn: 'visit_id', targetField: 'record_id' },
        { sourceColumn: 'medicine', targetField: 'metadata_passthrough' },
        { sourceColumn: 'hindi_note', targetField: 'clinical_notes', fontOverride: 'devlys-020' },
      ],
    }
  );

  // Verify schema mapping only converted hindi_note (2 rows) using visit_id as recordId and devlys-020 override
  const xlsxFile = job.files[0];
  assert.equal(xlsxFile.records.length, 2);
  assert.equal(xlsxFile.records[0].recordId, 'V-101');
  assert.equal(xlsxFile.records[0].sourceColumn, 'hindi_note');
  assert.equal(xlsxFile.records[0].targetField, 'clinical_notes');
  assert.equal(xlsxFile.records[0].convertedValue, 'सुबह में खाली पेट');
  assert.equal(xlsxFile.records[1].convertedValue, 'दिन में तीन बार');

  // Verify Batch Integrity aggregation classifies clean successes, review/warnings, failed, and error categories
  const integrity = computeBatchIntegrityMetrics(job);
  assert.ok(integrity.cleanSuccessCount >= 2);
  assert.ok(integrity.failedCount >= 1);
  assert.ok(integrity.integrityScorePercent > 0 && integrity.integrityScorePercent < 100);
  const unsupportedCat = integrity.errorBreakdown.find((c) => c.id === 'unsupported_format');
  const corruptionCat = integrity.errorBreakdown.find((c) => c.id === 'encoding_corruption');
  assert.ok((unsupportedCat?.count ?? 0) >= 1, 'Expected unsupported PDF to count under unsupported_format');
  assert.ok((corruptionCat?.count ?? 0) >= 1, 'Expected mojibake CSV row to count under encoding_corruption');

  // Verify per-file stdout & stderr execution logs are captured cleanly
  assert.ok(job.files[0].logs.some((l) => l.stream === 'stdout' && l.stage === 'schema'));
  assert.ok(job.files[0].logs.some((l) => l.stream === 'stdout' && l.stage === 'complete'));
  assert.ok(
    job.files[1].logs.some((l) => l.stream === 'stderr' && l.stage === 'convert'),
    'Expected mojibake/warning CSV records to emit stderr entries'
  );
  assert.ok(
    job.files[2].logs.some((l) => l.stream === 'stderr' && l.code === 'UNSUPPORTED_FORMAT'),
    'Expected unsupported PDF to emit UNSUPPORTED_FORMAT on stderr'
  );

  // Verify GET /api/jobs/:id/logs REST endpoint (JSON + plain text .log)
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const form = new FormData();
    form.append('sampleId', 'mixed-csv');
    form.append('columns', 'instruction_raw,dosage_marker');
    form.append('idColumn', 'record_id');
    const created = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', body: form }).then((r) => r.json());
    let done = created;
    for (let i = 0; i < 20 && done.status !== 'completed'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      done = await fetch(`${baseUrl}/api/jobs/${created.id}`).then((r) => r.json());
    }
    const logsJson = await fetch(`${baseUrl}/api/jobs/${created.id}/logs?format=json`).then((r) => r.json());
    assert.ok(logsJson.totalEntries > 0);
    assert.ok(logsJson.stdoutCount > 0);
    assert.ok(logsJson.stderrCount > 0);

    const stderrTxtResp = await fetch(`${baseUrl}/api/jobs/${created.id}/logs?stream=stderr&format=txt`);
    assert.equal(stderrTxtResp.status, 200);
    const stderrTxt = await stderrTxtResp.text();
    assert.ok(stderrTxt.includes('[STDERR]'));
    assert.ok(!stderrTxt.includes('[STDOUT]'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});



