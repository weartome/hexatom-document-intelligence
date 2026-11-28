import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Eye,
  FileBarChart2,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Loader2,
  Play,
  Search,
  Square,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BatchDirectoryStructure,
  BatchJob,
  BatchOutputFormat,
  ConversionMode,
  LegacyFontProfileId,
  SchemaColumnMapping,
  SourceEncodingOption,
  TabularPreview,
} from '../../converter/types';
import { UI_COPY, type UiLang } from '../i18n';
import {
  cancelBatchJobApi,
  downloadBatchFileApi,
  downloadBatchMetadataCsvApi,
  downloadBatchSummaryPdfApi,
  fetchBatchJobById,
  fetchBatchJobs,
  inspectFileApi,
  startBatchJobApi,
} from '../services/api';
import * as XLSX from 'xlsx';
import {
  classifyRecordErrorCategories,
  inferDefaultSchemaMappings,
  type ErrorCategoryId,
} from '../utils/batchAnalytics';
import {
  formatFileSize,
  MAX_BATCH_FILE_BYTES,
  parseAndQueueBatchFiles,
  previewResolvedBatchPath,
  scanAndMapTableHeaders,
  validateDroppedFiles,
  type QueuedBatchFile,
  type TabularHeaderScanResult,
} from '../utils/batchDropParser';
import {
  processDroppedBatchContainer,
  type ThroughputSamplePoint,
} from '../utils/batchContainerProcessor';
import { BatchExecutionLogsPane } from './BatchExecutionLogsPane';
import { BatchIntegrityPanel } from './BatchIntegrityPanel';
import { BatchMergePdfPanel } from './BatchMergePdfPanel';
import { BatchPreprocessPreviewModal } from './BatchPreprocessPreviewModal';
import { BatchSummaryReportCard } from './BatchSummaryReportCard';
import { BatchStatusDashboard } from './BatchStatusDashboard';
import { PipelineIntegrationGuide } from './PipelineIntegrationGuide';
import { SchemaMappingVisualizer } from './SchemaMappingVisualizer';

export { BatchStatusDashboard };

const DROPZONE_ACCEPT: Record<string, string[]> = {
  'application/x-msaccess': ['.mdb', '.accdb'],
  'application/vnd.ms-access': ['.mdb', '.accdb'],
  'application/octet-stream': ['.mdb', '.accdb', '.sqlite', '.db'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
  'text/csv': ['.csv'],
  'text/tab-separated-values': ['.tsv'],
  'application/vnd.sqlite3': ['.sqlite', '.db'],
  'application/rtf': ['.rtf'],
  'text/plain': ['.txt'],
  'application/json': ['.json', '.jsonl'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/zip': ['.zip'],
  'application/pdf': ['.pdf'],
};

interface Props {
  lang: UiLang;
}

const ALL_OUTPUT_FORMATS: Array<{ id: BatchOutputFormat; label: string }> = [
  { id: 'csv', label: 'CSV' },
  { id: 'json', label: 'JSON' },
  { id: 'txt', label: 'TXT' },
  { id: 'jsonl', label: 'JSONL' },
  { id: 'xlsx', label: 'XLSX' },
];

const NAMING_TOKENS = ['{stem}', '{date}', '{table}', '{jobId}', '{status}', '{ext}'];
const DIRECTORY_TOKENS = ['{date}', '{table}', '{ext}', '{status}', '{stem}', '{jobId}'];

function docStatusColor(status: string): string {
  if (status === 'completed') return 'text-[#1B6B46] dark:text-[#48B07E]';
  if (status === 'completed_with_warnings') return 'text-[#945B00] dark:text-[#E0A038]';
  if (status === 'failed' || status === 'unsupported') return 'text-[#B42318] dark:text-[#F06A60]';
  if (status === 'processing') return 'text-[#1B5E3F] dark:text-[#3A9668]';
  return 'text-[#525A54] dark:text-[#9CA59E]';
}

export const BatchWorkspace: React.FC<Props> = ({ lang }) => {
  const t = UI_COPY[lang];
  const scanAbortRef = useRef<AbortController | null>(null);

  const [queuedFiles, setQueuedFiles] = useState<QueuedBatchFile[]>([]);
  const [autoProcessOnDrop, setAutoProcessOnDrop] = useState(true);
  const [inspectedFileName, setInspectedFileName] = useState<string>('');
  const [mdbPassword, setMdbPassword] = useState('');
  const [tabularInfo, setTabularInfo] = useState<TabularPreview | null>(null);
  const [headerScanResult, setHeaderScanResult] = useState<TabularHeaderScanResult | null>(null);
  const [mappingsByTable, setMappingsByTable] = useState<Record<string, SchemaColumnMapping[]>>({});
  const [inspecting, setInspecting] = useState(false);
  const [ingestionProgress, setIngestionProgress] = useState<{
    completed: number;
    total: number;
    currentFilename: string;
  } | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [selectedIdCol, setSelectedIdCol] = useState<string>('');
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [schemaMappings, setSchemaMappings] = useState<SchemaColumnMapping[]>([]);
  const [legacyFont, setLegacyFont] = useState<LegacyFontProfileId>('auto');
  const [sourceEncoding, setSourceEncoding] = useState<SourceEncodingOption>('auto');
  const [mode, setMode] = useState<ConversionMode>('strict');

  // Bulk output configuration state
  const [namingPattern, setNamingPattern] = useState('{stem}_unicode.{ext}');
  const [directoryStructure, setDirectoryStructure] = useState<BatchDirectoryStructure>('by_format');
  const [directoryPattern, setDirectoryPattern] = useState('{date}/{table}/{ext}');
  const [outputFormats, setOutputFormats] = useState<BatchOutputFormat[]>(['csv', 'json', 'txt']);

  const [jobs, setJobs] = useState<BatchJob[]>([]);
  const [activeJob, setActiveJob] = useState<BatchJob | null>(null);
  const [throughputSamplesByJob, setThroughputSamplesByJob] = useState<
    Record<string, ThroughputSamplePoint[]>
  >({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadFormat, setDownloadFormat] = useState<'csv' | 'json'>('csv');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const [selectedFileFilter, setSelectedFileFilter] = useState<string | null>(null);
  const [errorCategoryFilter, setErrorCategoryFilter] = useState<ErrorCategoryId | null>(null);
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'decoded' | 'review_required' | 'malformed'>('all');
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewTargetFileId, setPreviewTargetFileId] = useState<string | null>(null);

  const files = useMemo(() => queuedFiles.map((q) => q.file), [queuedFiles]);
  const totalQueuedRows = useMemo(
    () => queuedFiles.reduce((acc, q) => acc + q.estimatedRows, 0),
    [queuedFiles]
  );

  const hasMdbFile = useMemo(
    () => queuedFiles.some((q) => q.extension === 'mdb' || q.extension === 'accdb'),
    [queuedFiles]
  );

  const recordThroughputSample = useCallback((job: BatchJob, reset = false) => {
    const totalDurSec =
      job.files.reduce((sum, f) => sum + Math.max(0, f.durationMs), 0) / 1000;
    const computedRate =
      job.rowsPerSecond && job.rowsPerSecond > 0
        ? job.rowsPerSecond
        : job.processedRecords > 0
        ? Math.round(job.processedRecords / Math.max(totalDurSec, 0.01))
        : 0;
    const sample: ThroughputSamplePoint = {
      timestampMs: Date.now(),
      recPerSec: computedRate,
      processedRecords: job.processedRecords,
      filename: job.currentFilename || job.files[job.files.length - 1]?.filename || '',
    };
    setThroughputSamplesByJob((prev) => {
      const existing = reset ? [] : prev[job.id] ?? [];
      return {
        ...prev,
        [job.id]: [...existing.slice(-23), sample],
      };
    });
  }, []);

  useEffect(() => {
    fetchBatchJobs()
      .then((list) => {
        setJobs(list);
        if (list.length > 0 && !activeJob) setActiveJob(list[0]);
      })
      .catch(() => {});
  }, []);

  // Poll active job in real time while queued or running
  useEffect(() => {
    if (!activeJob || (activeJob.status !== 'queued' && activeJob.status !== 'running')) return;
    const timer = setInterval(async () => {
      try {
        const updated = await fetchBatchJobById(activeJob.id);
        setActiveJob(updated);
        recordThroughputSample(updated);
        setJobs((prev) => [updated, ...prev.filter((j) => j.id !== updated.id)]);
      } catch {
        // ignore transient poll errors
      }
    }, 350);
    return () => clearInterval(timer);
  }, [activeJob, recordThroughputSample]);

  const syncSchemaMappings = (next: SchemaColumnMapping[], tableOverride?: string) => {
    setSchemaMappings(next);
    const activeTableKey = tableOverride ?? selectedSheet;
    if (activeTableKey) {
      setMappingsByTable((prev) => ({ ...prev, [activeTableKey]: next }));
    }
    const idEntry = next.find((m) => m.targetField === 'record_id');
    setSelectedIdCol(idEntry?.sourceColumn ?? next[0]?.sourceColumn ?? '');
    setSelectedColumns(
      next
        .filter(
          (m) =>
            m.targetField === 'legacy_text' ||
            m.targetField === 'clinical_notes' ||
            m.targetField === 'dosage_marker'
        )
        .map((m) => m.sourceColumn)
    );
  };

  const applyParsedTabular = (entry: QueuedBatchFile | undefined) => {
    if (entry && entry.tabular && entry.tabular.sheetsOrTables.length > 0) {
      setInspectedFileName(entry.filename);
      setTabularInfo(entry.tabular);
      const scan = entry.headerScan ?? scanAndMapTableHeaders(entry.tabular);
      setHeaderScanResult(scan);
      setMappingsByTable(scan.mappingsByTable);
      const recommended =
        entry.tabular.sheetsOrTables.find((s) => s.name === scan.recommendedTableName) ??
        entry.tabular.sheetsOrTables[0];
      setSelectedSheet(recommended.name);
      const mapped =
        scan.mappingsByTable[recommended.name] ??
        inferDefaultSchemaMappings(recommended.columns, recommended.sampleRows);
      syncSchemaMappings(mapped, recommended.name);
    } else {
      setInspectedFileName(entry?.filename ?? '');
      setTabularInfo(null);
      setHeaderScanResult(null);
      setMappingsByTable({});
      setSelectedSheet('');
      setSelectedIdCol('');
      setSelectedColumns([]);
      setSchemaMappings([]);
    }
  };

  const reInspectQueuedFile = async (entry: QueuedBatchFile, pw?: string) => {
    setInspecting(true);
    setErrorMsg(null);
    try {
      const [reparsed] = await parseAndQueueBatchFiles([entry.file], inspectFileApi, pw);
      if (reparsed) {
        const updatedEntry = { ...reparsed, id: entry.id };
        setQueuedFiles((prev) => prev.map((q) => (q.id === entry.id ? updatedEntry : q)));
        if (updatedEntry.status === 'error' && updatedEntry.error) {
          setErrorMsg(updatedEntry.error);
          setTabularInfo(null);
        } else {
          applyParsedTabular(updatedEntry);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not inspect database or spreadsheet.');
    } finally {
      setInspecting(false);
    }
  };

  const handleFilesSelected = async (
    list: FileList | File[] | null,
    append = false,
    triggerOverride?: boolean
  ) => {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const existingForValidation = append ? files : [];
    const { accepted, rejected } = validateDroppedFiles(incoming, existingForValidation);
    if (rejected.length > 0) {
      setErrorMsg(rejected.map((r) => `"${r.name}": ${r.reason}`).join(' '));
      if (accepted.length === 0) return;
    } else {
      setErrorMsg(null);
    }
    if (accepted.length === 0) return;

    const batchStamp = Date.now();
    const placeholders: QueuedBatchFile[] = accepted.map((file, idx) => ({
      id: `${file.name}_${file.size}_${batchStamp}_${idx}`,
      file,
      filename: file.name,
      extension: (file.name.split('.').pop() || 'file').toLowerCase(),
      byteSize: file.size,
      isStructured: /\.(mdb|accdb|xlsx|xls|csv|tsv|sqlite|db|json|jsonl)$/i.test(file.name),
      status: 'parsing',
      estimatedRows: 0,
    }));

    setQueuedFiles((prev) => (append ? [...prev, ...placeholders] : placeholders));
    if (!append) {
      setTabularInfo(null);
      setSelectedColumns([]);
      setSelectedSheet('');
      setSelectedIdCol('');
    }

    const shouldAutoTrigger = triggerOverride ?? autoProcessOnDrop;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setInspecting(true);
    if (shouldAutoTrigger) setLoading(true);
    setIngestionProgress({ completed: 0, total: accepted.length, currentFilename: accepted[0].name });
    try {
      const result = await processDroppedBatchContainer({
        incomingFiles: accepted,
        existingFiles: [],
        inspectFn: inspectFileApi,
        startJobFn: startBatchJobApi,
        pollJobFn: fetchBatchJobById,
        mdbPassword: mdbPassword || undefined,
        autoTriggerPipeline: shouldAutoTrigger,
        signal: controller.signal,
        pipelineDefaults: {
          legacyFont,
          sourceEncoding,
          mode,
          namingPattern,
          directoryStructure,
          directoryPattern: directoryStructure === 'custom' ? directoryPattern : undefined,
          outputFormats,
        },
        onScanProgress: (completed, total, currentFilename) => {
          setIngestionProgress({ completed, total, currentFilename });
        },
        onJobStarted: (job) => {
          setActiveJob(job);
          setSelectedFileFilter(null);
          setErrorCategoryFilter(null);
          recordThroughputSample(job, true);
          setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
        },
      });

      const parsedWithIds = result.queuedEntries.map((item, idx) => ({
        ...item,
        id: placeholders[idx]?.id ?? item.id,
      }));

      setQueuedFiles((prev) => {
        const byId = new Map(parsedWithIds.map((p) => [p.id, p]));
        return prev.map((item) => byId.get(item.id) ?? item);
      });

      if (result.primaryTabularEntry) {
        applyParsedTabular(result.primaryTabularEntry);
      } else if (result.errorMessage) {
        setErrorMsg(result.errorMessage);
      }

      if (result.triggeredJob) {
        setActiveJob(result.triggeredJob);
        recordThroughputSample(result.triggeredJob);
        setJobs((prev) => [
          result.triggeredJob!,
          ...prev.filter((j) => j.id !== result.triggeredJob!.id),
        ]);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Header scan cancelled. Staged files remain in queue.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Could not process dropped files.');
      }
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      setInspecting(false);
      setLoading(false);
      setIngestionProgress(null);
    }
  };

  const handleCancelScan = () => {
    scanAbortRef.current?.abort();
  };

  const handleRemoveFile = (index: number) => {
    const removed = queuedFiles[index];
    const next = queuedFiles.filter((_, idx) => idx !== index);
    setQueuedFiles(next);
    if (next.length === 0) {
      applyParsedTabular(undefined);
    } else if (removed && removed.filename === inspectedFileName) {
      const fallback = next.find((q) => q.tabular && q.tabular.sheetsOrTables.length > 0) ?? next[0];
      applyParsedTabular(fallback);
    }
  };

  const handleClearQueue = () => {
    setQueuedFiles([]);
    applyParsedTabular(undefined);
    setErrorMsg(null);
  };

  const handleDropRejected = (fileRejections: FileRejection[]) => {
    if (fileRejections.length === 0) return;
    const messages = fileRejections.map((rej) => {
      const reasons = rej.errors.map((e) => e.message).join(', ');
      return `"${rej.file.name}": ${reasons}`;
    });
    setErrorMsg(messages.join(' '));
  };

  const {
    getRootProps,
    getInputProps,
    isDragActive,
    isDragReject,
    open: openDropzone,
  } = useDropzone({
    accept: DROPZONE_ACCEPT,
    maxSize: MAX_BATCH_FILE_BYTES,
    multiple: true,
    noClick: true,
    noKeyboard: true,
    onDropAccepted: (acceptedFiles) => {
      void handleFilesSelected(acceptedFiles, queuedFiles.length > 0);
    },
    onDropRejected: handleDropRejected,
  });

  const activeSheetMeta = useMemo(() => {
    if (!tabularInfo) return null;
    return (
      tabularInfo.sheetsOrTables.find((s) => s.name === selectedSheet) ??
      tabularInfo.sheetsOrTables[0] ??
      null
    );
  }, [tabularInfo, selectedSheet]);

  const handleLoadSampleWorkbook = async () => {
    const wb = XLSX.utils.book_new();
    const visitsSheet = XLSX.utils.json_to_sheet([
      {
        visit_id: 'V-1001',
        patient_ref: 'UHID-8821',
        medicine: 'TAB THYROX-25',
        hindi_note: 'lqcg esa [kkyh isV',
        dosage_timing: '0-----0',
        visit_date: '2026-10-21',
      },
      {
        visit_id: 'V-1002',
        patient_ref: 'UHID-8822',
        medicine: 'TAB DOLOPAR-500',
        hindi_note: 'fnu esa rhu ckj',
        dosage_timing: '0--0--0',
        visit_date: '2026-10-21',
      },
      {
        visit_id: 'V-1003',
        patient_ref: 'UHID-8823',
        medicine: 'TAB BILANTA-M',
        hindi_note: 'jkr esa [kkus ds ckn',
        dosage_timing: '0--0--1',
        visit_date: '2026-10-22',
      },
      {
        visit_id: 'V-1004',
        patient_ref: 'UHID-8824',
        medicine: 'CAP PAN-D',
        hindi_note: 'सुबह में खाली पेट',
        dosage_timing: '1--0--0',
        visit_date: '2026-10-22',
      },
    ]);
    const followUpSheet = XLSX.utils.json_to_sheet([
      {
        followup_id: 'FU-201',
        patient_ref: 'UHID-8821',
        advice_devlys: '7 fnu ckn fn[kkuk gS',
        next_visit: '2026-10-28',
      },
      {
        followup_id: 'FU-202',
        patient_ref: 'UHID-8822',
        advice_devlys: 'ikuh vf/kd ihuk gS',
        next_visit: '2026-10-29',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, visitsSheet, 'Visits');
    XLSX.utils.book_append_sheet(wb, followUpSheet, 'FollowUp');
    const outArray = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const sampleFile = new File([outArray], 'clinic_legacy_visits_sample.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await handleFilesSelected([sampleFile], false, false);
  };

  const handleToggleOutputFormat = (fmt: BatchOutputFormat) => {
    setOutputFormats((prev) => {
      if (prev.includes(fmt)) {
        if (prev.length === 1) return prev; // keep at least one format selected
        return prev.filter((f) => f !== fmt);
      }
      return [...prev, fmt];
    });
  };

  const handleInsertToken = (token: string) => {
    setNamingPattern((prev) => (prev.includes(token) ? prev : `${prev.replace(/\.{ext}$/i, '')}_${token}.{ext}`));
  };

  const handleInsertDirectoryToken = (token: string) => {
    setDirectoryPattern((prev) => {
      const trimmed = prev.trim().replace(/\/+$/, '');
      if (trimmed.includes(token)) return trimmed;
      return trimmed ? `${trimmed}/${token}` : token;
    });
  };

  const handleRunBatch = async (useSample = false) => {
    setErrorMsg(null);
    if (!useSample && files.length === 0) {
      setErrorMsg('Select one or more files (.mdb, .xlsx, .csv, .sqlite, .rtf, .zip) or click Run Sample Clinic CSV.');
      return;
    }
    setLoading(true);
    try {
      const job = await startBatchJobApi({
        files: useSample ? [] : files,
        sampleId: useSample ? 'mixed-csv' : undefined,
        legacyFont,
        sourceEncoding,
        mode,
        sheetOrTable: useSample ? undefined : selectedSheet || undefined,
        idColumn: useSample ? 'record_id' : selectedIdCol || undefined,
        mdbPassword: useSample ? undefined : mdbPassword || undefined,
        columns: useSample
          ? ['instruction_raw', 'dosage_marker']
          : selectedColumns.length > 0
          ? selectedColumns
          : undefined,
        columnMappings: useSample ? undefined : schemaMappings.length > 0 ? schemaMappings : undefined,
        namingPattern,
        directoryStructure,
        directoryPattern: directoryStructure === 'custom' ? directoryPattern : undefined,
        outputFormats,
      });
      setActiveJob(job);
      setSelectedFileFilter(null);
      setErrorCategoryFilter(null);
      recordThroughputSample(job, true);
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      setTimeout(async () => {
        try {
          const refreshed = await fetchBatchJobById(job.id);
          setActiveJob(refreshed);
          recordThroughputSample(refreshed);
          setJobs((prev) => [refreshed, ...prev.filter((j) => j.id !== refreshed.id)]);
        } catch {}
      }, 220);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch job failed to start.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    if (!activeJob) return;
    try {
      const updated = await cancelBatchJobApi(activeJob.id);
      setActiveJob(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to cancel job.');
    }
  };

  const handleDownload = async (
    fmt: 'csv' | 'json' | 'txt' | 'jsonl' | 'xlsx' | 'zip' | 'report'
  ) => {
    if (!activeJob) return;
    setErrorMsg(null);
    setDownloadingKey(fmt);
    try {
      const savedName = await downloadBatchFileApi(activeJob.id, fmt);
      setDownloadToast(`Downloaded ${savedName}`);
      setTimeout(() => setDownloadToast(null), 3000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleQuickSummaryPdf = async () => {
    if (!activeJob) return;
    setErrorMsg(null);
    setDownloadingKey('summary-pdf');
    try {
      const res = await downloadBatchSummaryPdfApi(activeJob.id);
      setDownloadToast(
        `Downloaded ${res.filename} (${res.pageCount}p, ${res.filesCount} files, ${res.anomaliesCount} anomalies)`
      );
      setTimeout(() => setDownloadToast(null), 3500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Conversion Summary PDF download failed.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleExportMetadataCsv = async () => {
    if (!activeJob) return;
    setErrorMsg(null);
    setDownloadingKey('metadata-csv');
    try {
      const res = await downloadBatchMetadataCsvApi(activeJob.id);
      setDownloadToast(
        `Exported metadata CSV (${res.filename} · ${res.rowCount} batch item${res.rowCount === 1 ? '' : 's'})`
      );
      setTimeout(() => setDownloadToast(null), 3500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export Metadata CSV failed.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadFileReport = (fileResult: BatchJob['files'][number]) => {
    if (!activeJob) return;
    const payload = {
      reportType: 'Hexatom Individual File Batch Report',
      jobId: activeJob.id,
      generatedAtUtc: new Date().toISOString(),
      file: {
        filename: fileResult.filename,
        format: fileResult.format,
        status: fileResult.status,
        detectedFont: fileResult.detectedFont,
        totalRecords: fileResult.totalRecords,
        processedRecords: fileResult.processedRecords,
        convertedRecords: fileResult.convertedRecords,
        warningRecords: fileResult.warningRecords,
        failedRecords: fileResult.failedRecords,
        durationMs: fileResult.durationMs,
        error: fileResult.error ?? null,
        plannedOutputs: fileResult.plannedOutputs ?? [],
      },
      records: fileResult.records,
    };
    const safeStem = fileResult.filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[^.]+$/, '') || 'file';
    const outName = `${activeJob.id}_${safeStem}_report.json`;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setDownloadToast(`Downloaded ${outName}`);
    setTimeout(() => setDownloadToast(null), 3000);
  };

  const filteredRecords = useMemo(() => {
    if (!activeJob) return [];
    const all = activeJob.files.flatMap((f) =>
      f.records.map((r) => ({ ...r, filename: f.filename }))
    );
    return all.filter((r) => {
      if (selectedFileFilter && r.filename !== selectedFileFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (errorCategoryFilter) {
        const cats = classifyRecordErrorCategories(r);
        if (!cats.includes(errorCategoryFilter)) return false;
      }
      if (!filterText.trim()) return true;
      const q = filterText.toLowerCase();
      return (
        r.recordId.toLowerCase().includes(q) ||
        r.originalValue.toLowerCase().includes(q) ||
        r.convertedValue.toLowerCase().includes(q) ||
        r.sourceColumn.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q)
      );
    });
  }, [activeJob, filterText, statusFilter, selectedFileFilter, errorCategoryFilter]);

  const sampleSourceName = files[0]?.name || 'sample_archive_records.mdb';
  const resolvedPreviewPaths = useMemo(
    () =>
      outputFormats.map((fmt) =>
        previewResolvedBatchPath({
          sourceName: sampleSourceName,
          namingPattern,
          directoryStructure,
          directoryPattern,
          ext: fmt,
          tableName: selectedSheet || 'Visits',
        })
      ),
    [sampleSourceName, namingPattern, directoryStructure, directoryPattern, outputFormats, selectedSheet]
  );

  const successfulDocsCount = useMemo(
    () =>
      activeJob
        ? activeJob.files.filter(
            (f) => f.status === 'completed' || f.status === 'completed_with_warnings'
          ).length
        : 0,
    [activeJob]
  );

  const failedDocsCount = useMemo(
    () =>
      activeJob
        ? activeJob.files.filter((f) => f.status === 'failed' || f.status === 'unsupported').length
        : 0,
    [activeJob]
  );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-[#181B18] dark:text-[#ECEEEB]">
          {t.batchHeading}
        </h1>
        <p className="text-sm text-[#525A54] dark:text-[#9CA59E] max-w-4xl">
          Process Microsoft Access (<span className="font-mono">.mdb / .accdb</span> with 100,000+ rows in read-only memory), Excel workbooks, CSV exports, SQLite snapshots, ZIP archives, or folders of RTF files with configurable output packaging and real-time per-document monitoring.
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 text-sm rounded-md border border-[#B42318] dark:border-[#F06A60] bg-white dark:bg-[#191C1A] text-[#B42318] dark:text-[#F06A60]"
        >
          {errorMsg}
        </div>
      )}

      {/* 1. Source Selection + Bulk Output Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Input Files & Table/Column Selector (7 cols) */}
        <section
          aria-label="Batch input and database configuration"
          className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              1. Source Files &amp; Database Table Selection
            </h2>
            <span className="text-xs text-[#525A54] dark:text-[#9CA59E]">Up to 250 MB · Read-Only</span>
          </div>

          {/* Interactive react-dropzone File Drop Zone for Large .MDB & .XLSX Containers */}
          <div
            {...getRootProps({
              'data-testid': 'batch-drop-zone',
              className: `p-4 rounded-sm border-2 border-dashed transition-colors space-y-3 ${
                isDragReject
                  ? 'border-[#B42318] dark:border-[#F06A60] bg-[#FEF2F2] dark:bg-[#2A1717]'
                  : isDragActive
                  ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#EEF5F1] dark:bg-[#192820]'
                  : 'border-[#D1D6CC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
              }`,
            })}
          >
            <div className="flex items-start gap-3 text-xs text-[#525A54] dark:text-[#9CA59E]">
              {hasMdbFile ? (
                <Database className="w-5 h-5 shrink-0 mt-0.5 text-[#1B5E3F] dark:text-[#3A9668]" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="w-5 h-5 shrink-0 mt-0.5 text-[#1B5E3F] dark:text-[#3A9668]" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  {isDragReject
                    ? 'Unsupported file type detected — drop .mdb, .accdb, .xlsx, .csv, .sqlite, .rtf, or .zip'
                    : isDragActive
                    ? 'Release to scan container headers and launch Hexatom conversion'
                    : 'Drag & drop .mdb / .accdb (Access) or .xlsx (Excel) containers here'}
                </div>
                <p>
                  Powered by react-dropzone: validates binary headers read-only (up to 250 MB per file), maps table schemas, and triggers the Hexatom pipeline to update the live status table for every file in the container.
                </p>
              </div>
            </div>

            <input
              {...getInputProps({
                'data-testid': 'batch-file-input',
                'aria-label': 'Upload .mdb, .xlsx, or legacy batch container files',
              })}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openDropzone}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Select .MDB / .XLSX / Files
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleRunBatch(true)}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#1B5E3F] text-[#1B5E3F] dark:border-[#3A9668] dark:text-[#3A9668] hover:bg-[#F1F2EE] dark:hover:bg-[#222623]"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  {t.loadMixedCsvSample}
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#181B18] dark:text-[#ECEEEB] cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="auto-process-on-drop-toggle"
                  checked={autoProcessOnDrop}
                  onChange={(e) => setAutoProcessOnDrop(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#1B5E3F]"
                />
                <span>Auto-convert on drop</span>
              </label>
            </div>

            {inspecting && (
              <div
                data-testid="ingestion-progress-status"
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#1B5E3F] dark:text-[#48B07E] font-medium tabular-nums"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  {ingestionProgress && ingestionProgress.total > 0
                    ? `Scanning ${Math.min(ingestionProgress.completed + 1, ingestionProgress.total)}/${ingestionProgress.total}: ${ingestionProgress.currentFilename || 'headers'}...`
                    : 'Scanning table headers...'}
                </span>
                <button
                  type="button"
                  onClick={handleCancelScan}
                  className="text-[11px] font-medium underline text-[#B42318] dark:text-[#F06A60]"
                >
                  Cancel scan
                </button>
              </div>
            )}

            {/* Queued Files List with Parsed Structure Summary & Remove Controls */}
            {queuedFiles.length > 0 && (
              <div className="pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] space-y-2">
                <div
                  data-testid="queued-summary-bar"
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525A54] dark:text-[#9CA59E]"
                >
                  <span className="font-medium text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
                    {queuedFiles.length} file{queuedFiles.length === 1 ? '' : 's'} queued ·{' '}
                    {totalQueuedRows.toLocaleString()} estimated row{totalQueuedRows === 1 ? '' : 's'} parsed
                  </span>
                  <button
                    type="button"
                    onClick={handleClearQueue}
                    className="text-[11px] underline hover:text-[#B42318] dark:hover:text-[#F06A60]"
                  >
                    Clear queue
                  </button>
                </div>
                <ul aria-label="Uploaded batch files" className="space-y-1.5">
                  {queuedFiles.map((q, idx) => {
                    const isInspected = q.filename === inspectedFileName;
                    return (
                      <li
                        key={q.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-xs"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] text-[#181B18] dark:text-[#ECEEEB]">
                            {q.extension.toUpperCase()}
                          </span>
                          <span className="font-mono truncate text-[#181B18] dark:text-[#ECEEEB]">
                            {q.filename}
                          </span>
                          <span className="text-[11px] text-[#525A54] dark:text-[#9CA59E] shrink-0 tabular-nums">
                            {formatFileSize(q.byteSize)}
                          </span>
                          {q.status === 'parsing' && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#1B5E3F] dark:text-[#48B07E] shrink-0">
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              Scanning headers...
                            </span>
                          )}
                          {q.status === 'ready' && q.signatureLabel && (
                            <span className="hidden md:inline text-[11px] text-[#525A54] dark:text-[#9CA59E] shrink-0">
                              · {q.signatureLabel}
                            </span>
                          )}
                          {q.status === 'ready' && q.summaryText && (
                            <span className="hidden sm:inline text-[11px] text-[#1B6B46] dark:text-[#48B07E] shrink-0 tabular-nums">
                              · {q.summaryText}
                            </span>
                          )}
                          {q.status === 'ready' && q.chunkPlan && q.chunkPlan.tier !== 'standard' && (
                            <span className="hidden xl:inline text-[11px] text-[#525A54] dark:text-[#9CA59E] shrink-0 tabular-nums">
                              · {q.chunkPlan.memoryGuardLabel}
                            </span>
                          )}
                          {q.status === 'error' && q.error && (
                            <span className="hidden sm:inline text-[11px] text-[#B42318] dark:text-[#F06A60] truncate">
                              · {q.error}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            data-testid={`preview-queued-file-${idx}`}
                            onClick={() => {
                              setPreviewTargetFileId(q.id);
                              setPreviewModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B5E3F] dark:text-[#48B07E] hover:underline whitespace-nowrap"
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (q.tabular && q.tabular.sheetsOrTables.length > 0) {
                                applyParsedTabular(q);
                              } else {
                                reInspectQueuedFile(q, mdbPassword || undefined);
                              }
                            }}
                            className={`text-[11px] font-medium underline ${
                              isInspected
                                ? 'text-[#1B5E3F] dark:text-[#48B07E]'
                                : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18]'
                            }`}
                          >
                            {isInspected ? 'Parsed' : 'Inspect'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            aria-label={`Remove ${q.filename}`}
                            className="p-0.5 text-[#525A54] hover:text-[#B42318] dark:text-[#9CA59E] dark:hover:text-[#F06A60]"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {hasMdbFile && (
              <div className="pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px] space-y-1">
                  <label htmlFor="mdb-password" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                    Access Database Password (optional, only if encrypted)
                  </label>
                  <input
                    id="mdb-password"
                    type="password"
                    value={mdbPassword}
                    onChange={(e) => setMdbPassword(e.target.value)}
                    placeholder="Leave blank for standard .mdb"
                    className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const mdbEntry = queuedFiles.find((q) => q.extension === 'mdb' || q.extension === 'accdb');
                    if (mdbEntry) reInspectQueuedFile(mdbEntry, mdbPassword || undefined);
                  }}
                  className="h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
                >
                  Re-Inspect Tables
                </button>
              </div>
            )}
          </div>

          {/* Core Conversion Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="batch-profile" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                Conversion Profile
              </label>
              <select
                id="batch-profile"
                value={legacyFont}
                onChange={(e) => setLegacyFont(e.target.value as LegacyFontProfileId)}
                className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
              >
                <option value="auto">Auto (Per-Cell / Per-Run)</option>
                <option value="devlys-020">Force DevLys 020</option>
                <option value="devlys-010">Force DevLys 010</option>
                <option value="kruti-dev-010">Force Kruti Dev 010</option>
                <option value="myanmar-zawgyi">Force Myanmar Zawgyi</option>
                <option value="preserve-raw">Preserve Raw</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="batch-enc" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                Encoding Override
              </label>
              <select
                id="batch-enc"
                value={sourceEncoding}
                onChange={(e) => setSourceEncoding(e.target.value as SourceEncodingOption)}
                className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
              >
                <option value="auto">Auto Detect</option>
                <option value="utf-8">UTF-8</option>
                <option value="windows-1252">Windows-1252</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="batch-mode" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                Cleanup Mode
              </label>
              <select
                id="batch-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as ConversionMode)}
                className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
              >
                <option value="strict">Strict (Medical / Lossless)</option>
                <option value="readability">Readability</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={loading || files.length === 0}
              onClick={() => handleRunBatch(false)}
              className="h-11 px-5 text-sm font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors"
            >
              {loading ? 'Starting...' : t.runBatchAction}
            </button>
            <button
              type="button"
              data-testid="batch-open-preview-modal"
              onClick={() => {
                setPreviewTargetFileId(queuedFiles[0]?.id ?? null);
                setPreviewModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-11 px-4 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] dark:hover:border-[#3A9668] transition-colors whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <span>Pre-Processing Preview (50 Lines)</span>
            </button>
            {activeJob && (activeJob.status === 'running' || activeJob.status === 'queued') && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 h-11 px-4 text-xs font-medium rounded-md border border-[#B42318] text-[#B42318] dark:border-[#F06A60] dark:text-[#F06A60]"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                Cancel Job
              </button>
            )}
          </div>
        </section>

        {/* Right: Bulk Output Configuration Interface (5 cols) */}
        <section
          aria-label="Bulk output configuration"
          className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <FolderTree className="w-4 h-4 text-[#1B5E3F] dark:text-[#3A9668]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              2. Output Naming, Directory &amp; Formats
            </h2>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="naming-pattern-input" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
              Output Naming Pattern
            </label>
            <input
              id="naming-pattern-input"
              type="text"
              value={namingPattern}
              onChange={(e) => setNamingPattern(e.target.value)}
              placeholder="{stem}_unicode.{ext}"
              className="w-full h-10 px-3 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
            />
            <div className="flex flex-wrap gap-1 pt-0.5">
              {NAMING_TOKENS.map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => handleInsertToken(tok)}
                  className="px-1.5 py-0.5 text-[11px] font-mono rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F]"
                >
                  {tok}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="dir-structure-select" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
              Directory Structure (ZIP / Bulk Bundle)
            </label>
            <select
              id="dir-structure-select"
              value={directoryStructure}
              onChange={(e) => setDirectoryStructure(e.target.value as BatchDirectoryStructure)}
              className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
            >
              <option value="flat">Flat (all outputs in root folder)</option>
              <option value="by_format">Group by Format (csv/, json/, txt/)</option>
              <option value="by_status">Group by Status (completed/, completed_with_warnings/, failed/)</option>
              <option value="mirror_source">Mirror Source Folder Hierarchy</option>
              <option value="custom">Custom Directory Pattern (e.g. {'{date}/{table}/{ext}'})</option>
            </select>
          </div>

          {directoryStructure === 'custom' && (
            <div className="space-y-1.5">
              <label
                htmlFor="custom-dir-pattern-input"
                className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]"
              >
                Custom Directory Output Pattern
              </label>
              <input
                id="custom-dir-pattern-input"
                data-testid="custom-dir-pattern-input"
                type="text"
                value={directoryPattern}
                onChange={(e) => setDirectoryPattern(e.target.value)}
                placeholder="exports/{date}/{table}/{ext}"
                className="w-full h-10 px-3 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
              />
              <div className="flex flex-wrap gap-1 pt-0.5">
                {DIRECTORY_TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => handleInsertDirectoryToken(tok)}
                    className="px-1.5 py-0.5 text-[11px] font-mono rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F]"
                  >
                    {tok}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                Nested folder paths inside the ZIP bundle. Path traversal (<span className="font-mono">..</span>) and absolute roots are automatically stripped.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
              Output File Formats (Included in Bundle)
            </span>
            <div className="flex flex-wrap gap-2">
              {ALL_OUTPUT_FORMATS.map((fmt) => {
                const checked = outputFormats.includes(fmt.id);
                return (
                  <label
                    key={fmt.id}
                    className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-sm border text-xs font-mono cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#F1F2EE] dark:bg-[#222623] text-[#181B18] dark:text-[#ECEEEB] font-medium'
                        : 'border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleOutputFormat(fmt.id)}
                      className="accent-[#1B5E3F]"
                    />
                    {fmt.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-1">
            <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
              Resolved Output Path Preview
            </div>
            <ul className="space-y-0.5 text-[11px] font-mono text-[#181B18] dark:text-[#ECEEEB]">
              {resolvedPreviewPaths.map((p) => (
                <li key={p} className="truncate">
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Dedicated Full-Width Schema Visualizer for .MDB / .XLSX Legacy Column Mapping */}
      {activeSheetMeta && tabularInfo ? (
        <section
          aria-label="Schema Visualizer"
          data-testid="parsed-structure-panel"
          className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Parsed Database / Workbook Schema ·{' '}
                <span className="font-mono font-normal">
                  {inspectedFileName || tabularInfo.format.toUpperCase()}
                </span>
              </h2>
              <p
                data-testid="header-scan-summary"
                className="text-xs text-[#525A54] dark:text-[#9CA59E] tabular-nums"
              >
                {tabularInfo.sheetsOrTables.length} table/sheet(s) ·{' '}
                {activeSheetMeta.rowCount.toLocaleString()} rows · {activeSheetMeta.columns.length}{' '}
                headers scanned
                {(() => {
                  const activeReport = headerScanResult?.tables.find(
                    (t) => t.tableName === activeSheetMeta.name
                  );
                  if (!activeReport) return null;
                  const anomalyParts: string[] = [];
                  if (activeReport.duplicateHeaders.length > 0) {
                    anomalyParts.push(`${activeReport.duplicateHeaders.length} duplicate header(s)`);
                  }
                  if (activeReport.blankHeaders > 0) {
                    anomalyParts.push(`${activeReport.blankHeaders} blank header(s)`);
                  }
                  return (
                    <>
                      {' · '}
                      <span className="text-[#1B6B46] dark:text-[#48B07E] font-medium">
                        {activeReport.legacyDetectedColumns.length} legacy field
                        {activeReport.legacyDetectedColumns.length === 1 ? '' : 's'} detected
                      </span>
                      {anomalyParts.length > 0 && (
                        <>
                          {' · '}
                          <span className="text-[#945B00] dark:text-[#E0A038]">
                            {anomalyParts.join(', ')}
                          </span>
                        </>
                      )}
                    </>
                  );
                })()}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="sheet-select" className="text-xs font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap">
                  Table / Sheet
                </label>
                <select
                  id="sheet-select"
                  value={selectedSheet}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedSheet(next);
                    const meta = tabularInfo.sheetsOrTables.find((s) => s.name === next);
                    if (meta) {
                      const saved = mappingsByTable[next];
                      syncSchemaMappings(
                        saved ?? inferDefaultSchemaMappings(meta.columns, meta.sampleRows),
                        next
                      );
                    }
                  }}
                  className="h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                >
                  {tabularInfo.sheetsOrTables.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.rowCount.toLocaleString()} rows)
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="id-col-select" className="text-xs font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap">
                  Record ID
                </label>
                <select
                  id="id-col-select"
                  value={selectedIdCol}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedIdCol(nextId);
                    const updated = activeSheetMeta.columns.map((col) => {
                      const existing = schemaMappings.find((m) => m.sourceColumn === col) ?? {
                        sourceColumn: col,
                        targetField: 'metadata_passthrough' as const,
                        fontOverride: 'auto' as const,
                      };
                      if (col === nextId) return { ...existing, targetField: 'record_id' as const };
                      if (existing.targetField === 'record_id') {
                        return { ...existing, targetField: 'patient_ref' as const };
                      }
                      return existing;
                    });
                    syncSchemaMappings(updated);
                  }}
                  className="h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                >
                  {activeSheetMeta.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <SchemaMappingVisualizer
            sourceLabel={inspectedFileName || tabularInfo.format.toUpperCase()}
            tableName={activeSheetMeta.name}
            rowCount={activeSheetMeta.rowCount}
            columns={activeSheetMeta.columns}
            sampleRows={activeSheetMeta.sampleRows}
            mappings={schemaMappings}
            onChangeMappings={syncSchemaMappings}
            onAutoMap={() =>
              syncSchemaMappings(
                inferDefaultSchemaMappings(activeSheetMeta.columns, activeSheetMeta.sampleRows)
              )
            }
          />

          {/* Parsed Sample Rows Preview */}
          {activeSheetMeta.sampleRows.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Source Sample Preview (first {Math.min(4, activeSheetMeta.sampleRows.length)} rows)
              </div>
              <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-xs bg-[#F8F8F6] dark:bg-[#121413]">
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
                    <tr>
                      {activeSheetMeta.columns.slice(0, 8).map((col) => (
                        <th key={col} className="px-2.5 py-1.5 font-mono font-medium whitespace-nowrap">
                          {col}
                          {col === selectedIdCol ? ' (ID)' : selectedColumns.includes(col) ? ' *' : ''}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeSheetMeta.sampleRows.slice(0, 4).map((row, rIdx) => (
                      <tr key={rIdx} className="border-t border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]">
                        {activeSheetMeta.columns.slice(0, 8).map((col) => (
                          <td
                            key={col}
                            className="px-2.5 py-1.5 font-mono max-w-[180px] truncate text-[#181B18] dark:text-[#ECEEEB]"
                            title={String(row[col] ?? '')}
                          >
                            {String(row[col] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      ) : (
        <SchemaMappingVisualizer
          columns={[]}
          sampleRows={[]}
          mappings={[]}
          onChangeMappings={syncSchemaMappings}
          onAutoMap={() => {}}
          onUploadFile={openDropzone}
          onLoadSampleWorkbook={handleLoadSampleWorkbook}
          loadingSample={inspecting}
        />
      )}

      {/* 2. Real-Time Progress Monitor & Individual Document Status */}
      {!activeJob ? (
        <div className="space-y-4">
          <BatchStatusDashboard
            job={null}
            throughputSamples={[]}
            queuedFileCount={queuedFiles.length}
            queuedRowCount={totalQueuedRows}
            onRunSampleBatch={() => handleRunBatch(true)}
            runningSample={loading}
          />
          <BatchIntegrityPanel
            job={null}
            onRunSampleBatch={() => handleRunBatch(true)}
            runningSample={loading}
          />
        </div>
      ) : (
        <section
          aria-label="Real-time batch progress monitor"
          className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  Real-Time Progress Monitor · <span className="font-mono">{activeJob.id}</span>
                </h2>
                <span className={`text-xs font-medium capitalize ${docStatusColor(activeJob.status)}`}>
                  {activeJob.status}
                </span>
              </div>
              <p className="text-xs text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                Progress: {activeJob.status === 'completed' ? 100 : activeJob.progressPercent}% ·
                Files: {activeJob.processedFiles}/{activeJob.totalFiles} ·
                Records: {activeJob.processedRecords.toLocaleString()}/{activeJob.totalRecords.toLocaleString()}
                {activeJob.rowsPerSecond ? ` · ${activeJob.rowsPerSecond.toLocaleString()} rec/sec` : ''}
                {activeJob.status === 'running' && activeJob.etaSeconds ? ` · ETA ~${activeJob.etaSeconds}s` : ''}
                {activeJob.currentFilename ? ` · Active: ${activeJob.currentFilename}` : ''}
              </p>
            </div>

            {/* Primary Structured Export (CSV / JSON) + Report + ZIP Bundle */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] overflow-hidden">
                <label htmlFor="export-results-format" className="sr-only">
                  Export results format
                </label>
                <select
                  id="export-results-format"
                  value={downloadFormat}
                  onChange={(e) => setDownloadFormat(e.target.value as 'csv' | 'json')}
                  className="h-9 pl-2.5 pr-2 text-xs font-medium bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] border-r border-[#E0E3DC] dark:border-[#2D322E] focus:outline-none"
                >
                  <option value="csv">Structured CSV</option>
                  <option value="json">Structured JSON</option>
                </select>
                <button
                  type="button"
                  data-testid="download-batch-results"
                  disabled={downloadingKey !== null}
                  onClick={() => handleDownload(downloadFormat)}
                  title="Exports structured batch results with processed_status, source_reference, original_value, and final_unicode_text"
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {downloadingKey === downloadFormat
                    ? 'Exporting...'
                    : `Export ${downloadFormat.toUpperCase()} Results`}
                </button>
              </div>
              <button
                type="button"
                data-testid="export-batch-metadata-csv"
                disabled={downloadingKey !== null}
                onClick={handleExportMetadataCsv}
                title="Download CSV containing original file name, detected encoding, and final conversion timestamp for all items in the batch"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] bg-white dark:bg-[#121413] text-[#1B5E3F] dark:text-[#48B07E] hover:bg-[#EEF5F1] dark:hover:bg-[#192820] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                {downloadingKey === 'metadata-csv' ? 'Exporting Metadata...' : 'Export Metadata'}
              </button>
              <button
                type="button"
                data-testid="download-batch-report"
                disabled={downloadingKey !== null}
                onClick={() => handleDownload('report')}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] hover:border-[#1B5E3F] transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Download Report
              </button>
              <button
                type="button"
                data-testid="download-batch-summary-pdf"
                disabled={downloadingKey !== null}
                onClick={handleQuickSummaryPdf}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F]/50 dark:border-[#3A9668]/50 bg-[#EEF5F1] dark:bg-[#192820] text-[#1B5E3F] dark:text-[#48B07E] hover:border-[#1B5E3F] transition-colors whitespace-nowrap"
              >
                <FileBarChart2 className="w-3.5 h-3.5" aria-hidden="true" />
                {downloadingKey === 'summary-pdf' ? 'Building PDF...' : 'Summary PDF'}
              </button>
              <button
                type="button"
                data-testid="download-batch-zip"
                disabled={downloadingKey !== null}
                onClick={() => handleDownload('zip')}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] hover:border-[#1B5E3F] transition-colors whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                ZIP Bundle
              </button>
              {(['txt', 'xlsx'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={downloadingKey !== null}
                  onClick={() => handleDownload(fmt)}
                  className="inline-flex items-center gap-1 h-9 px-2.5 text-xs font-mono uppercase rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {downloadToast && (
            <div role="status" className="text-xs font-medium text-[#1B6B46] dark:text-[#48B07E]">
              {downloadToast}
            </div>
          )}

          {/* Live Progress Bar with Percentage Label */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                {activeJob.status === 'completed'
                  ? 'Batch conversion complete'
                  : activeJob.status === 'running'
                  ? `Processing ${activeJob.currentFilename || 'documents'}...`
                  : `Job ${activeJob.status}`}
              </span>
              <span className="font-mono font-semibold text-[#1B5E3F] dark:text-[#48B07E]">
                {activeJob.status === 'completed' ? 100 : activeJob.progressPercent}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Batch conversion progress"
              aria-valuenow={activeJob.status === 'completed' ? 100 : activeJob.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="w-full h-2.5 bg-[#F1F2EE] dark:bg-[#222623] rounded-xs overflow-hidden"
            >
              <div
                className="h-full bg-[#1B5E3F] dark:bg-[#3A9668]"
                style={{ width: `${activeJob.status === 'completed' ? 100 : activeJob.progressPercent}%` }}
              />
            </div>
          </div>

          {/* Summary Count of Processed / Successful / Warnings / Failed Documents */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Processed Documents</div>
              <div data-testid="summary-processed-docs" className="text-lg font-semibold font-mono text-[#181B18] dark:text-[#ECEEEB]">
                {activeJob.processedFiles} / {activeJob.totalFiles}
              </div>
            </div>
            <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Successful (Docs / Records)</div>
              <div data-testid="summary-succeeded-docs" className="text-lg font-semibold font-mono text-[#1B6B46] dark:text-[#48B07E]">
                {successfulDocsCount} <span className="text-xs font-normal">/ {activeJob.convertedRecords.toLocaleString()}</span>
              </div>
            </div>
            <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Warnings / Review Flagged</div>
              <div className="text-lg font-semibold font-mono text-[#945B00] dark:text-[#E0A038]">
                {activeJob.warningRecords.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Failed Documents</div>
              <div data-testid="summary-failed-docs" className="text-lg font-semibold font-mono text-[#B42318] dark:text-[#F06A60]">
                {failedDocsCount} <span className="text-xs font-normal">/ {activeJob.failedRecords.toLocaleString()} rec</span>
              </div>
            </div>
          </div>

          {/* Real-Time BatchStatusDashboard (Recharts Success-vs-Failure Ring + Active Throughput Ticker) */}
          <BatchStatusDashboard
            job={activeJob}
            throughputSamples={throughputSamplesByJob[activeJob.id] ?? []}
            queuedFileCount={queuedFiles.length}
            queuedRowCount={totalQueuedRows}
            onCancelJob={handleCancel}
          />

          {/* Batch Integrity Visualization (Recharts: Outcome Distribution & Common Error Types) */}
          <BatchIntegrityPanel
            job={activeJob}
            activeErrorCategory={errorCategoryFilter}
            onSelectErrorCategory={setErrorCategoryFilter}
          />

          {/* Conversion Summary Report (PDF) Generator */}
          <BatchSummaryReportCard
            job={activeJob}
            onGenerated={(msg) => {
              setDownloadToast(msg);
              setTimeout(() => setDownloadToast(null), 3500);
            }}
          />

          {/* Batch Merge to Single Watermarked PDF Utility */}
          <BatchMergePdfPanel
            job={activeJob}
            onMerged={(msg) => {
              setDownloadToast(msg);
              setTimeout(() => setDownloadToast(null), 3500);
            }}
          />

          {/* Individual File Status Table (click row to filter records) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Individual File Status ({activeJob.files.length})
              </h3>
              {selectedFileFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedFileFilter(null)}
                  className="text-xs text-[#1B5E3F] dark:text-[#48B07E] underline"
                >
                  Clear file filter ({selectedFileFilter})
                </button>
              )}
            </div>
            <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm">
              <table
                data-testid="batch-file-status-table"
                className="w-full text-xs text-left border-collapse tabular-nums"
              >
                <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
                  <tr>
                    <th className="px-3 py-2 font-medium">File</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Format / Font</th>
                    <th className="px-3 py-2 font-medium text-right">Processed</th>
                    <th className="px-3 py-2 font-medium text-right">Success</th>
                    <th className="px-3 py-2 font-medium text-right">Warnings</th>
                    <th className="px-3 py-2 font-medium text-right">Failed</th>
                    <th className="px-3 py-2 font-medium text-right">Duration</th>
                    <th className="px-3 py-2 font-medium">Outcome / Output Path</th>
                    <th className="px-3 py-2 font-medium text-right">Report</th>
                  </tr>
                </thead>
                <tbody>
                  {activeJob.files.map((f, idx) => {
                    const isSelectedFile = selectedFileFilter === f.filename;
                    const filePct =
                      f.status === 'completed' ||
                      f.status === 'completed_with_warnings' ||
                      f.status === 'failed' ||
                      f.status === 'unsupported'
                        ? 100
                        : f.totalRecords > 0
                        ? Math.round((f.processedRecords / f.totalRecords) * 100)
                        : 0;
                    return (
                      <tr
                        key={idx}
                        onClick={() =>
                          setSelectedFileFilter((prev) => (prev === f.filename ? null : f.filename))
                        }
                        className={`border-t border-[#E0E3DC] dark:border-[#2D322E] cursor-pointer transition-colors ${
                          isSelectedFile
                            ? 'bg-[#F1F2EE] dark:bg-[#222623]'
                            : 'hover:bg-[#F8F8F6] dark:hover:bg-[#121413]'
                        }`}
                      >
                        <td className="px-3 py-2 font-mono font-medium">
                          <div>{f.filename}</div>
                          <div className="mt-1 w-24 h-1 bg-[#E0E3DC] dark:bg-[#2D322E] rounded-xs overflow-hidden">
                            <div
                              className={`h-full ${
                                f.status === 'failed' || f.status === 'unsupported'
                                  ? 'bg-[#B42318] dark:bg-[#F06A60]'
                                  : 'bg-[#1B5E3F] dark:bg-[#3A9668]'
                              }`}
                              style={{ width: `${filePct}%` }}
                            />
                          </div>
                        </td>
                        <td className={`px-3 py-2 whitespace-nowrap font-medium ${docStatusColor(f.status)}`}>
                          <span className="inline-flex items-center gap-1.5">
                            {f.status === 'completed' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : f.status === 'completed_with_warnings' ? (
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : f.status === 'failed' || f.status === 'unsupported' ? (
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : f.status === 'processing' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {f.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <span className="uppercase font-mono">{f.format}</span>
                          <span className="text-[#525A54] dark:text-[#9CA59E]"> · {f.detectedFont}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {f.processedRecords.toLocaleString()} / {f.totalRecords.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#1B6B46] dark:text-[#48B07E]">
                          {f.convertedRecords.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#945B00] dark:text-[#E0A038]">
                          {f.warningRecords.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#B42318] dark:text-[#F06A60]">
                          {f.failedRecords.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{f.durationMs} ms</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] max-w-[220px] truncate" title={f.error || (f.plannedOutputs ?? []).join(', ')}>
                          {f.error
                            ? f.error
                            : (f.plannedOutputs ?? []).join(', ') || 'Default'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            data-testid={`download-file-report-${idx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownloadFileReport(f);
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F] whitespace-nowrap"
                          >
                            <Download className="w-3 h-3" aria-hidden="true" />
                            Report
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-[#F8F8F6] dark:bg-[#121413] border-t border-[#E0E3DC] dark:border-[#2D322E] font-medium text-[#181B18] dark:text-[#ECEEEB]">
                  <tr>
                    <td className="px-3 py-2" colSpan={3}>
                      Batch Totals · {activeJob.processedFiles}/{activeJob.totalFiles} files processed ({failedDocsCount} failed)
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {activeJob.processedRecords.toLocaleString()} / {activeJob.totalRecords.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#1B6B46] dark:text-[#48B07E]">
                      {activeJob.convertedRecords.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#945B00] dark:text-[#E0A038]">
                      {activeJob.warningRecords.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#B42318] dark:text-[#F06A60]">
                      {activeJob.failedRecords.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono" colSpan={3}>
                      {activeJob.files.reduce((sum, f) => sum + f.durationMs, 0).toFixed(2)} ms total
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Dedicated Per-File Execution Logs Pane (stdout / stderr) */}
          <BatchExecutionLogsPane
            job={activeJob}
            selectedFilename={selectedFileFilter}
            onSelectFilename={setSelectedFileFilter}
          />

          {/* Record-level inspection table with search & status filter */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-[#525A54]" aria-hidden="true" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Search record ID, column, or text..."
                  aria-label="Search batch records"
                  className="w-full h-9 pl-8 pr-3 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {errorCategoryFilter && (
                  <button
                    type="button"
                    data-testid="records-clear-error-filter"
                    onClick={() => setErrorCategoryFilter(null)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] text-[#1B5E3F] dark:text-[#48B07E] bg-[#EEF5F1] dark:bg-[#16241D]"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    Error filter: {errorCategoryFilter.replace(/_/g, ' ')} ({filteredRecords.length})
                  </button>
                )}
                <div className="flex items-center gap-1 p-1 bg-[#F1F2EE] dark:bg-[#222623] rounded-sm">
                  {(['all', 'decoded', 'review_required', 'malformed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`h-7 px-2.5 text-xs rounded-sm capitalize transition-colors ${
                        statusFilter === st
                          ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] font-medium'
                          : 'text-[#525A54] dark:text-[#9CA59E]'
                      }`}
                    >
                      {st.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm max-h-[340px] overflow-y-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E] sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-medium">Record ID</th>
                    <th className="px-3 py-2 font-medium">Column</th>
                    <th className="px-3 py-2 font-medium">Original Source</th>
                    <th className="px-3 py-2 font-medium">Converted Unicode</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.slice(0, 200).map((r) => (
                    <tr key={`${r.recordIndex}-${r.recordId}-${r.sourceColumn}`} className="border-t border-[#E0E3DC] dark:border-[#2D322E]">
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{r.recordId}</td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{r.sourceColumn}</td>
                      <td className="px-3 py-2 font-mono max-w-[220px] break-all">{r.originalValue}</td>
                      <td className="px-3 py-2 font-devanagari text-[13px] max-w-[240px] break-words">
                        {r.convertedValue}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap font-medium">{r.status.replace('_', ' ')}</td>
                    </tr>
                  ))}
                  {filteredRecords.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-[#525A54] dark:text-[#9CA59E]">
                        No records match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {jobs.length > 1 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-[#525A54] dark:text-[#9CA59E]">
            Recent Batch Jobs ({jobs.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {jobs.map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => setActiveJob(j)}
                className={`h-8 px-3 text-xs font-mono rounded-sm border transition-colors ${
                  activeJob?.id === j.id
                    ? 'border-[#1B5E3F] bg-[#1B5E3F] text-white'
                    : 'border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]'
                }`}
              >
                {j.id} · {j.status}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* 3. Pipeline Integration Guide (Local REST API & Request Payloads) */}
      <PipelineIntegrationGuide
        namingPattern={namingPattern}
        directoryStructure={directoryStructure}
        directoryPattern={directoryPattern}
        outputFormats={outputFormats}
        sheetOrTable={selectedSheet || undefined}
        legacyFont={legacyFont}
        mode={mode}
        columnMappings={schemaMappings}
      />

      {/* Pre-Processing 50-Line Side-by-Side Preview Modal */}
      <BatchPreprocessPreviewModal
        open={previewModalOpen}
        queuedFiles={queuedFiles}
        initialFileId={previewTargetFileId}
        defaultLegacyFont={legacyFont}
        defaultSourceEncoding={sourceEncoding}
        defaultMode={mode}
        sheetOrTable={selectedSheet || undefined}
        mdbPassword={mdbPassword || undefined}
        onApplySettings={(nextFont, nextEnc) => {
          setLegacyFont(nextFont);
          setSourceEncoding(nextEnc);
          setDownloadToast(`Applied preview settings (profile=${nextFont}, encoding=${nextEnc})`);
          setTimeout(() => setDownloadToast(null), 3000);
        }}
        onClose={() => setPreviewModalOpen(false)}
      />
    </div>
  );
};
