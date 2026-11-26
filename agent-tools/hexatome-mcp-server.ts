#!/usr/bin/env node
/**
 * Hexatom Universal Document Intelligence — Local MCP (Model Context Protocol) stdio server.
 * Plug this directly into Antigravity or any MCP-compatible coding agent so the agent can
 * inspect .mdb/.sqlite/.xlsx/.csv/.rtf files and run deterministic 100,000+ row conversions
 * using the single authoritative converter/ engine.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import {
  convertText,
  ENGINE_VERSION,
  extractDocumentFromBuffer,
  inspectMdbBuffer,
  listProfiles,
  readMdbTableChunk,
} from '../converter/index';
import type { ConversionMode, LegacyFontProfileId } from '../converter/types';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOL_DEFINITIONS = [
  {
    name: 'hexatome_inspect_file',
    description:
      'Inspect a local .mdb, .accdb, .sqlite, .xlsx, .csv, or .rtf file in read-only mode. Returns tables/sheets, exact row counts, columns, detected encoding, and sample rows.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute or workspace-relative path to the source file.' },
        mdbPassword: { type: 'string', description: 'Optional password for encrypted Access .mdb files.' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'hexatome_convert_text',
    description:
      'Deterministically convert a raw RTF or legacy-font text string (DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi) into normalized Unicode with warnings and SHA-256 provenance.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Raw RTF or legacy-font string.' },
        legacyFont: {
          type: 'string',
          enum: ['auto', 'devlys-020', 'devlys-010', 'kruti-dev-010', 'myanmar-zawgyi', 'unicode-devanagari', 'preserve-raw'],
          default: 'auto',
        },
        mode: { type: 'string', enum: ['strict', 'readability'], default: 'strict' },
      },
      required: ['source'],
    },
  },
  {
    name: 'hexatome_convert_mdb_or_table',
    description:
      'Stream-convert 100,000+ (lakh-scale) rows from a Microsoft Access (.mdb/.accdb) table directly to UTF-8 CSV or JSONL on disk in bounded chunks, plus an audit report JSON. Read-only on source.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Path to the .mdb or .accdb database file.' },
        tableName: { type: 'string', description: 'Access table name to read.' },
        idColumn: { type: 'string', description: 'Primary record ID column to preserve.' },
        columns: {
          type: 'array',
          items: { type: 'string' },
          description: 'Text columns containing legacy-font or RTF data to convert.',
        },
        outputFile: { type: 'string', description: 'Destination path for converted UTF-8 CSV or JSONL.' },
        format: { type: 'string', enum: ['csv', 'jsonl', 'txt'], default: 'csv' },
        legacyFont: { type: 'string', default: 'auto' },
        mode: { type: 'string', enum: ['strict', 'readability'], default: 'strict' },
        mdbPassword: { type: 'string' },
      },
      required: ['filePath', 'tableName', 'outputFile'],
    },
  },
  {
    name: 'hexatome_list_profiles',
    description: 'List all versioned legacy-font mapping profiles, verification statuses, and coverage notes.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function handleToolCall(name: string, args: Record<string, unknown>) {
  if (name === 'hexatome_list_profiles') {
    const profiles = listProfiles().map(({ glyphMap, postRules, ...meta }) => ({
      ...meta,
      glyphEntries: glyphMap ? Object.keys(glyphMap).length : 0,
      postRules: postRules ? postRules.length : 0,
    }));
    return { profiles };
  }

  if (name === 'hexatome_convert_text') {
    const source = String(args.source ?? '');
    const legacyFont = (args.legacyFont as LegacyFontProfileId) || 'auto';
    const mode = (args.mode as ConversionMode) === 'readability' ? 'readability' : 'strict';
    const res = convertText(source, { legacyFont, mode });
    return {
      status: res.status,
      evidenceLabel: res.evidenceLabel,
      convertedText: res.convertedText,
      summary: res.summary,
      warnings: res.warnings,
      sourceSha256: res.metadata.sourceSha256,
      outputSha256: res.metadata.outputSha256,
    };
  }

  if (name === 'hexatome_inspect_file') {
    const filePath = path.resolve(String(args.filePath ?? ''));
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }
    const buf = new Uint8Array(fs.readFileSync(filePath));
    const extracted = await extractDocumentFromBuffer(
      buf,
      path.basename(filePath),
      'auto',
      typeof args.mdbPassword === 'string' ? args.mdbPassword : undefined
    );
    return {
      filename: extracted.filename,
      format: extracted.format,
      supported: extracted.supported,
      unsupportedReason: extracted.unsupportedReason,
      detectedEncoding: extracted.detectedEncoding,
      warnings: extracted.warnings,
      tablesOrSheets: extracted.tabular?.sheetsOrTables.map((t) => ({
        name: t.name,
        rowCount: t.rowCount,
        columns: t.columns,
        samplePreview: t.sampleRows.slice(0, 5),
      })),
    };
  }

  if (name === 'hexatome_convert_mdb_or_table') {
    const filePath = path.resolve(String(args.filePath ?? ''));
    const outputFile = path.resolve(String(args.outputFile ?? ''));
    const tableName = String(args.tableName ?? '');
    const format = (args.format === 'jsonl' || args.format === 'txt' ? args.format : 'csv') as 'csv' | 'jsonl' | 'txt';
    const legacyFont = (args.legacyFont as LegacyFontProfileId) || 'auto';
    const mode = (args.mode as ConversionMode) === 'readability' ? 'readability' : 'strict';
    const mdbPassword = typeof args.mdbPassword === 'string' ? args.mdbPassword : undefined;

    if (!fs.existsSync(filePath)) {
      throw new Error(`Source MDB file not found: ${filePath}`);
    }

    const buf = new Uint8Array(fs.readFileSync(filePath));
    const preview = inspectMdbBuffer(buf, mdbPassword);
    const meta = preview.sheetsOrTables.find((t) => t.name === tableName);
    if (!meta) {
      throw new Error(
        `Table "${tableName}" not found. Available tables: ${preview.sheetsOrTables.map((t) => t.name).join(', ')}`
      );
    }

    const reqCols = Array.isArray(args.columns) ? args.columns.map(String) : [];
    const targetCols = reqCols.length > 0 ? reqCols.filter((c) => meta.columns.includes(c)) : meta.columns;
    const idCol =
      typeof args.idColumn === 'string' && meta.columns.includes(args.idColumn)
        ? args.idColumn
        : meta.columns[0];
    const readCols = Array.from(new Set([...(idCol ? [idCol] : []), ...targetCols]));

    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    const stream = fs.createWriteStream(outputFile, { encoding: 'utf8' });
    if (format === 'csv') {
      stream.write('\uFEFFrecord_id,column,status,warnings_count,original_value,converted_unicode\r\n');
    }

    const chunkSize = 1000;
    let processedCells = 0;
    let warningCells = 0;
    let failedCells = 0;
    const startMs = performance.now();

    for (let offset = 0; offset < meta.rowCount; offset += chunkSize) {
      const chunk = readMdbTableChunk(buf, tableName, offset, chunkSize, readCols, mdbPassword);
      for (let i = 0; i < chunk.rows.length; i++) {
        const row = chunk.rows[i];
        const recordId = idCol ? String(row[idCol] ?? `row_${offset + i + 1}`) : `row_${offset + i + 1}`;
        for (const col of targetCols) {
          const rawVal = String(row[col] ?? '');
          try {
            const conv = convertText(rawVal, {
              legacyFont,
              mode,
              includeCandidates: false,
            });
            processedCells++;
            if (conv.warnings.length > 0) warningCells++;
            if (format === 'csv') {
              stream.write(
                [recordId, col, conv.status, conv.warnings.length, rawVal, conv.convertedText]
                  .map(csvCell)
                  .join(',') + '\r\n'
              );
            } else if (format === 'jsonl') {
              stream.write(
                JSON.stringify({
                  record_id: recordId,
                  column: col,
                  status: conv.status,
                  warnings_count: conv.warnings.length,
                  original_value: rawVal,
                  converted_unicode: conv.convertedText,
                }) + '\n'
              );
            } else {
              stream.write(`[${recordId} | ${col}] ${conv.convertedText}\n`);
            }
          } catch {
            failedCells++;
          }
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      stream.end(() => resolve());
      stream.on('error', reject);
    });

    const reportPath = `${outputFile}.audit_report.json`;
    const durationMs = Math.round(performance.now() - startMs);
    const report = {
      reportType: 'Hexatom MCP Streaming MDB Conversion Audit',
      engineVersion: ENGINE_VERSION,
      sourceFile: path.basename(filePath),
      sourceSha256: crypto.createHash('sha256').update(buf).digest('hex'),
      tableName,
      totalRows: meta.rowCount,
      convertedCells: processedCells,
      warningCells,
      failedCells,
      durationMs,
      outputFile,
      completedAtUtc: new Date().toISOString(),
    };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    return { ...report, reportPath };
  }

  throw new Error(`Unknown tool: ${name}`);
}

function sendResponse(id: string | number | null | undefined, result?: unknown, error?: { code: number; message: string }) {
  if (id === undefined) return;
  const payload = error
    ? { jsonrpc: '2.0', id, error }
    : { jsonrpc: '2.0', id, result };
  process.stdout.write(JSON.stringify(payload) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req: JsonRpcRequest;
  try {
    req = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    sendResponse(null, undefined, { code: -32700, message: 'Parse error' });
    return;
  }

  try {
    if (req.method === 'initialize') {
      sendResponse(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'hexatome-converter', version: ENGINE_VERSION },
      });
    } else if (req.method === 'notifications/initialized') {
      return;
    } else if (req.method === 'tools/list') {
      sendResponse(req.id, { tools: TOOL_DEFINITIONS });
    } else if (req.method === 'tools/call') {
      const toolName = String(req.params?.name ?? '');
      const toolArgs = (req.params?.arguments as Record<string, unknown>) ?? {};
      const output = await handleToolCall(toolName, toolArgs);
      sendResponse(req.id, {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      });
    } else {
      sendResponse(req.id, undefined, { code: -32601, message: `Method not found: ${req.method}` });
    }
  } catch (err) {
    sendResponse(req.id, undefined, {
      code: -32000,
      message: err instanceof Error ? err.message : String(err),
    });
  }
});
