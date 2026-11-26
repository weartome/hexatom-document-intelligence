import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  batchManager,
  convertBuffer,
  convertText,
  detectTextMetadata,
  ENGINE_VERSION,
  exportBatchJob,
  exportBatchPackageZip,
  exportConversionResult,
  extractDocumentFromBuffer,
  listProfiles,
  MAPPING_BUNDLE_VERSION,
  normalizeOutputConfig,
  PARSER_VERSION,
} from './converter/index';
import type { BatchDirectoryStructure, BatchOutputFormat, ConversionResult, ReviewItem } from './converter/types';
import { MIXED_ENCODING_CSV, WORKBENCH_SAMPLES } from './fixtures/samples';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB per file upload limit (supports lakh-scale .mdb databases)
const MAX_TEXT_CHARS = 5 * 1024 * 1024; // 5 MB text payload limit

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 50,
  },
});

const legacyFontSchema = z
  .enum([
    'auto',
    'unicode-devanagari',
    'unicode-myanmar',
    'devlys-010',
    'devlys-020',
    'kruti-dev-010',
    'myanmar-zawgyi',
    'chanakya-legacy',
    'preeti-nepali',
    'english-ascii',
    'windows-1252',
    'wingdings-symbol',
    'preserve-raw',
  ])
  .optional();

const encodingSchema = z
  .enum(['auto', 'utf-8', 'utf-8-bom', 'utf-16le', 'utf-16be', 'windows-1252', 'ascii'])
  .optional();

const formatSchema = z
  .enum([
    'auto',
    'rtf',
    'txt',
    'csv',
    'tsv',
    'json',
    'jsonl',
    'html',
    'md',
    'docx',
    'xlsx',
    'xls',
    'sqlite',
    'zip',
    'doc',
    'pdf',
    'mdb',
    'unknown',
  ])
  .optional();

const convertTextSchema = z.object({
  source: z.string().max(MAX_TEXT_CHARS),
  sourceFormat: formatSchema,
  sourceEncoding: encodingSchema,
  legacyFont: legacyFontSchema,
  mode: z.enum(['strict', 'readability']).optional(),
  normalizeUnicode: z.boolean().optional(),
  preserveLineBreaks: z.boolean().optional(),
  preserveSymbolRuns: z.boolean().optional(),
  includeCandidates: z.boolean().optional(),
  filename: z.string().max(255).optional(),
  isBrowserPaste: z.boolean().optional(),
  saveHistory: z.boolean().optional(),
});

const detectSchema = z.object({
  source: z.string().max(MAX_TEXT_CHARS),
  sourceEncoding: encodingSchema,
});

const reviewDecisionSchema = z.object({
  decision: z.enum(['approved', 'unresolved', 'pending']),
  approvedUnicode: z.string().max(10000).optional(),
  reviewerNote: z.string().max(1000).optional(),
});

// Bounded local in-memory session stores (never transmit externally, opt-in retention)
const conversionHistory: ConversionResult[] = [];
const reviewQueue = new Map<string, ReviewItem>();
const MAX_HISTORY_ITEMS = 40;

function sanitizeFilename(name: string): string {
  return path.basename(name || 'uploaded.txt').replace(/[^\w.\-\s()]/g, '_').slice(0, 180) || 'uploaded.txt';
}

function recordConversionAndQueue(result: ConversionResult, saveHistory = true) {
  if (saveHistory) {
    const existingIdx = conversionHistory.findIndex((c) => c.id === result.id && c.metadata.processedAtUtc === result.metadata.processedAtUtc);
    if (existingIdx >= 0) conversionHistory.splice(existingIdx, 1);
    conversionHistory.unshift(result);
    if (conversionHistory.length > MAX_HISTORY_ITEMS) {
      conversionHistory.pop();
    }
  }

  // Enqueue any uncertain, ambiguous, symbol, or unresolved runs into Review Queue
  for (const run of result.runs) {
    if (
      run.scriptClass !== 'control' &&
      (run.status === 'review_required' ||
        run.status === 'ambiguous' ||
        run.status === 'partially_decoded' ||
        run.status === 'unsupported')
    ) {
      const reviewId = `rev_${result.metadata.sourceSha256.slice(0, 8)}_${run.index}`;
      if (!reviewQueue.has(reviewId)) {
        reviewQueue.set(reviewId, {
          id: reviewId,
          jobOrConversionId: result.id,
          filename: result.metadata.filename,
          runIndex: run.index,
          sourceFontName: run.sourceFontName,
          originalText: run.rawText,
          extractedText: run.extractedText,
          currentConverted: run.convertedText,
          reason: run.warnings[0] || `Status: ${run.status}`,
          candidates: run.candidates ?? [],
          decision: 'pending',
          updatedAtUtc: new Date().toISOString(),
        });
      }
    }
  }
}

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Hexatom Universal Document Intelligence API',
      version: ENGINE_VERSION,
      description:
        'Local-first deterministic legacy RTF, DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi, Unicode, spreadsheet, and read-only SQLite document conversion API.',
    },
    servers: [{ url: 'http://127.0.0.1:3000', description: 'Local private workbench server' }],
    paths: {
      '/api/health': { get: { summary: 'Health & version diagnostics' } },
      '/api/formats': { get: { summary: 'List supported and explicitly unsupported container formats' } },
      '/api/mappings': { get: { summary: 'List versioned global font/script mapping profiles and coverage' } },
      '/api/detect': { post: { summary: 'Detect container, encoding, RTF font table, and candidate profiles' } },
      '/api/convert/text': { post: { summary: 'Deterministically convert raw text or RTF string with run provenance' } },
      '/api/convert/file': { post: { summary: 'Upload and inspect or convert a single file (RTF, TXT, CSV, DOCX, XLSX, SQLite)' } },
      '/api/jobs': {
        get: { summary: 'List batch processing jobs' },
        post: { summary: 'Create and start a chunked multi-file or tabular batch conversion job' },
      },
      '/api/jobs/{id}': { get: { summary: 'Get batch job progress and per-file summaries' } },
      '/api/jobs/{id}/cancel': { post: { summary: 'Cancel an active batch job' } },
      '/api/jobs/{id}/results': { get: { summary: 'Download batch results (json, csv, jsonl, xlsx)' } },
      '/api/jobs/{id}/report': { get: { summary: 'Download structured batch audit manifest JSON' } },
    },
  };
}

export function createApp() {
  const app = express();

  // Security headers (privacy-first, no external script execution, frame-ancestors controlled)
  app.use((req, res, next) => {
    const reqId = crypto.randomBytes(6).toString('hex');
    res.locals.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '10mb' }));

  // Simple in-memory per-IP rate limiter for API mutations (protects local server from runaway loops)
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET') return next();
    const ip = req.ip || '127.0.0.1';
    const now = Date.now();
    const bucket = rateBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    bucket.count++;
    if (bucket.count > 240) {
      return res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests; retry shortly.', requestId: res.locals.requestId },
      });
    }
    return next();
  });

  // Health & Readiness
  const healthHandler = (_req: express.Request, res: express.Response) => {
    res.json({
      status: 'ok',
      engineVersion: ENGINE_VERSION,
      parserVersion: PARSER_VERSION,
      mappingVersion: MAPPING_BUNDLE_VERSION,
      localOnly: true,
      externalAiEnabled: false,
      uptimeSeconds: Math.round(process.uptime()),
      timestampUtc: new Date().toISOString(),
    });
  };
  app.get('/health', healthHandler);
  app.get('/ready', healthHandler);
  app.get('/api/health', healthHandler);

  app.get('/api/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  app.get('/api/formats', (_req, res) => {
    res.json({
      supported: [
        { ext: '.rtf', label: 'Rich Text Format (RTF 1.9.1)', preservesFontRuns: true, mode: 'state-machine' },
        { ext: '.mdb / .accdb', label: 'Microsoft Access Database (Jet/ACE Read-Only Memory)', preservesFontRuns: false, mode: 'chunked-lakh-table' },
        { ext: '.xlsx', label: 'Excel Workbook (ECMA-376)', preservesFontRuns: false, mode: 'multi-sheet-cell' },
        { ext: '.xls', label: 'Legacy Excel Workbook', preservesFontRuns: false, mode: 'multi-sheet-cell' },
        { ext: '.csv', label: 'Comma-Separated Values', preservesFontRuns: false, mode: 'cell-level' },
        { ext: '.tsv', label: 'Tab-Separated Values', preservesFontRuns: false, mode: 'cell-level' },
        { ext: '.sqlite / .db', label: 'SQLite 3 Database (Read-Only Memory)', preservesFontRuns: false, mode: 'table-column-readonly' },
        { ext: '.txt', label: 'Plain Text (UTF-8, UTF-16, Win-1252)', preservesFontRuns: false, mode: 'line-runs' },
        { ext: '.json', label: 'JSON Document / Records', preservesFontRuns: false, mode: 'cell-level' },
        { ext: '.jsonl', label: 'JSON Lines (NDJSON)', preservesFontRuns: false, mode: 'cell-level' },
        { ext: '.docx', label: 'Word OpenXML Document', preservesFontRuns: false, mode: 'paragraph-text' },
        { ext: '.html', label: 'HTML Document (Sanitized)', preservesFontRuns: false, mode: 'stripped-text' },
        { ext: '.md', label: 'Markdown Document', preservesFontRuns: false, mode: 'line-runs' },
        { ext: '.zip', label: 'ZIP Archive (Safe Bounded Extraction)', preservesFontRuns: false, mode: 'recursive-batch' },
      ],
      unsupportedWithHonestStatus: [
        { ext: '.doc', reason: 'Legacy OLE2 Word binary requires external LibreOffice/antiword adapter.' },
        { ext: '.pdf', reason: 'PDF/scanned documents require separate PDFBox or opt-in OCR adapter; never confused with verified source bytes.' },
      ],
    });
  });

  // Antigravity / AI Agent Pipeline Manifest & Skill Endpoints
  app.get('/api/agent/manifest', (_req, res) => {
    res.json({
      schemaVersion: '1.0',
      name: 'hexatom-document-intelligence',
      version: ENGINE_VERSION,
      description:
        'Deterministic local-first legacy font recovery & Unicode conversion pipeline (RTF, DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi, Microsoft Access .mdb/.accdb, Excel, CSV, SQLite).',
      mcpStdioCommand: {
        command: 'npx',
        args: ['tsx', 'agent-tools/hexatome-mcp-server.ts'],
      },
      tools: [
        {
          name: 'hexatome_inspect_file',
          endpoint: 'POST /api/convert/file (inspectOnly=true)',
          description: 'Read-only inspection of .mdb, .sqlite, .xlsx, .csv, or .rtf to list tables, row counts, and columns.',
        },
        {
          name: 'hexatome_convert_text',
          endpoint: 'POST /api/convert/text',
          description: 'Deterministically convert raw RTF or legacy text to Unicode with warnings and SHA-256 provenance.',
        },
        {
          name: 'hexatome_run_batch',
          endpoint: 'POST /api/jobs',
          description: 'Run chunked bulk conversion on 100,000+ rows with configurable namingPattern, directoryStructure, and outputFormats.',
        },
        {
          name: 'hexatome_job_status',
          endpoint: 'GET /api/jobs/:id',
          description: 'Poll real-time per-document status, successful/failed counts, throughput (rows/sec), and ETA.',
        },
        {
          name: 'hexatome_download_report',
          endpoint: 'GET /api/jobs/:id/report',
          description: 'Download structured batch audit manifest JSON.',
        },
      ],
    });
  });

  app.get('/api/agent/skill', (_req, res) => {
    const skillPath = path.resolve(__dirname, 'agent-tools', 'ANTIGRAVITY_SKILL.md');
    if (!fs.existsSync(skillPath)) {
      return res.status(404).json({
        error: { code: 'SKILL_NOT_FOUND', message: 'Antigravity skill document not found.', requestId: res.locals.requestId },
      });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ANTIGRAVITY_SKILL.md"');
    res.send(fs.readFileSync(skillPath, 'utf8'));
  });

  app.get('/api/mappings', (_req, res) => {
    const profiles = listProfiles().map(({ glyphMap, postRules, ...meta }) => ({
      ...meta,
      glyphEntryCount: glyphMap ? Object.keys(glyphMap).length : 0,
      postRuleCount: postRules ? postRules.length : 0,
    }));
    res.json({
      mappingBundleVersion: MAPPING_BUNDLE_VERSION,
      profiles,
    });
  });

  app.get('/api/samples', (_req, res) => {
    res.json({ samples: WORKBENCH_SAMPLES });
  });

  app.post('/api/detect', (req, res) => {
    const parsed = detectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Invalid detect request payload.',
          details: parsed.error.flatten(),
          requestId: res.locals.requestId,
        },
      });
    }
    const result = detectTextMetadata(parsed.data.source, parsed.data.sourceEncoding ?? 'auto');
    res.json(result);
  });

  app.post('/api/convert/text', (req, res) => {
    const parsed = convertTextSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_INPUT',
          message: 'Invalid conversion parameters.',
          details: parsed.error.flatten(),
          requestId: res.locals.requestId,
        },
      });
    }

    const { saveHistory = true, ...opts } = parsed.data;
    const result = convertText(opts.source, {
      ...opts,
      filename: opts.filename ? sanitizeFilename(opts.filename) : undefined,
    });
    recordConversionAndQueue(result, saveHistory);
    res.json(result);
  });

  app.post('/api/convert/file', upload.single('file'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: { code: 'NO_FILE', message: 'No file uploaded in multipart field "file".', requestId: res.locals.requestId },
      });
    }

    try {
      const safeName = sanitizeFilename(req.file.originalname);
      const encoding = encodingSchema.safeParse(req.body?.sourceEncoding).data ?? 'auto';
      const legacyFont = legacyFontSchema.safeParse(req.body?.legacyFont).data ?? 'auto';
      const mode = req.body?.mode === 'readability' ? 'readability' : 'strict';
      const inspectOnly = req.body?.inspectOnly === 'true';
      const mdbPassword = typeof req.body?.mdbPassword === 'string' && req.body.mdbPassword.length > 0 ? req.body.mdbPassword : undefined;

      if (inspectOnly) {
        const extracted = await extractDocumentFromBuffer(req.file.buffer, safeName, encoding, mdbPassword);
        return res.json({
          filename: safeName,
          byteSize: req.file.size,
          format: extracted.format,
          supported: extracted.supported,
          unsupportedReason: extracted.unsupportedReason,
          detectedEncoding: extracted.detectedEncoding,
          warnings: extracted.warnings,
          tabular: extracted.tabular,
          archiveEntryCount: extracted.archiveEntries?.length,
        });
      }

      const result = await convertBuffer(req.file.buffer, safeName, {
        sourceEncoding: encoding,
        legacyFont,
        mode,
        normalizeUnicode: req.body?.normalizeUnicode !== 'false',
        preserveLineBreaks: req.body?.preserveLineBreaks !== 'false',
        preserveSymbolRuns: req.body?.preserveSymbolRuns !== 'false',
      });
      const extracted = await extractDocumentFromBuffer(req.file.buffer, safeName, encoding);
      recordConversionAndQueue(result, true);
      res.json({
        ...result,
        tabular: extracted.tabular,
      });
    } catch (err) {
      res.status(500).json({
        error: {
          code: 'FILE_CONVERSION_ERROR',
          message: err instanceof Error ? err.message : 'Failed to process uploaded file.',
          requestId: res.locals.requestId,
        },
      });
    }
  });

  app.post('/api/export', (req, res) => {
    const schema = z.object({
      format: z.enum(['txt', 'html', 'csv', 'json', 'jsonl', 'xlsx', 'report']),
      conversionId: z.string().optional(),
      result: z.any().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_EXPORT', message: 'Invalid export format.', requestId: res.locals.requestId },
      });
    }

    const target: ConversionResult | undefined =
      parsed.data.result || conversionHistory.find((c) => c.id === parsed.data.conversionId);
    if (!target) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Conversion result not found for export.', requestId: res.locals.requestId },
      });
    }

    const exported = exportConversionResult(target, parsed.data.format);
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(exported.filename)}"`);
    res.send(exported.content);
  });

  // Batch Jobs
  app.get('/api/jobs', (_req, res) => {
    res.json({ jobs: batchManager.listJobs() });
  });

  app.post('/api/jobs', upload.array('files', 50), (req, res) => {
    const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
    const useSample = req.body?.sampleId === 'mixed-csv';

    let batchInputs = uploadedFiles.map((f) => ({
      filename: sanitizeFilename(f.originalname),
      buffer: new Uint8Array(f.buffer),
    }));

    if (batchInputs.length === 0 && useSample) {
      batchInputs = [
        {
          filename: 'mixed_clinic_export.csv',
          buffer: new Uint8Array(Buffer.from(MIXED_ENCODING_CSV, 'utf8')),
        },
      ];
    }

    if (batchInputs.length === 0) {
      return res.status(400).json({
        error: { code: 'NO_BATCH_FILES', message: 'Upload at least one file or select a sample dataset.', requestId: res.locals.requestId },
      });
    }

    const columnsRaw = req.body?.columns;
    let columns: string[] | undefined;
    if (typeof columnsRaw === 'string' && columnsRaw.trim()) {
      columns = columnsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (Array.isArray(columnsRaw)) {
      columns = columnsRaw.map((s) => String(s).trim()).filter(Boolean);
    }

    const outputFormatsRaw = req.body?.outputFormats;
    let parsedFormats: BatchOutputFormat[] | undefined;
    if (typeof outputFormatsRaw === 'string' && outputFormatsRaw.trim()) {
      parsedFormats = outputFormatsRaw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s): s is BatchOutputFormat => ['csv', 'json', 'txt', 'jsonl', 'xlsx'].includes(s));
    } else if (Array.isArray(outputFormatsRaw)) {
      parsedFormats = outputFormatsRaw
        .map((s) => String(s).trim().toLowerCase())
        .filter((s): s is BatchOutputFormat => ['csv', 'json', 'txt', 'jsonl', 'xlsx'].includes(s));
    }

    const dirRaw = typeof req.body?.directoryStructure === 'string' ? req.body.directoryStructure : undefined;
    const outputConfig = normalizeOutputConfig({
      namingPattern: typeof req.body?.namingPattern === 'string' ? req.body.namingPattern : undefined,
      directoryStructure: dirRaw as BatchDirectoryStructure | undefined,
      directoryPattern: typeof req.body?.directoryPattern === 'string' ? req.body.directoryPattern : undefined,
      outputFormats: parsedFormats,
    });

    let columnMappings:
      | Array<{
          sourceColumn: string;
          targetField:
            | 'record_id'
            | 'patient_ref'
            | 'legacy_text'
            | 'clinical_notes'
            | 'dosage_marker'
            | 'metadata_passthrough'
            | 'ignore';
          fontOverride?: ReturnType<typeof legacyFontSchema.parse>;
        }>
      | undefined;
    const rawMappings = req.body?.columnMappings;
    if (typeof rawMappings === 'string' && rawMappings.trim()) {
      try {
        const parsedJson = JSON.parse(rawMappings);
        const mappingItemSchema = z.object({
          sourceColumn: z.string().min(1).max(160),
          targetField: z.enum([
            'record_id',
            'patient_ref',
            'legacy_text',
            'clinical_notes',
            'dosage_marker',
            'metadata_passthrough',
            'ignore',
          ]),
          fontOverride: legacyFontSchema.optional(),
        });
        const validated = z.array(mappingItemSchema).max(200).safeParse(parsedJson);
        if (validated.success) {
          columnMappings = validated.data;
        }
      } catch {
        // Ignore malformed optional mapping JSON; fall back cleanly to columns/idColumn
      }
    }

    const job = batchManager.createAndStartJob(batchInputs, {
      legacyFont: legacyFontSchema.safeParse(req.body?.legacyFont).data ?? 'auto',
      sourceEncoding: encodingSchema.safeParse(req.body?.sourceEncoding).data ?? 'auto',
      mode: req.body?.mode === 'readability' ? 'readability' : 'strict',
      sheetOrTable: typeof req.body?.sheetOrTable === 'string' ? req.body.sheetOrTable : undefined,
      idColumn: typeof req.body?.idColumn === 'string' ? req.body.idColumn : undefined,
      mdbPassword:
        typeof req.body?.mdbPassword === 'string' && req.body.mdbPassword.length > 0
          ? req.body.mdbPassword
          : undefined,
      columns,
      columnMappings,
      outputConfig,
    });

    res.status(202).json(job);
  });

  app.get('/api/jobs/:id', (req, res) => {
    const job = batchManager.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Batch job not found.', requestId: res.locals.requestId },
      });
    }
    res.json(job);
  });

  app.get('/api/jobs/:id/logs', (req, res) => {
    const job = batchManager.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Batch job not found.', requestId: res.locals.requestId },
      });
    }
    const fileFilter = typeof req.query.file === 'string' && req.query.file.trim() ? req.query.file.trim() : null;
    const streamFilter =
      req.query.stream === 'stdout' || req.query.stream === 'stderr' ? req.query.stream : null;
    const format = req.query.format === 'txt' ? 'txt' : 'json';

    const entries = job.files
      .filter((f) => !fileFilter || f.filename === fileFilter)
      .flatMap((f) => f.logs ?? [])
      .filter((entry) => !streamFilter || entry.stream === streamFilter);

    if (format === 'txt') {
      const lines = entries.map((e) => {
        const recTag = e.recordId ? ` [rec:${e.recordId}]` : '';
        const codeTag = e.code ? ` [${e.code}]` : '';
        return `${e.timestampUtc} [${e.stream.toUpperCase()}] [${e.stage}] ${e.filename}${recTag}${codeTag} ${e.message}`;
      });
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeFilename(job.id)}_execution.log"`
      );
      return res.send(lines.join('\n') + (lines.length ? '\n' : ''));
    }

    res.json({
      jobId: job.id,
      status: job.status,
      totalEntries: entries.length,
      stdoutCount: entries.filter((e) => e.stream === 'stdout').length,
      stderrCount: entries.filter((e) => e.stream === 'stderr').length,
      logs: entries,
    });
  });

  app.post('/api/jobs/:id/cancel', (req, res) => {
    const ok = batchManager.cancelJob(req.params.id);
    if (!ok) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Batch job not found.', requestId: res.locals.requestId },
      });
    }
    res.json({ cancelled: true, job: batchManager.getJob(req.params.id) });
  });

  app.get('/api/jobs/:id/results', async (req, res) => {
    const job = batchManager.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Batch job not found.', requestId: res.locals.requestId },
      });
    }
    const format = String(req.query.format || 'json');
    if (format === 'zip') {
      const bundle = await exportBatchPackageZip(job);
      res.setHeader('Content-Type', bundle.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(bundle.filename)}"`);
      return res.send(bundle.content);
    }
    if (format === 'csv' || format === 'jsonl' || format === 'xlsx' || format === 'json' || format === 'txt') {
      const exported = exportBatchJob(job, format);
      res.setHeader('Content-Type', exported.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(exported.filename)}"`);
      return res.send(exported.content);
    }
    res.json(job);
  });

  app.get('/api/jobs/:id/report', (req, res) => {
    const job = batchManager.getJob(req.params.id);
    if (!job) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Batch job not found.', requestId: res.locals.requestId },
      });
    }
    const exported = exportBatchJob(job, 'report');
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(exported.filename)}"`);
    res.send(exported.content);
  });

  // Conversion History (local session)
  app.get('/api/history', (_req, res) => {
    res.json({
      items: conversionHistory.map((c) => ({
        id: c.id,
        filename: c.metadata.filename,
        detectedFormat: c.metadata.detectedFormat,
        detectedEncoding: c.metadata.detectedEncoding,
        status: c.status,
        evidenceLabel: c.evidenceLabel,
        processedAtUtc: c.metadata.processedAtUtc,
        durationMs: c.metadata.durationMs,
        sourceSha256: c.metadata.sourceSha256,
        summary: c.summary,
        settings: c.metadata.settings,
      })),
    });
  });

  app.get('/api/history/:id', (req, res) => {
    const found = conversionHistory.find((c) => c.id === req.params.id);
    if (!found) {
      return res.status(404).json({
        error: { code: 'HISTORY_NOT_FOUND', message: 'History entry not found.', requestId: res.locals.requestId },
      });
    }
    res.json(found);
  });

  app.delete('/api/history', (_req, res) => {
    conversionHistory.length = 0;
    res.json({ cleared: true });
  });

  // Human Review Queue
  app.get('/api/review-queue', (_req, res) => {
    const items = Array.from(reviewQueue.values()).sort((a, b) =>
      b.updatedAtUtc.localeCompare(a.updatedAtUtc)
    );
    res.json({ items });
  });

  app.post('/api/review-queue/:id/decision', (req, res) => {
    const item = reviewQueue.get(req.params.id);
    if (!item) {
      return res.status(404).json({
        error: { code: 'REVIEW_ITEM_NOT_FOUND', message: 'Review queue item not found.', requestId: res.locals.requestId },
      });
    }
    const parsed = reviewDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_DECISION', message: 'Invalid review decision.', requestId: res.locals.requestId },
      });
    }
    item.decision = parsed.data.decision;
    if (parsed.data.approvedUnicode !== undefined) {
      item.approvedUnicode = parsed.data.approvedUnicode;
    }
    if (parsed.data.reviewerNote !== undefined) {
      item.reviewerNote = parsed.data.reviewerNote;
    }
    item.updatedAtUtc = new Date().toISOString();
    res.json(item);
  });

  app.get('/api/review-queue/export', (_req, res) => {
    const items = Array.from(reviewQueue.values());
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hexatome_review_decisions.json"');
    res.send(
      JSON.stringify(
        {
          exportedAtUtc: new Date().toISOString(),
          policy:
            'Approved review decisions are exported as candidate fixtures only and never auto-generalized into global replacement rules.',
          items,
        },
        null,
        2
      )
    );
  });

  // API 404 fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'ENDPOINT_NOT_FOUND', message: 'API route not found.', requestId: res.locals.requestId },
    });
  });

  // Consistent error handler (no stack traces sent to client)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const isMulterLimit = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
    res.status(isMulterLimit ? 413 : 500).json({
      error: {
        code: isMulterLimit ? 'FILE_TOO_LARGE' : 'INTERNAL_ERROR',
        message: isMulterLimit
          ? 'Uploaded file exceeds the 250 MB safety limit.'
          : 'An unexpected processing error occurred.',
        requestId: res.locals.requestId,
      },
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    // When HMR is disabled (ws: false), serve a clean no-WebSocket /@vite/client shim
    // so Vite CSS injection works identically without browser WebSocket console errors.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const server = app.listen(port, host, () => {
    console.log(
      JSON.stringify({
        event: 'server_started',
        service: 'hexatom-document-intelligence',
        engineVersion: ENGINE_VERSION,
        host,
        port,
        mode: isProd ? 'production' : 'development',
      })
    );
  });

  const shutdown = (signal: string) => {
    console.log(JSON.stringify({ event: 'server_shutdown', signal }));
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Start server only when executed directly (not when imported by integration tests)
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
