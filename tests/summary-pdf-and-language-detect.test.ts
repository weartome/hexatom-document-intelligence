import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import {
  buildBatchSummaryReportData,
  detectLanguageAndEncodingHeuristics,
  extractPdfToMarkdown,
  generateBatchSummaryPdfBuffer,
} from '../converter/index';
import type { BatchJob } from '../converter/types';
import { createApp } from '../server';

function makeSyntheticBatchJob(): BatchJob {
  return {
    id: 'job_test_summary_01',
    status: 'completed',
    createdAtUtc: '2026-11-26T10:00:00.000Z',
    updatedAtUtc: '2026-11-26T10:00:01.250Z',
    completedAtUtc: '2026-11-26T10:00:01.250Z',
    totalFiles: 3,
    processedFiles: 3,
    totalRecords: 4,
    processedRecords: 4,
    convertedRecords: 2,
    warningRecords: 1,
    failedRecords: 1,
    progressPercent: 100,
    rowsPerSecond: 320,
    outputConfig: {
      namingPattern: '{stem}_unicode.{ext}',
      directoryStructure: 'by_format',
      outputFormats: ['csv', 'json'],
    },
    options: {
      legacyFont: 'auto',
      sourceEncoding: 'auto',
      mode: 'strict',
    },
    files: [
      {
        filename: 'synthetic_archive_visits.csv',
        format: 'csv',
        status: 'completed_with_warnings',
        detectedFont: 'devlys-010',
        totalRecords: 3,
        processedRecords: 3,
        convertedRecords: 2,
        warningRecords: 1,
        reviewRequiredRecords: 1,
        failedRecords: 0,
        durationMs: 42,
        records: [
          {
            recordIndex: 0,
            recordId: 'REC-101',
            sourceColumn: 'notes_legacy',
            originalValue: 'lqcg esa [kkyh isV',
            convertedValue: 'सुबह में खाली पेट',
            detectedFont: 'devlys-010',
            status: 'decoded',
            warningsCount: 0,
            warningCodes: [],
            sourceSha256: 'aaa111',
          },
          {
            recordIndex: 1,
            recordId: 'REC-102',
            sourceColumn: 'notes_legacy',
            originalValue: '“kCn ±²³',
            convertedValue: 'शब्द १२३',
            detectedFont: 'kruti-dev-010',
            status: 'decoded',
            warningsCount: 0,
            warningCodes: [],
            sourceSha256: 'bbb222',
          },
          {
            recordIndex: 2,
            recordId: 'REC-103',
            sourceColumn: 'dosage_marker',
            originalValue: '0-----0',
            convertedValue: '0-----0',
            detectedFont: 'wingdings-symbol',
            status: 'review_required',
            warningsCount: 1,
            warningCodes: ['DOSAGE_SYMBOL_PRESERVED'],
            sourceSha256: 'ccc333',
          },
        ],
        logs: [
          {
            timestampUtc: '2026-11-26T10:00:00.100Z',
            stream: 'stdout',
            level: 'info',
            stage: 'convert',
            filename: 'synthetic_archive_visits.csv',
            message: 'Parsed 3 records successfully.',
          },
          {
            timestampUtc: '2026-11-26T10:00:00.250Z',
            stream: 'stderr',
            level: 'warn',
            stage: 'convert',
            filename: 'synthetic_archive_visits.csv',
            recordId: 'REC-103',
            code: 'DOSAGE_SYMBOL_PRESERVED',
            message: 'Dosage symbol marker preserved untouched for human review.',
          },
        ],
      },
      {
        filename: 'burmese_intake.txt',
        format: 'txt',
        status: 'completed',
        detectedFont: 'myanmar-zawgyi',
        totalRecords: 1,
        processedRecords: 1,
        convertedRecords: 1,
        warningRecords: 0,
        reviewRequiredRecords: 0,
        failedRecords: 0,
        durationMs: 12,
        records: [
          {
            recordIndex: 0,
            recordId: 'LINE-1',
            sourceColumn: 'text',
            originalValue: 'မဂၤလာပါ',
            convertedValue: 'မင်္ဂလာပါ',
            detectedFont: 'myanmar-zawgyi',
            status: 'decoded',
            warningsCount: 0,
            warningCodes: [],
            sourceSha256: 'ddd444',
          },
        ],
        logs: [],
      },
      {
        filename: 'corrupt_legacy.doc',
        format: 'doc',
        status: 'unsupported',
        detectedFont: 'unknown',
        totalRecords: 0,
        processedRecords: 0,
        convertedRecords: 0,
        warningRecords: 0,
        reviewRequiredRecords: 0,
        failedRecords: 1,
        durationMs: 5,
        error: 'Legacy OLE2 binary .doc requires external converter.',
        records: [],
        logs: [
          {
            timestampUtc: '2026-11-26T10:00:00.800Z',
            stream: 'stderr',
            level: 'error',
            stage: 'ingest',
            filename: 'corrupt_legacy.doc',
            code: 'UNSUPPORTED_FORMAT',
            message: 'Legacy OLE2 binary .doc cannot be parsed directly.',
          },
        ],
      },
    ],
  };
}

describe('Batch Conversion Summary Report PDF Engine', () => {
  it('aggregates files, detected encodings, anomalies, and stderr error logs accurately', () => {
    const job = makeSyntheticBatchJob();
    const summary = buildBatchSummaryReportData(job);

    assert.equal(summary.totalFiles, 3);
    assert.equal(summary.succeededFiles, 2);
    assert.equal(summary.failedFiles, 1);
    assert.ok(summary.detectedEncodings.length >= 4);
    assert.ok(summary.detectedEncodings.some((e) => e.encoding === 'devlys-010'));
    assert.ok(summary.detectedEncodings.some((e) => e.encoding === 'kruti-dev-010'));
    assert.ok(summary.detectedEncodings.some((e) => e.encoding === 'myanmar-zawgyi'));
    assert.equal(summary.anomalies.length, 2);
    assert.ok(summary.anomalies.some((a) => a.filename === 'corrupt_legacy.doc'));
    assert.ok(summary.anomalies.some((a) => a.recordId === 'REC-103'));
    assert.equal(summary.errorLogs.length, 2);
    assert.equal(summary.stderrCount, 2);
  });

  it('generates a valid PDF containing files, detected encodings, anomalies, and error logs', async () => {
    const job = makeSyntheticBatchJob();
    const pdf = await generateBatchSummaryPdfBuffer(job, {
      title: 'Archive Migration Audit Summary',
      paperSize: 'a4',
      includeAnomalyRecords: true,
      includeErrorLogs: true,
    });

    assert.equal(pdf.mimeType, 'application/pdf');
    assert.equal(pdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdf.filesSummarized, 3);
    assert.equal(pdf.anomaliesCount, 2);
    assert.equal(pdf.errorLogsCount, 2);
    assert.ok(pdf.pageCount >= 1);

    const parsed = await extractPdfToMarkdown(new Uint8Array(pdf.buffer), pdf.filename);
    assert.ok(parsed.markdown.includes('Archive Migration Audit Summary'));
    assert.ok(parsed.markdown.includes('synthetic_archive_visits.csv'));
    assert.ok(parsed.markdown.includes('devlys-010'));
    assert.ok(parsed.markdown.includes('kruti-dev-010'));
    assert.ok(parsed.markdown.includes('DOSAGE_SYMBOL_PRESERVED'));
    assert.ok(parsed.markdown.includes('UNSUPPORTED_FORMAT'));
  });

  it('supports US Letter paper size and omitting anomalies/logs sections', async () => {
    const job = makeSyntheticBatchJob();
    const pdf = await generateBatchSummaryPdfBuffer(job, {
      paperSize: 'letter',
      includeAnomalyRecords: false,
      includeErrorLogs: false,
    });
    assert.equal(pdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    const parsed = await extractPdfToMarkdown(new Uint8Array(pdf.buffer), pdf.filename);
    assert.ok(!parsed.markdown.includes('UNSUPPORTED_FORMAT'));
  });
});

describe('Detect Language & Legacy Encoding Heuristics', () => {
  it('identifies Kruti Dev 010 via curly-quote sibilants and Alt-code numerals', () => {
    const res = detectLanguageAndEncodingHeuristics('“kCn ±²³ f“k{kk lqcg esa [kkyh isV');
    assert.equal(res.recommendedProfile, 'kruti-dev-010');
    assert.ok(res.detectedLanguage.includes('Hindi'));
    assert.ok(res.confidence >= 60);
    assert.ok(res.matchedPatterns.some((p) => p.id === 'kruti_curly_sibilant'));
    assert.ok(res.matchedPatterns.some((p) => p.id === 'kruti_alt_numerals'));
  });

  it('identifies DevLys 010 via straight-quote sibilants and Remington clusters', () => {
    const res = detectLanguageAndEncodingHeuristics("'kCn f'k{kk lqcg esa [kkyh isV xksyh fnu esa nks ckj");
    assert.equal(res.recommendedProfile, 'devlys-010');
    assert.ok(res.detectedLanguage.includes('Hindi'));
    assert.ok(res.matchedPatterns.some((p) => p.id === 'devlys_straight_sibilant'));
  });

  it('identifies standard Unicode Devanagari with high Devanagari character percentage', () => {
    const res = detectLanguageAndEncodingHeuristics('सुबह में खाली पेट एक गोली रोज़ाना लें।');
    assert.equal(res.recommendedProfile, 'unicode-devanagari');
    assert.ok(res.detectedLanguage.includes('Devanagari'));
    assert.ok(res.characterStats.devanagariPercent >= 80);
  });

  it('identifies Myanmar Zawgyi script and recommends myanmar-zawgyi profile', () => {
    const res = detectLanguageAndEncodingHeuristics('မဂၤလာပါ ေဆး႐ုံ မွတ္တမ္း');
    assert.equal(res.recommendedProfile, 'myanmar-zawgyi');
    assert.ok(res.detectedLanguage.includes('Burmese'));
    assert.ok(res.characterStats.myanmarPercent >= 70);
  });

  it('flags UTF-8 Mojibake corruption and recommends preserve-raw', () => {
    const res = detectLanguageAndEncodingHeuristics('CafÃ© rÃ©sumÃ© à¤¸à¥à¤¬à¤¹');
    assert.equal(res.recommendedProfile, 'preserve-raw');
    assert.ok(res.matchedPatterns.some((p) => p.id === 'utf8_mojibake'));
  });

  it('handles empty text gracefully without throwing', () => {
    const res = detectLanguageAndEncodingHeuristics('   ');
    assert.equal(res.recommendedProfile, 'auto');
    assert.equal(res.confidence, 0);
    assert.equal(res.matchedPatterns.length, 0);
  });
});

describe('Express Integration: /api/jobs/:id/summary-pdf', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = createApp();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (typeof addr === 'object' && addr) {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('generates and streams a real Conversion Summary Report PDF for a completed batch job', async () => {
    const form = new FormData();
    form.append('sampleId', 'mixed-csv');
    form.append('legacyFont', 'auto');
    form.append('sourceEncoding', 'auto');
    form.append('mode', 'strict');

    const createRes = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', body: form });
    assert.equal(createRes.status, 202);
    const job = (await createRes.json()) as BatchJob;

    // Poll until completed
    let latest = job;
    for (let i = 0; i < 40; i++) {
      const poll = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.id)}`);
      latest = (await poll.json()) as BatchJob;
      if (latest.status !== 'queued' && latest.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(latest.processedFiles >= 1);

    // POST /api/jobs/:id/summary-pdf
    const pdfRes = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.id)}/summary-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Integration Audit Summary',
        paperSize: 'a4',
        includeAnomalyRecords: true,
        includeErrorLogs: true,
      }),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.ok((pdfRes.headers.get('content-disposition') || '').includes('.pdf'));
    assert.ok(Number(pdfRes.headers.get('x-hexatom-files-count')) >= 1);
    const bytes = new Uint8Array(await pdfRes.arrayBuffer());
    assert.equal(Buffer.from(bytes.subarray(0, 5)).toString('ascii'), '%PDF-');

    const parsed = await extractPdfToMarkdown(bytes, 'summary.pdf');
    assert.ok(parsed.markdown.includes('Integration Audit Summary'));
    assert.ok(parsed.markdown.includes('mixed_clinic_export.csv'));

    // GET /api/jobs/:id/summary-pdf
    const getRes = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.id)}/summary-pdf?paperSize=letter`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('content-type'), 'application/pdf');
  });

  it('returns 404 for unknown batch job and 400 for invalid options', async () => {
    const notFound = await fetch(`${baseUrl}/api/jobs/nonexistent_job_999/summary-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(notFound.status, 404);

    const form = new FormData();
    form.append('sampleId', 'mixed-csv');
    const createRes = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', body: form });
    const job = (await createRes.json()) as BatchJob;

    const badReq = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(job.id)}/summary-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paperSize: 'tabloid' }),
    });
    assert.equal(badReq.status, 400);
  });
});
