import type {
  BatchJob,
  ConversionMode,
  ConversionResult,
  LegacyFontProfileId,
  MappingProfileDefinition,
  ReviewItem,
  SchemaColumnMapping,
  SourceEncodingOption,
  SourceFormat,
  TabularPreview,
} from '../../converter/types';
import type {
  AiSanitizeOptions,
  AiSanitizeResult,
} from '../../converter/tools/ai-text-sanitizer';
import type {
  PdfToMarkdownResult,
  StudioDocumentInput,
  StudioPaperSize,
  StudioPdfTheme,
  StudioPdfWatermarkConfig,
  StudioPipelineMeta,
  StudioPreviewResult,
} from '../../converter/tools/document-studio';
import type {
  LegacyScrubOptions,
  LegacyScrubResult,
} from '../../converter/tools/legacy-scrubber';
import type { AutoDetectionReport } from '../../converter/detection/encoding-autodetect';
import type { BatchPreprocessPreviewResult } from '../../converter/tools/batch-metadata-preview';
import type { OcrExtractionResult, OcrLanguageOption } from '../../converter/tools/image-ocr';
import type { WorkbenchSample } from '../../fixtures/samples';

export interface ProfileSummary extends Omit<MappingProfileDefinition, 'glyphMap' | 'postRules'> {
  glyphEntryCount: number;
  postRuleCount: number;
}

export interface HistorySummary {
  id: string;
  filename: string;
  detectedFormat: string;
  detectedEncoding: string;
  status: ConversionResult['status'];
  evidenceLabel: string;
  processedAtUtc: string;
  durationMs: number;
  sourceSha256: string;
  summary: ConversionResult['summary'];
  settings: ConversionResult['metadata']['settings'];
}

export interface FileInspectionResponse {
  filename: string;
  byteSize: number;
  format: string;
  supported: boolean;
  unsupportedReason?: string;
  detectedEncoding: string;
  warnings: string[];
  tabular?: TabularPreview;
  archiveEntryCount?: number;
}

async function handleJson<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let msg = `Request failed (${resp.status})`;
    try {
      const errBody = await resp.json();
      msg = errBody?.error?.message || msg;
    } catch {
      // keep status message
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export async function fetchSamples(): Promise<WorkbenchSample[]> {
  const data = await handleJson<{ samples: WorkbenchSample[] }>(await fetch('/api/samples'));
  return data.samples;
}

export async function fetchMappings(): Promise<{ mappingBundleVersion: string; profiles: ProfileSummary[] }> {
  return handleJson(await fetch('/api/mappings'));
}

export async function fetchFormats(): Promise<{
  supported: Array<{ ext: string; label: string; preservesFontRuns: boolean; mode: string }>;
  unsupportedWithHonestStatus: Array<{ ext: string; reason: string }>;
}> {
  return handleJson(await fetch('/api/formats'));
}

export async function convertTextApi(params: {
  source: string;
  sourceFormat?: SourceFormat | 'auto';
  sourceEncoding: SourceEncodingOption;
  legacyFont: LegacyFontProfileId;
  mode: ConversionMode;
  normalizeUnicode: boolean;
  preserveLineBreaks: boolean;
  preserveSymbolRuns: boolean;
  filename?: string;
  isBrowserPaste?: boolean;
  saveHistory?: boolean;
}): Promise<ConversionResult> {
  return handleJson(
    await fetch('/api/convert/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
  );
}

export async function convertFileApi(
  file: File,
  params: {
    sourceEncoding: SourceEncodingOption;
    legacyFont: LegacyFontProfileId;
    mode: ConversionMode;
    normalizeUnicode: boolean;
    preserveLineBreaks: boolean;
    preserveSymbolRuns: boolean;
  }
): Promise<ConversionResult & { tabular?: TabularPreview }> {
  const form = new FormData();
  form.append('file', file);
  form.append('sourceEncoding', params.sourceEncoding);
  form.append('legacyFont', params.legacyFont);
  form.append('mode', params.mode);
  form.append('normalizeUnicode', String(params.normalizeUnicode));
  form.append('preserveLineBreaks', String(params.preserveLineBreaks));
  form.append('preserveSymbolRuns', String(params.preserveSymbolRuns));
  return handleJson(await fetch('/api/convert/file', { method: 'POST', body: form }));
}

export async function inspectFileApi(
  file: File,
  mdbPassword?: string,
  signal?: AbortSignal
): Promise<FileInspectionResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('inspectOnly', 'true');
  if (mdbPassword) form.append('mdbPassword', mdbPassword);
  return handleJson(await fetch('/api/convert/file', { method: 'POST', body: form, signal }));
}

export async function downloadExportApi(
  result: ConversionResult,
  format: 'txt' | 'html' | 'csv' | 'json' | 'jsonl' | 'xlsx' | 'docx' | 'report'
): Promise<void> {
  const resp = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format, result }),
  });
  if (!resp.ok) throw new Error('Export failed.');
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `export.${format}`;
  triggerBlobDownload(blob, filename);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function extractPdfToMdApi(file: File): Promise<PdfToMarkdownResult> {
  const form = new FormData();
  form.append('file', file);
  return handleJson(await fetch('/api/studio/pdf-to-md', { method: 'POST', body: form }));
}

export async function previewStudioDocumentApi(input: StudioDocumentInput): Promise<StudioPreviewResult> {
  return handleJson(
    await fetch('/api/studio/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  );
}

export async function downloadStudioPdfApi(input: StudioDocumentInput): Promise<{ filename: string; pageCount: number }> {
  const resp = await fetch('/api/studio/render-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    let msg = `PDF export failed (${resp.status})`;
    try {
      const errBody = await resp.json();
      msg = errBody?.error?.message || msg;
    } catch {}
    throw new Error(msg);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : 'hexatom_document.pdf';
  const pageCount = Number(resp.headers.get('X-Hexatom-Page-Count') || '1');
  triggerBlobDownload(blob, filename);
  return { filename, pageCount };
}

export async function downloadStudioDocxApi(params: {
  title: string;
  subtitle?: string;
  content: string;
}): Promise<string> {
  const resp = await fetch('/api/studio/export-docx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!resp.ok) throw new Error('DOCX export failed.');
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : 'hexatom_document.docx';
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function sanitizeAiTextApi(
  text: string,
  options?: Partial<AiSanitizeOptions>
): Promise<AiSanitizeResult> {
  return handleJson(
    await fetch('/api/studio/sanitize-ai-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, options }),
    })
  );
}

export async function fetchBatchJobs(): Promise<BatchJob[]> {
  const data = await handleJson<{ jobs: BatchJob[] }>(await fetch('/api/jobs'));
  return data.jobs;
}

export async function startBatchJobApi(params: {
  files: File[];
  sampleId?: string;
  legacyFont: LegacyFontProfileId;
  sourceEncoding: SourceEncodingOption;
  mode: ConversionMode;
  sheetOrTable?: string;
  columns?: string[];
  idColumn?: string;
  columnMappings?: SchemaColumnMapping[];
  mdbPassword?: string;
  namingPattern?: string;
  directoryStructure?: 'flat' | 'by_format' | 'by_status' | 'mirror_source' | 'custom';
  directoryPattern?: string;
  outputFormats?: Array<'csv' | 'json' | 'txt' | 'jsonl' | 'xlsx'>;
}): Promise<BatchJob> {
  const form = new FormData();
  for (const f of params.files) {
    form.append('files', f);
  }
  if (params.sampleId) form.append('sampleId', params.sampleId);
  form.append('legacyFont', params.legacyFont);
  form.append('sourceEncoding', params.sourceEncoding);
  form.append('mode', params.mode);
  if (params.sheetOrTable) form.append('sheetOrTable', params.sheetOrTable);
  if (params.idColumn) form.append('idColumn', params.idColumn);
  if (params.mdbPassword) form.append('mdbPassword', params.mdbPassword);
  if (params.columns && params.columns.length > 0) {
    form.append('columns', params.columns.join(','));
  }
  if (params.columnMappings && params.columnMappings.length > 0) {
    form.append('columnMappings', JSON.stringify(params.columnMappings));
  }
  if (params.namingPattern) form.append('namingPattern', params.namingPattern);
  if (params.directoryStructure) form.append('directoryStructure', params.directoryStructure);
  if (params.directoryPattern) form.append('directoryPattern', params.directoryPattern);
  if (params.outputFormats && params.outputFormats.length > 0) {
    form.append('outputFormats', params.outputFormats.join(','));
  }
  return handleJson(await fetch('/api/jobs', { method: 'POST', body: form }));
}

export async function fetchBatchJobById(id: string): Promise<BatchJob> {
  return handleJson(await fetch(`/api/jobs/${encodeURIComponent(id)}`));
}

export async function cancelBatchJobApi(id: string): Promise<BatchJob> {
  const data = await handleJson<{ job: BatchJob }>(
    await fetch(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
  );
  return data.job;
}

export async function downloadBatchFileApi(
  jobId: string,
  format: 'csv' | 'json' | 'txt' | 'jsonl' | 'xlsx' | 'zip' | 'report'
): Promise<string> {
  const url =
    format === 'report'
      ? `/api/jobs/${encodeURIComponent(jobId)}/report`
      : `/api/jobs/${encodeURIComponent(jobId)}/results?format=${encodeURIComponent(format)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to download ${format.toUpperCase()} (${resp.status})`);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `${jobId}_results.${format === 'report' ? 'json' : format}`;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
  return filename;
}

export async function fetchHistory(): Promise<HistorySummary[]> {
  const data = await handleJson<{ items: HistorySummary[] }>(await fetch('/api/history'));
  return data.items;
}

export async function fetchHistoryDetail(id: string): Promise<ConversionResult> {
  return handleJson(await fetch(`/api/history/${encodeURIComponent(id)}`));
}

export async function clearHistoryApi(): Promise<void> {
  await handleJson(await fetch('/api/history', { method: 'DELETE' }));
}

export async function fetchReviewQueue(): Promise<ReviewItem[]> {
  const data = await handleJson<{ items: ReviewItem[] }>(await fetch('/api/review-queue'));
  return data.items;
}

export async function submitReviewDecisionApi(
  id: string,
  payload: { decision: 'approved' | 'unresolved' | 'pending'; approvedUnicode?: string; reviewerNote?: string }
): Promise<ReviewItem> {
  return handleJson(
    await fetch(`/api/review-queue/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export async function scrubWorkbenchTextApi(
  text: string,
  options?: Partial<LegacyScrubOptions>
): Promise<LegacyScrubResult> {
  return handleJson(
    await fetch('/api/workbench/scrub', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, options }),
    })
  );
}

export interface WorkbenchPdfExportPayload {
  sourceKind: 'converted' | 'raw';
  content: string;
  title?: string;
  paperSize?: StudioPaperSize;
  theme?: StudioPdfTheme;
  includeProvenance?: boolean;
  pipelineMeta?: StudioPipelineMeta;
  watermark?: StudioPdfWatermarkConfig;
}

export async function downloadWorkbenchPdfApi(
  payload: WorkbenchPdfExportPayload
): Promise<{ filename: string; pageCount: number; watermarkApplied: boolean }> {
  const resp = await fetch('/api/workbench/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    throw new Error(body?.error?.message || `PDF export failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : 'hexatom_workbench_export.pdf';
  const pageCount = Number(resp.headers.get('X-Hexatom-Page-Count') || '1');
  const watermarkApplied = resp.headers.get('X-Hexatom-Watermark-Applied') === 'true';
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
  return { filename, pageCount, watermarkApplied };
}

export interface MergedBatchPdfExportPayload {
  granularity: 'file' | 'record';
  selectedFilenames?: string[];
  selectedRecordKeys?: string[];
  title?: string;
  paperSize?: StudioPaperSize;
  theme?: StudioPdfTheme;
  includeCoverPage?: boolean;
  pageBreakPerDocument?: boolean;
  watermark?: StudioPdfWatermarkConfig;
}

export async function downloadMergedBatchPdfApi(
  jobId: string,
  payload: MergedBatchPdfExportPayload
): Promise<{ filename: string; pageCount: number; documentCount: number; watermarkApplied: boolean }> {
  const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/merge-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    throw new Error(body?.error?.message || `Merged PDF export failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `${jobId}_merged.pdf`;
  const pageCount = Number(resp.headers.get('X-Hexatom-Page-Count') || '1');
  const documentCount = Number(resp.headers.get('X-Hexatom-Document-Count') || '1');
  const watermarkApplied = resp.headers.get('X-Hexatom-Watermark-Applied') === 'true';
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
  return { filename, pageCount, documentCount, watermarkApplied };
}

export interface BatchSummaryPdfPayload {
  title?: string;
  paperSize?: 'a4' | 'letter';
  includeErrorLogs?: boolean;
  includeAnomalyRecords?: boolean;
}

export async function downloadBatchSummaryPdfApi(
  jobId: string,
  payload: BatchSummaryPdfPayload = {}
): Promise<{
  filename: string;
  pageCount: number;
  filesCount: number;
  encodingsCount: number;
  anomaliesCount: number;
  errorLogsCount: number;
}> {
  const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/summary-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    throw new Error(body?.error?.message || `Conversion Summary PDF export failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `hexatom_summary_report_${jobId}.pdf`;
  const pageCount = Number(resp.headers.get('X-Hexatom-Page-Count') || '1');
  const filesCount = Number(resp.headers.get('X-Hexatom-Files-Count') || '0');
  const encodingsCount = Number(resp.headers.get('X-Hexatom-Encodings-Count') || '0');
  const anomaliesCount = Number(resp.headers.get('X-Hexatom-Anomalies-Count') || '0');
  const errorLogsCount = Number(resp.headers.get('X-Hexatom-Error-Logs-Count') || '0');
  triggerBlobDownload(blob, filename);
  return { filename, pageCount, filesCount, encodingsCount, anomaliesCount, errorLogsCount };
}

export async function downloadBatchMetadataCsvApi(
  jobId: string
): Promise<{ filename: string; rowCount: number }> {
  const resp = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/metadata-csv`);
  if (!resp.ok) {
    const body = await resp.json().catch(() => null);
    throw new Error(body?.error?.message || `Metadata CSV export failed (${resp.status})`);
  }
  const blob = await resp.blob();
  const disp = resp.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `hexatom_batch_metadata_${jobId}.csv`;
  const rowCount = Number(resp.headers.get('X-Hexatom-Metadata-Rows') || '0');
  triggerBlobDownload(blob, filename);
  return { filename, rowCount };
}

export async function previewBatchDocumentApi(params: {
  file?: File;
  sampleId?: string;
  legacyFont: LegacyFontProfileId;
  sourceEncoding: SourceEncodingOption;
  mode: ConversionMode;
  maxLines?: number;
  sheetOrTable?: string;
  mdbPassword?: string;
}): Promise<BatchPreprocessPreviewResult> {
  const form = new FormData();
  if (params.file) form.append('file', params.file);
  if (params.sampleId) form.append('sampleId', params.sampleId);
  form.append('legacyFont', params.legacyFont);
  form.append('sourceEncoding', params.sourceEncoding);
  form.append('mode', params.mode);
  if (params.maxLines) form.append('maxLines', String(params.maxLines));
  if (params.sheetOrTable) form.append('sheetOrTable', params.sheetOrTable);
  if (params.mdbPassword) form.append('mdbPassword', params.mdbPassword);
  return handleJson(await fetch('/api/jobs/preview', { method: 'POST', body: form }));
}

export interface DetectEncodingResponse {
  format: SourceFormat;
  encoding: string;
  evidenceLabel: string;
  autoDetect: AutoDetectionReport;
}

export async function detectEncodingApi(
  source: string,
  sourceEncoding: SourceEncodingOption = 'auto'
): Promise<DetectEncodingResponse> {
  return handleJson(
    await fetch('/api/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, sourceEncoding }),
    })
  );
}

export interface OcrImageResponse {
  filename: string;
  ocr: OcrExtractionResult;
  conversion: ConversionResult | null;
}

export async function extractOcrImageApi(
  image: File | Blob,
  params: {
    filename?: string;
    language: OcrLanguageOption;
    legacyFont: LegacyFontProfileId;
    mode: ConversionMode;
    autoConvert: boolean;
  }
): Promise<OcrImageResponse> {
  const form = new FormData();
  const safeName = params.filename || (image instanceof File ? image.name : 'scanned-document.png');
  form.append('image', image, safeName);
  form.append('language', params.language);
  form.append('legacyFont', params.legacyFont);
  form.append('mode', params.mode);
  form.append('autoConvert', String(params.autoConvert));
  return handleJson(await fetch('/api/ocr/image', { method: 'POST', body: form }));
}
