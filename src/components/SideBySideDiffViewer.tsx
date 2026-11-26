import React, { useMemo, useState } from 'react';
import { Columns2 } from 'lucide-react';
import { computeSideBySideDiff } from '../../converter/tools/text-diff';

interface Props {
  rawInput: string;
  extractedText: string;
  convertedText: string;
}

export const SideBySideDiffViewer: React.FC<Props> = ({
  rawInput,
  extractedText,
  convertedText,
}) => {
  const [sourceBaseline, setSourceBaseline] = useState<'extracted' | 'raw'>(
    extractedText.trim() ? 'extracted' : 'raw'
  );
  const [onlyChanged, setOnlyChanged] = useState(false);

  const leftSource = sourceBaseline === 'extracted' ? extractedText : rawInput;

  const diff = useMemo(
    () => computeSideBySideDiff(leftSource, convertedText),
    [leftSource, convertedText]
  );

  const visibleRows = useMemo(
    () => (onlyChanged ? diff.rows.filter((r) => r.kind !== 'unchanged') : diff.rows),
    [diff.rows, onlyChanged]
  );

  return (
    <div data-testid="side-by-side-diff-viewer" className="space-y-3">
      {/* Controls & Diff Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#181B18] dark:text-[#ECEEEB]">
            <Columns2 className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
            Compare against:
          </span>
          <div className="inline-flex p-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]">
            <button
              type="button"
              onClick={() => setSourceBaseline('extracted')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-xs transition-colors ${
                sourceBaseline === 'extracted'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Extracted Legacy
            </button>
            <button
              type="button"
              onClick={() => setSourceBaseline('raw')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-xs transition-colors ${
                sourceBaseline === 'raw'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Raw Source
            </button>
          </div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-[#525A54] dark:text-[#9CA59E] ml-1">
            <input
              type="checkbox"
              checked={onlyChanged}
              onChange={(e) => setOnlyChanged(e.target.checked)}
              data-testid="diff-only-changed-toggle"
              className="accent-[#1B5E3F]"
            />
            <span>Only changed lines</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span
            data-testid="diff-changed-count"
            className="px-1.5 py-0.5 rounded-xs bg-[#945B00]/12 text-[#945B00] dark:text-[#E0A038]"
          >
            {diff.stats.changedLines} changed
          </span>
          <span className="px-1.5 py-0.5 rounded-xs bg-[#1B6B46]/12 text-[#1B6B46] dark:text-[#48B07E]">
            {diff.stats.unchangedLines} unchanged
          </span>
          {diff.stats.addedLines > 0 && (
            <span className="px-1.5 py-0.5 rounded-xs bg-[#1B6B46]/12 text-[#1B6B46] dark:text-[#48B07E]">
              +{diff.stats.addedLines}
            </span>
          )}
          {diff.stats.removedLines > 0 && (
            <span className="px-1.5 py-0.5 rounded-xs bg-[#B42318]/12 text-[#B42318] dark:text-[#F06A60]">
              -{diff.stats.removedLines}
            </span>
          )}
          <span className="text-[#525A54] dark:text-[#9CA59E]">{diff.stats.changeRatioPercent}% diff</span>
        </div>
      </div>

      {/* Synchronized Side-by-Side Diff Table */}
      <div className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] overflow-x-auto max-h-[430px] overflow-y-auto bg-white dark:bg-[#191C1A]">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E] border-b border-[#E0E3DC] dark:border-[#2D322E]">
            <tr>
              <th className="w-9 px-2 py-1.5 text-right font-mono font-medium border-r border-[#E0E3DC] dark:border-[#2D322E]">
                #
              </th>
              <th className="w-[calc(50%-2.25rem)] px-3 py-1.5 text-left font-semibold text-[#181B18] dark:text-[#ECEEEB] border-r border-[#E0E3DC] dark:border-[#2D322E]">
                Legacy Input ({sourceBaseline === 'extracted' ? 'Extracted Text' : 'Raw Source'})
              </th>
              <th className="w-9 px-2 py-1.5 text-right font-mono font-medium border-r border-[#E0E3DC] dark:border-[#2D322E]">
                #
              </th>
              <th className="w-[calc(50%-2.25rem)] px-3 py-1.5 text-left font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Post-Conversion Unicode Output
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-8 text-center text-[#525A54] dark:text-[#9CA59E]"
                >
                  {onlyChanged
                    ? 'No differences found between the selected legacy source and converted output.'
                    : 'No lines available to compare.'}
                </td>
              </tr>
            ) : (
              visibleRows.slice(0, 600).map((row, idx) => {
                const leftRowBg =
                  row.kind === 'changed' || row.kind === 'removed'
                    ? 'bg-[#FFF5F4] dark:bg-[#2A1918]/70'
                    : '';
                const rightRowBg =
                  row.kind === 'changed' || row.kind === 'added'
                    ? 'bg-[#EEF7F2] dark:bg-[#14281E]/70'
                    : '';

                return (
                  <tr
                    key={`${row.leftLineNumber ?? 'n'}-${row.rightLineNumber ?? 'n'}-${idx}`}
                    className="border-b last:border-b-0 border-[#E0E3DC]/70 dark:border-[#2D322E]/70 align-top"
                  >
                    <td
                      className={`px-2 py-1.5 text-right font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] select-none border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums ${leftRowBg}`}
                    >
                      {row.leftLineNumber ?? ''}
                    </td>
                    <td
                      className={`px-3 py-1.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-words border-r border-[#E0E3DC] dark:border-[#2D322E] text-[#181B18] dark:text-[#ECEEEB] ${leftRowBg}`}
                    >
                      {row.leftTokens.length === 0 ? (
                        <span className="text-[#525A54]/40 select-none">&nbsp;</span>
                      ) : (
                        row.leftTokens.map((tok, tIdx) =>
                          tok.kind === 'removed' ? (
                            <mark
                              key={tIdx}
                              className="bg-[#FBD5D2] dark:bg-[#6E2620] text-[#7A1810] dark:text-[#FFD6D1] rounded-xs px-0.5"
                            >
                              {tok.text}
                            </mark>
                          ) : (
                            <span key={tIdx}>{tok.text}</span>
                          )
                        )
                      )}
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] select-none border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums ${rightRowBg}`}
                    >
                      {row.rightLineNumber ?? ''}
                    </td>
                    <td
                      className={`px-3 py-1.5 font-devanagari text-[13.5px] leading-relaxed whitespace-pre-wrap break-words text-[#181B18] dark:text-[#ECEEEB] ${rightRowBg}`}
                    >
                      {row.rightTokens.length === 0 ? (
                        <span className="text-[#525A54]/40 select-none">&nbsp;</span>
                      ) : (
                        row.rightTokens.map((tok, tIdx) =>
                          tok.kind === 'added' ? (
                            <mark
                              key={tIdx}
                              className="bg-[#CBEAD8] dark:bg-[#1B5E3F]/80 text-[#0E3A25] dark:text-[#DCF5E6] rounded-xs px-0.5"
                            >
                              {tok.text}
                            </mark>
                          ) : (
                            <span key={tIdx}>{tok.text}</span>
                          )
                        )
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {visibleRows.length > 600 && (
        <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
          Showing first 600 diff rows ({visibleRows.length.toLocaleString()} total). Enable "Only changed lines" to focus on modified segments.
        </p>
      )}
    </div>
  );
};
