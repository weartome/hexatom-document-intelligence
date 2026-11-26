import React from 'react';
import { History, RotateCcw, Trash2 } from 'lucide-react';
import type { ConversionResult } from '../../converter/types';
import { UI_COPY, type UiLang } from '../i18n';
import { clearHistoryApi, fetchHistoryDetail, type HistorySummary } from '../services/api';

interface Props {
  lang: UiLang;
  items: HistorySummary[];
  onRefresh: () => void;
  onReopen: (result: ConversionResult) => void;
}

export const HistoryView: React.FC<Props> = ({ lang, items, onRefresh, onReopen }) => {
  const t = UI_COPY[lang];

  const handleOpen = async (id: string) => {
    try {
      const full = await fetchHistoryDetail(id);
      onReopen(full);
    } catch {
      // ignore if cleared
    }
  };

  const handleClearAll = async () => {
    await clearHistoryApi();
    onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            {t.historyHeading}
          </h1>
          <p className="text-sm text-[#525A54] dark:text-[#9CA59E]">
            In-memory local session history for reopening original source bytes and reproducing conversions with recorded SHA-256 checksums. Cleared automatically on server restart.
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] text-[#B42318] dark:text-[#F06A60] hover:border-[#B42318]"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear Session History
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="py-12 px-6 text-center bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md space-y-2">
          <History className="w-6 h-6 mx-auto text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
          <p className="text-sm font-medium text-[#181B18] dark:text-[#ECEEEB]">No conversions recorded in this session</p>
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
            Run a conversion in the Converter tab to inspect reproducible checksums and reload original source text here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md">
          <table className="w-full text-xs text-left border-collapse tabular-nums">
            <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Filename</th>
                <th className="px-4 py-2.5 font-medium">Format / Encoding</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Source SHA-256</th>
                <th className="px-4 py-2.5 font-medium text-right">Runs</th>
                <th className="px-4 py-2.5 font-medium text-right">Warnings</th>
                <th className="px-4 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.id}-${item.processedAtUtc}`} className="border-t border-[#E0E3DC] dark:border-[#2D322E]">
                  <td className="px-4 py-3 font-mono text-[#181B18] dark:text-[#ECEEEB]">{item.filename}</td>
                  <td className="px-4 py-3">
                    {item.detectedFormat.toUpperCase()} · {item.detectedEncoding}
                  </td>
                  <td className="px-4 py-3 font-medium">{item.status.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-3 font-mono text-[#525A54] dark:text-[#9CA59E]">
                    {item.sourceSha256.slice(0, 16)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{item.summary.totalRuns}</td>
                  <td className="px-4 py-3 text-right font-mono">{item.summary.warningsCount}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleOpen(item.id)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      Reopen
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
