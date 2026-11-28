import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Binary,
  CheckCircle2,
  FlaskConical,
  X,
} from 'lucide-react';
import {
  buildCorruptedSampleBytes,
  encodeTextToDebugBytes,
  inspectRawBytesForDebugger,
  type ByteAnomalyKind,
  type DebugByteCell,
  type DebugCodec,
} from '../../converter/tools/encoding-debugger';
import type { SourceEncodingOption } from '../../converter/types';

interface Props {
  rawFileBytes: Uint8Array | null;
  rawFileName: string | null;
  sourceText: string;
  sourceEncoding: SourceEncodingOption;
  onLoadProbeBytes: (bytes: Uint8Array, label: string) => void;
  onSelectEncoding: (enc: SourceEncodingOption) => void;
  onClose: () => void;
}

const CODEC_OPTIONS: Array<{ value: DebugCodec; label: string }> = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'windows-1252', label: 'Windows-1252 (CP1252)' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'iso-8859-1', label: 'ISO-8859-1 (Latin-1)' },
];

function anomalyByteClass(kind: ByteAnomalyKind | null, selected: boolean): string {
  if (selected) {
    return 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white font-semibold ring-1 ring-[#1B5E3F] dark:ring-[#48B07E]';
  }
  switch (kind) {
    case 'invalid-utf8':
    case 'replacement-char':
      return 'bg-[#B42318]/18 dark:bg-[#F06A60]/25 text-[#B42318] dark:text-[#F06A60] font-semibold';
    case 'null-byte':
    case 'control-char':
    case 'mojibake-lead':
      return 'bg-[#945B00]/18 dark:bg-[#E0A038]/25 text-[#945B00] dark:text-[#E0A038] font-semibold';
    case 'bom':
      return 'bg-[#1B5E3F]/15 dark:bg-[#3A9668]/25 text-[#1B5E3F] dark:text-[#48B07E] font-semibold';
    case 'legacy-high-byte':
      return 'bg-[#F1F2EE] dark:bg-[#222623] text-[#181B18] dark:text-[#ECEEEB]';
    default:
      return 'text-[#181B18] dark:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623]';
  }
}

function anomalyKindLabel(kind: ByteAnomalyKind): string {
  switch (kind) {
    case 'bom':
      return 'BOM';
    case 'invalid-utf8':
      return 'Invalid UTF-8';
    case 'replacement-char':
      return 'U+FFFD';
    case 'null-byte':
      return 'NUL 0x00';
    case 'control-char':
      return 'Control';
    case 'mojibake-lead':
      return 'Mojibake';
    case 'legacy-high-byte':
      return 'High Byte';
  }
}

export const WorkbenchEncodingDebuggerPanel: React.FC<Props> = ({
  rawFileBytes,
  rawFileName,
  sourceText,
  sourceEncoding,
  onLoadProbeBytes,
  onSelectEncoding,
  onClose,
}) => {
  const initialCodec: DebugCodec =
    sourceEncoding === 'windows-1252'
      ? 'windows-1252'
      : sourceEncoding === 'utf-16le'
      ? 'utf-16le'
      : 'utf-8';

  const [codec, setCodec] = useState<DebugCodec>(initialCodec);
  const [onlyAnomalyRows, setOnlyAnomalyRows] = useState(false);
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);

  const activeBytes = useMemo(() => {
    if (rawFileBytes && rawFileBytes.length > 0) {
      return rawFileBytes;
    }
    return encodeTextToDebugBytes(sourceText, sourceEncoding);
  }, [rawFileBytes, sourceText, sourceEncoding]);

  const byteSourceLabel =
    rawFileBytes && rawFileBytes.length > 0
      ? `Exact binary stream: ${rawFileName ?? 'uploaded file'}`
      : `Encoded from active source text (${sourceEncoding === 'auto' ? 'UTF-8' : sourceEncoding})`;

  const report = useMemo(
    () => inspectRawBytesForDebugger(activeBytes, codec),
    [activeBytes, codec]
  );

  const visibleRows = useMemo(
    () => (onlyAnomalyRows ? report.rows.filter((r) => r.hasAnomaly) : report.rows),
    [report.rows, onlyAnomalyRows]
  );

  const selectedCell: DebugByteCell | null = useMemo(() => {
    if (report.rows.length === 0) return null;
    const targetOffset =
      selectedOffset !== null && selectedOffset < report.inspectedBytes
        ? selectedOffset
        : report.anomalies[0]?.offset ?? 0;
    const rowIdx = Math.floor(targetOffset / 16);
    const colIdx = targetOffset % 16;
    return report.rows[rowIdx]?.cells[colIdx] ?? null;
  }, [report, selectedOffset]);

  const selectedRowIndex = selectedCell ? Math.floor(selectedCell.offset / 16) : -1;

  const canApplyCodec =
    (codec === 'utf-8' || codec === 'windows-1252' || codec === 'utf-16le') &&
    sourceEncoding !== codec;

  return (
    <section
      aria-label="Encoding Debugger Hex View"
      data-testid="workbench-encoding-debugger-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4 min-w-0"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-start gap-2">
            <Binary className="w-4 h-4 mt-0.5 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-snug">
              Encoding Debugger — Raw Byte-Stream Hex &amp; Decoded Text Inspector
            </h2>
          </div>
          <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E] truncate">{byteSourceLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="encoding-debugger-load-probe"
            onClick={() => {
              const probe = buildCorruptedSampleBytes();
              onLoadProbeBytes(probe, 'corrupted_legacy_probe.bin');
              setCodec('utf-8');
              setOnlyAnomalyRows(false);
              setSelectedOffset(null);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
            <span>Load Corrupted Byte Probe</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close encoding debugger panel"
            className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="encoding-debugger-codec-select"
              className="text-xs font-medium text-[#525A54] dark:text-[#9CA59E] whitespace-nowrap"
            >
              Decode As:
            </label>
            <select
              id="encoding-debugger-codec-select"
              data-testid="encoding-debugger-codec"
              value={codec}
              onChange={(e) => setCodec(e.target.value as DebugCodec)}
              className="h-9 px-2.5 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
            >
              {CODEC_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
            <input
              type="checkbox"
              data-testid="encoding-debugger-only-anomalies"
              checked={onlyAnomalyRows}
              onChange={(e) => setOnlyAnomalyRows(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Only anomaly rows</span>
          </label>
        </div>

        {canApplyCodec && activeBytes.length > 0 && (
          <button
            type="button"
            data-testid="encoding-debugger-apply-codec"
            onClick={() => onSelectEncoding(codec as SourceEncodingOption)}
            className="h-8 px-3 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white transition-colors whitespace-nowrap"
          >
            Apply {codec.toUpperCase()} to Workbench
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Total Bytes</div>
          <div
            data-testid="encoding-debugger-total-bytes"
            className="text-sm font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] tabular-nums"
          >
            {report.totalBytes.toLocaleString()}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Detected BOM</div>
          <div
            data-testid="encoding-debugger-bom"
            className="text-xs font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] truncate"
            title={report.detectedBom ?? 'None'}
          >
            {report.detectedBom ?? 'None'}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Invalid UTF-8</div>
          <div
            data-testid="encoding-debugger-invalid-utf8"
            className={`text-sm font-mono font-semibold tabular-nums ${
              report.counts.invalidUtf8 > 0
                ? 'text-[#B42318] dark:text-[#F06A60]'
                : 'text-[#1B6B46] dark:text-[#48B07E]'
            }`}
          >
            {report.counts.invalidUtf8}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">U+FFFD (EF BF BD)</div>
          <div
            data-testid="encoding-debugger-replacement-count"
            className={`text-sm font-mono font-semibold tabular-nums ${
              report.counts.replacementChars > 0
                ? 'text-[#B42318] dark:text-[#F06A60]'
                : 'text-[#1B6B46] dark:text-[#48B07E]'
            }`}
          >
            {report.counts.replacementChars}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Control / NUL</div>
          <div
            data-testid="encoding-debugger-control-count"
            className={`text-sm font-mono font-semibold tabular-nums ${
              report.counts.controlChars + report.counts.nullBytes > 0
                ? 'text-[#945B00] dark:text-[#E0A038]'
                : 'text-[#181B18] dark:text-[#ECEEEB]'
            }`}
          >
            {report.counts.controlChars + report.counts.nullBytes}
          </div>
        </div>
        <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">Mojibake / High</div>
          <div className="text-sm font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
            {report.counts.mojibakeLeads} / {report.counts.highBytes}
          </div>
        </div>
      </div>

      {activeBytes.length === 0 ? (
        <div className="p-4 rounded-sm border border-dashed border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-xs text-[#525A54] dark:text-[#9CA59E]">
          Upload a file, paste text into Source Input, or click <strong>Load Corrupted Byte Probe</strong> above to inspect raw hex bytes alongside decoded text.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* LEFT: 16-Byte Hex Dump View (7 cols) */}
          <div className="lg:col-span-7 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Raw Byte-Stream Hex View ({visibleRows.length} row{visibleRows.length === 1 ? '' : 's'})
              </span>
              <span className="text-[#525A54] dark:text-[#9CA59E]">
                Click any byte to inspect offset &amp; corruption details
              </span>
            </div>

            <div
              data-testid="encoding-debugger-hex-view"
              className="max-h-[340px] overflow-auto rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] font-mono text-[11px]"
            >
              <div className="min-w-[568px]">
                <div className="sticky top-0 z-10 grid grid-cols-[68px_362px_114px] gap-2 px-2.5 py-1.5 bg-[#F1F2EE] dark:bg-[#222623] border-b border-[#E0E3DC] dark:border-[#2D322E] text-[10px] font-semibold uppercase tracking-wide text-[#525A54] dark:text-[#9CA59E]">
                  <span>Offset</span>
                  <div className="flex items-center gap-0.5 tabular-nums">
                    {Array.from({ length: 16 }, (_, col) => (
                      <React.Fragment key={col}>
                        {col === 8 && <span className="w-2 shrink-0" aria-hidden="true" />}
                        <span className="w-[20px] text-center">
                          {col.toString(16).toUpperCase().padStart(2, '0')}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                  <span>ASCII</span>
                </div>
                {visibleRows.length === 0 ? (
                  <div className="p-4 text-center text-xs font-sans text-[#525A54] dark:text-[#9CA59E]">
                    No anomaly rows under {codec.toUpperCase()}. Uncheck "Only anomaly rows" to view all bytes.
                  </div>
                ) : (
                  visibleRows.map((row) => {
                    const isActiveRow = row.rowIndex === selectedRowIndex;
                    return (
                      <div
                        key={row.offsetHex}
                        data-testid={`hex-row-${row.rowIndex}`}
                        className={`grid grid-cols-[68px_362px_114px] gap-2 px-2.5 py-1 border-b border-[#E0E3DC]/70 dark:border-[#2D322E]/70 items-center ${
                          isActiveRow
                            ? 'bg-[#EEF5F1]/80 dark:bg-[#192820]/70'
                            : row.hasAnomaly
                            ? 'bg-[#FDF9F1]/70 dark:bg-[#211C13]/50'
                            : ''
                        }`}
                      >
                        <span className="text-[#525A54] dark:text-[#9CA59E] tabular-nums select-none">
                          {row.offsetHex}
                        </span>
                        <div className="flex items-center gap-0.5 tabular-nums">
                          {row.cells.map((cell, idx) => {
                            const isSelected = selectedCell?.offset === cell.offset;
                            return (
                              <React.Fragment key={cell.offset}>
                                {idx === 8 && <span className="w-2 shrink-0" aria-hidden="true" />}
                                <button
                                  type="button"
                                  data-testid={`hex-byte-${cell.offset}`}
                                  onClick={() => setSelectedOffset(cell.offset)}
                                  title={
                                    cell.anomalyNote
                                      ? `0x${cell.offset.toString(16).toUpperCase()}: ${cell.anomalyNote}`
                                      : `Offset ${cell.offset} (0x${cell.hex})`
                                  }
                                  className={`w-[20px] py-0.5 text-center rounded-xs leading-none transition-colors ${anomalyByteClass(
                                    cell.anomaly,
                                    isSelected
                                  )}`}
                                >
                                  {cell.hex}
                                </button>
                              </React.Fragment>
                            );
                          })}
                        </div>
                        <span className="text-[#525A54] dark:text-[#9CA59E] tracking-tight whitespace-pre overflow-hidden text-ellipsis">
                          {row.asciiLine}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            {report.truncated && (
              <p className="text-[11px] text-[#945B00] dark:text-[#E0A038]">
                Showing first {report.inspectedBytes.toLocaleString()} bytes of{' '}
                {report.totalBytes.toLocaleString()} total bytes for fast browser inspection.
              </p>
            )}
          </div>

          {/* RIGHT: Decoded Text View + Selected Byte Inspector (5 cols) */}
          <div className="lg:col-span-5 min-w-0 space-y-3">
            {/* Synchronized Decoded Text View */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  Decoded Text ({codec.toUpperCase()})
                </span>
                <span className="text-[#525A54] dark:text-[#9CA59E]">Aligned per 16-byte row</span>
              </div>
              <div
                data-testid="encoding-debugger-decoded-rows"
                className="max-h-[168px] overflow-auto rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] divide-y divide-[#E0E3DC]/70 dark:divide-[#2D322E]/70"
              >
                {visibleRows.map((row) => (
                  <button
                    key={`dec-${row.offsetHex}`}
                    type="button"
                    onClick={() => setSelectedOffset(row.offset)}
                    className={`w-full text-left px-2.5 py-1 text-xs font-mono flex items-center gap-2 transition-colors ${
                      row.rowIndex === selectedRowIndex
                        ? 'bg-[#EEF5F1] dark:bg-[#192820]'
                        : 'hover:bg-white dark:hover:bg-[#191C1A]'
                    }`}
                  >
                    <span className="text-[10px] text-[#525A54] dark:text-[#9CA59E] tabular-nums shrink-0">
                      {row.offsetHex.slice(-4)}
                    </span>
                    <span className="text-[#181B18] dark:text-[#ECEEEB] break-all">
                      {row.decodedLine}
                    </span>
                  </button>
                ))}
              </div>
              <pre
                data-testid="encoding-debugger-decoded-text"
                className="max-h-24 overflow-auto p-2.5 text-xs font-mono whitespace-pre-wrap break-words rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]"
              >
                {report.fullDecodedText}
              </pre>
            </div>

            {/* Selected Byte Inspector */}
            {selectedCell && (
              <div
                data-testid="encoding-debugger-byte-inspector"
                className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                    Selected Byte Inspector
                  </span>
                  {selectedCell.anomaly ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded-xs bg-[#B42318]/15 dark:bg-[#F06A60]/20 text-[#B42318] dark:text-[#F06A60]">
                      {anomalyKindLabel(selectedCell.anomaly)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-[#1B6B46] dark:text-[#48B07E]">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      Clean byte
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] font-sans text-[#525A54] dark:text-[#9CA59E]">Offset</div>
                    <div className="text-[#181B18] dark:text-[#ECEEEB]">
                      0x{selectedCell.offset.toString(16).toUpperCase().padStart(4, '0')} ({selectedCell.offset})
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#525A54] dark:text-[#9CA59E]">Hex / Dec</div>
                    <div className="text-[#181B18] dark:text-[#ECEEEB]">
                      0x{selectedCell.hex} / {selectedCell.byte}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#525A54] dark:text-[#9CA59E]">Binary</div>
                    <div className="text-[#181B18] dark:text-[#ECEEEB]">
                      {selectedCell.byte.toString(2).padStart(8, '0')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-[#525A54] dark:text-[#9CA59E]">CP1252 Glyph</div>
                    <div className="text-[#181B18] dark:text-[#ECEEEB]">{selectedCell.win1252Char}</div>
                  </div>
                </div>
                {selectedCell.anomalyNote && (
                  <div className="flex items-start gap-1.5 text-[11px] text-[#945B00] dark:text-[#E0A038] pt-1 border-t border-[#E0E3DC] dark:border-[#2D322E]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{selectedCell.anomalyNote}</span>
                  </div>
                )}
              </div>
            )}

            {/* Quick Anomaly Jump List */}
            {report.anomalies.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  Flagged Byte Anomalies ({report.anomalies.length})
                </div>
                <div className="max-h-28 overflow-y-auto rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] divide-y divide-[#E0E3DC] dark:divide-[#2D322E] bg-white dark:bg-[#191C1A]">
                  {report.anomalies.slice(0, 20).map((item, idx) => (
                    <button
                      key={`${item.offset}-${item.kind}-${idx}`}
                      type="button"
                      onClick={() => setSelectedOffset(item.offset)}
                      className="w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-[#F8F8F6] dark:hover:bg-[#121413] flex items-start gap-2"
                    >
                      <span className="font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums shrink-0">
                        @{item.offsetHex.slice(-4)}
                      </span>
                      <span className="font-mono font-semibold text-[#B42318] dark:text-[#F06A60] shrink-0">
                        {item.hex}
                      </span>
                      <span className="text-[#181B18] dark:text-[#ECEEEB] leading-snug">
                        {item.message}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
