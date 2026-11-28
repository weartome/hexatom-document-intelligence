import React, { useMemo, useState } from 'react';
import { Braces, Check, Copy, Download, Search, X } from 'lucide-react';
import type { ConversionResult } from '../../converter/types';
import {
  buildDataInspectorPayload,
  selectInspectorSection,
  type DataInspectorSettingsSnapshot,
  type InspectorSection,
} from '../utils/dataInspectorState';

interface Props {
  sourceText: string;
  filename: string;
  settings: DataInspectorSettingsSnapshot;
  result: ConversionResult | null;
  onClose: () => void;
}

const SECTION_TABS: Array<{ id: InspectorSection; label: string }> = [
  { id: 'all', label: 'All State' },
  { id: 'raw', label: 'Raw Input' },
  { id: 'runs', label: 'Intermediate Runs' },
  { id: 'stages', label: 'Font Table & Stages' },
  { id: 'warnings', label: 'Warnings & Braces' },
];

export const WorkbenchDataInspectorPanel: React.FC<Props> = ({
  sourceText,
  filename,
  settings,
  result,
  onClose,
}) => {
  const [section, setSection] = useState<InspectorSection>('all');
  const [filterQuery, setFilterQuery] = useState('');
  const [truncateRaw, setTruncateRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  const payload = useMemo(
    () =>
      buildDataInspectorPayload({
        sourceText,
        filename,
        settings,
        result,
        truncateRaw,
      }),
    [sourceText, filename, settings, result, truncateRaw]
  );

  const formattedJson = useMemo(() => {
    const sliced = selectInspectorSection(payload, section);
    return JSON.stringify(sliced, null, 2);
  }, [payload, section]);

  const jsonLines = useMemo(() => formattedJson.split('\n'), [formattedJson]);

  const displayedLines = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
      return jsonLines.map((line, idx) => ({ lineNo: idx + 1, text: line }));
    }
    return jsonLines
      .map((line, idx) => ({ lineNo: idx + 1, text: line }))
      .filter((entry) => entry.text.toLowerCase().includes(q));
  }, [jsonLines, filterQuery]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownloadJson = () => {
    const base = (filename || 'document').replace(/\.[^.]+$/, '');
    const blob = new Blob([formattedJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}_data_inspector_${section}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const braceDelta = payload.rawInput.unbalancedBraceDelta;

  return (
    <section
      aria-label="Temporary Data Inspector"
      data-testid="workbench-data-inspector-panel"
      className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-4 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-2">
          <Braces className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Data Inspector (Raw Input &amp; Intermediate State)
          </h2>
          <span className="px-1.5 py-0.5 text-[10.5px] font-mono rounded-xs bg-[#945B00]/12 text-[#945B00] dark:text-[#E0A038]">
            Temporary Diagnostic
          </span>
          <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            {payload.intermediateState.intermediateRuns.length} run(s) · {payload.intermediateState.warnings.length} warning(s)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyJson}
            data-testid="data-inspector-copy-btn"
            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-[#1B6B46] dark:text-[#48B07E]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy JSON'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            data-testid="data-inspector-download-btn"
            className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>Download .json</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Data Inspector"
            data-testid="data-inspector-close-btn"
            className="inline-flex items-center justify-center w-7 h-7 rounded-sm text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Diagnostic Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="px-2.5 py-1.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Pipeline State</div>
          <div className="font-mono text-[11.5px] font-medium text-[#181B18] dark:text-[#ECEEEB] truncate">
            {payload.inspectorMeta.sourceState}
          </div>
        </div>
        <div className="px-2.5 py-1.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">RTF Brace Balance</div>
          <div
            className={`font-mono text-[11.5px] font-medium tabular-nums ${
              braceDelta === 0
                ? 'text-[#1B6B46] dark:text-[#48B07E]'
                : 'text-[#B42318] dark:text-[#F06A60]'
            }`}
          >
            {braceDelta === 0
              ? 'Balanced (0)'
              : braceDelta > 0
              ? `Unclosed (+${braceDelta} {)`
              : `Extra closing (${braceDelta} })`}
          </div>
        </div>
        <div className="px-2.5 py-1.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">RTF Control Words</div>
          <div className="font-mono text-[11.5px] font-medium text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
            {payload.rawInput.rtfControlWordCount} · {payload.intermediateState.fontTable.length} font(s)
          </div>
        </div>
        <div className="px-2.5 py-1.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Auto-Detect Profile</div>
          <div className="font-mono text-[11.5px] font-medium text-[#181B18] dark:text-[#ECEEEB] truncate">
            {payload.intermediateState.autoDetection.recommendedProfile}
          </div>
        </div>
      </div>

      {/* Section Tabs + Search Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Inspector JSON sections" className="flex flex-wrap items-center gap-1">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              data-testid={`data-inspector-tab-${tab.id}`}
              onClick={() => setSection(tab.id)}
              className={`h-7 px-2.5 text-[11px] font-medium rounded-sm transition-colors ${
                section === tab.id
                  ? 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                  : 'bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#525A54] dark:text-[#9CA59E] cursor-pointer">
            <input
              type="checkbox"
              checked={truncateRaw}
              onChange={(e) => setTruncateRaw(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Truncate long raw text</span>
          </label>
          <div className="relative">
            <Search className="w-3 h-3 absolute left-2 top-2 text-[#525A54]" aria-hidden="true" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter JSON lines..."
              aria-label="Filter Data Inspector JSON lines"
              data-testid="data-inspector-search"
              className="h-7 w-44 pl-6 pr-2 text-[11px] font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
            />
          </div>
        </div>
      </div>

      {/* Formatted JSON Viewer */}
      <div
        data-testid="data-inspector-json-output"
        className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] max-h-[340px] overflow-auto"
      >
        {displayedLines.length === 0 ? (
          <div className="p-4 text-xs text-[#525A54] dark:text-[#9CA59E]">
            No JSON lines match &ldquo;{filterQuery}&rdquo;.
          </div>
        ) : (
          <table className="w-full text-[11.5px] font-mono border-collapse">
            <tbody>
              {displayedLines.map((entry) => (
                <tr
                  key={entry.lineNo}
                  className="border-b last:border-b-0 border-[#E0E3DC]/40 dark:border-[#2D322E]/40 hover:bg-[#F1F2EE]/60 dark:hover:bg-[#191C1A]"
                >
                  <td className="px-2.5 py-0.5 text-right text-[#525A54] dark:text-[#9CA59E] select-none w-10 border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums align-top">
                    {entry.lineNo}
                  </td>
                  <td className="px-3 py-0.5 whitespace-pre text-[#181B18] dark:text-[#ECEEEB]">
                    {entry.text}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525A54] dark:text-[#9CA59E]">
        <span>
          Showing {displayedLines.length} of {jsonLines.length} formatted JSON line(s). Inspect raw RTF escapes, font tables, and per-run boundaries locally.
        </span>
        {!result && (
          <span className="font-mono text-[#945B00] dark:text-[#E0A038]">
            Run Convert Document to populate post-conversion stages &amp; SHA-256 metadata.
          </span>
        )}
      </div>
    </section>
  );
};
