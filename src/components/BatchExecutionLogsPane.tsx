import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Search, Terminal } from 'lucide-react';
import type { BatchJob, BatchLogEntry } from '../../converter/types';

interface Props {
  job: BatchJob;
  selectedFilename: string | null;
  onSelectFilename: (filename: string | null) => void;
}

export function formatExecutionLogsText(entries: BatchLogEntry[]): string {
  return entries
    .map((e) => {
      const rec = e.recordId ? ` [rec:${e.recordId}]` : '';
      const code = e.code ? ` [${e.code}]` : '';
      return `${e.timestampUtc} [${e.stream.toUpperCase()}] [${e.stage}] ${e.filename}${rec}${code} ${e.message}`;
    })
    .join('\n');
}

export const BatchExecutionLogsPane: React.FC<Props> = ({
  job,
  selectedFilename,
  onSelectFilename,
}) => {
  const [streamFilter, setStreamFilter] = useState<'all' | 'stdout' | 'stderr'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const fileLogStats = useMemo(
    () =>
      job.files.map((f) => {
        const logs = f.logs ?? [];
        return {
          filename: f.filename,
          status: f.status,
          total: logs.length,
          stdout: logs.filter((l) => l.stream === 'stdout').length,
          stderr: logs.filter((l) => l.stream === 'stderr').length,
        };
      }),
    [job.files]
  );

  const scopedEntries = useMemo(() => {
    return job.files
      .filter((f) => !selectedFilename || f.filename === selectedFilename)
      .flatMap((f) => f.logs ?? []);
  }, [job.files, selectedFilename]);

  const counts = useMemo(() => {
    const stdout = scopedEntries.filter((l) => l.stream === 'stdout').length;
    const stderr = scopedEntries.filter((l) => l.stream === 'stderr').length;
    return { all: scopedEntries.length, stdout, stderr };
  }, [scopedEntries]);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedEntries.filter((entry) => {
      if (streamFilter !== 'all' && entry.stream !== streamFilter) return false;
      if (!q) return true;
      return (
        entry.message.toLowerCase().includes(q) ||
        entry.filename.toLowerCase().includes(q) ||
        entry.stage.toLowerCase().includes(q) ||
        (entry.recordId && entry.recordId.toLowerCase().includes(q)) ||
        (entry.code && entry.code.toLowerCase().includes(q))
      );
    });
  }, [scopedEntries, streamFilter, searchQuery]);

  const handleCopy = async () => {
    const text = formatExecutionLogsText(visibleEntries);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  };

  const handleDownloadLog = () => {
    const text = formatExecutionLogsText(visibleEntries) + '\n';
    const safeStem = selectedFilename
      ? selectedFilename.replace(/[^a-zA-Z0-9._-]/g, '_')
      : 'all_files';
    const blob = new Blob([text], { type: 'text/plain; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${job.id}_${safeStem}_execution.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid="execution-logs-pane"
      className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-3"
    >
      {/* Header + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Execution Logs (stdout / stderr)
          </h3>
          <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            · {counts.stdout} stdout · {counts.stderr} stderr
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="copy-execution-logs"
            onClick={handleCopy}
            disabled={visibleEntries.length === 0}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F] disabled:opacity-50"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[#1B6B46] dark:text-[#48B07E]" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                Copy Logs
              </>
            )}
          </button>
          <button
            type="button"
            data-testid="download-execution-logs"
            onClick={handleDownloadLog}
            disabled={visibleEntries.length === 0}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F] disabled:opacity-50"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            Download .log
          </button>
        </div>
      </div>

      {/* Per-File Selector Strip */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter execution logs by file">
        <button
          type="button"
          role="tab"
          aria-selected={selectedFilename === null}
          onClick={() => onSelectFilename(null)}
          className={`h-7 px-2.5 text-[11px] font-medium rounded-xs border transition-colors ${
            selectedFilename === null
              ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
              : 'border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F]'
          }`}
        >
          All Files ({job.files.length})
        </button>
        {fileLogStats.map((fs) => {
          const active = selectedFilename === fs.filename;
          return (
            <button
              key={fs.filename}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`log-file-tab-${fs.filename}`}
              onClick={() => onSelectFilename(active ? null : fs.filename)}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-mono rounded-xs border transition-colors ${
                active
                  ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                  : 'border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F]'
              }`}
            >
              <span className="truncate max-w-[180px]">{fs.filename}</span>
              {fs.stderr > 0 && (
                <span
                  className={`px-1 py-0 text-[10px] rounded-xs font-semibold tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FDECEC] dark:bg-[#331B1A] text-[#B42318] dark:text-[#F06A60]'
                  }`}
                >
                  {fs.stderr} err
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Stream Filter + Search Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-xs bg-[#EAECE6] dark:bg-[#1E221F] border border-[#E0E3DC] dark:border-[#2D322E]">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'stdout', label: `stdout (${counts.stdout})` },
              { id: 'stderr', label: `stderr (${counts.stderr})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`log-stream-${item.id}`}
              onClick={() => setStreamFilter(item.id)}
              className={`h-7 px-2.5 text-[11px] font-mono rounded-xs transition-colors tabular-nums ${
                streamFilter === item.id
                  ? 'bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] font-semibold'
                  : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#525A54]" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter logs by record ID, code, stage..."
            aria-label="Filter execution logs"
            className="w-full h-8 pl-8 pr-2.5 text-xs rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]"
          />
        </div>
      </div>

      {/* Monospaced Execution Log Terminal */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Batch execution stdout and stderr stream"
        className="rounded-xs border border-[#2A302B] bg-[#141715] text-[#DCE1DC] font-mono text-[11px] leading-relaxed max-h-[260px] overflow-y-auto p-3 space-y-1"
      >
        {visibleEntries.length === 0 ? (
          <div className="text-[#8E9890] py-4 text-center">
            No execution log lines match the active file/stream filter.
          </div>
        ) : (
          visibleEntries.map((entry, idx) => {
            const timeShort = entry.timestampUtc.slice(11, 23);
            const isStderr = entry.stream === 'stderr';
            const isError = entry.level === 'error';
            return (
              <div
                key={`${entry.timestampUtc}-${idx}`}
                className="flex items-start gap-2 break-words border-b border-[#222723] last:border-b-0 pb-1 last:pb-0"
              >
                <span className="text-[#858F87] shrink-0 tabular-nums">{timeShort}</span>
                <span
                  className={`px-1 py-0 rounded-xs text-[10px] font-semibold uppercase shrink-0 ${
                    isStderr
                      ? isError
                        ? 'bg-[#421C1A] text-[#F5918A]'
                        : 'bg-[#3D2E14] text-[#F2BD66]'
                      : 'bg-[#183526] text-[#66CC9A]'
                  }`}
                >
                  {entry.stream}
                </span>
                <span className="text-[#9AA59C] shrink-0">[{entry.stage}]</span>
                <span className="text-[#B8C4BA] shrink-0">{entry.filename}</span>
                {entry.recordId && (
                  <span className="text-[#89B8A0] shrink-0">rec:{entry.recordId}</span>
                )}
                {entry.code && (
                  <span
                    className={`shrink-0 font-semibold ${
                      isError ? 'text-[#F5918A]' : 'text-[#F2BD66]'
                    }`}
                  >
                    {entry.code}
                  </span>
                )}
                <span className={isError ? 'text-[#F8C2BE]' : 'text-[#E5EAE5]'}>{entry.message}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
