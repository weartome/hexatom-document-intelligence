import JSZip from 'jszip';
import mammoth from 'mammoth';
import MDBReader from 'mdb-reader';
import initSqlJs from 'sql.js';
import * as XLSX from 'xlsx';
import { decodeBufferWithDetection, detectFileFormat } from '../detection/detector';
import type { SourceEncodingOption, SourceFormat, TabularPreview } from '../types';

export interface ExtractedDocumentFile {
  filename: string;
  format: SourceFormat;
  supported: boolean;
  unsupportedReason?: string;
  rawText: string;
  detectedEncoding: string;
  warnings: string[];
  tabular?: TabularPreview;
  archiveEntries?: Array<{ filename: string; buffer: Uint8Array }>;
}

const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB decompression guard (ZIP bomb defense)

/**
 * Simple RFC-4180 compliant CSV/TSV parser supporting quoted fields, embedded newlines,
 * and escaped double-quotes without external dependencies.
 */
export function parseDelimitedText(text: string, delimiter: ',' | '\t' = ','): {
  columns: string[];
  rows: Array<Record<string, string>>;
} {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
        i++;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
        i++;
      } else if (ch === '\r') {
        row.push(field);
        records.push(row);
        row = [];
        field = '';
        if (text[i + 1] === '\n') i += 2;
        else i++;
      } else if (ch === '\n') {
        row.push(field);
        records.push(row);
        row = [];
        field = '';
        i++;
      } else {
        field += ch;
        i++;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  const nonEmpty = records.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmpty.length === 0) {
    return { columns: [], rows: [] };
  }

  const columns = nonEmpty[0].map((c, idx) => c.trim() || `column_${idx + 1}`);
  const rows: Array<Record<string, string>> = [];
  for (let r = 1; r < nonEmpty.length; r++) {
    const obj: Record<string, string> = {};
    for (let c = 0; c < columns.length; c++) {
      obj[columns[c]] = nonEmpty[r][c] ?? '';
    }
    rows.push(obj);
  }
  return { columns, rows };
}

/**
 * Strips script/style blocks and HTML tags safely for plain-text inspection without executing scripts.
 */
export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])[^>]*>/gi, '\n')
    .replace(/<td[^>]*>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null;
function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs();
  }
  return sqlJsPromise;
}

/**
 * Opens an uploaded SQLite database strictly in read-only memory (never mutates source file).
 */
export async function inspectSqliteBuffer(buffer: Uint8Array): Promise<TabularPreview> {
  const SQL = await getSqlJs();
  const db = new SQL.Database(buffer);
  const sheetsOrTables: TabularPreview['sheetsOrTables'] = [];
  const warnings: string[] = [
    'Opened SQLite snapshot in read-only memory mode. Original database file is never modified.',
  ];

  try {
    const tablesRes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    );
    const tableNames =
      tablesRes.length > 0 ? tablesRes[0].values.map((v) => String(v[0])) : [];

    for (const tableName of tableNames) {
      // Safe quoted identifier (escape double-quotes inside identifier)
      const safeIdent = `"${tableName.replace(/"/g, '""')}"`;
      const countRes = db.exec(`SELECT COUNT(*) FROM ${safeIdent}`);
      const rowCount = countRes.length > 0 ? Number(countRes[0].values[0][0]) : 0;

      const sampleRes = db.exec(`SELECT * FROM ${safeIdent} LIMIT 100`);
      const columns = sampleRes.length > 0 ? sampleRes[0].columns : [];
      const sampleRows: Array<Record<string, unknown>> = [];

      if (sampleRes.length > 0) {
        for (const vals of sampleRes[0].values) {
          const obj: Record<string, unknown> = {};
          columns.forEach((col, idx) => {
            const val = vals[idx];
            obj[col] = val instanceof Uint8Array ? `[BLOB ${val.length} bytes]` : val;
          });
          sampleRows.push(obj);
        }
      }

      sheetsOrTables.push({
        name: tableName,
        columns,
        rowCount,
        sampleRows,
      });
    }
  } finally {
    db.close();
  }

  return { format: 'sqlite', sheetsOrTables, warnings };
}

/**
 * Streams/reads all rows from a selected SQLite table in read-only memory.
 */
export async function readSqliteTableRows(
  buffer: Uint8Array,
  tableName: string,
  maxRows = 100000
): Promise<{ columns: string[]; rows: Array<Record<string, unknown>> }> {
  const SQL = await getSqlJs();
  const db = new SQL.Database(buffer);
  try {
    // Verify tableName exists in sqlite_master before querying (blocks SQL injection)
    const validTablesRes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    );
    const validTables = new Set(
      validTablesRes.length > 0 ? validTablesRes[0].values.map((v) => String(v[0])) : []
    );
    if (!validTables.has(tableName)) {
      throw new Error(`Table "${tableName}" not found in SQLite database.`);
    }
    const safeIdent = `"${tableName.replace(/"/g, '""')}"`;
    const res = db.exec(`SELECT * FROM ${safeIdent} LIMIT ${Math.min(Math.max(1, maxRows), 500000)}`);
    if (res.length === 0) return { columns: [], rows: [] };
    const columns = res[0].columns;
    const rows = res[0].values.map((vals) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, idx) => {
        const val = vals[idx];
        obj[col] = val instanceof Uint8Array ? `[BLOB ${val.length} bytes]` : val;
      });
      return obj;
    });
    return { columns, rows };
  } finally {
    db.close();
  }
}

function normalizeDbCellValue(val: unknown): unknown {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (val instanceof Uint8Array || Buffer.isBuffer(val)) {
    return `[BLOB ${val.length} bytes]`;
  }
  return val;
}

/**
 * Inspects a Microsoft Access (.mdb / .accdb) database strictly in read-only memory.
 * Never modifies or locks the original clinic database file.
 */
export function inspectMdbBuffer(buffer: Uint8Array, password?: string): TabularPreview {
  const nodeBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const reader = new MDBReader(nodeBuf, password ? { password } : undefined);
  const tableNames = reader.getTableNames({ normalTables: true, systemTables: false, linkedTables: false });
  const sheetsOrTables: TabularPreview['sheetsOrTables'] = [];
  const warnings: string[] = [
    'Opened Microsoft Access (.mdb/.accdb) snapshot in read-only memory via Jet/ACE reader. Original database is never modified.',
  ];

  for (const tableName of tableNames) {
    try {
      const table = reader.getTable(tableName);
      const columns = table.getColumnNames();
      const rowCount = table.rowCount;
      const rawSample = table.getData({ rowOffset: 0, rowLimit: 100 });
      const sampleRows = rawSample.map((row) => {
        const clean: Record<string, unknown> = {};
        for (const col of columns) {
          clean[col] = normalizeDbCellValue((row as Record<string, unknown>)[col]);
        }
        return clean;
      });

      sheetsOrTables.push({
        name: tableName,
        columns,
        rowCount,
        sampleRows,
      });
    } catch (err) {
      warnings.push(
        `Could not preview Access table "${tableName}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return { format: 'mdb', sheetsOrTables, warnings };
}

/**
 * Reads a bounded chunk of rows from a Microsoft Access (.mdb/.accdb) table so 100,000+ (lakh-scale)
 * visit tables can be processed safely in chunks without freezing memory.
 */
export function readMdbTableChunk(
  buffer: Uint8Array,
  tableName: string,
  rowOffset: number,
  rowLimit: number,
  selectedColumns?: string[],
  password?: string
): { columns: string[]; totalRowCount: number; rows: Array<Record<string, unknown>> } {
  const nodeBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const reader = new MDBReader(nodeBuf, password ? { password } : undefined);
  const validTables = reader.getTableNames({ normalTables: true, systemTables: false, linkedTables: false });
  if (!validTables.includes(tableName)) {
    throw new Error(`Table "${tableName}" not found in Access database.`);
  }
  const table = reader.getTable(tableName);
  const allColumns = table.getColumnNames();
  const colsToRead =
    selectedColumns && selectedColumns.length > 0
      ? selectedColumns.filter((c) => allColumns.includes(c))
      : allColumns;

  const rawRows = table.getData({
    columns: colsToRead.length > 0 ? colsToRead : undefined,
    rowOffset: Math.max(0, rowOffset),
    rowLimit: Math.max(1, rowLimit),
  });

  const rows = rawRows.map((row) => {
    const clean: Record<string, unknown> = {};
    for (const col of colsToRead) {
      clean[col] = normalizeDbCellValue((row as Record<string, unknown>)[col]);
    }
    return clean;
  });

  return {
    columns: allColumns,
    totalRowCount: table.rowCount,
    rows,
  };
}

/**
 * Safely inspects an uploaded ZIP archive with path-traversal rejection and ZIP-bomb caps.
 */
export async function extractSafeZipEntries(
  buffer: Uint8Array
): Promise<{ entries: Array<{ filename: string; buffer: Uint8Array }>; warnings: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const warnings: string[] = [];
  const entries: Array<{ filename: string; buffer: Uint8Array }> = [];
  let totalBytes = 0;

  const names = Object.keys(zip.files);
  if (names.length > MAX_ZIP_ENTRIES) {
    warnings.push(`Archive contains ${names.length} entries; capped at ${MAX_ZIP_ENTRIES} for memory safety.`);
  }

  for (const name of names.slice(0, MAX_ZIP_ENTRIES)) {
    const file = zip.files[name];
    if (file.dir) continue;

    // Prevent path traversal (Zip Slip defense — inspect JSZip's raw unsafeOriginalName too!)
    const rawOriginal = (file as { unsafeOriginalName?: string }).unsafeOriginalName || name;
    const normalized = rawOriginal.replace(/\\/g, '/');
    const segments = normalized.split('/');
    if (
      normalized.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalized) ||
      segments.includes('..')
    ) {
      warnings.push(`Rejected unsafe archive path "${rawOriginal}" (path traversal protection).`);
      continue;
    }

    const data = await file.async('uint8array');
    totalBytes += data.length;
    if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      warnings.push('Archive exceeded 50 MB safe uncompressed limit (ZIP bomb guard); remaining entries skipped.');
      break;
    }

    entries.push({ filename: normalized, buffer: data });
  }

  return { entries, warnings };
}

/**
 * Unified container ingestion adapter for TXT, RTF, CSV, TSV, JSON, JSONL, HTML, MD,
 * DOCX, XLSX, XLS, SQLite, ZIP, and honest unsupported reporting for DOC/PDF/MDB.
 */
export async function extractDocumentFromBuffer(
  buffer: Uint8Array,
  filename: string,
  encodingOverride: SourceEncodingOption = 'auto',
  mdbPassword?: string
): Promise<ExtractedDocumentFile> {
  const magic = detectFileFormat(buffer, filename);

  if (!magic.supported) {
    return {
      filename,
      format: magic.format,
      supported: false,
      unsupportedReason: magic.reason,
      rawText: '',
      detectedEncoding: 'binary',
      warnings: [magic.reason ?? `Unsupported format: ${magic.format}`],
    };
  }

  if (magic.format === 'zip') {
    const { entries, warnings } = await extractSafeZipEntries(buffer);
    return {
      filename,
      format: 'zip',
      supported: true,
      rawText: entries.map((e) => e.filename).join('\n'),
      detectedEncoding: 'zip-archive',
      warnings,
      archiveEntries: entries,
    };
  }

  if (magic.format === 'docx') {
    const res = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
    const warnings = res.messages.map((m) => `DOCX parser: ${m.message}`);
    warnings.push(
      'DOCX raw text extraction preserves paragraph order; per-run font names inside XML <w:rPr> require explicit profile selection if legacy fonts were used.'
    );
    return {
      filename,
      format: 'docx',
      supported: true,
      rawText: res.value,
      detectedEncoding: 'utf-8 (ECMA-376 DOCX)',
      warnings,
    };
  }

  if (magic.format === 'xlsx' || magic.format === 'xls') {
    const workbook = XLSX.read(buffer, {
      type: 'array',
      cellDates: true,
      cellFormula: true,
      cellHTML: false,
      cellStyles: true,
    });
    const warnings: string[] = [
      'Formulas are preserved as text/cached values and never executed. Note: Spreadsheet cells with multiple inline font runs may lose cell-level font names in flat extraction; inspect uncertain columns before batch export.',
    ];
    const sheetsOrTables: TabularPreview['sheetsOrTables'] = [];
    const textParts: string[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
        raw: false,
      });
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      sheetsOrTables.push({
        name: sheetName,
        columns,
        rowCount: rows.length,
        sampleRows: rows.slice(0, 100),
        richTextNote: 'Multi-sheet Excel workbook parsed with header & cell-date preservation.',
      });
      textParts.push(`=== Sheet: ${sheetName} (${rows.length} rows) ===`);
      for (const row of rows.slice(0, 50)) {
        textParts.push(columns.map((c) => `${c}: ${String(row[c] ?? '')}`).join(' | '));
      }
    }

    return {
      filename,
      format: magic.format,
      supported: true,
      rawText: textParts.join('\n'),
      detectedEncoding: `spreadsheet (${magic.format.toUpperCase()})`,
      warnings,
      tabular: { format: magic.format, sheetsOrTables, warnings },
    };
  }

  if (magic.format === 'sqlite') {
    const tabular = await inspectSqliteBuffer(buffer);
    const previewLines = tabular.sheetsOrTables.map(
      (t) => `Table "${t.name}": ${t.rowCount} rows (${t.columns.join(', ')})`
    );
    return {
      filename,
      format: 'sqlite',
      supported: true,
      rawText: previewLines.join('\n'),
      detectedEncoding: 'sqlite3 (read-only)',
      warnings: tabular.warnings,
      tabular,
    };
  }

  if (magic.format === 'mdb') {
    const tabular = inspectMdbBuffer(buffer, mdbPassword);
    const previewLines = tabular.sheetsOrTables.map(
      (t) => `Access Table "${t.name}": ${t.rowCount.toLocaleString()} rows (${t.columns.join(', ')})`
    );
    return {
      filename,
      format: 'mdb',
      supported: true,
      rawText: previewLines.join('\n'),
      detectedEncoding: 'ms-access-jet (read-only)',
      warnings: tabular.warnings,
      tabular,
    };
  }

  // Text-based containers (RTF, TXT, CSV, TSV, JSON, JSONL, HTML, MD)
  const decoded = decodeBufferWithDetection(buffer, encodingOverride);
  const warnings = [...decoded.warnings];

  if (magic.format === 'csv' || magic.format === 'tsv') {
    const parsed = parseDelimitedText(decoded.text, magic.format === 'tsv' ? '\t' : ',');
    return {
      filename,
      format: magic.format,
      supported: true,
      rawText: decoded.text,
      detectedEncoding: decoded.detectedEncoding,
      warnings,
      tabular: {
        format: magic.format,
        sheetsOrTables: [
          {
            name: filename || 'default',
            columns: parsed.columns,
            rowCount: parsed.rows.length,
            sampleRows: parsed.rows.slice(0, 100),
          },
        ],
        warnings,
      },
    };
  }

  if (magic.format === 'json') {
    let tabular: TabularPreview | undefined;
    try {
      const parsed = JSON.parse(decoded.text);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const objectRows = arr.filter((item) => item && typeof item === 'object') as Array<Record<string, unknown>>;
      if (objectRows.length > 0) {
        const colSet = new Set<string>();
        objectRows.slice(0, 50).forEach((r) => Object.keys(r).forEach((k) => colSet.add(k)));
        tabular = {
          format: 'json',
          sheetsOrTables: [
            {
              name: 'json_records',
              columns: Array.from(colSet),
              rowCount: objectRows.length,
              sampleRows: objectRows.slice(0, 100),
            },
          ],
          warnings: [],
        };
      }
    } catch {
      warnings.push('JSON file could not be parsed cleanly; processed as raw text.');
    }
    return {
      filename,
      format: 'json',
      supported: true,
      rawText: decoded.text,
      detectedEncoding: decoded.detectedEncoding,
      warnings,
      tabular,
    };
  }

  if (magic.format === 'jsonl') {
    const lines = decoded.text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const objectRows: Array<Record<string, unknown>> = [];
    const colSet = new Set<string>();
    for (let idx = 0; idx < lines.length; idx++) {
      try {
        const obj = JSON.parse(lines[idx]);
        if (obj && typeof obj === 'object') {
          objectRows.push(obj as Record<string, unknown>);
          if (idx < 50) Object.keys(obj).forEach((k) => colSet.add(k));
        }
      } catch {
        warnings.push(`Invalid JSON on JSONL line ${idx + 1}.`);
      }
    }
    return {
      filename,
      format: 'jsonl',
      supported: true,
      rawText: decoded.text,
      detectedEncoding: decoded.detectedEncoding,
      warnings,
      tabular:
        objectRows.length > 0
          ? {
              format: 'jsonl',
              sheetsOrTables: [
                {
                  name: 'jsonl_records',
                  columns: Array.from(colSet),
                  rowCount: objectRows.length,
                  sampleRows: objectRows.slice(0, 100),
                },
              ],
              warnings,
            }
          : undefined,
    };
  }

  if (magic.format === 'html') {
    warnings.push('HTML tags and any embedded scripts/styles were stripped safely for text extraction.');
    return {
      filename,
      format: 'html',
      supported: true,
      rawText: stripHtmlToText(decoded.text),
      detectedEncoding: decoded.detectedEncoding,
      warnings,
    };
  }

  return {
    filename,
    format: magic.format,
    supported: true,
    rawText: decoded.text,
    detectedEncoding: decoded.detectedEncoding,
    warnings,
  };
}
