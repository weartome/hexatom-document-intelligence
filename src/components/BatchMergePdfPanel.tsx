import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileDown, Layers, Stamp } from 'lucide-react';
import type {
  StudioPaperSize,
  StudioPdfTheme,
  StudioWatermarkColor,
  StudioWatermarkPlacement,
} from '../../converter/tools/document-studio';
import type { BatchJob } from '../../converter/types';
import { downloadMergedBatchPdfApi } from '../services/api';

interface Props {
  job: BatchJob;
  onMerged?: (message: string) => void;
}

const WATERMARK_HEX: Record<StudioWatermarkColor, string> = {
  slate: '#334155',
  emerald: '#1B5E3F',
  crimson: '#B42318',
  amber: '#945B00',
};

export const BatchMergePdfPanel: React.FC<Props> = ({ job, onMerged }) => {
  const eligibleFiles = useMemo(
    () =>
      job.files.filter(
        (f) => f.status !== 'failed' && f.status !== 'unsupported' && f.records.length > 0
      ),
    [job.files]
  );

  const eligibleRecords = useMemo(
    () =>
      eligibleFiles.flatMap((f) =>
        f.records.map((r) => ({
          key: `${f.filename}::${r.recordIndex}::${r.sourceColumn}`,
          filename: f.filename,
          recordId: r.recordId || `#${r.recordIndex + 1}`,
          column: r.sourceColumn,
          status: r.status,
          preview: (r.convertedValue || r.originalValue).slice(0, 72),
        }))
      ),
    [eligibleFiles]
  );

  // Default to file-level when multiple files exist; record-level when merging records inside a single multi-record batch file
  const [granularity, setGranularity] = useState<'file' | 'record'>(
    eligibleFiles.length > 1 ? 'file' : 'record'
  );
  const [selectedFiles, setSelectedFiles] = useState<string[]>(() =>
    eligibleFiles.map((f) => f.filename)
  );
  const [selectedRecords, setSelectedRecords] = useState<string[]>(() =>
    eligibleRecords.slice(0, 100).map((r) => r.key)
  );

  // Re-sync default selections when active batch job changes
  useEffect(() => {
    setGranularity(eligibleFiles.length > 1 ? 'file' : 'record');
    setSelectedFiles(eligibleFiles.map((f) => f.filename));
    setSelectedRecords(eligibleRecords.slice(0, 100).map((r) => r.key));
  }, [job.id, eligibleFiles.length, eligibleRecords.length]);

  const [title, setTitle] = useState(`Hexatom Merged Archive (${job.id})`);
  const [paperSize, setPaperSize] = useState<StudioPaperSize>('a4');
  const [theme, setTheme] = useState<StudioPdfTheme>('clean-light');
  const [includeCoverPage, setIncludeCoverPage] = useState(true);
  const [pageBreakPerDocument, setPageBreakPerDocument] = useState(true);

  // Custom watermark controls
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [watermarkText, setWatermarkText] = useState('VERIFIED BATCH ARCHIVE');
  const [watermarkPlacement, setWatermarkPlacement] = useState<StudioWatermarkPlacement>('diagonal');
  const [watermarkColor, setWatermarkColor] = useState<StudioWatermarkColor>('emerald');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.16);
  const [watermarkFontSize, setWatermarkFontSize] = useState(40);

  const [merging, setMerging] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedCount = granularity === 'file' ? selectedFiles.length : selectedRecords.length;

  const toggleFile = (filename: string) => {
    setSelectedFiles((prev) =>
      prev.includes(filename) ? prev.filter((x) => x !== filename) : [...prev, filename]
    );
  };

  const toggleRecord = (key: string) => {
    setSelectedRecords((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );
  };

  const handleSelectAll = () => {
    if (granularity === 'file') {
      setSelectedFiles(eligibleFiles.map((f) => f.filename));
    } else {
      setSelectedRecords(eligibleRecords.slice(0, 500).map((r) => r.key));
    }
  };

  const handleSelectNone = () => {
    if (granularity === 'file') setSelectedFiles([]);
    else setSelectedRecords([]);
  };

  const handleMergeDownload = async () => {
    if (selectedCount === 0) {
      setErrorMsg('Select at least one converted output to merge into a PDF.');
      return;
    }
    setMerging(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await downloadMergedBatchPdfApi(job.id, {
        granularity,
        selectedFilenames: granularity === 'file' ? selectedFiles : undefined,
        selectedRecordKeys: granularity === 'record' ? selectedRecords : undefined,
        title: title.trim() || `Hexatom Merged Archive (${job.id})`,
        paperSize,
        theme,
        includeCoverPage,
        pageBreakPerDocument,
        watermark: {
          enabled: watermarkEnabled && watermarkText.trim().length > 0,
          text: watermarkText.trim(),
          placement: watermarkPlacement,
          opacity: watermarkOpacity,
          fontSize: watermarkFontSize,
          color: watermarkColor,
        },
      });
      const msg = `Merged ${res.documentCount} output${res.documentCount === 1 ? '' : 's'} into ${res.filename} (${res.pageCount} pages${
        res.watermarkApplied ? ', watermarked' : ''
      })`;
      setStatusMsg(msg);
      onMerged?.(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to merge batch outputs to PDF.');
    } finally {
      setMerging(false);
    }
  };

  if (eligibleFiles.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Merge converted batch outputs into watermarked PDF"
      data-testid="batch-merge-pdf-panel"
      className="rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <div>
            <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Merge Converted Outputs into Single Watermarked PDF
            </h3>
            <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
              Combine selected batch files or converted records into one archive PDF with cover index and custom page watermark.
            </p>
          </div>
        </div>
        <div className="inline-flex p-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]">
          <button
            type="button"
            onClick={() => setGranularity('file')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-xs transition-colors ${
              granularity === 'file'
                ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                : 'text-[#525A54] dark:text-[#9CA59E]'
            }`}
          >
            By File ({eligibleFiles.length})
          </button>
          <button
            type="button"
            onClick={() => setGranularity('record')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-xs transition-colors ${
              granularity === 'record'
                ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                : 'text-[#525A54] dark:text-[#9CA59E]'
            }`}
          >
            By Record ({eligibleRecords.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Output Selection Checklist (5 cols) */}
        <div className="lg:col-span-5 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
              Selected for Merge ({selectedCount})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAll}
                className="text-[#1B5E3F] dark:text-[#48B07E] hover:underline"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={handleSelectNone}
                className="text-[#525A54] dark:text-[#9CA59E] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] max-h-[210px] overflow-y-auto divide-y divide-[#E0E3DC]/60 dark:divide-[#2D322E]/60">
            {granularity === 'file'
              ? eligibleFiles.map((f) => {
                  const checked = selectedFiles.includes(f.filename);
                  return (
                    <label
                      key={f.filename}
                      className="flex items-start gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#F8F8F6] dark:hover:bg-[#121413]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFile(f.filename)}
                        className="mt-0.5 accent-[#1B5E3F]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono font-medium text-[#181B18] dark:text-[#ECEEEB] truncate">
                          {f.filename}
                        </div>
                        <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                          {f.records.length} record{f.records.length === 1 ? '' : 's'} · {f.detectedFont}
                        </div>
                      </div>
                    </label>
                  );
                })
              : eligibleRecords.slice(0, 120).map((r) => {
                  const checked = selectedRecords.includes(r.key);
                  return (
                    <label
                      key={r.key}
                      className="flex items-start gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-[#F8F8F6] dark:hover:bg-[#121413]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRecord(r.key)}
                        className="mt-0.5 accent-[#1B5E3F]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-[#181B18] dark:text-[#ECEEEB] truncate">
                            {r.recordId} · {r.column}
                          </span>
                          <span className="text-[10.5px] font-mono text-[#525A54] dark:text-[#9CA59E] shrink-0">
                            {r.status}
                          </span>
                        </div>
                        <div className="text-[11px] font-devanagari text-[#525A54] dark:text-[#9CA59E] truncate">
                          {r.preview}
                        </div>
                      </div>
                    </label>
                  );
                })}
          </div>
        </div>

        {/* Right: PDF Layout, Custom Watermark & Preview (7 cols) */}
        <div className="lg:col-span-7 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="batch-merge-title" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Merged PDF Title
              </label>
              <input
                id="batch-merge-title"
                type="text"
                value={title}
                maxLength={140}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-8 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="batch-merge-paper" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Paper Size
              </label>
              <select
                id="batch-merge-paper"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as StudioPaperSize)}
                className="w-full h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]"
              >
                <option value="a4">A4 (210 x 297 mm)</option>
                <option value="letter">US Letter (8.5 x 11 in)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="batch-merge-theme" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Typography
              </label>
              <select
                id="batch-merge-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as StudioPdfTheme)}
                className="w-full h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]"
              >
                <option value="clean-light">Clean Sans</option>
                <option value="editorial-serif">Editorial Serif</option>
                <option value="technical-mono">Technical Mono</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#181B18] dark:text-[#ECEEEB]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCoverPage}
                onChange={(e) => setIncludeCoverPage(e.target.checked)}
                className="accent-[#1B5E3F]"
              />
              <span>Include cover page &amp; document index</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={pageBreakPerDocument}
                onChange={(e) => setPageBreakPerDocument(e.target.checked)}
                className="accent-[#1B5E3F]"
              />
              <span>Start each output on a new page</span>
            </label>
          </div>

          {/* Watermark Settings Bar */}
          <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer text-[#181B18] dark:text-[#ECEEEB]">
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={(e) => setWatermarkEnabled(e.target.checked)}
                  data-testid="batch-merge-watermark-toggle"
                  className="accent-[#1B5E3F]"
                />
                <Stamp className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
                <span>Watermark Every Merged Page</span>
              </label>
              {watermarkEnabled && watermarkText.trim() && (
                <span
                  className="px-2 py-0.5 rounded-xs border border-dashed text-[10.5px] font-bold uppercase tracking-wider"
                  style={{
                    color: WATERMARK_HEX[watermarkColor],
                    borderColor: WATERMARK_HEX[watermarkColor],
                    opacity: Math.min(0.95, watermarkOpacity + 0.45),
                  }}
                >
                  {watermarkText.trim()}
                </span>
              )}
            </div>

            {watermarkEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  id="batch-wm-text"
                  aria-label="Merged PDF watermark text"
                  type="text"
                  value={watermarkText}
                  maxLength={80}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  placeholder="Watermark text..."
                  className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                />
                <select
                  aria-label="Watermark placement"
                  value={watermarkPlacement}
                  onChange={(e) => setWatermarkPlacement(e.target.value as StudioWatermarkPlacement)}
                  className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                >
                  <option value="diagonal">Diagonal Center</option>
                  <option value="tiled">Tiled Pattern</option>
                  <option value="header-footer">Header &amp; Footer Stamp</option>
                </select>
                <select
                  aria-label="Watermark ink tone"
                  value={watermarkColor}
                  onChange={(e) => setWatermarkColor(e.target.value as StudioWatermarkColor)}
                  className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                >
                  <option value="emerald">Hexatom Emerald</option>
                  <option value="slate">Slate Neutral</option>
                  <option value="crimson">Alert Crimson</option>
                  <option value="amber">Archive Amber</option>
                </select>
                <div className="sm:col-span-2 flex items-center gap-2 text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                  <span className="shrink-0 tabular-nums">Opacity {Math.round(watermarkOpacity * 100)}%</span>
                  <input
                    aria-label="Watermark opacity"
                    type="range"
                    min={0.06}
                    max={0.45}
                    step={0.02}
                    value={watermarkOpacity}
                    onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                    className="w-full accent-[#1B5E3F]"
                  />
                </div>
                <div className="flex items-center gap-2 text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                  <span className="shrink-0 tabular-nums">{watermarkFontSize}pt</span>
                  <input
                    aria-label="Watermark font size"
                    type="range"
                    min={18}
                    max={60}
                    step={2}
                    value={watermarkFontSize}
                    onChange={(e) => setWatermarkFontSize(Number(e.target.value))}
                    className="w-full accent-[#1B5E3F]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={merging || selectedCount === 0}
              onClick={handleMergeDownload}
              data-testid="batch-merge-pdf-download-btn"
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {merging
                  ? 'Merging Watermarked PDF...'
                  : `Merge ${selectedCount} Output${selectedCount === 1 ? '' : 's'} to PDF (.pdf)`}
              </span>
            </button>
            {statusMsg && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6B46] dark:text-[#48B07E]">
                <Check className="w-3.5 h-3.5 shrink-0" />
                {statusMsg}
              </span>
            )}
            {errorMsg && <span className="text-xs text-[#B42318] dark:text-[#F06A60]">{errorMsg}</span>}
          </div>
        </div>
      </div>
    </section>
  );
};
