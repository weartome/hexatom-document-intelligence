import crypto from 'crypto';
import * as XLSX from 'xlsx';
import {
  extractDocumentFromBuffer,
  inspectMdbBuffer,
  parseDelimitedText,
  readMdbTableChunk,
  readSqliteTableRows,
} from '../parsers/format-adapters';
import { convertBuffer, convertText } from '../pipeline';
import type {
  BatchDirectoryStructure,
  BatchFileResult,
  BatchJob,
  BatchLogEntry,
  BatchOutputConfig,
  BatchOutputFormat,
  BatchRecordResult,
  ConversionOptions,
  HexatomPipelineField,
  LegacyFontProfileId,
  SchemaColumnMapping,
} from '../types';

export interface BatchInputFile {
  filename: string;
  buffer: Uint8Array;
}

export interface BatchJobOptions extends ConversionOptions {
  sheetOrTable?: string;
  columns?: string[];
  idColumn?: string;
  columnMappings?: SchemaColumnMapping[];
  chunkSize?: number;
  mdbPassword?: string;
  outputConfig?: Partial<BatchOutputConfig>;
}

const CONVERTIBLE_PIPELINE_FIELDS = new Set<HexatomPipelineField>([
  'legacy_text',
  'clinical_notes',
  'dosage_marker',
]);

function resolveTableColumnPlan(
  availableColumns: string[],
  options: BatchJobOptions
): {
  idCol: string | undefined;
  targetColumns: string[];
  mappingByCol: Map<string, SchemaColumnMapping>;
} {
  const mappingByCol = new Map<string, SchemaColumnMapping>();
  if (Array.isArray(options.columnMappings)) {
    for (const m of options.columnMappings) {
      if (m && typeof m.sourceColumn === 'string' && availableColumns.includes(m.sourceColumn)) {
        mappingByCol.set(m.sourceColumn, m);
      }
    }
  }

  let idCol: string | undefined;
  for (const m of mappingByCol.values()) {
    if (m.targetField === 'record_id') {
      idCol = m.sourceColumn;
      break;
    }
  }
  if (!idCol) {
    idCol =
      options.idColumn && availableColumns.includes(options.idColumn)
        ? options.idColumn
        : availableColumns[0];
  }

  let targetColumns: string[] = [];
  if (mappingByCol.size > 0) {
    targetColumns = availableColumns.filter((c) => {
      const m = mappingByCol.get(c);
      if (!m) return false;
      return CONVERTIBLE_PIPELINE_FIELDS.has(m.targetField);
    });
  }

  if (targetColumns.length === 0) {
    const matchedCols =
      options.columns && options.columns.length > 0
        ? options.columns.filter((c) => availableColumns.includes(c))
        : [];
    targetColumns = matchedCols.length > 0 ? matchedCols : availableColumns;
  }

  return { idCol, targetColumns, mappingByCol };
}

const VALID_DIR_STRUCTURES = new Set<BatchDirectoryStructure>([
  'flat',
  'by_format',
  'by_status',
  'mirror_source',
  'custom',
]);
const VALID_OUTPUT_FORMATS = new Set<BatchOutputFormat>(['csv', 'json', 'txt', 'jsonl', 'xlsx']);

/**
 * Normalizes and sanitizes bulk output configuration (naming pattern, directory layout, custom directory pattern, formats).
 */
export function normalizeOutputConfig(raw?: Partial<BatchOutputConfig>): BatchOutputConfig {
  const namingRaw = (raw?.namingPattern || '{stem}_unicode.{ext}').trim();
  const safeNaming =
    namingRaw
      .replace(/\\/g, '/')
      .replace(/\.\./g, '')
      .replace(/^\/+/, '')
      .replace(/[<>:"|?*\x00-\x1f]/g, '_')
      .slice(0, 120) || '{stem}_unicode.{ext}';

  const dirStructure: BatchDirectoryStructure =
    raw?.directoryStructure && VALID_DIR_STRUCTURES.has(raw.directoryStructure)
      ? raw.directoryStructure
      : 'flat';

  const rawDirPattern = typeof raw?.directoryPattern === 'string' ? raw.directoryPattern.trim() : '';
  const safeDirPattern = rawDirPattern
    ? rawDirPattern
        .replace(/\\/g, '/')
        .replace(/^[a-zA-Z]:/, '')
        .replace(/\.\./g, '')
        .replace(/^\/+/, '')
        .replace(/[<>:"|?*\x00-\x1f]/g, '_')
        .slice(0, 160)
    : undefined;

  const formats = Array.isArray(raw?.outputFormats)
    ? raw.outputFormats.filter((f): f is BatchOutputFormat => VALID_OUTPUT_FORMATS.has(f))
    : [];

  return {
    namingPattern: safeNaming,
    directoryStructure: dirStructure,
    directoryPattern: dirStructure === 'custom' ? safeDirPattern || '{date}/{table}/{ext}' : safeDirPattern,
    outputFormats: formats.length > 0 ? Array.from(new Set(formats)) : ['csv', 'json', 'txt'],
  };
}

function sanitizeSegment(seg: string): string {
  return seg.replace(/[^a-zA-Z0-9._\-() ]/g, '_').replace(/\.+/g, '.').trim() || 'item';
}

/**
 * Resolves a safe, relative output path for a batch document given naming pattern & directory structure.
 * Guarantees zero path traversal (no leading slash, no `..`, no Windows drive prefixes).
 */
export function resolveBatchOutputPath(params: {
  sourceFilename: string;
  ext: BatchOutputFormat;
  status: string;
  outputConfig: BatchOutputConfig;
  jobId: string;
  tableName?: string;
  dateUtc?: string;
}): string {
  const normalizedSource = params.sourceFilename.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalizedSource.split('/').filter((s) => s && s !== '.' && s !== '..');
  const baseFile = parts.pop() || 'document';
  const sourceDir = parts.map(sanitizeSegment).join('/');
  const stem = sanitizeSegment(baseFile.replace(/\.[^.]+$/, '') || 'document');
  const dateStr = (params.dateUtc || new Date().toISOString()).slice(0, 10);
  const tableSeg = params.tableName ? sanitizeSegment(params.tableName) : 'default';
  const statusSeg = sanitizeSegment(params.status || 'completed');

  let renderedName = params.outputConfig.namingPattern
    .replace(/\{stem\}/gi, stem)
    .replace(/\{ext\}/gi, params.ext)
    .replace(/\{jobId\}/gi, sanitizeSegment(params.jobId))
    .replace(/\{date\}/gi, dateStr)
    .replace(/\{table\}/gi, tableSeg)
    .replace(/\{status\}/gi, statusSeg);

  // Strip any accidental slashes inside filename pattern itself
  renderedName = renderedName.split('/').map(sanitizeSegment).filter(Boolean).join('_');
  if (!renderedName.toLowerCase().endsWith(`.${params.ext}`)) {
    renderedName = `${renderedName}.${params.ext}`;
  }

  switch (params.outputConfig.directoryStructure) {
    case 'custom': {
      const template = params.outputConfig.directoryPattern || '{date}/{table}/{ext}';
      const substituted = template
        .replace(/\\/g, '/')
        .replace(/^[a-zA-Z]:/, '')
        .replace(/\{stem\}/gi, stem)
        .replace(/\{ext\}/gi, params.ext)
        .replace(/\{format\}/gi, params.ext)
        .replace(/\{jobId\}/gi, sanitizeSegment(params.jobId))
        .replace(/\{date\}/gi, dateStr)
        .replace(/\{table\}/gi, tableSeg)
        .replace(/\{status\}/gi, statusSeg);
      const safeSegments = substituted
        .split('/')
        .map((s) => s.replace(/\.\./g, '').trim())
        .filter((s) => s.length > 0 && s !== '.')
        .map(sanitizeSegment);
      return safeSegments.length > 0 ? `${safeSegments.join('/')}/${renderedName}` : renderedName;
    }
    case 'by_format':
      return `${params.ext}/${renderedName}`;
    case 'by_status':
      return `${statusSeg}/${renderedName}`;
    case 'mirror_source':
      return sourceDir ? `${sourceDir}/${renderedName}` : renderedName;
    case 'flat':
    default:
      return renderedName;
  }
}

/**
 * Bounded-memory local batch job manager supporting:
 * - Multi-file RTF/TXT/CSV/TSV/JSON/JSONL/DOCX/XLSX/SQLite/MDB(Access)/ZIP processing
 * - Lakh-scale (100,000+ rows) chunked processing with real-time per-document status & throughput
 * - Configurable output naming patterns, directory structures, and multi-format export bundles
 * - Cancellation and per-record error isolation
 */
export class LocalBatchManager {
  private jobs = new Map<string, BatchJob>();
  private cancelledIds = new Set<string>();
  private readonly maxRetainedJobs = 50;

  listJobs(): BatchJob[] {
    return Array.from(this.jobs.values()).sort((a, b) =>
      b.createdAtUtc.localeCompare(a.createdAtUtc)
    );
  }

  getJob(id: string): BatchJob | undefined {
    return this.jobs.get(id);
  }

  cancelJob(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    this.cancelledIds.add(id);
    if (job.status === 'queued' || job.status === 'running') {
      job.status = 'cancelled';
      job.updatedAtUtc = new Date().toISOString();
    }
    return true;
  }

  createAndStartJob(files: BatchInputFile[], options: BatchJobOptions = {}): BatchJob {
    const job = this.initJobShell(files, options);

    if (this.jobs.size >= this.maxRetainedJobs) {
      const oldestKey = this.jobs.keys().next().value;
      if (oldestKey) this.jobs.delete(oldestKey);
    }

    this.jobs.set(job.id, job);

    setImmediate(() => {
      this.runJob(job, files, options).catch((err) => {
        job.status = 'failed';
        job.error = err instanceof Error ? err.message : String(err);
        job.updatedAtUtc = new Date().toISOString();
      });
    });

    return job;
  }

  async runJobSync(files: BatchInputFile[], options: BatchJobOptions = {}): Promise<BatchJob> {
    const job = this.initJobShell(files, options);
    this.jobs.set(job.id, job);
    await this.runJob(job, files, options);
    return job;
  }

  private initJobShell(files: BatchInputFile[], options: BatchJobOptions): BatchJob {
    const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const outputConfig = normalizeOutputConfig(options.outputConfig);

    // Pre-populate per-document status entries immediately so real-time monitor shows queued items
    const initialFiles: BatchFileResult[] = files.map((f) => ({
      filename: f.filename,
      format: 'auto',
      detectedFont: 'Pending...',
      totalRecords: 0,
      processedRecords: 0,
      convertedRecords: 0,
      warningRecords: 0,
      failedRecords: 0,
      reviewRequiredRecords: 0,
      durationMs: 0,
      status: 'pending',
      plannedOutputs: outputConfig.outputFormats.map((ext) =>
        resolveBatchOutputPath({
          sourceFilename: f.filename,
          ext,
          status: 'completed',
          outputConfig,
          jobId: id,
          tableName: options.sheetOrTable,
          dateUtc: now,
        })
      ),
      logs: [
        {
          timestampUtc: now,
          stream: 'stdout',
          level: 'info',
          filename: f.filename,
          stage: 'ingest',
          message: `Queued "${f.filename}" (${f.buffer.byteLength.toLocaleString()} bytes) for local batch conversion.`,
        },
      ],
      records: [],
    }));

    // Never persist raw mdbPassword inside job metadata
    const { mdbPassword: _redacted, ...safeOptions } = options;

    return {
      id,
      status: 'queued',
      createdAtUtc: now,
      updatedAtUtc: now,
      totalFiles: files.length,
      processedFiles: 0,
      totalRecords: 0,
      processedRecords: 0,
      convertedRecords: 0,
      warningRecords: 0,
      failedRecords: 0,
      progressPercent: 0,
      rowsPerSecond: 0,
      outputConfig,
      options: { ...safeOptions, outputConfig },
      files: initialFiles,
    };
  }

  private readonly maxLogsPerFile = 250;

  private appendFileLog(
    fileEntry: BatchFileResult,
    stream: 'stdout' | 'stderr',
    level: 'info' | 'warn' | 'error',
    stage: BatchLogEntry['stage'],
    message: string,
    extras?: { recordId?: string; code?: string }
  ) {
    if (fileEntry.logs.length >= this.maxLogsPerFile) {
      if (fileEntry.logs.length === this.maxLogsPerFile) {
        fileEntry.logs.push({
          timestampUtc: new Date().toISOString(),
          stream: 'stdout',
          level: 'info',
          filename: fileEntry.filename,
          stage: 'chunk',
          message: `Log cap (${this.maxLogsPerFile} lines) reached for "${fileEntry.filename}"; suppressing further per-record log lines to bound memory.`,
        });
      }
      return;
    }
    fileEntry.logs.push({
      timestampUtc: new Date().toISOString(),
      stream,
      level,
      filename: fileEntry.filename,
      stage,
      message,
      ...(extras?.recordId ? { recordId: extras.recordId } : {}),
      ...(extras?.code ? { code: extras.code } : {}),
    });
  }

  private updateThroughput(job: BatchJob, jobStartMs: number) {
    const elapsedSec = Math.max(0.05, (performance.now() - jobStartMs) / 1000);
    const rate = Math.round(job.processedRecords / elapsedSec);
    job.rowsPerSecond = rate;
    if (job.totalRecords > job.processedRecords && rate > 0) {
      job.etaSeconds = Math.ceil((job.totalRecords - job.processedRecords) / rate);
    } else {
      job.etaSeconds = 0;
    }
  }

  private async runJob(job: BatchJob, inputFiles: BatchInputFile[], options: BatchJobOptions) {
    const jobStart = performance.now();
    job.status = 'running';
    job.updatedAtUtc = new Date().toISOString();
    const chunkSize = Math.max(25, Math.min(options.chunkSize ?? 250, 2000));

    // Expand safe ZIP archives up front into flat work list
    const expandedFiles: BatchInputFile[] = [];
    for (const f of inputFiles) {
      const inspected = await extractDocumentFromBuffer(
        f.buffer,
        f.filename,
        options.sourceEncoding ?? 'auto',
        options.mdbPassword
      );
      if (inspected.format === 'zip' && inspected.archiveEntries) {
        for (const entry of inspected.archiveEntries) {
          expandedFiles.push({ filename: `${f.filename}/${entry.filename}`, buffer: entry.buffer });
        }
      } else {
        expandedFiles.push(f);
      }
    }

    job.totalFiles = expandedFiles.length;
    job.files = expandedFiles.map((f) => ({
      filename: f.filename,
      format: 'auto',
      detectedFont: 'Queued',
      totalRecords: 0,
      processedRecords: 0,
      convertedRecords: 0,
      warningRecords: 0,
      failedRecords: 0,
      reviewRequiredRecords: 0,
      durationMs: 0,
      status: 'pending',
      plannedOutputs: job.outputConfig.outputFormats.map((ext) =>
        resolveBatchOutputPath({
          sourceFilename: f.filename,
          ext,
          status: 'completed',
          outputConfig: job.outputConfig,
          jobId: job.id,
          tableName: options.sheetOrTable,
          dateUtc: job.createdAtUtc,
        })
      ),
      logs: [
        {
          timestampUtc: new Date().toISOString(),
          stream: 'stdout',
          level: 'info',
          filename: f.filename,
          stage: 'ingest',
          message: `Queued "${f.filename}" (${f.buffer.byteLength.toLocaleString()} bytes) in job ${job.id}.`,
        },
      ],
      records: [],
    }));

    for (let fIdx = 0; fIdx < expandedFiles.length; fIdx++) {
      if (this.cancelledIds.has(job.id)) {
        job.status = 'cancelled';
        job.updatedAtUtc = new Date().toISOString();
        return;
      }

      const file = expandedFiles[fIdx];
      const fileEntry = job.files[fIdx];
      fileEntry.status = 'processing';
      fileEntry.detectedFont = 'Inspecting...';
      job.currentFilename = file.filename;
      job.updatedAtUtc = new Date().toISOString();

      const fStart = performance.now();
      this.appendFileLog(
        fileEntry,
        'stdout',
        'info',
        'ingest',
        `Inspecting "${file.filename}" (${file.buffer.byteLength.toLocaleString()} bytes, encoding=${options.sourceEncoding ?? 'auto'}, profile=${options.legacyFont ?? 'auto'}).`
      );

      try {
        const extracted = await extractDocumentFromBuffer(
          file.buffer,
          file.filename,
          options.sourceEncoding ?? 'auto',
          options.mdbPassword
        );
        fileEntry.format = extracted.format;
        fileEntry.detectedEncoding = extracted.detectedEncoding;
        this.appendFileLog(
          fileEntry,
          'stdout',
          'info',
          'ingest',
          `Detected container format=${extracted.format.toUpperCase()}, encoding=${extracted.detectedEncoding}, supported=${extracted.supported}.`
        );

        if (!extracted.supported) {
          fileEntry.detectedFont = 'Unsupported';
          fileEntry.failedRecords = 1;
          fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
          fileEntry.status = 'unsupported';
          fileEntry.error = extracted.unsupportedReason;
          fileEntry.convertedAtUtc = new Date().toISOString();
          this.appendFileLog(
            fileEntry,
            'stderr',
            'error',
            'ingest',
            `Rejected unsupported file "${file.filename}": ${extracted.unsupportedReason || 'Format not supported by deterministic parser.'}`,
            { code: 'UNSUPPORTED_FORMAT' }
          );
          job.failedRecords += 1;
          job.processedFiles += 1;
          job.progressPercent = Math.round((job.processedFiles / Math.max(1, job.totalFiles)) * 100);
          continue;
        }

        // Chunked Microsoft Access (.mdb / .accdb) processing for 100,000+ (lakh-scale) rows
        if (extracted.format === 'mdb') {
          await this.processMdbFileChunked(
            job,
            file,
            fileEntry,
            options,
            chunkSize,
            jobStart,
            fStart
          );
        } else if (
          extracted.format === 'csv' ||
          extracted.format === 'tsv' ||
          extracted.format === 'xlsx' ||
          extracted.format === 'xls' ||
          extracted.format === 'sqlite' ||
          extracted.format === 'json' ||
          extracted.format === 'jsonl'
        ) {
          await this.processTabularFile(
            job,
            file,
            fileEntry,
            extracted.format,
            extracted.rawText,
            options,
            chunkSize,
            jobStart,
            fStart
          );
        } else {
          // Single-document file (RTF, TXT, HTML, MD, DOCX)
          job.totalRecords += 1;
          fileEntry.totalRecords = 1;
          const conv = await convertBuffer(file.buffer, file.filename, {
            ...options,
            includeCandidates: false,
          });
          const detectedFont =
            conv.fontTable.length > 0
              ? conv.fontTable.map((ft) => ft.name).join(', ')
              : conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile ?? 'auto';

          const rec: BatchRecordResult = {
            recordIndex: 1,
            recordId: file.filename,
            sourceColumn: 'document',
            targetField: 'legacy_text',
            originalValue: conv.extractedText.slice(0, 8000),
            convertedValue: conv.convertedText.slice(0, 8000),
            detectedFont,
            status: conv.status,
            warningsCount: conv.warnings.length,
            warningCodes: Array.from(new Set(conv.warnings.map((w) => w.code))),
            sourceSha256: conv.metadata.sourceSha256,
          };

          for (const w of conv.warnings.slice(0, 8)) {
            this.appendFileLog(
              fileEntry,
              'stderr',
              w.severity === 'error' ? 'error' : 'warn',
              'convert',
              `${w.message}`,
              { recordId: file.filename, code: w.code }
            );
          }

          fileEntry.detectedFont = detectedFont;
          fileEntry.processedRecords = 1;
          fileEntry.convertedRecords = 1;
          fileEntry.warningRecords = conv.warnings.length > 0 ? 1 : 0;
          fileEntry.reviewRequiredRecords = conv.status === 'review_required' ? 1 : 0;
          fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
          fileEntry.status = conv.warnings.length > 0 ? 'completed_with_warnings' : 'completed';
          fileEntry.records = [rec];

          job.processedRecords += 1;
          job.convertedRecords += 1;
          if (conv.warnings.length > 0) job.warningRecords += 1;
        }
      } catch (fileErr) {
        fileEntry.detectedFont = 'Error';
        fileEntry.failedRecords += 1;
        fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
        fileEntry.status = 'failed';
        fileEntry.error = fileErr instanceof Error ? fileErr.message : String(fileErr);
        this.appendFileLog(
          fileEntry,
          'stderr',
          'error',
          'convert',
          `Fatal extraction/conversion error: ${fileEntry.error}`,
          { code: 'FILE_EXECUTION_ERROR' }
        );
        job.failedRecords += 1;
      }

      // Finalize resolved output paths using actual document final status
      fileEntry.plannedOutputs = job.outputConfig.outputFormats.map((ext) =>
        resolveBatchOutputPath({
          sourceFilename: file.filename,
          ext,
          status: fileEntry.status,
          outputConfig: job.outputConfig,
          jobId: job.id,
          tableName: options.sheetOrTable,
          dateUtc: job.createdAtUtc,
        })
      );

      fileEntry.convertedAtUtc = new Date().toISOString();

      const isFailed = fileEntry.status === 'failed';
      this.appendFileLog(
        fileEntry,
        isFailed ? 'stderr' : 'stdout',
        isFailed ? 'error' : fileEntry.warningRecords > 0 ? 'warn' : 'info',
        'complete',
        `Finished "${file.filename}" [${fileEntry.status}] — processed=${fileEntry.processedRecords}/${fileEntry.totalRecords}, warnings=${fileEntry.warningRecords}, failed=${fileEntry.failedRecords}, duration=${fileEntry.durationMs}ms.`
      );

      job.processedFiles += 1;
      this.updateThroughput(job, jobStart);
      job.progressPercent = Math.round((job.processedFiles / Math.max(1, job.totalFiles)) * 100);
      job.updatedAtUtc = fileEntry.convertedAtUtc;
    }

    if (!this.cancelledIds.has(job.id)) {
      job.status = 'completed';
      job.progressPercent = 100;
      job.etaSeconds = 0;
      job.currentFilename = undefined;
      job.completedAtUtc = new Date().toISOString();
      job.updatedAtUtc = job.completedAtUtc;
    }
  }

  private async processMdbFileChunked(
    job: BatchJob,
    file: BatchInputFile,
    fileEntry: BatchFileResult,
    options: BatchJobOptions,
    chunkSize: number,
    jobStart: number,
    fStart: number
  ) {
    const inspected = inspectMdbBuffer(file.buffer, options.mdbPassword);
    const chosenTable =
      (options.sheetOrTable &&
        inspected.sheetsOrTables.find((t) => t.name === options.sheetOrTable)) ||
      inspected.sheetsOrTables[0];

    if (!chosenTable) {
      fileEntry.detectedFont = 'Empty MDB';
      fileEntry.status = 'completed_with_warnings';
      fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
      return;
    }

    const { idCol, targetColumns, mappingByCol } = resolveTableColumnPlan(chosenTable.columns, options);
    const readCols = Array.from(new Set([...(idCol ? [idCol] : []), ...targetColumns]));

    const totalTableRows = chosenTable.rowCount;
    const totalCells = totalTableRows * Math.max(1, targetColumns.length);
    fileEntry.totalRecords = totalCells;
    fileEntry.detectedFont = `Access Table: ${chosenTable.name}`;
    job.totalRecords += totalCells;
    this.appendFileLog(
      fileEntry,
      'stdout',
      'info',
      'schema',
      `Opened Access table "${chosenTable.name}" (${totalTableRows.toLocaleString()} rows). ID column="${idCol ?? 'row_index'}", converting columns=[${targetColumns.join(', ')}].`
    );

    const seenFonts = new Set<string>();
    const mdbPageSize = Math.max(500, chunkSize * 2);
    let recCounter = 0;

    for (let offset = 0; offset < totalTableRows; offset += mdbPageSize) {
      if (this.cancelledIds.has(job.id)) {
        job.status = 'cancelled';
        job.updatedAtUtc = new Date().toISOString();
        return;
      }

      const chunk = readMdbTableChunk(
        file.buffer,
        chosenTable.name,
        offset,
        mdbPageSize,
        readCols,
        options.mdbPassword
      );

      for (let rIdx = 0; rIdx < chunk.rows.length; rIdx++) {
        const rowObj = chunk.rows[rIdx];
        const absoluteRowNum = offset + rIdx + 1;
        const recordId = idCol ? String(rowObj[idCol] ?? `row_${absoluteRowNum}`) : `row_${absoluteRowNum}`;

        for (const col of targetColumns) {
          const rawVal = String(rowObj[col] ?? '');
          recCounter++;
          this.processSingleCellRecord(
            job,
            fileEntry,
            file.filename,
            recordId,
            col,
            rawVal,
            recCounter,
            options,
            seenFonts,
            mappingByCol.get(col)
          );
        }

        if (rIdx > 0 && rIdx % chunkSize === 0) {
          this.updateThroughput(job, jobStart);
          job.progressPercent = Math.min(
            99,
            Math.round((job.processedRecords / Math.max(1, job.totalRecords)) * 100)
          );
          job.updatedAtUtc = new Date().toISOString();
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      this.updateThroughput(job, jobStart);
      job.progressPercent = Math.min(
        99,
        Math.round((job.processedRecords / Math.max(1, job.totalRecords)) * 100)
      );
      job.updatedAtUtc = new Date().toISOString();
      await new Promise((resolve) => setImmediate(resolve));
    }

    fileEntry.detectedFont = Array.from(seenFonts).slice(0, 3).join(', ') || `Access: ${chosenTable.name}`;
    fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
    fileEntry.status =
      fileEntry.failedRecords > 0 || fileEntry.warningRecords > 0
        ? 'completed_with_warnings'
        : 'completed';
  }

  private async processTabularFile(
    job: BatchJob,
    file: BatchInputFile,
    fileEntry: BatchFileResult,
    format: 'csv' | 'tsv' | 'xlsx' | 'xls' | 'sqlite' | 'json' | 'jsonl',
    rawText: string,
    options: BatchJobOptions,
    chunkSize: number,
    jobStart: number,
    fStart: number
  ) {
    const tableData = await this.extractTabularRows(file.buffer, format, rawText, options);
    const { idCol, targetColumns, mappingByCol } = resolveTableColumnPlan(tableData.columns, options);

    fileEntry.totalRecords = tableData.rows.length * Math.max(1, targetColumns.length);
    fileEntry.detectedFont = 'Mixed (Per-Cell)';
    job.totalRecords += fileEntry.totalRecords;
    this.appendFileLog(
      fileEntry,
      'stdout',
      'info',
      'schema',
      `Parsed ${format.toUpperCase()} table "${options.sheetOrTable || 'default'}" (${tableData.rows.length.toLocaleString()} rows). ID column="${idCol ?? 'row_index'}", target columns=[${targetColumns.join(', ')}].`
    );

    const seenFonts = new Set<string>();
    let recCounter = 0;

    for (let rIdx = 0; rIdx < tableData.rows.length; rIdx++) {
      if (this.cancelledIds.has(job.id)) {
        job.status = 'cancelled';
        job.updatedAtUtc = new Date().toISOString();
        return;
      }

      const rowObj = tableData.rows[rIdx];
      const recordId = idCol ? String(rowObj[idCol] ?? `row_${rIdx + 1}`) : `row_${rIdx + 1}`;

      for (const col of targetColumns) {
        const rawVal = String(rowObj[col] ?? '');
        recCounter++;
        this.processSingleCellRecord(
          job,
          fileEntry,
          file.filename,
          recordId,
          col,
          rawVal,
          recCounter,
          options,
          seenFonts,
          mappingByCol.get(col)
        );
      }

      if (rIdx > 0 && rIdx % chunkSize === 0) {
        this.updateThroughput(job, jobStart);
        job.progressPercent = Math.min(
          99,
          Math.round((job.processedRecords / Math.max(1, job.totalRecords)) * 100)
        );
        job.updatedAtUtc = new Date().toISOString();
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    fileEntry.detectedFont = Array.from(seenFonts).slice(0, 3).join(', ') || 'Auto';
    fileEntry.durationMs = Number((performance.now() - fStart).toFixed(2));
    fileEntry.status =
      fileEntry.failedRecords > 0 || fileEntry.warningRecords > 0
        ? 'completed_with_warnings'
        : 'completed';
  }

  private processSingleCellRecord(
    job: BatchJob,
    fileEntry: BatchFileResult,
    filename: string,
    recordId: string,
    col: string,
    rawVal: string,
    recCounter: number,
    options: BatchJobOptions,
    seenFonts: Set<string>,
    colMapping?: SchemaColumnMapping
  ) {
    try {
      const effectiveFont: LegacyFontProfileId =
        colMapping?.fontOverride && colMapping.fontOverride !== 'auto'
          ? colMapping.fontOverride
          : options.legacyFont ?? 'auto';
      const conv = convertText(rawVal, {
        ...options,
        legacyFont: effectiveFont,
        preserveSymbolRuns: colMapping?.targetField === 'dosage_marker' ? true : options.preserveSymbolRuns,
        sourceFormat: 'auto',
        includeCandidates: false,
        filename: `${filename}#${recordId}:${col}`,
      });

      const primaryFont =
        conv.fontTable.length > 0
          ? conv.fontTable.map((ft) => ft.name).join(', ')
          : conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile ?? 'english-ascii';
      seenFonts.add(primaryFont);

      const rec: BatchRecordResult = {
        recordIndex: recCounter,
        recordId,
        sourceColumn: col,
        targetField: colMapping?.targetField,
        originalValue: rawVal,
        convertedValue: conv.convertedText,
        detectedFont: primaryFont,
        status: conv.status,
        warningsCount: conv.warnings.length,
        warningCodes: Array.from(new Set(conv.warnings.map((w) => w.code))),
        sourceSha256: conv.metadata.sourceSha256,
      };
      // Keep up to 25,000 rows in memory for direct browser export; for 100k+ clinic exports CLI streams directly to disk
      if (fileEntry.records.length < 25000) {
        fileEntry.records.push(rec);
      }

      if (conv.warnings.length > 0) {
        const primaryWarning = conv.warnings[0];
        this.appendFileLog(
          fileEntry,
          'stderr',
          primaryWarning.severity === 'error' ? 'error' : 'warn',
          'convert',
          `[${col}] ${primaryWarning.message}`,
          { recordId, code: primaryWarning.code }
        );
      }

      if (conv.status === 'decoded') fileEntry.convertedRecords++;
      else if (conv.status === 'review_required' || conv.status === 'partially_decoded') {
        fileEntry.convertedRecords++;
        fileEntry.reviewRequiredRecords++;
        fileEntry.warningRecords++;
      } else {
        fileEntry.warningRecords++;
      }

      fileEntry.processedRecords++;
      job.processedRecords++;
      if (conv.warnings.length > 0) job.warningRecords++;
      job.convertedRecords++;
    } catch (recErr) {
      const errMsg = recErr instanceof Error ? recErr.message : String(recErr);
      fileEntry.failedRecords++;
      fileEntry.processedRecords++;
      job.failedRecords++;
      job.processedRecords++;
      this.appendFileLog(
        fileEntry,
        'stderr',
        'error',
        'convert',
        `Record conversion failed on column "${col}": ${errMsg}`,
        { recordId, code: 'RECORD_PROCESSING_ERROR' }
      );
      if (fileEntry.records.length < 25000) {
        fileEntry.records.push({
          recordIndex: recCounter,
          recordId,
          sourceColumn: col,
          targetField: colMapping?.targetField,
          originalValue: rawVal,
          convertedValue: rawVal,
          detectedFont: 'Error',
          status: 'malformed',
          warningsCount: 1,
          warningCodes: ['RECORD_PROCESSING_ERROR'],
          sourceSha256: crypto.createHash('sha256').update(rawVal).digest('hex'),
          error: errMsg,
        });
      }
    }
  }

  private async extractTabularRows(
    buffer: Uint8Array,
    format: 'csv' | 'tsv' | 'xlsx' | 'xls' | 'sqlite' | 'json' | 'jsonl',
    rawText: string,
    options: BatchJobOptions
  ): Promise<{ columns: string[]; rows: Array<Record<string, unknown>> }> {
    if (format === 'csv' || format === 'tsv') {
      return parseDelimitedText(rawText, format === 'tsv' ? '\t' : ',');
    }

    if (format === 'xlsx' || format === 'xls') {
      const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
      const sheetName =
        options.sheetOrTable && wb.SheetNames.includes(options.sheetOrTable)
          ? options.sheetOrTable
          : wb.SheetNames[0];
      if (!sheetName) return { columns: [], rows: [] };
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
        defval: '',
        raw: false,
      });
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      return { columns, rows };
    }

    if (format === 'sqlite') {
      const inspected = await extractDocumentFromBuffer(buffer, 'db.sqlite');
      const tableName =
        options.sheetOrTable || inspected.tabular?.sheetsOrTables[0]?.name;
      if (!tableName) return { columns: [], rows: [] };
      return readSqliteTableRows(buffer, tableName);
    }

    if (format === 'json') {
      const parsed = JSON.parse(rawText);
      const arr = (Array.isArray(parsed) ? parsed : [parsed]).filter(
        (x) => x && typeof x === 'object'
      ) as Array<Record<string, unknown>>;
      const cols = arr.length > 0 ? Object.keys(arr[0]) : [];
      return { columns: cols, rows: arr };
    }

    // jsonl
    const rows: Array<Record<string, unknown>> = [];
    const colSet = new Set<string>();
    for (const line of rawText.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === 'object') {
          rows.push(obj as Record<string, unknown>);
          Object.keys(obj).forEach((k) => colSet.add(k));
        }
      } catch {
        // Skip invalid line; error isolated
      }
    }
    return { columns: Array.from(colSet), rows };
  }
}

export const batchManager = new LocalBatchManager();
