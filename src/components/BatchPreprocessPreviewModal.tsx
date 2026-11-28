import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Eye, Loader2, X } from 'lucide-react';
import type { BatchPreprocessPreviewResult } from '../../converter/tools/batch-metadata-preview';
import type {
  ConversionMode,
  LegacyFontProfileId,
  SourceEncodingOption,
} from '../../converter/types';
import { previewBatchDocumentApi } from '../services/api';
import type { QueuedBatchFile } from '../utils/batchDropParser';

interface Props {
  open: boolean;
  queuedFiles: QueuedBatchFile[];
  initialFileId: string | null;
  defaultLegacyFont: LegacyFontProfileId;
  defaultSourceEncoding: SourceEncodingOption;
  defaultMode: ConversionMode;
  sheetOrTable?: string;
  mdbPassword?: string;
  onApplySettings: (legacyFont: LegacyFontProfileId, sourceEncoding: SourceEncodingOption) => void;
  onClose: () => void;
}

export const BatchPreprocessPreviewModal: React.FC<Props> = ({
  open,
  queuedFiles,
  initialFileId,
  defaultLegacyFont,
  defaultSourceEncoding,
  defaultMode,
  sheetOrTable,
  mdbPassword,
  onApplySettings,
  onClose,
}) => {
  const [selectedFileId, setSelectedFileId] = useState<string>(initialFileId ?? '');
  const [legacyFont, setLegacyFont] = useState<LegacyFontProfileId>(defaultLegacyFont);
  const [sourceEncoding, setSourceEncoding] = useState<SourceEncodingOption>(defaultSourceEncoding);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [showRawRtf, setShowRawRtf] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<BatchPreprocessPreviewResult | null>(null);

  // Sync defaults whenever modal opens or initial target file changes
  useEffect(() => {
    if (!open) return;
    setLegacyFont(defaultLegacyFont);
    setSourceEncoding(defaultSourceEncoding);
    setOnlyChanged(false);
    setShowRawRtf(false);
    if (initialFileId && queuedFiles.some((f) => f.id === initialFileId)) {
      setSelectedFileId(initialFileId);
    } else if (queuedFiles.length > 0) {
      setSelectedFileId(queuedFiles[0].id);
    } else {
      setSelectedFileId('__sample_mixed_csv__');
    }
  }, [open, initialFileId, queuedFiles, defaultLegacyFont, defaultSourceEncoding]);

  // Escape to close + lock body scroll while open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const activeQueuedFile = useMemo(
    () => queuedFiles.find((f) => f.id === selectedFileId) ?? null,
    [queuedFiles, selectedFileId]
  );

  // Fetch 50-line side-by-side preview whenever file/profile/encoding changes
  useEffect(() => {
    if (!open || !selectedFileId) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    const req = activeQueuedFile
      ? previewBatchDocumentApi({
          file: activeQueuedFile.file,
          legacyFont,
          sourceEncoding,
          mode: defaultMode,
          maxLines: 50,
          sheetOrTable,
          mdbPassword,
        })
      : previewBatchDocumentApi({
          sampleId: 'mixed-csv',
          legacyFont,
          sourceEncoding,
          mode: defaultMode,
          maxLines: 50,
        });

    req
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setErrorMsg(err instanceof Error ? err.message : 'Failed to generate pre-processing preview.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedFileId, activeQueuedFile, legacyFont, sourceEncoding, defaultMode, sheetOrTable, mdbPassword]);

  const visibleLines = useMemo(() => {
    if (!preview) return [];
    return onlyChanged ? preview.lines.filter((l) => l.changed) : preview.lines;
  }, [preview, onlyChanged]);

  if (!open) return null;

  const settingsChanged =
    legacyFont !== defaultLegacyFont || sourceEncoding !== defaultSourceEncoding;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-2.5 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-preview-modal-title"
        data-testid="batch-preprocess-preview-modal"
        className="w-full max-w-6xl max-h-[90dvh] flex flex-col rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#E0E3DC] dark:border-[#2D322E] flex items-start justify-between gap-3 bg-[#F8F8F6] dark:bg-[#121413]">
          <div className="space-y-1 min-w-0">
            <div className="flex items-start gap-2">
              <Eye className="w-4 h-4 mt-0.5 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
              <h2
                id="batch-preview-modal-title"
                className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-snug"
              >
                Pre-Processing Preview — First 50 Lines (Raw Legacy vs Predicted Unicode)
              </h2>
            </div>
            {preview && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                <span className="font-mono font-medium text-[#181B18] dark:text-[#ECEEEB]">
                  {preview.filename}
                </span>
                <span className="uppercase font-mono px-1.5 py-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623]">
                  {preview.format}
                </span>
                <span>
                  Encoding:{' '}
                  <strong data-testid="preview-modal-encoding-badge" className="font-mono text-[#181B18] dark:text-[#ECEEEB]">
                    {preview.detectedEncoding}
                  </strong>
                </span>
                <span>
                  Profile:{' '}
                  <strong data-testid="preview-modal-profile-badge" className="font-mono text-[#1B5E3F] dark:text-[#48B07E]">
                    {preview.detectedFontProfile}
                  </strong>
                </span>
                <span data-testid="preview-modal-line-stats">
                  Showing {preview.previewedLineCount} of {preview.totalLinesInDocument.toLocaleString()} lines ({preview.changedLineCount} transformed)
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            data-testid="preview-modal-close"
            onClick={onClose}
            aria-label="Close pre-processing preview modal"
            className="p-1.5 rounded-sm text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Override Controls */}
        <div className="px-4 py-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E] flex flex-wrap items-center justify-between gap-2.5 text-xs bg-white dark:bg-[#191C1A]">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {queuedFiles.length > 0 && (
              <div className="flex items-center gap-1.5 min-w-0">
                <label htmlFor="preview-modal-file" className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap">
                  Document:
                </label>
                <select
                  id="preview-modal-file"
                  data-testid="preview-modal-file-select"
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                  className="h-8 px-2 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] max-w-[210px]"
                >
                  {queuedFiles.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.filename}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <label htmlFor="preview-modal-profile-select" className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap">
                Profile:
              </label>
              <select
                id="preview-modal-profile-select"
                data-testid="preview-modal-profile"
                value={legacyFont}
                onChange={(e) => setLegacyFont(e.target.value as LegacyFontProfileId)}
                className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
              >
                <option value="auto">Auto Detect</option>
                <option value="devlys-020">DevLys 020</option>
                <option value="devlys-010">DevLys 010</option>
                <option value="kruti-dev-010">Kruti Dev 010</option>
                <option value="myanmar-zawgyi">Myanmar Zawgyi</option>
                <option value="preserve-raw">Preserve Raw</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="preview-modal-enc-select" className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap">
                Encoding:
              </label>
              <select
                id="preview-modal-enc-select"
                data-testid="preview-modal-encoding"
                value={sourceEncoding}
                onChange={(e) => setSourceEncoding(e.target.value as SourceEncodingOption)}
                className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
              >
                <option value="auto">Auto</option>
                <option value="utf-8">UTF-8</option>
                <option value="windows-1252">Windows-1252</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
              <input
                type="checkbox"
                data-testid="preview-modal-only-changed"
                checked={onlyChanged}
                onChange={(e) => setOnlyChanged(e.target.checked)}
                className="accent-[#1B5E3F]"
              />
              <span>Changed lines only</span>
            </label>
            {preview?.rawRtfLines && preview.rawRtfLines.length > 0 && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
                <input
                  type="checkbox"
                  data-testid="preview-modal-raw-rtf-toggle"
                  checked={showRawRtf}
                  onChange={(e) => setShowRawRtf(e.target.checked)}
                  className="accent-[#1B5E3F]"
                />
                <span>Show raw RTF tags</span>
              </label>
            )}
          </div>
        </div>

        {/* Body: Side-by-Side First 50 Lines */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-[#F8F8F6] dark:bg-[#121413]">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#525A54] dark:text-[#9CA59E]">
              <Loader2 className="w-5 h-5 animate-spin text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <span>Simulating deterministic Unicode conversion on first 50 lines...</span>
            </div>
          ) : errorMsg ? (
            <div
              role="alert"
              className="p-4 rounded-sm border border-[#B42318] dark:border-[#F06A60] bg-white dark:bg-[#191C1A] text-xs text-[#B42318] dark:text-[#F06A60] flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : preview && visibleLines.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#525A54] dark:text-[#9CA59E]">
              {onlyChanged
                ? 'No lines changed under the selected profile. Uncheck "Changed lines only" or pick a legacy font profile above.'
                : 'No readable lines were found in this file.'}
            </div>
          ) : preview ? (
            <div className="space-y-3">
              {preview.warnings.length > 0 && (
                <div className="px-3 py-2 rounded-sm border border-[#945B00]/40 dark:border-[#E0A038]/40 bg-[#FDF9F1] dark:bg-[#221D13] text-[11.5px] text-[#945B00] dark:text-[#E0A038] flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{preview.warnings.slice(0, 3).join(' · ')}</span>
                </div>
              )}

              <div
                data-testid="preview-modal-comparison-table"
                className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] overflow-hidden"
              >
                {/* Sticky Column Headers (desktop) */}
                <div className="hidden md:grid md:grid-cols-[54px_1fr_1fr] bg-[#F1F2EE] dark:bg-[#222623] border-b border-[#E0E3DC] dark:border-[#2D322E] text-[11px] font-semibold text-[#525A54] dark:text-[#9CA59E]">
                  <div className="px-2.5 py-2 text-right">Line</div>
                  <div className="px-3 py-2 border-l border-[#E0E3DC] dark:border-[#2D322E]">
                    Raw Legacy Format{showRawRtf ? ' (Raw RTF)' : ''}
                  </div>
                  <div className="px-3 py-2 border-l border-[#E0E3DC] dark:border-[#2D322E]">
                    Predicted Unicode Output
                  </div>
                </div>

                {/* Synchronized Line Rows */}
                <div className="divide-y divide-[#E0E3DC] dark:divide-[#2D322E]">
                  {visibleLines.map((line) => {
                    const leftText =
                      showRawRtf && preview.rawRtfLines
                        ? preview.rawRtfLines[line.lineNumber - 1] ?? line.rawLegacy
                        : line.rawLegacy;
                    return (
                      <div
                        key={line.lineNumber}
                        data-testid={`preview-line-${line.lineNumber}`}
                        className="grid grid-cols-1 md:grid-cols-[54px_1fr_1fr] text-xs"
                      >
                        {/* Line Number */}
                        <div className="px-2.5 py-1.5 md:py-2 bg-[#F8F8F6] dark:bg-[#121413] md:bg-transparent flex items-center justify-between md:justify-end gap-2 font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                          <span>L{line.lineNumber}</span>
                          {line.changed && (
                            <span className="md:hidden px-1.5 py-0.5 text-[10px] font-sans font-medium rounded-xs bg-[#1B6B46]/12 text-[#1B6B46] dark:text-[#48B07E]">
                              Transformed
                            </span>
                          )}
                        </div>

                        {/* Left: Raw Legacy */}
                        <div
                          className={`px-3 py-2 md:border-l border-[#E0E3DC] dark:border-[#2D322E] font-mono text-[11.5px] leading-relaxed break-all whitespace-pre-wrap ${
                            line.changed
                              ? 'bg-[#FDF9F1] dark:bg-[#221D13] text-[#181B18] dark:text-[#ECEEEB]'
                              : 'text-[#525A54] dark:text-[#9CA59E]'
                          }`}
                        >
                          <div className="md:hidden text-[10px] font-sans uppercase tracking-wide text-[#525A54] dark:text-[#9CA59E] mb-0.5">
                            Raw Legacy
                          </div>
                          {leftText || <span className="italic opacity-50">(empty line)</span>}
                        </div>

                        {/* Right: Predicted Unicode */}
                        <div
                          className={`px-3 py-2 border-t md:border-t-0 md:border-l border-[#E0E3DC] dark:border-[#2D322E] font-devanagari text-[13px] leading-relaxed break-words whitespace-pre-wrap ${
                            line.changed
                              ? 'bg-[#EEF5F1]/70 dark:bg-[#16241D]/70 text-[#181B18] dark:text-[#ECEEEB]'
                              : 'text-[#525A54] dark:text-[#9CA59E]'
                          }`}
                        >
                          <div className="md:hidden text-[10px] font-sans uppercase tracking-wide text-[#1B6B46] dark:text-[#48B07E] mb-0.5">
                            Predicted Unicode
                          </div>
                          {line.predictedUnicode || (
                            <span className="italic font-mono text-[11px] opacity-50">(empty line)</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {preview.truncated && (
                <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E] text-center">
                  Showing first {preview.maxLines} of {preview.totalLinesInDocument.toLocaleString()} lines. Run Batch Conversion to process the full document.
                </p>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
            {preview
              ? `Evidence: ${preview.evidenceLabel}`
              : 'Local deterministic preview — original files are never modified.'}
          </span>
          <div className="flex items-center gap-2 ml-auto">
            {settingsChanged && (
              <button
                type="button"
                data-testid="preview-modal-apply-settings"
                onClick={() => {
                  onApplySettings(legacyFont, sourceEncoding);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white transition-colors whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Apply Settings to Batch</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors whitespace-nowrap"
            >
              Close Preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
