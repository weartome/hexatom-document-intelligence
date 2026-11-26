import test from 'node:test';
import assert from 'node:assert/strict';
import type { BatchJob } from '../converter/types';
import {
  buildBatchStatusTelemetry,
  processDroppedBatchContainer,
  type BatchPipelineTriggerParams,
  type ThroughputSamplePoint,
} from '../src/utils/batchContainerProcessor';
import {
  estimateLargeBatchChunkPlan,
  type FileInspectionSummary,
} from '../src/utils/batchDropParser';

function makeFile(name: string, bytes: number[], type = 'application/octet-stream'): File {
  const buf = new ArrayBuffer(bytes.length);
  new Uint8Array(buf).set(bytes);
  return new File([buf], name, { type });
}

function makeMockJob(overrides: Partial<BatchJob> = {}): BatchJob {
  return {
    id: 'job_test_001',
    status: 'completed',
    createdAtUtc: '2026-11-26T00:00:00.000Z',
    updatedAtUtc: '2026-11-26T00:00:01.000Z',
    totalFiles: 2,
    processedFiles: 2,
    totalRecords: 120,
    processedRecords: 120,
    convertedRecords: 112,
    warningRecords: 12,
    failedRecords: 8,
    progressPercent: 100,
    rowsPerSecond: 1450,
    currentFilename: 'clinic_visits.xlsx',
    options: {
      legacyFont: 'auto',
      sourceEncoding: 'auto',
      mode: 'strict',
    },
    outputConfig: {
      namingPattern: '{stem}_unicode.{ext}',
      directoryStructure: 'by_format',
      outputFormats: ['csv', 'json'],
    },
    files: [
      {
        filename: 'clinic_visits.xlsx',
        format: 'xlsx',
        status: 'completed_with_warnings',
        detectedFont: 'DevLys 010',
        totalRecords: 112,
        processedRecords: 112,
        convertedRecords: 112,
        reviewRequiredRecords: 12,
        warningRecords: 12,
        failedRecords: 0,
        durationMs: 75,
        records: [],
        logs: [],
      },
      {
        filename: 'corrupt_scan.pdf',
        format: 'pdf',
        status: 'unsupported',
        detectedFont: 'none',
        totalRecords: 0,
        processedRecords: 0,
        convertedRecords: 0,
        reviewRequiredRecords: 0,
        warningRecords: 0,
        failedRecords: 8,
        durationMs: 12,
        error: 'Unsupported scanned PDF without embedded text.',
        records: [],
        logs: [],
      },
    ],
    ...overrides,
  };
}

test('processDroppedBatchContainer scans .xlsx and .mdb containers and auto-triggers Hexatom pipeline', async () => {
  // PK\x03\x04 ZIP/XLSX signature and Jet DB header for .mdb
  const xlsxBytes = [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00];
  const mdbBytes = [
    0x00, 0x01, 0x00, 0x00,
    ...Array.from('Standard Jet DB').map((c) => c.charCodeAt(0)),
  ];

  const xlsxFile = makeFile(
    'clinic_register.xlsx',
    xlsxBytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  const mdbFile = makeFile('legacy_patients.mdb', mdbBytes, 'application/x-msaccess');

  let capturedTriggerParams: BatchPipelineTriggerParams | null = null;
  const startedJobs: BatchJob[] = [];

  const inspectFn = async (file: File): Promise<FileInspectionSummary> => ({
    format: file.name.endsWith('.mdb') ? 'mdb' : 'xlsx',
    supported: true,
    tabular: {
      format: file.name.endsWith('.mdb') ? 'mdb' : 'xlsx',
      warnings: [],
      sheetsOrTables: [
        {
          name: file.name.endsWith('.mdb') ? 'PatientVisits' : 'Visits',
          rowCount: file.name.endsWith('.mdb') ? 2400 : 120,
          columns: ['visit_id', 'patient_ref', 'hindi_note', 'dosage_timing'],
          sampleRows: [
            {
              visit_id: 'V-1',
              patient_ref: 'UHID-100',
              hindi_note: 'lqcg esa [kkyh isV',
              dosage_timing: '0-----0',
            },
          ],
        },
      ],
    },
  });

  const startJobFn = async (params: BatchPipelineTriggerParams): Promise<BatchJob> => {
    capturedTriggerParams = params;
    return makeMockJob({
      id: 'job_auto_01',
      status: 'running',
      progressPercent: 50,
      processedFiles: 1,
      totalFiles: params.files.length,
    });
  };

  const pollJobFn = async (jobId: string): Promise<BatchJob> =>
    makeMockJob({
      id: jobId,
      status: 'completed',
      progressPercent: 100,
      processedFiles: 2,
      totalFiles: 2,
    });

  const result = await processDroppedBatchContainer({
    incomingFiles: [xlsxFile, mdbFile],
    existingFiles: [],
    inspectFn,
    startJobFn,
    pollJobFn,
    autoTriggerPipeline: true,
    pipelineDefaults: {
      legacyFont: 'auto',
      sourceEncoding: 'auto',
      mode: 'strict',
      namingPattern: '{stem}_unicode.{ext}',
      directoryStructure: 'by_format',
      outputFormats: ['csv', 'json'],
    },
    onJobStarted: (job) => startedJobs.push(job),
  });

  assert.equal(result.queuedEntries.length, 2);
  assert.equal(result.rejected.length, 0);
  assert.equal(result.recommendedSheet, 'Visits');
  assert.ok(result.recommendedMappings && result.recommendedMappings.length === 4);
  assert.ok(capturedTriggerParams, 'Expected Hexatom pipeline to be triggered');
  assert.equal((capturedTriggerParams as BatchPipelineTriggerParams).files.length, 2);
  assert.equal((capturedTriggerParams as BatchPipelineTriggerParams).sheetOrTable, 'Visits');
  assert.equal((capturedTriggerParams as BatchPipelineTriggerParams).idColumn, 'visit_id');
  assert.ok(
    (capturedTriggerParams as BatchPipelineTriggerParams).columns?.includes('hindi_note'),
    'Expected legacy Hindi column to be automatically selected for conversion'
  );
  assert.equal(result.triggeredJob?.status, 'completed');
  assert.equal(startedJobs.length, 2, 'Expected initial start callback and refreshed poll callback');
});

test('processDroppedBatchContainer rejects empty files without triggering pipeline', async () => {
  const emptyFile = makeFile('empty.xlsx', []);
  let triggerCalled = false;

  const result = await processDroppedBatchContainer({
    incomingFiles: [emptyFile],
    existingFiles: [],
    inspectFn: async () => ({ format: 'xlsx', supported: true }),
    startJobFn: async () => {
      triggerCalled = true;
      return makeMockJob();
    },
    autoTriggerPipeline: true,
    pipelineDefaults: {
      legacyFont: 'auto',
      sourceEncoding: 'auto',
      mode: 'strict',
      namingPattern: '{stem}_unicode.{ext}',
      directoryStructure: 'by_format',
      outputFormats: ['csv'],
    },
  });

  assert.equal(triggerCalled, false);
  assert.equal(result.queuedEntries.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.match(result.errorMessage ?? '', /empty/i);
});

test('buildBatchStatusTelemetry produces success-vs-failure ring slices and live throughput ticker timeline', () => {
  const runningJob = makeMockJob({
    status: 'running',
    progressPercent: 60,
    totalRecords: 200,
    processedRecords: 120,
    convertedRecords: 112,
    warningRecords: 12,
    failedRecords: 8,
    rowsPerSecond: 1800,
    etaSeconds: 4,
  });

  const liveSamples: ThroughputSamplePoint[] = [
    { timestampMs: 1000, recPerSec: 950, processedRecords: 40, filename: 'clinic_visits.xlsx' },
    { timestampMs: 1350, recPerSec: 2150, processedRecords: 95, filename: 'clinic_visits.xlsx' },
    { timestampMs: 1700, recPerSec: 1800, processedRecords: 120, filename: 'corrupt_scan.pdf' },
  ];

  const telemetry = buildBatchStatusTelemetry(runningJob, liveSamples);

  assert.equal(telemetry.isActive, true);
  assert.equal(telemetry.progressPercent, 60);
  assert.equal(telemetry.succeededCount, 100); // 112 converted - 12 warnings
  assert.equal(telemetry.warningCount, 12);
  assert.equal(telemetry.failedCount, 8);
  assert.equal(telemetry.remainingCount, 80); // 200 - 120
  assert.equal(telemetry.ringData.length, 4);
  assert.equal(telemetry.currentRecPerSec, 1800);
  assert.equal(telemetry.peakRecPerSec, 2150);
  assert.equal(telemetry.throughputTimeline.length, 3);
  assert.equal(telemetry.etaLabel, '~4s left');
});

test('buildBatchStatusTelemetry falls back to per-file velocity for completed jobs without live poll samples', () => {
  const completedJob = makeMockJob({
    status: 'completed',
    progressPercent: 100,
  });

  const telemetry = buildBatchStatusTelemetry(completedJob, []);

  assert.equal(telemetry.isActive, false);
  assert.equal(telemetry.etaLabel, 'Done');
  assert.equal(telemetry.ringData.length, 3); // no Remaining slice once completed
  assert.equal(telemetry.throughputTimeline.length, 2);
  assert.ok(telemetry.throughputTimeline[0].recPerSec > 0);
  assert.equal(telemetry.currentRecPerSec, 1450);
});

test('estimateLargeBatchChunkPlan scales chunk sizes for large .xlsx and lakh-scale .mdb databases', () => {
  const lakhMdb = estimateLargeBatchChunkPlan(120 * 1024 * 1024, 150000, 'mdb');
  assert.equal(lakhMdb.tier, 'lakh-scale');
  assert.equal(lakhMdb.recommendedChunkSize, 1000);
  assert.equal(lakhMdb.estimatedPasses, 150);
  assert.match(lakhMdb.memoryGuardLabel, /lakh-scale/i);

  const largeXlsx = estimateLargeBatchChunkPlan(12 * 1024 * 1024, 8200, 'xlsx');
  assert.equal(largeXlsx.tier, 'large');
  assert.equal(largeXlsx.recommendedChunkSize, 500);
  assert.equal(largeXlsx.estimatedPasses, 17);

  const smallCsv = estimateLargeBatchChunkPlan(4096, 40, 'csv');
  assert.equal(smallCsv.tier, 'standard');
  assert.equal(smallCsv.estimatedPasses, 1);
});

test('processDroppedBatchContainer honours AbortSignal cancellation cleanly without triggering pipeline', async () => {
  const controller = new AbortController();
  controller.abort();
  const xlsxFile = makeFile('large_dump.xlsx', [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  let startCalled = false;

  await assert.rejects(
    () =>
      processDroppedBatchContainer({
        incomingFiles: [xlsxFile],
        existingFiles: [],
        inspectFn: async () => ({ format: 'xlsx', supported: true }),
        startJobFn: async () => {
          startCalled = true;
          return makeMockJob();
        },
        autoTriggerPipeline: true,
        signal: controller.signal,
        pipelineDefaults: {
          legacyFont: 'auto',
          sourceEncoding: 'auto',
          mode: 'strict',
          namingPattern: '{stem}_unicode.{ext}',
          directoryStructure: 'by_format',
          outputFormats: ['csv'],
        },
      }),
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError'
  );
  assert.equal(startCalled, false);
});

test('buildBatchStatusTelemetry computes rolling avgRecPerSec and falls back cleanly on sub-150ms batches', () => {
  const fastCompletedJob = makeMockJob({
    status: 'completed',
    progressPercent: 100,
    rowsPerSecond: 1450,
  });

  // Two samples only 5ms apart on an already-completed job should use per-file velocity breakdown
  const ultraFastSamples: ThroughputSamplePoint[] = [
    { timestampMs: 5000, recPerSec: 1450, processedRecords: 120, filename: 'clinic_visits.xlsx' },
    { timestampMs: 5005, recPerSec: 1450, processedRecords: 120, filename: 'corrupt_scan.pdf' },
  ];

  const telemetry = buildBatchStatusTelemetry(fastCompletedJob, ultraFastSamples);
  assert.equal(telemetry.throughputTimeline.length, 2);
  assert.equal(telemetry.throughputTimeline[0].label, 'clinic_visits...');
  assert.ok(telemetry.avgRecPerSec > 0);
  assert.ok(telemetry.peakRecPerSec >= telemetry.avgRecPerSec);
});
