import React, { useMemo, useRef, useState } from 'react';
import { Braces, Check, Columns2, Copy, Link2, WrapText, X } from 'lucide-react';
import { buildRtfSnapshotStats } from '../utils/dataInspectorState';

interface Props {
  rawInput: string;
  convertedText: string;
  detectedFormat: string;
  detectedEncoding: string;
  warningsCount: number;
  onOpenDataInspector?: () => void;
  onClose: () => void;
}

/**
 * Safely tokenizes an RTF line into plain text and highlighted RTF control words/braces
 * using React spans (no raw HTML injection).
 */
function renderHighlightedRtfLine(line: string): React.ReactNode {
  const tokenRegex = /(\\[a-zA-Z]+-?\d* ?|\\'[0-9a-fA-F]{2}|\\[{}\\]|[{}])/g;
  const parts = line.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part === '{' || part === '}') {
      return (
        <span key={idx} className="text-[#945B00] dark:text-[#E0A038] font-semibold">
          {part}
        </span>
      );
    }
    if (part.startsWith('\\')) {
      return (
        <span key={idx} className="text-[#1B5E3F] dark:text-[#48B07E]">
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const InputSnapshotView: React.FC<Props> = ({
  rawInput,
  convertedText,
  detectedFormat,
  detectedEncoding,
  warningsCount,
  onOpenDataInspector,
  onClose,
}) => {
  const [syncScroll, setSyncScroll] = useState(true);
  const [wrapLines, setWrapLines] = useState(true);
  const [highlightRtf, setHighlightRtf] = useState(true);
  const [copiedSide, setCopiedSide] = useState<'raw' | 'unicode' | null>(null);

  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);

  const stats = useMemo(
    () => buildRtfSnapshotStats(rawInput, convertedText),
    [rawInput, convertedText]
  );

  const rawLines = useMemo(() => rawInput.split(/\r?\n/), [rawInput]);
  const unicodeLines = useMemo(() => convertedText.split(/\r?\n/), [convertedText]);

  const handlePaneScroll = (source: 'left' | 'right') => {
    if (!syncScroll || syncingRef.current) return;
    const from = source === 'left' ? leftPaneRef.current : rightPaneRef.current;
    const to = source === 'left' ? rightPaneRef.current : leftPaneRef.current;
    if (!from || !to) return;

    const maxFrom = from.scrollHeight - from.clientHeight;
    const maxTo = to.scrollHeight - to.clientHeight;
    if (maxFrom <= 0 || maxTo <= 0) return;

    syncingRef.current = true;
    const ratio = from.scrollTop / maxFrom;
    to.scrollTop = Math.round(ratio * maxTo);
    requestAnimationFrame(() => {
      syncingRef.current = false;
    });
  };

  const handleCopy = async (side: 'raw' | 'unicode', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSide(side);
      setTimeout(() => setCopiedSide(null), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div
      data-testid="input-snapshot-panel"
      className="space-y-3 flex-1 flex flex-col min-w-0"
    >
      {/* Snapshot Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Columns2 className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Input Snapshot vs Parsed Unicode
          </span>
          <span className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E]">
            {detectedFormat.toUpperCase()} · {detectedEncoding}
          </span>
          {stats.braceDelta !== 0 && (
            <span className="px-1.5 py-0.5 text-[10.5px] font-mono rounded-xs bg-[#B42318]/10 text-[#B42318] dark:text-[#F06A60]">
              Brace delta: {stats.braceDelta > 0 ? `+${stats.braceDelta}` : stats.braceDelta}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSyncScroll((v) => !v)}
            aria-pressed={syncScroll}
            className={`inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-sm border transition-colors ${
              syncScroll
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F]/10 dark:bg-[#3A9668]/15 text-[#1B5E3F] dark:text-[#48B07E]'
                : 'border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E]'
            }`}
          >
            <Link2 className="w-3 h-3" aria-hidden="true" />
            <span>Sync scroll</span>
          </button>

          <button
            type="button"
            onClick={() => setWrapLines((v) => !v)}
            aria-pressed={wrapLines}
            className={`inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-sm border transition-colors ${
              wrapLines
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F]/10 dark:bg-[#3A9668]/15 text-[#1B5E3F] dark:text-[#48B07E]'
                : 'border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E]'
            }`}
          >
            <WrapText className="w-3 h-3" aria-hidden="true" />
            <span>Wrap</span>
          </button>

          {(stats.hasRtfHeader || stats.hasEmbeddedRtf) && (
            <label className="inline-flex items-center gap-1 text-[11px] text-[#525A54] dark:text-[#9CA59E] cursor-pointer">
              <input
                type="checkbox"
                checked={highlightRtf}
                onChange={(e) => setHighlightRtf(e.target.checked)}
                className="accent-[#1B5E3F]"
              />
              <span>Highlight RTF</span>
            </label>
          )}

          {onOpenDataInspector && (
            <button
              type="button"
              onClick={onOpenDataInspector}
              className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors"
            >
              <Braces className="w-3 h-3 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <span>Inspect JSON</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Input Snapshot view"
            className="inline-flex items-center justify-center w-7 h-7 rounded-sm text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Side-by-Side Comparison Panes */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 flex-1 min-h-0">
        {/* Left Pane: Raw RTF / Legacy Input */}
        <div className="flex flex-col rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] min-w-0">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#E0E3DC] dark:border-[#2D322E] bg-[#F1F2EE]/70 dark:bg-[#191C1A]">
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Raw RTF / Source Snapshot
              </div>
              <div className="text-[10.5px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                {stats.rawLines} line(s) · {stats.rawChars} chars · {stats.rtfControlWordCount} RTF ctrl
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('raw', rawInput)}
              className="inline-flex items-center gap-1 h-6 px-2 text-[10.5px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              {copiedSide === 'raw' ? <Check className="w-3 h-3 text-[#1B6B46]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedSide === 'raw' ? 'Copied' : 'Copy Raw'}</span>
            </button>
          </div>

          <div
            ref={leftPaneRef}
            onScroll={() => handlePaneScroll('left')}
            data-testid="input-snapshot-raw-pane"
            className="flex-1 min-h-[280px] max-h-[440px] overflow-auto"
          >
            <table className="w-full text-[11.5px] font-mono border-collapse">
              <tbody>
                {rawLines.map((line, idx) => (
                  <tr
                    key={idx}
                    className="border-b last:border-b-0 border-[#E0E3DC]/50 dark:border-[#2D322E]/50"
                  >
                    <td className="px-2 py-1 text-right text-[#525A54] dark:text-[#9CA59E] select-none w-9 border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums align-top">
                      {idx + 1}
                    </td>
                    <td
                      className={`px-2.5 py-1 text-[#181B18] dark:text-[#ECEEEB] ${
                        wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                      }`}
                    >
                      {highlightRtf && (stats.hasRtfHeader || stats.hasEmbeddedRtf)
                        ? renderHighlightedRtfLine(line)
                        : line || '\u00A0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Pane: Parsed Unicode Result */}
        <div className="flex flex-col rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] min-w-0">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#E0E3DC] dark:border-[#2D322E] bg-[#F1F2EE]/70 dark:bg-[#191C1A]">
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Parsed Unicode Result
              </div>
              <div className="text-[10.5px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                {stats.convertedLines} line(s) · {stats.convertedChars} chars · {stats.devanagariCharCount} Devanagari · {warningsCount} warn
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('unicode', convertedText)}
              className="inline-flex items-center gap-1 h-6 px-2 text-[10.5px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              {copiedSide === 'unicode' ? <Check className="w-3 h-3 text-[#1B6B46]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedSide === 'unicode' ? 'Copied' : 'Copy Unicode'}</span>
            </button>
          </div>

          <div
            ref={rightPaneRef}
            onScroll={() => handlePaneScroll('right')}
            data-testid="input-snapshot-unicode-pane"
            className="flex-1 min-h-[280px] max-h-[440px] overflow-auto"
          >
            <table className="w-full text-[14.5px] font-devanagari border-collapse">
              <tbody>
                {unicodeLines.map((line, idx) => (
                  <tr
                    key={idx}
                    className="border-b last:border-b-0 border-[#E0E3DC]/50 dark:border-[#2D322E]/50"
                  >
                    <td className="px-2 py-1 text-right text-[11.5px] font-mono text-[#525A54] dark:text-[#9CA59E] select-none w-9 border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums align-top">
                      {idx + 1}
                    </td>
                    <td
                      className={`px-3 py-1 leading-7 text-[#181B18] dark:text-[#ECEEEB] ${
                        wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                      }`}
                    >
                      {line || '\u00A0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
