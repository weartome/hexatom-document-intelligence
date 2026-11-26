import React, { useMemo, useState } from 'react';
import { Check, Eraser, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import {
  DEFAULT_LEGACY_SCRUB_OPTIONS,
  scrubLegacyDocument,
  type LegacyScrubOptions,
  type LegacyScrubResult,
} from '../../converter/tools/legacy-scrubber';
import { scrubWorkbenchTextApi } from '../services/api';

interface Props {
  sourceText: string;
  convertedText: string | null;
  autoCleanBeforeConvert: boolean;
  scrubOptions: LegacyScrubOptions;
  onScrubOptionsChange: (opts: LegacyScrubOptions) => void;
  onAutoCleanChange: (enabled: boolean) => void;
  onApplyCleanSource: (cleaned: string, summary: LegacyScrubResult) => void;
  onApplyCleanConverted: (cleaned: string, summary: LegacyScrubResult) => void;
  onClose: () => void;
}

export const WorkbenchScrubPanel: React.FC<Props> = ({
  sourceText,
  convertedText,
  autoCleanBeforeConvert,
  scrubOptions,
  onScrubOptionsChange,
  onAutoCleanChange,
  onApplyCleanSource,
  onApplyCleanConverted,
  onClose,
}) => {
  const [target, setTarget] = useState<'before' | 'after'>(convertedText ? 'after' : 'before');
  const [busy, setBusy] = useState(false);
  const [lastAppliedNote, setLastAppliedNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeText = target === 'after' ? (convertedText ?? '') : sourceText;

  // Deterministic live preview scan for instant feedback
  const previewScan = useMemo<LegacyScrubResult>(() => {
    if (!activeText) {
      return {
        originalText: '',
        cleanedText: '',
        changed: false,
        hiddenCharsRemoved: 0,
        metadataRemoved: 0,
        watermarksRemoved: 0,
        totalRemoved: 0,
        decodedTagPayload: null,
        cleanlinessScore: 100,
        findings: [],
      };
    }
    return scrubLegacyDocument(activeText, scrubOptions);
  }, [activeText, scrubOptions]);

  const handleApplyScrub = async () => {
    if (!activeText.trim()) {
      setErrorMsg(
        target === 'after'
          ? 'Run a conversion first before cleaning converted output.'
          : 'Paste or load source text first.'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setLastAppliedNote(null);
    try {
      const serverRes = await scrubWorkbenchTextApi(activeText, scrubOptions);
      if (target === 'after') {
        onApplyCleanConverted(serverRes.cleanedText, serverRes);
        setLastAppliedNote(
          serverRes.changed
            ? `Cleaned converted output (${serverRes.totalRemoved} item${serverRes.totalRemoved === 1 ? '' : 's'} removed)`
            : 'Converted output is already clean.'
        );
      } else {
        onApplyCleanSource(serverRes.cleanedText, serverRes);
        setLastAppliedNote(
          serverRes.changed
            ? `Cleaned source input before conversion (${serverRes.totalRemoved} item${serverRes.totalRemoved === 1 ? '' : 's'} removed)`
            : 'Source input is already clean.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document scrub failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Document Scrubber and Cleaner"
      data-testid="workbench-scrub-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex items-center gap-2">
          <Eraser className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <div>
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Hidden Character, Metadata &amp; Watermark Scrubber
            </h2>
            <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
              Detect and strip non-printing bytes, RTF/HTML metadata, and legacy watermarks before or after conversion.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
            <input
              type="checkbox"
              checked={autoCleanBeforeConvert}
              onChange={(e) => onAutoCleanChange(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Auto-clean before convert</span>
          </label>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document scrubber panel"
            className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stage Target Switcher + Forensic KPI Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-3">
          <div
            role="tablist"
            aria-label="Scrub stage target"
            className="grid grid-cols-2 gap-1 p-1 bg-[#F1F2EE] dark:bg-[#222623] rounded-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={target === 'before'}
              onClick={() => setTarget('before')}
              className={`h-8 text-xs font-medium rounded-sm transition-colors ${
                target === 'before'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] shadow-xs'
                  : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
              }`}
            >
              Before Conversion (Source)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={target === 'after'}
              disabled={!convertedText}
              onClick={() => setTarget('after')}
              className={`h-8 text-xs font-medium rounded-sm transition-colors disabled:opacity-45 ${
                target === 'after'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] shadow-xs'
                  : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
              }`}
            >
              After Conversion (Output)
            </button>
          </div>

          <div className="space-y-2 text-xs text-[#181B18] dark:text-[#ECEEEB]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={scrubOptions.removeHiddenNonPrinting}
                onChange={(e) =>
                  onScrubOptionsChange({ ...scrubOptions, removeHiddenNonPrinting: e.target.checked })
                }
                className="accent-[#1B5E3F]"
              />
              <span>Remove hidden non-printing chars (ZWSP, BOM, C0/C1, Bidi, NNBSP)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={scrubOptions.removeMetadata}
                onChange={(e) =>
                  onScrubOptionsChange({ ...scrubOptions, removeMetadata: e.target.checked })
                }
                className="accent-[#1B5E3F]"
              />
              <span>Strip embedded metadata (RTF info/generator, HTML meta, headers)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={scrubOptions.removeWatermarks}
                onChange={(e) =>
                  onScrubOptionsChange({ ...scrubOptions, removeWatermarks: e.target.checked })
                }
                className="accent-[#1B5E3F]"
              />
              <span>Remove unwanted watermarks (DRAFT/CONFIDENTIAL, stego tags, homoglyphs)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={scrubOptions.preserveIndicJoiners}
                onChange={(e) =>
                  onScrubOptionsChange({ ...scrubOptions, preserveIndicJoiners: e.target.checked })
                }
                className="accent-[#1B5E3F]"
              />
              <span>Preserve Hindi / Devanagari ZWNJ &amp; ZWJ conjunct joiners</span>
            </label>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="custom-watermark-strip-input"
              className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]"
            >
              Custom watermark phrase to strip (optional)
            </label>
            <input
              id="custom-watermark-strip-input"
              type="text"
              value={scrubOptions.customWatermarkText ?? ''}
              maxLength={120}
              onChange={(e) =>
                onScrubOptionsChange({ ...scrubOptions, customWatermarkText: e.target.value })
              }
              placeholder="e.g. [LEGACY ARCHIVE COPY] or ACME INTERNAL"
              className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busy || !activeText.trim()}
              onClick={handleApplyScrub}
              data-testid="apply-scrub-btn"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {busy
                  ? 'Cleaning...'
                  : target === 'after'
                  ? 'Clean Converted Output'
                  : 'Clean Source Input'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onScrubOptionsChange({ ...DEFAULT_LEGACY_SCRUB_OPTIONS })}
              className="h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              Reset Defaults
            </button>
          </div>

          {lastAppliedNote && (
            <div className="flex items-center gap-1.5 text-xs text-[#1B6B46] dark:text-[#48B07E]">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{lastAppliedNote}</span>
            </div>
          )}
          {errorMsg && <div className="text-xs text-[#B42318] dark:text-[#F06A60]">{errorMsg}</div>}
        </div>

        {/* Right Side: Live Forensic Inspection Readout */}
        <div className="lg:col-span-7 space-y-3">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Hidden Non-Printing</div>
              <div
                data-testid="scrub-hidden-count"
                className={`text-lg font-semibold tabular-nums ${
                  previewScan.hiddenCharsRemoved > 0
                    ? 'text-[#945B00] dark:text-[#E0A038]'
                    : 'text-[#181B18] dark:text-[#ECEEEB]'
                }`}
              >
                {previewScan.hiddenCharsRemoved}
              </div>
            </div>
            <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Embedded Metadata</div>
              <div
                data-testid="scrub-metadata-count"
                className={`text-lg font-semibold tabular-nums ${
                  previewScan.metadataRemoved > 0
                    ? 'text-[#B42318] dark:text-[#F06A60]'
                    : 'text-[#181B18] dark:text-[#ECEEEB]'
                }`}
              >
                {previewScan.metadataRemoved}
              </div>
            </div>
            <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Watermarks Found</div>
              <div
                data-testid="scrub-watermark-count"
                className={`text-lg font-semibold tabular-nums ${
                  previewScan.watermarksRemoved > 0
                    ? 'text-[#B42318] dark:text-[#F06A60]'
                    : 'text-[#181B18] dark:text-[#ECEEEB]'
                }`}
              >
                {previewScan.watermarksRemoved}
              </div>
            </div>
          </div>

          {previewScan.decodedTagPayload && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-sm border border-[#945B00]/40 bg-[#945B00]/5 text-xs text-[#945B00] dark:text-[#E0A038]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                Hidden Unicode Tag Payload:
                <code className="px-1.5 py-0.5 rounded-xs bg-white/80 dark:bg-[#191C1A] font-mono">
                  {previewScan.decodedTagPayload}
                </code>
              </span>
              <span className="text-[11px]">Ready to strip</span>
            </div>
          )}

          <div className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] p-3 space-y-2 max-h-[175px] overflow-y-auto">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
              <span>
                Detected Artifacts ({target === 'after' ? 'Converted Output' : 'Source Input'})
              </span>
              <span className="tabular-nums">Cleanliness: {previewScan.cleanlinessScore}%</span>
            </div>
            {previewScan.findings.length === 0 ? (
              <p className="text-xs text-[#525A54] dark:text-[#9CA59E] py-2">
                {activeText.trim()
                  ? 'No hidden non-printing bytes, embedded metadata, or unwanted watermarks detected.'
                  : 'Paste or load a document to inspect for hidden characters, metadata, and watermarks.'}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {previewScan.findings.map((f, idx) => (
                  <li
                    key={`${f.category}-${idx}`}
                    className="flex items-start justify-between gap-2 text-xs px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#181B18] dark:text-[#ECEEEB]">{f.label}</div>
                      <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E] truncate">{f.detail}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
                      {f.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
