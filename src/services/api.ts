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
  format: 'txt' | 'html' | 'csv' | 'json' | 'jsonl' | 'xlsx' | 'report'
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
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
