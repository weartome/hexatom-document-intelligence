import type {
  BatchDirectoryStructure,
  BatchJob,
  BatchOutputFormat,
  ConversionMode,
  LegacyFontProfileId,
  SchemaColumnMapping,
  SourceEncodingOption,
} from '../../converter/types';
import {
  parseAndQueueBatchFiles,
  scanAndMapTableHeaders,
  validateDroppedFiles,
  type FileInspectionSummary,
  type QueuedBatchFile,
} from './batchDropParser';

export interface BatchPipelineTriggerParams {
  files: File[];
  legacyFont: LegacyFontProfileId;
  sourceEncoding: SourceEncodingOption;
  mode: ConversionMode;
  sheetOrTable?: string;
  idColumn?: string;
  mdbPassword?: string;
  columns?: string[];
  columnMappings?: SchemaColumnMapping[];
  namingPattern: string;
  directoryStructure: BatchDirectoryStructure;
  directoryPattern?: string;
  outputFormats: BatchOutputFormat[];
}

export interface ProcessDroppedContainerOptions {
  incomingFiles: File[];
  existingFiles: File[];
  inspectFn: (file: File, password?: string, signal?: AbortSignal) => Promise<FileInspectionSummary>;
  startJobFn: (params: BatchPipelineTriggerParams) => Promise<BatchJob>;
  pollJobFn?: (jobId: string) => Promise<BatchJob>;
  mdbPassword?: string;
  autoTriggerPipeline: boolean;
  pipelineDefaults: Omit<BatchPipelineTriggerParams, 'files' | 'sheetOrTable' | 'idColumn' | 'columns' | 'columnMappings'>;
  onScanProgress?: (completed: number, total: number, currentFilename: string) => void;
  onJobStarted?: (job: BatchJob) => void;
  signal?: AbortSignal;
}

export interface ProcessDroppedContainerResult {
  queuedEntries: QueuedBatchFile[];
  rejected: Array<{ name: string; reason: string }>;
  primaryTabularEntry?: QueuedBatchFile;
  recommendedSheet?: string;
  recommendedMappings?: SchemaColumnMapping[];
  triggeredJob?: BatchJob;
  errorMessage?: string;
}

/**
 * End-to-end processing utility for dropped .mdb, .xlsx, .zip, and legacy archive containers.
 * 1. Validates & deduplicates dropped files.
 * 2. Performs O(1) client-side binary signature checks & server-side schema/header extraction.
 * 3. Maps table headers to the Hexatom conversion pipeline.
 * 4. Optionally triggers the Hexatom batch conversion pipeline immediately so the batch
 *    status table populates and updates in real time for every file in the container.
 */
export async function processDroppedBatchContainer(
  opts: ProcessDroppedContainerOptions
): Promise<ProcessDroppedContainerResult> {
  const { accepted, rejected } = validateDroppedFiles(opts.incomingFiles, opts.existingFiles);
  if (accepted.length === 0) {
    return {
      queuedEntries: [],
      rejected,
      errorMessage:
        rejected.length > 0
          ? rejected.map((r) => `"${r.name}": ${r.reason}`).join(' ')
          : undefined,
    };
  }

  const parsedEntries = await parseAndQueueBatchFiles(
    accepted,
    opts.inspectFn,
    opts.mdbPassword,
    opts.onScanProgress,
    opts.signal
  );

  const primaryTabularEntry = parsedEntries.find(
    (entry) => entry.tabular && entry.tabular.sheetsOrTables.length > 0
  );

  let recommendedSheet: string | undefined;
  let recommendedMappings: SchemaColumnMapping[] | undefined;
  let idColumn: string | undefined;
  let convertibleColumns: string[] | undefined;

  if (primaryTabularEntry?.tabular) {
    const scan =
      primaryTabularEntry.headerScan ?? scanAndMapTableHeaders(primaryTabularEntry.tabular);
    recommendedSheet = scan.recommendedTableName;
    recommendedMappings = scan.mappingsByTable[recommendedSheet];
    if (recommendedMappings && recommendedMappings.length > 0) {
      idColumn = recommendedMappings.find((m) => m.targetField === 'record_id')?.sourceColumn;
      const mappedCols = recommendedMappings
        .filter(
          (m) =>
            m.targetField === 'clinical_notes' ||
            m.targetField === 'legacy_text' ||
            m.targetField === 'dosage_marker'
        )
        .map((m) => m.sourceColumn);
      if (mappedCols.length > 0) {
        convertibleColumns = mappedCols;
      }
    }
  }

  let triggeredJob: BatchJob | undefined;
  const runnableFiles = parsedEntries.filter((e) => e.status === 'ready').map((e) => e.file);

  if (opts.autoTriggerPipeline && runnableFiles.length > 0) {
    triggeredJob = await opts.startJobFn({
      ...opts.pipelineDefaults,
      files: runnableFiles,
      sheetOrTable: recommendedSheet,
      idColumn,
      columns: convertibleColumns,
      columnMappings: recommendedMappings,
      mdbPassword: opts.mdbPassword,
    });
    opts.onJobStarted?.(triggeredJob);

    if (
      opts.pollJobFn &&
      (triggeredJob.status === 'queued' || triggeredJob.status === 'running')
    ) {
      try {
        const refreshed = await opts.pollJobFn(triggeredJob.id);
        triggeredJob = refreshed;
        opts.onJobStarted?.(refreshed);
      } catch {
        // Live polling loop in BatchWorkspace will continue updating
      }
    }
  }

  const firstError = parsedEntries.find((e) => e.status === 'error' && e.error)?.error;
  const rejectedMsg =
    rejected.length > 0 ? rejected.map((r) => `"${r.name}": ${r.reason}`).join(' ') : undefined;

  return {
    queuedEntries: parsedEntries,
    rejected,
    primaryTabularEntry,
    recommendedSheet,
    recommendedMappings,
    triggeredJob,
    errorMessage: rejectedMsg || firstError,
  };
}

export interface ThroughputSamplePoint {
  timestampMs: number;
  recPerSec: number;
  processedRecords: number;
  filename: string;
}

export interface StatusRingSlice {
  key: 'succeeded' | 'warnings' | 'failed' | 'remaining';
  name: string;
  count: number;
  percent: number;
  color: string;
}

export interface ThroughputTickerPoint {
  label: string;
  recPerSec: number;
  processedRecords: number;
  detail: string;
}

export interface BatchStatusTelemetry {
  isActive: boolean;
  progressPercent: number;
  totalFiles: number;
  processedFiles: number;
  succeededCount: number;
  warningCount: number;
  failedCount: number;
  remainingCount: number;
  successRatePercent: number;
  currentRecPerSec: number;
  avgRecPerSec: number;
  peakRecPerSec: number;
  elapsedLabel: string;
  etaLabel: string;
  activeFilename: string;
  ringData: StatusRingSlice[];
  throughputTimeline: ThroughputTickerPoint[];
}

/**
 * Pure telemetry builder for BatchStatusDashboard (Recharts success-vs-failure ring chart
 * and live active throughput ticker).
 */
export function buildBatchStatusTelemetry(
  job: BatchJob,
  samples: ThroughputSamplePoint[] = []
): BatchStatusTelemetry {
  const isActive = job.status === 'running' || job.status === 'queued';
  const progressPercent = job.status === 'completed' ? 100 : Math.min(100, Math.max(0, job.progressPercent));

  // Count failed documents explicitly even when a file had 0 parseable records (e.g., unsupported PDF)
  const failedFilesWeight = job.files.reduce((sum, f) => {
    if (f.status === 'failed' || f.status === 'unsupported') {
      return sum + Math.max(1, f.failedRecords);
    }
    return sum + f.failedRecords;
  }, 0);

  const warningCount = Math.max(0, job.warningRecords);
  const cleanSucceeded = Math.max(0, job.convertedRecords - warningCount);
  const failedCount = Math.max(job.failedRecords, failedFilesWeight);
  const evaluatedTotal = cleanSucceeded + warningCount + failedCount;
  const remainingCount = isActive
    ? Math.max(0, job.totalRecords - job.processedRecords)
    : 0;

  const ringTotal = Math.max(1, evaluatedTotal + remainingCount);
  const pct = (v: number) => Number(((v / ringTotal) * 100).toFixed(1));

  const ringData: StatusRingSlice[] = [
    {
      key: 'succeeded',
      name: 'Clean Success',
      count: cleanSucceeded,
      percent: pct(cleanSucceeded),
      color: '#1B6B46',
    },
    {
      key: 'warnings',
      name: 'With Warnings',
      count: warningCount,
      percent: pct(warningCount),
      color: '#B4690E',
    },
    {
      key: 'failed',
      name: 'Failed / Unsupported',
      count: failedCount,
      percent: pct(failedCount),
      color: '#B42318',
    },
  ];
  if (remainingCount > 0) {
    ringData.push({
      key: 'remaining',
      name: 'Remaining',
      count: remainingCount,
      percent: pct(remainingCount),
      color: '#CBD5E1',
    });
  }

  const successRatePercent =
    evaluatedTotal > 0
      ? Number((((cleanSucceeded + warningCount) / evaluatedTotal) * 100).toFixed(1))
      : isActive
      ? 100
      : 0;

  const totalDurationMs = job.files.reduce((sum, f) => sum + Math.max(0, f.durationMs), 0);
  const elapsedLabel =
    totalDurationMs >= 1000
      ? `${(totalDurationMs / 1000).toFixed(2)}s`
      : `${Math.max(0, totalDurationMs).toFixed(1)} ms`;

  // Build throughput timeline from live poll samples when the job spans meaningful poll intervals,
  // falling back to per-file velocity breakdown for ultra-fast (<150ms) completed batches.
  let throughputTimeline: ThroughputTickerPoint[] = [];
  const sampleSpanMs =
    samples.length >= 2
      ? samples[samples.length - 1].timestampMs - samples[0].timestampMs
      : 0;
  const hasDistinctPollSeries =
    samples.length >= 2 && (isActive || sampleSpanMs >= 150);

  if (hasDistinctPollSeries) {
    const startTs = samples[0].timestampMs;
    throughputTimeline = samples.slice(-24).map((s, i) => {
      const deltaMs = Math.max(0, s.timestampMs - startTs);
      const label =
        sampleSpanMs < 1000
          ? `${deltaMs}ms`
          : `${(deltaMs / 1000).toFixed(1)}s`;
      return {
        label,
        recPerSec: Math.round(s.recPerSec),
        processedRecords: s.processedRecords,
        detail: s.filename || `Tick ${i + 1}`,
      };
    });
  } else {
    throughputTimeline = job.files.slice(0, 16).map((f, idx) => {
      const sec = Math.max(f.durationMs, 1) / 1000;
      const rate = f.processedRecords > 0 ? Math.round(f.processedRecords / sec) : 0;
      const shortName =
        f.filename.length > 16 ? `${f.filename.slice(0, 13)}...` : f.filename;
      return {
        label: shortName || `File ${idx + 1}`,
        recPerSec: rate,
        processedRecords: f.processedRecords,
        detail: `${f.filename} (${f.processedRecords.toLocaleString()} rec in ${f.durationMs} ms)`,
      };
    });
  }

  const fallbackRate =
    job.processedRecords > 0
      ? Math.round(job.processedRecords / Math.max(totalDurationMs / 1000, 0.005))
      : 0;

  const currentRecPerSec =
    samples.length > 0
      ? Math.round(samples[samples.length - 1].recPerSec)
      : job.rowsPerSecond && job.rowsPerSecond > 0
      ? Math.round(job.rowsPerSecond)
      : fallbackRate;

  const peakRecPerSec = throughputTimeline.reduce(
    (max, p) => Math.max(max, p.recPerSec),
    currentRecPerSec
  );

  const activePoints = throughputTimeline.filter((p) => p.recPerSec > 0);
  const avgRecPerSec =
    activePoints.length > 0
      ? Math.round(activePoints.reduce((sum, p) => sum + p.recPerSec, 0) / activePoints.length)
      : currentRecPerSec;

  const etaLabel =
    job.status === 'completed'
      ? 'Done'
      : job.status === 'failed' || job.status === 'cancelled'
      ? job.status
      : job.etaSeconds && job.etaSeconds > 0
      ? `~${job.etaSeconds}s left`
      : 'Calculating...';

  return {
    isActive,
    progressPercent,
    totalFiles: job.totalFiles,
    processedFiles: job.processedFiles,
    succeededCount: cleanSucceeded,
    warningCount,
    failedCount,
    remainingCount,
    successRatePercent,
    currentRecPerSec,
    avgRecPerSec,
    peakRecPerSec,
    elapsedLabel,
    etaLabel,
    activeFilename: job.currentFilename || job.files[job.files.length - 1]?.filename || '',
    ringData,
    throughputTimeline,
  };
}
