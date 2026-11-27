import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileBarChart2,
  FileText,
  Loader2,
  Terminal,
} from 'lucide-react';
import type { BatchJob } from '../../converter/types';
import { downloadBatchSummaryPdfApi } from '../services/api';

interface Props {
  job: BatchJob;
  onGenerated: (message: string) => void;
}

export const BatchSummaryReportCard: React.FC<Props> = ({ job, onGenerated }) => {
  const [title, setTitle] = useState('');
  const [paperSize, setPaperSize] = useState<'a4' | 'letter'>('a4');
  const [includeAnomalyRecords, setIncludeAnomalyRecords] = useState(true);
  const [includeErrorLogs, setIncludeErrorLogs] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastReportMeta, setLastReportMeta] = useState<{
    filename: string;
    pageCount: number;
    filesCount: number;
    anomaliesCount: number;
  } | null>(null);

  const previewStats = useMemo(() => {
    const encCounts = new Map<string, number>();
    let anomaliesCount = 0;
    let errorLogsCount = 0;

    for (const f of job.files) {
      if (f.status === 'failed' || f.status === 'unsupported' || f.error) {
        anomaliesCount += 1;
      }
      if (f.records.length > 0) {
        for (const r of f.records) {
          const enc = (r.detectedFont || f.detectedFont || 'unknown').trim() || 'unknown';
          encCounts.set(enc, (encCounts.get(enc) ?? 0) + 1);
          if (
            r.error ||
            r.warningsCount > 0 ||
            r.status === 'review_required' ||
            r.status === 'malformed' ||
            r.status === 'unsupported' ||
            r.status === 'partially_decoded'
          ) {
            anomaliesCount += 1;
          }
        }
      } else {
        const enc = (f.detectedFont || 'unknown').trim() || 'unknown';
        encCounts.set(enc, (encCounts.get(enc) ?? 0) + 1);
      }

      for (const entry of f.logs ?? []) {
        if (entry.stream === 'stderr' || entry.level === 'error' || entry.level === 'warn') {
          errorLogsCount += 1;
        }
      }
    }

    const encodings = Array.from(encCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    return {
      filesCount: job.files.length,
      encodings,
      anomaliesCount,
      errorLogsCount,
    };
  }, [job]);

  const handleGeneratePdf = async () => {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await downloadBatchSummaryPdfApi(job.id, {
        title: title.trim() || undefined,
        paperSize,
        includeAnomalyRecords,
        includeErrorLogs,
      });
      setLastReportMeta({
        filename: res.filename,
        pageCount: res.pageCount,
        filesCount: res.filesCount,
        anomaliesCount: res.anomaliesCount,
      });
      onGenerated(
        `Generated ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}, ${res.filesCount} file${res.filesCount === 1 ? '' : 's'})`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate Conversion Summary Report PDF.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section
      aria-label="Conversion Summary Report PDF"
      data-testid="batch-summary-report-card"
      className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Conversion Summary Report (PDF)
            </h3>
          </div>
          <p className="text-[11.5px] text-[#525A54] dark:text-[#9CA59E]">
            Compile a structured audit PDF listing all processed files, detected encodings, flagged anomalies, and stderr execution logs for <span className="font-mono">{job.id}</span>.
          </p>
        </div>

        <button
          type="button"
          data-testid="batch-summary-pdf-btn"
          disabled={generating || job.files.length === 0}
          onClick={handleGeneratePdf}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {generating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{generating ? 'Generating PDF...' : 'Generate Conversion Summary PDF'}</span>
        </button>
      </div>

      {/* Live Audit Contents Preview Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
        <div className="px-3 py-2 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Files Listed</div>
          <div data-testid="summary-pdf-files-count" className="text-sm font-semibold font-mono text-[#181B18] dark:text-[#ECEEEB]">
            {previewStats.filesCount}
          </div>
        </div>
        <div className="px-3 py-2 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Detected Encodings</div>
          <div data-testid="summary-pdf-encodings-count" className="text-sm font-semibold font-mono text-[#1B6B46] dark:text-[#48B07E]">
            {previewStats.encodings.length}
          </div>
        </div>
        <div className="px-3 py-2 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]">
          <div className="flex items-center gap-1 text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">
            <AlertTriangle className="w-3 h-3 text-[#945B00] dark:text-[#E0A038]" aria-hidden="true" />
            <span>Anomalies</span>
          </div>
          <div
            data-testid="summary-pdf-anomalies-count"
            className={`text-sm font-semibold font-mono ${
              previewStats.anomaliesCount > 0
                ? 'text-[#945B00] dark:text-[#E0A038]'
                : 'text-[#181B18] dark:text-[#ECEEEB]'
            }`}
          >
            {previewStats.anomaliesCount}
          </div>
        </div>
        <div className="px-3 py-2 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]">
          <div className="flex items-center gap-1 text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">
            <Terminal className="w-3 h-3 text-[#B42318] dark:text-[#F06A60]" aria-hidden="true" />
            <span>Error / Warn Logs</span>
          </div>
          <div
            data-testid="summary-pdf-errorlogs-count"
            className={`text-sm font-semibold font-mono ${
              previewStats.errorLogsCount > 0
                ? 'text-[#B42318] dark:text-[#F06A60]'
                : 'text-[#1B6B46] dark:text-[#48B07E]'
            }`}
          >
            {previewStats.errorLogsCount}
          </div>
        </div>
      </div>

      {/* Detected Encodings Summary Tags */}
      {previewStats.encodings.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#525A54] dark:text-[#9CA59E] font-medium">Detected profiles:</span>
          {previewStats.encodings.slice(0, 6).map((enc) => (
            <span
              key={enc.name}
              className="px-2 py-0.5 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] font-mono text-[#181B18] dark:text-[#ECEEEB] tabular-nums"
            >
              {enc.name} ({enc.count})
            </span>
          ))}
        </div>
      )}

      {/* Report Configuration Controls */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 border-t border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="md:col-span-5 space-y-1">
          <label htmlFor="summary-pdf-title" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
            Report Title (optional)
          </label>
          <input
            id="summary-pdf-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`Conversion Summary Report (${job.id})`}
            className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
          />
        </div>
        <div className="md:col-span-2 space-y-1">
          <label htmlFor="summary-pdf-paper" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
            Paper Size
          </label>
          <select
            id="summary-pdf-paper"
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value as 'a4' | 'letter')}
            className="w-full h-9 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
          >
            <option value="a4">A4</option>
            <option value="letter">US Letter</option>
          </select>
        </div>
        <div className="md:col-span-5 flex flex-wrap items-end gap-4 pb-1.5 text-xs text-[#181B18] dark:text-[#ECEEEB]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAnomalyRecords}
              onChange={(e) => setIncludeAnomalyRecords(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Include anomalies table</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeErrorLogs}
              onChange={(e) => setIncludeErrorLogs(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Include error logs (stderr)</span>
          </label>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-3 py-2 text-xs rounded-xs border border-[#B42318] dark:border-[#F06A60] bg-white dark:bg-[#191C1A] text-[#B42318] dark:text-[#F06A60]"
        >
          {errorMsg}
        </div>
      )}

      {lastReportMeta && (
        <div
          role="status"
          data-testid="batch-summary-pdf-status"
          className="flex items-start gap-2 text-xs text-[#1B6B46] dark:text-[#48B07E] min-w-0"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0 break-words">
            Saved <span className="font-mono font-medium break-all">{lastReportMeta.filename}</span> ({lastReportMeta.pageCount} page
            {lastReportMeta.pageCount === 1 ? '' : 's'}, {lastReportMeta.filesCount} file
            {lastReportMeta.filesCount === 1 ? '' : 's'}, {lastReportMeta.anomaliesCount} anomal
            {lastReportMeta.anomaliesCount === 1 ? 'y' : 'ies'}).
          </span>
        </div>
      )}
    </section>
  );
};
