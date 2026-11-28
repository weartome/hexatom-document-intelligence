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
  BatchFileResult,
  BatchJob,
  ConversionMode,
  LegacyFontProfileId,
  SourceEncodingOption,
  SourceFormat,
} from '../types';

export interface BatchMetadataCsvRow {
  originalFileName: string;
  detectedEncoding: string;
  finalConversionTimestamp: string;
  detectedFontProfile: string;
  containerFormat: string;
  status: string;
  totalRecords: number;
  convertedRecords: number;
  warningRecords: number;
  failedRecords: number;
  durationMs: number;
}

export interface BatchMetadataCsvExport {
  filename: string;
  mimeType: string;
  content: string;
  rows: BatchMetadataCsvRow[];
}

export interface BatchPreviewLine {
  lineNumber: number;
  rawLegacy: string;
  predictedUnicode: string;
  changed: boolean;
}

export interface BatchPreprocessPreviewOptions {
  legacyFont?: LegacyFontProfileId;
  sourceEncoding?: SourceEncodingOption;
  mode?: ConversionMode;
  maxLines?: number;
  sheetOrTable?: string;
  mdbPassword?: string;
}

export interface BatchPreprocessPreviewResult {
  filename: string;
  format: SourceFormat;
  detectedEncoding: string;
  detectedFontProfile: string;
  evidenceLabel: string;
  totalLinesInDocument: number;
  previewedLineCount: number;
  maxLines: number;
  truncated: boolean;
  changedLineCount: number;
  warnings: string[];
  rawRtfLines?: string[];
  lines: BatchPreviewLine[];
}

function escapeCsvCell(value: string | number | null | undefined): string {
  let str = String(value ?? '');
  // Guard against spreadsheet formula injection when opened in Excel/LibreOffice
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function resolveFileDetectedEncoding(file: BatchFileResult, job: BatchJob): string {
  if (file.detectedEncoding && file.detectedEncoding.trim()) {
    return file.detectedEncoding.trim();
  }
  for (const log of file.logs) {
    const m = log.message.match(/encoding=([^,\s)]+)/i);
    if (m && m[1]) return m[1];
  }
  return job.options?.sourceEncoding || 'auto';
}

function resolveFileFinalTimestamp(file: BatchFileResult, job: BatchJob): string {
  if (file.convertedAtUtc && file.convertedAtUtc.trim()) {
    return file.convertedAtUtc;
  }
  for (let i = file.logs.length - 1; i >= 0; i--) {
    if (file.logs[i].stage === 'complete' && file.logs[i].timestampUtc) {
      return file.logs[i].timestampUtc;
    }
  }
  return job.completedAtUtc || job.updatedAtUtc || job.createdAtUtc;
}

/**
 * Generates an RFC-4180 UTF-8 CSV containing original file name, detected encoding,
 * final conversion timestamp, and per-item processing diagnostics for every file in a batch job.
 */
export function buildBatchMetadataCsv(job: BatchJob): BatchMetadataCsvExport {
  const rows: BatchMetadataCsvRow[] = job.files.map((file) => ({
    originalFileName: file.filename,
    detectedEncoding: resolveFileDetectedEncoding(file, job),
    finalConversionTimestamp: resolveFileFinalTimestamp(file, job),
    detectedFontProfile: file.detectedFont || 'auto',
    containerFormat: (file.format || 'unknown').toUpperCase(),
    status: file.status,
    totalRecords: file.totalRecords,
    convertedRecords: file.convertedRecords,
    warningRecords: file.warningRecords,
    failedRecords: file.failedRecords,
    durationMs: file.durationMs,
  }));

  const headers = [
    'original_file_name',
    'detected_encoding',
    'final_conversion_timestamp',
    'detected_font_profile',
    'container_format',
    'status',
    'total_records',
    'converted_records',
    'warning_records',
    'failed_records',
    'duration_ms',
  ];

  const lines = [
    headers.join(','),
    ...rows.map((r) =>
      [
        escapeCsvCell(r.originalFileName),
        escapeCsvCell(r.detectedEncoding),
        escapeCsvCell(r.finalConversionTimestamp),
        escapeCsvCell(r.detectedFontProfile),
        escapeCsvCell(r.containerFormat),
        escapeCsvCell(r.status),
        escapeCsvCell(r.totalRecords),
        escapeCsvCell(r.convertedRecords),
        escapeCsvCell(r.warningRecords),
        escapeCsvCell(r.failedRecords),
        escapeCsvCell(r.durationMs),
      ].join(',')
    ),
  ];

  const safeJobId = job.id.replace(/[^a-zA-Z0-9._-]/g, '_');
  return {
    filename: `hexatom_batch_metadata_${safeJobId}.csv`,
    mimeType: 'text/csv; charset=utf-8',
    // Prefix UTF-8 BOM so Excel displays non-ASCII filenames/encodings cleanly
    content: `\uFEFF${lines.join('\r\n')}\r\n`,
    rows,
  };
}

function splitDocumentLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

/**
 * Generates a side-by-side pre-processing preview of the first N lines (default 50)
 * of a queued batch document: raw legacy format vs predicted Unicode output.
 */
export async function buildBatchPreprocessPreview(
  buffer: Uint8Array,
  filename: string,
  options: BatchPreprocessPreviewOptions = {}
): Promise<BatchPreprocessPreviewResult> {
  const maxLines = Math.max(1, Math.min(options.maxLines ?? 50, 100));
  const legacyFont: LegacyFontProfileId = options.legacyFont ?? 'auto';
  const sourceEncoding: SourceEncodingOption = options.sourceEncoding ?? 'auto';
  const mode: ConversionMode = options.mode ?? 'strict';

  const extracted = await extractDocumentFromBuffer(
    buffer,
    filename,
    sourceEncoding,
    options.mdbPassword
  );

  if (!extracted.supported) {
    return {
      filename,
      format: extracted.format,
      detectedEncoding: extracted.detectedEncoding,
      detectedFontProfile: 'Unsupported',
      evidenceLabel: 'Unsupported format',
      totalLinesInDocument: 0,
      previewedLineCount: 0,
      maxLines,
      truncated: false,
      changedLineCount: 0,
      warnings: [extracted.unsupportedReason || 'Unsupported file format for preview.'],
      lines: [],
    };
  }

  // Tabular containers (.xlsx, .xls, .mdb, .sqlite): preview first 50 rows side-by-side
  if (
    extracted.format === 'xlsx' ||
    extracted.format === 'xls' ||
    extracted.format === 'mdb' ||
    extracted.format === 'sqlite'
  ) {
    let columns: string[] = [];
    let rows: Array<Record<string, unknown>> = [];
    let totalRowCount = 0;

    if (extracted.format === 'xlsx' || extracted.format === 'xls') {
      const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: true });
      const sheetName =
        options.sheetOrTable && wb.SheetNames.includes(options.sheetOrTable)
          ? options.sheetOrTable
          : wb.SheetNames[0];
      if (sheetName) {
        const allRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
          defval: '',
          raw: false,
        });
        totalRowCount = allRows.length;
        columns = allRows.length > 0 ? Object.keys(allRows[0]) : [];
        rows = allRows.slice(0, maxLines);
      }
    } else if (extracted.format === 'mdb') {
      const inspected = inspectMdbBuffer(buffer, options.mdbPassword);
      const table =
        (options.sheetOrTable &&
          inspected.sheetsOrTables.find((t) => t.name === options.sheetOrTable)) ||
        inspected.sheetsOrTables[0];
      if (table) {
        totalRowCount = table.rowCount;
        columns = table.columns;
        const chunk = readMdbTableChunk(buffer, table.name, 0, maxLines, columns, options.mdbPassword);
        rows = chunk.rows;
      }
    } else if (extracted.format === 'sqlite') {
      const tableName = options.sheetOrTable || extracted.tabular?.sheetsOrTables[0]?.name;
      if (tableName) {
        const res = await readSqliteTableRows(buffer, tableName);
        totalRowCount = res.rows.length;
        columns = res.columns;
        rows = res.rows.slice(0, maxLines);
      }
    }

    const detectedFonts = new Set<string>();
    const previewLines: BatchPreviewLine[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rawCells: string[] = [];
      const convertedCells: string[] = [];
      for (const col of columns) {
        const rawVal = String(row[col] ?? '');
        rawCells.push(rawVal);
        if (rawVal.trim().length > 0) {
          const conv = convertText(rawVal, {
            legacyFont,
            sourceEncoding,
            mode,
            includeCandidates: false,
            filename: `${filename}#row${i + 1}:${col}`,
          });
          convertedCells.push(conv.convertedText);
          const font = conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile;
          if (font && font !== 'english-ascii') detectedFonts.add(font);
        } else {
          convertedCells.push('');
        }
      }
      const rawLegacy = rawCells.join(' | ');
      const predictedUnicode = convertedCells.join(' | ');
      previewLines.push({
        lineNumber: i + 1,
        rawLegacy,
        predictedUnicode,
        changed: rawLegacy !== predictedUnicode,
      });
    }

    return {
      filename,
      format: extracted.format,
      detectedEncoding: extracted.detectedEncoding,
      detectedFontProfile:
        Array.from(detectedFonts).slice(0, 3).join(', ') ||
        (legacyFont !== 'auto' ? legacyFont : 'english-ascii'),
      evidenceLabel: `${extracted.format.toUpperCase()} tabular preview (${columns.length} columns)`,
      totalLinesInDocument: totalRowCount,
      previewedLineCount: previewLines.length,
      maxLines,
      truncated: totalRowCount > maxLines,
      changedLineCount: previewLines.filter((l) => l.changed).length,
      warnings: extracted.warnings,
      lines: previewLines,
    };
  }

  // Delimited CSV/TSV: convert each cell per line so headers/columns align cleanly
  if (extracted.format === 'csv' || extracted.format === 'tsv') {
    const allRawLines = splitDocumentLines(extracted.rawText);
    const sliceRaw = allRawLines.slice(0, maxLines);
    const delimiter = extracted.format === 'tsv' ? '\t' : ',';
    const parsed = parseDelimitedText(sliceRaw.join('\n'), delimiter);
    const detectedFonts = new Set<string>();
    const previewLines: BatchPreviewLine[] = [];

    // Line 1 is header row
    if (sliceRaw.length > 0) {
      previewLines.push({
        lineNumber: 1,
        rawLegacy: sliceRaw[0],
        predictedUnicode: sliceRaw[0],
        changed: false,
      });
    }

    for (let i = 0; i < parsed.rows.length && previewLines.length < maxLines; i++) {
      const rowObj = parsed.rows[i];
      const rawLine = sliceRaw[i + 1] ?? parsed.columns.map((c) => String(rowObj[c] ?? '')).join(delimiter);
      const convertedVals = parsed.columns.map((col) => {
        const val = String(rowObj[col] ?? '');
        if (!val.trim()) return val;
        const conv = convertText(val, {
          legacyFont,
          sourceEncoding,
          mode,
          includeCandidates: false,
          filename: `${filename}#L${i + 2}:${col}`,
        });
        const font = conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile;
        if (font && font !== 'english-ascii') detectedFonts.add(font);
        return conv.convertedText.includes(delimiter)
          ? `"${conv.convertedText.replace(/"/g, '""')}"`
          : conv.convertedText;
      });
      const predictedUnicode = convertedVals.join(delimiter);
      previewLines.push({
        lineNumber: i + 2,
        rawLegacy: rawLine,
        predictedUnicode,
        changed: rawLine !== predictedUnicode,
      });
    }

    return {
      filename,
      format: extracted.format,
      detectedEncoding: extracted.detectedEncoding,
      detectedFontProfile:
        Array.from(detectedFonts).slice(0, 3).join(', ') ||
        (legacyFont !== 'auto' ? legacyFont : 'auto'),
      evidenceLabel: `${extracted.format.toUpperCase()} per-cell preview`,
      totalLinesInDocument: allRawLines.length,
      previewedLineCount: previewLines.length,
      maxLines,
      truncated: allRawLines.length > maxLines,
      changedLineCount: previewLines.filter((l) => l.changed).length,
      warnings: extracted.warnings,
      lines: previewLines,
    };
  }

  // RTF documents: run convertBuffer to extract true font-tagged runs and predicted Unicode
  if (extracted.format === 'rtf') {
    const conv = await convertBuffer(buffer, filename, {
      legacyFont,
      sourceEncoding,
      mode,
      includeCandidates: false,
    });
    const extractedLines = splitDocumentLines(conv.extractedText);
    const convertedLines = splitDocumentLines(conv.convertedText);
    const rawRtfLines = splitDocumentLines(conv.rawInput).slice(0, maxLines);
    const totalLines = Math.max(extractedLines.length, convertedLines.length);
    const count = Math.min(totalLines, maxLines);

    const lines: BatchPreviewLine[] = [];
    for (let i = 0; i < count; i++) {
      const rawLegacy = extractedLines[i] ?? '';
      const predictedUnicode = convertedLines[i] ?? '';
      lines.push({
        lineNumber: i + 1,
        rawLegacy,
        predictedUnicode,
        changed: rawLegacy !== predictedUnicode,
      });
    }

    const detectedFontProfile =
      conv.fontTable.length > 0
        ? conv.fontTable.map((f) => f.name).join(', ')
        : conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile ?? 'auto';

    return {
      filename,
      format: 'rtf',
      detectedEncoding: conv.metadata.detectedEncoding,
      detectedFontProfile,
      evidenceLabel: conv.evidenceLabel,
      totalLinesInDocument: totalLines,
      previewedLineCount: lines.length,
      maxLines,
      truncated: totalLines > maxLines,
      changedLineCount: lines.filter((l) => l.changed).length,
      warnings: conv.warnings.map((w) => w.message),
      rawRtfLines,
      lines,
    };
  }

  // Plain text, JSON, JSONL, HTML, MD, DOCX: preview line-by-line up to first 50 lines
  const allRawLines = splitDocumentLines(extracted.rawText);
  const sliceRaw = allRawLines.slice(0, maxLines);
  const detectedFonts = new Set<string>();
  const warnings = [...extracted.warnings];
  let evidenceLabel = 'Heuristic line preview';

  const lines: BatchPreviewLine[] = sliceRaw.map((rawLine, idx) => {
    if (!rawLine.trim()) {
      return { lineNumber: idx + 1, rawLegacy: rawLine, predictedUnicode: rawLine, changed: false };
    }
    const conv = convertText(rawLine, {
      legacyFont,
      sourceEncoding,
      mode,
      includeCandidates: false,
      filename: `${filename}#L${idx + 1}`,
    });
    evidenceLabel = conv.evidenceLabel;
    const font = conv.runs.find((r) => r.scriptClass !== 'control')?.mappingProfile;
    if (font && font !== 'english-ascii') detectedFonts.add(font);
    for (const w of conv.warnings) {
      if (warnings.length < 15 && !warnings.includes(w.message)) {
        warnings.push(w.message);
      }
    }
    return {
      lineNumber: idx + 1,
      rawLegacy: rawLine,
      predictedUnicode: conv.convertedText,
      changed: rawLine !== conv.convertedText,
    };
  });

  return {
    filename,
    format: extracted.format,
    detectedEncoding: extracted.detectedEncoding,
    detectedFontProfile:
      Array.from(detectedFonts).slice(0, 3).join(', ') ||
      (legacyFont !== 'auto' ? legacyFont : 'english-ascii'),
    evidenceLabel,
    totalLinesInDocument: allRawLines.length,
    previewedLineCount: lines.length,
    maxLines,
    truncated: allRawLines.length > maxLines,
    changedLineCount: lines.filter((l) => l.changed).length,
    warnings,
    lines,
  };
}
