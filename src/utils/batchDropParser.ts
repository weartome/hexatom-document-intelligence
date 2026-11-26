import type {
  BatchDirectoryStructure,
  BatchOutputFormat,
  SchemaColumnMapping,
  TabularPreview,
} from '../../converter/types';
import { inferColumnSampleClass, inferDefaultSchemaMappings } from './batchAnalytics';

export const MAX_BATCH_FILE_BYTES = 250 * 1024 * 1024; // 250 MB per-file safety limit

export const ACCEPTED_BATCH_EXTENSIONS = new Set([
  'mdb',
  'accdb',
  'xlsx',
  'xls',
  'csv',
  'tsv',
  'sqlite',
  'db',
  'rtf',
  'txt',
  'json',
  'jsonl',
  'docx',
  'zip',
]);

export const STRUCTURED_BATCH_EXTENSIONS = new Set([
  'mdb',
  'accdb',
  'xlsx',
  'xls',
  'csv',
  'tsv',
  'sqlite',
  'db',
  'json',
  'jsonl',
]);

export interface FileLikeMetadata {
  name: string;
  size: number;
}

export interface BinarySignatureResult {
  valid: boolean;
  signatureLabel: string;
  warning?: string;
}

export interface TableHeaderScanReport {
  tableName: string;
  rowCount: number;
  headerCount: number;
  convertibleCount: number;
  hasPrimaryKey: boolean;
  legacyDetectedColumns: string[];
  duplicateHeaders: string[];
  blankHeaders: number;
  mappings: SchemaColumnMapping[];
  priorityScore: number;
}

export interface TabularHeaderScanResult {
  recommendedTableName: string;
  totalTables: number;
  totalRows: number;
  totalHeaders: number;
  tables: TableHeaderScanReport[];
  mappingsByTable: Record<string, SchemaColumnMapping[]>;
}

export interface ChunkPlanEstimate {
  tier: 'standard' | 'large' | 'lakh-scale';
  recommendedChunkSize: number;
  estimatedPasses: number;
  memoryGuardLabel: string;
}

export interface QueuedBatchFile {
  id: string;
  file: File;
  filename: string;
  extension: string;
  byteSize: number;
  isStructured: boolean;
  status: 'parsing' | 'ready' | 'error';
  signatureLabel?: string;
  tabular?: TabularPreview;
  headerScan?: TabularHeaderScanResult;
  chunkPlan?: ChunkPlanEstimate;
  summaryText?: string;
  estimatedRows: number;
  error?: string;
}

export interface FileInspectionSummary {
  supported: boolean;
  unsupportedReason?: string;
  format: string;
  tabular?: TabularPreview;
  archiveEntryCount?: number;
}

export function getFileExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
}

/**
 * Estimates chunked execution parameters for large .mdb, .accdb, .xlsx, and CSV containers
 * so users immediately see how lakh-scale (100,000+ row) databases will be streamed safely.
 */
export function estimateLargeBatchChunkPlan(
  byteSize: number,
  rowCount: number,
  extension: string
): ChunkPlanEstimate {
  const ext = extension.toLowerCase();
  const isDatabase = ext === 'mdb' || ext === 'accdb' || ext === 'sqlite' || ext === 'db';
  const rows = Math.max(0, rowCount);

  if (rows >= 50000 || byteSize >= 50 * 1024 * 1024) {
    const chunkSize = isDatabase ? 1000 : 750;
    return {
      tier: 'lakh-scale',
      recommendedChunkSize: chunkSize,
      estimatedPasses: Math.max(1, Math.ceil(Math.max(1, rows) / chunkSize)),
      memoryGuardLabel: `Lakh-scale chunked (${chunkSize.toLocaleString()} rows/pass · read-only)`,
    };
  }

  if (rows >= 5000 || byteSize >= 5 * 1024 * 1024) {
    const chunkSize = 500;
    return {
      tier: 'large',
      recommendedChunkSize: chunkSize,
      estimatedPasses: Math.max(1, Math.ceil(Math.max(1, rows) / chunkSize)),
      memoryGuardLabel: `Chunked (${chunkSize} rows/pass · read-only)`,
    };
  }

  const chunkSize = 250;
  return {
    tier: 'standard',
    recommendedChunkSize: chunkSize,
    estimatedPasses: Math.max(1, Math.ceil(Math.max(1, rows) / chunkSize)),
    memoryGuardLabel: 'Standard in-memory pass',
  };
}

/**
 * Pure client-side binary magic-byte verification (reads at most 32 bytes, O(1) memory on 250MB files).
 * Detects Microsoft Access Jet/ACE (.mdb/.accdb), OOXML ZIP (.xlsx/.docx), OLE2 (.xls), and SQLite headers.
 */
export function detectBinarySignature(
  headerBytes: Uint8Array,
  extension: string
): BinarySignatureResult {
  const ext = extension.toLowerCase();
  if (headerBytes.length === 0) {
    return {
      valid: false,
      signatureLabel: 'Empty file',
      warning: 'File is 0 bytes and cannot be ingested.',
    };
  }

  const ascii = Array.from(headerBytes.slice(0, 32))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
    .join('');

  const isZip =
    headerBytes.length >= 4 &&
    headerBytes[0] === 0x50 &&
    headerBytes[1] === 0x4b &&
    (headerBytes[2] === 0x03 || headerBytes[2] === 0x05 || headerBytes[2] === 0x07);

  const isOle2 =
    headerBytes.length >= 4 &&
    headerBytes[0] === 0xd0 &&
    headerBytes[1] === 0xcf &&
    headerBytes[2] === 0x11 &&
    headerBytes[3] === 0xe0;

  const isJet = ascii.includes('Standard Jet DB');
  const isAce = ascii.includes('Standard ACE DB');
  const isSqlite = ascii.startsWith('SQLite format 3');

  if (ext === 'mdb' || ext === 'accdb') {
    if (isJet) return { valid: true, signatureLabel: 'Access Jet DB verified' };
    if (isAce) return { valid: true, signatureLabel: 'Access ACE DB verified' };
    return {
      valid: true,
      signatureLabel: 'Access container (unverified header)',
      warning: 'Header did not match Standard Jet/ACE signature; server parser will verify structure.',
    };
  }

  if (ext === 'xlsx') {
    if (isZip) return { valid: true, signatureLabel: 'OOXML .xlsx verified' };
    if (isOle2) {
      return {
        valid: true,
        signatureLabel: 'Legacy BIFF .xls container',
        warning: 'File has .xlsx extension but uses legacy OLE2 (.xls) binary container.',
      };
    }
    return {
      valid: true,
      signatureLabel: 'Workbook (unverified header)',
      warning: 'Workbook header did not match OOXML ZIP signature.',
    };
  }

  if (ext === 'xls') {
    if (isOle2) return { valid: true, signatureLabel: 'OLE2 .xls verified' };
    if (isZip) return { valid: true, signatureLabel: 'OOXML workbook' };
    return { valid: true, signatureLabel: 'Spreadsheet container' };
  }

  if (ext === 'sqlite' || ext === 'db') {
    if (isSqlite) return { valid: true, signatureLabel: 'SQLite 3 verified' };
    return {
      valid: true,
      signatureLabel: 'Database container',
      warning: 'File does not start with SQLite 3 magic header.',
    };
  }

  if (ext === 'zip' || ext === 'docx') {
    return {
      valid: true,
      signatureLabel: isZip ? `${ext.toUpperCase()} archive verified` : `${ext.toUpperCase()} file`,
    };
  }

  return { valid: true, signatureLabel: `${ext.toUpperCase() || 'TEXT'} text stream` };
}

/**
 * Pure utility that scans table/sheet headers across parsed .mdb, .accdb, .xlsx, .csv, or .sqlite files,
 * detects legacy Devanagari/Myanmar text columns, flags header anomalies (duplicates/blanks),
 * maps every header to the standard Hexatom conversion pipeline, and picks the best default table.
 */
export function scanAndMapTableHeaders(tabular: TabularPreview): TabularHeaderScanResult {
  const tables: TableHeaderScanReport[] = [];
  const mappingsByTable: Record<string, SchemaColumnMapping[]> = {};

  for (const sheet of tabular.sheetsOrTables) {
    const seen = new Set<string>();
    const duplicateHeaders: string[] = [];
    let blankHeaders = 0;

    for (const rawCol of sheet.columns) {
      const normalized = rawCol.trim();
      if (!normalized) {
        blankHeaders++;
        continue;
      }
      const key = normalized.toLowerCase();
      if (seen.has(key) && !duplicateHeaders.includes(normalized)) {
        duplicateHeaders.push(normalized);
      }
      seen.add(key);
    }

    const mappings = inferDefaultSchemaMappings(sheet.columns, sheet.sampleRows);
    mappingsByTable[sheet.name] = mappings;

    const legacyDetectedColumns: string[] = [];
    for (const col of sheet.columns) {
      const hint = inferColumnSampleClass(col, sheet.sampleRows);
      if (hint.detectedClass === 'legacy-text' || hint.detectedClass === 'dosage-symbol') {
        legacyDetectedColumns.push(col);
      }
    }

    const convertibleCount = mappings.filter(
      (m) =>
        m.targetField === 'clinical_notes' ||
        m.targetField === 'legacy_text' ||
        m.targetField === 'dosage_marker'
    ).length;
    const hasPrimaryKey = mappings.some((m) => m.targetField === 'record_id');

    const isSystemLikeTable = /^(msys|usys|sqlite_|_sys|lookup|meta)/i.test(sheet.name);
    const priorityScore =
      (isSystemLikeTable ? -500 : 0) +
      legacyDetectedColumns.length * 40 +
      convertibleCount * 15 +
      Math.min(sheet.rowCount, 50000) * 0.01 +
      (sheet.rowCount > 0 ? 10 : 0);

    tables.push({
      tableName: sheet.name,
      rowCount: sheet.rowCount,
      headerCount: sheet.columns.length,
      convertibleCount,
      hasPrimaryKey,
      legacyDetectedColumns,
      duplicateHeaders,
      blankHeaders,
      mappings,
      priorityScore,
    });
  }

  const ranked = [...tables].sort((a, b) => b.priorityScore - a.priorityScore);
  const recommendedTableName = ranked[0]?.tableName ?? tabular.sheetsOrTables[0]?.name ?? '';
  const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);
  const totalHeaders = tables.reduce((sum, t) => sum + t.headerCount, 0);

  return {
    recommendedTableName,
    totalTables: tables.length,
    totalRows,
    totalHeaders,
    tables,
    mappingsByTable,
  };
}

/**
 * Pure validation & deduplication helper for files dropped or selected into BatchWorkspace.
 */
export function validateDroppedFiles<T extends FileLikeMetadata>(
  incoming: T[],
  existing: T[] = [],
  maxBytes = MAX_BATCH_FILE_BYTES
): {
  accepted: T[];
  rejected: Array<{ name: string; reason: string }>;
} {
  const accepted: T[] = [];
  const rejected: Array<{ name: string; reason: string }> = [];
  const seen = new Set(existing.map((f) => `${f.name.toLowerCase()}::${f.size}`));

  for (const file of incoming) {
    const key = `${file.name.toLowerCase()}::${file.size}`;
    if (seen.has(key)) {
      continue;
    }
    if (file.size === 0) {
      rejected.push({
        name: file.name,
        reason: 'File is empty (0 bytes) and cannot be processed.',
      });
      continue;
    }
    if (file.size > maxBytes) {
      rejected.push({
        name: file.name,
        reason: `Exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB per-file safety limit (${formatFileSize(file.size)}).`,
      });
      continue;
    }
    seen.add(key);
    accepted.push(file);
  }

  return { accepted, rejected };
}

/**
 * Extracts table/sheet structure from dropped .mdb, .accdb, .xlsx, .csv, or .sqlite files
 * using O(1) client-side magic-byte inspection + server-side read-only schema extraction,
 * then scans and maps all table headers to the standard Hexatom conversion pipeline.
 */
export async function parseAndQueueBatchFiles(
  files: File[],
  inspectFn: (file: File, password?: string, signal?: AbortSignal) => Promise<FileInspectionSummary>,
  mdbPassword?: string,
  onProgress?: (completed: number, total: number, currentFilename: string) => void,
  signal?: AbortSignal
): Promise<QueuedBatchFile[]> {
  const results: QueuedBatchFile[] = [];

  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Header scan cancelled by user.', 'AbortError');
    }
    const file = files[i];
    onProgress?.(i, files.length, file.name);
    const ext = getFileExtension(file.name);
    const isStructured = STRUCTURED_BATCH_EXTENSIONS.has(ext);
    const id = `${file.name}_${file.size}_${i}`;

    // O(1) client-side header signature check (never loads full 250 MB file into memory)
    let sigResult: BinarySignatureResult = { valid: true, signatureLabel: `${ext.toUpperCase()} file` };
    try {
      if (typeof file.slice === 'function') {
        const headerSlice = await file.slice(0, 32).arrayBuffer();
        sigResult = detectBinarySignature(new Uint8Array(headerSlice), ext);
      }
    } catch {
      // Fallback safely if synthetic File in tests lacks slice/arrayBuffer
    }

    if (!sigResult.valid) {
      results.push({
        id,
        file,
        filename: file.name,
        extension: ext || 'file',
        byteSize: file.size,
        isStructured,
        status: 'error',
        signatureLabel: sigResult.signatureLabel,
        estimatedRows: 0,
        error: sigResult.warning || 'Invalid or empty file.',
      });
      continue;
    }

    if (!isStructured) {
      results.push({
        id,
        file,
        filename: file.name,
        extension: ext || 'file',
        byteSize: file.size,
        isStructured: false,
        status: 'ready',
        signatureLabel: sigResult.signatureLabel,
        chunkPlan: estimateLargeBatchChunkPlan(file.size, 1, ext),
        summaryText: ext === 'zip' ? 'ZIP archive (auto-extracted safely)' : 'Document queued',
        estimatedRows: 1,
      });
      continue;
    }

    try {
      const inspected = await inspectFn(file, mdbPassword, signal);
      if (signal?.aborted) {
        throw new DOMException('Header scan cancelled by user.', 'AbortError');
      }
      if (!inspected.supported) {
        results.push({
          id,
          file,
          filename: file.name,
          extension: ext,
          byteSize: file.size,
          isStructured: true,
          status: 'error',
          signatureLabel: sigResult.signatureLabel,
          estimatedRows: 0,
          error: inspected.unsupportedReason || `Unsupported format (${inspected.format}).`,
        });
        continue;
      }

      const headerScan = inspected.tabular ? scanAndMapTableHeaders(inspected.tabular) : undefined;
      const sheets = inspected.tabular?.sheetsOrTables ?? [];
      const totalRows = headerScan?.totalRows ?? sheets.reduce((sum, s) => sum + s.rowCount, 0);
      const recommendedTable = headerScan?.tables.find(
        (t) => t.tableName === headerScan.recommendedTableName
      );
      const chunkPlan = estimateLargeBatchChunkPlan(file.size, totalRows, ext);
      const unitLabel =
        ext === 'mdb' || ext === 'accdb' || ext === 'sqlite' || ext === 'db' ? 'table' : 'sheet';
      const summaryText =
        sheets.length > 0
          ? `${sheets.length} ${unitLabel}${sheets.length === 1 ? '' : 's'} · ${totalRows.toLocaleString()} rows · ${recommendedTable ? `${recommendedTable.headerCount} headers (${recommendedTable.convertibleCount} mapped)` : 'scanned'}`
          : 'Parsed ready';

      results.push({
        id,
        file,
        filename: file.name,
        extension: ext,
        byteSize: file.size,
        isStructured: true,
        status: 'ready',
        signatureLabel: sigResult.signatureLabel,
        tabular: inspected.tabular,
        headerScan,
        chunkPlan,
        summaryText,
        estimatedRows: totalRows,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      results.push({
        id,
        file,
        filename: file.name,
        extension: ext,
        byteSize: file.size,
        isStructured: true,
        status: 'error',
        signatureLabel: sigResult.signatureLabel,
        estimatedRows: 0,
        error: err instanceof Error ? err.message : 'Failed to parse file structure.',
      });
    }
  }

  onProgress?.(files.length, files.length, '');
  return results;
}

/**
 * Pure client-side preview matching the backend's safe directory + naming pattern resolver.
 */
export function previewResolvedBatchPath(params: {
  sourceName: string;
  namingPattern: string;
  directoryStructure: BatchDirectoryStructure;
  directoryPattern?: string;
  ext: BatchOutputFormat;
  tableName?: string;
}): string {
  const stem = params.sourceName.replace(/\.[^.]+$/, '') || 'sample_archive_records';
  const today = new Date().toISOString().slice(0, 10);
  const tableSeg = (params.tableName || 'Visits').replace(/[^a-zA-Z0-9._-]/g, '_');

  const safePattern = (params.namingPattern.trim() || '{stem}_unicode.{ext}')
    .replace(/\.\./g, '')
    .replace(/^\/+/, '');
  let rendered = safePattern
    .replace(/\{stem\}/gi, stem)
    .replace(/\{ext\}/gi, params.ext)
    .replace(/\{format\}/gi, params.ext)
    .replace(/\{date\}/gi, today)
    .replace(/\{table\}/gi, tableSeg)
    .replace(/\{jobId\}/gi, 'job_sample')
    .replace(/\{status\}/gi, 'completed');
  if (!rendered.toLowerCase().endsWith(`.${params.ext}`)) {
    rendered = `${rendered}.${params.ext}`;
  }

  if (params.directoryStructure === 'custom') {
    const rawDir = (params.directoryPattern || '{date}/{table}/{ext}')
      .replace(/\\/g, '/')
      .replace(/\{stem\}/gi, stem)
      .replace(/\{ext\}/gi, params.ext)
      .replace(/\{format\}/gi, params.ext)
      .replace(/\{date\}/gi, today)
      .replace(/\{table\}/gi, tableSeg)
      .replace(/\{jobId\}/gi, 'job_sample')
      .replace(/\{status\}/gi, 'completed');
    const cleanSegments = rawDir
      .split('/')
      .map((s) => s.replace(/\.\./g, '').replace(/[^a-zA-Z0-9._\-() ]/g, '_').trim())
      .filter((s) => s.length > 0 && s !== '.');
    return cleanSegments.length > 0 ? `${cleanSegments.join('/')}/${rendered}` : rendered;
  }

  if (params.directoryStructure === 'by_format') return `${params.ext}/${rendered}`;
  if (params.directoryStructure === 'by_status') return `completed/${rendered}`;
  if (params.directoryStructure === 'mirror_source') return `source_dir/${rendered}`;
  return rendered;
}
