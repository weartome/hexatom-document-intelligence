import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, CheckCircle2, Clock, Gauge, Play, ShieldAlert, Square } from 'lucide-react';
import type { BatchJob } from '../../converter/types';
import {
  buildBatchStatusTelemetry,
  type ThroughputSamplePoint,
} from '../utils/batchContainerProcessor';

interface Props {
  job: BatchJob | null;
  throughputSamples: ThroughputSamplePoint[];
  queuedFileCount?: number;
  queuedRowCount?: number;
  onRunSampleBatch?: () => void;
  onCancelJob?: () => void;
  runningSample?: boolean;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  payload?: {
    detail?: string;
    percent?: number;
    processedRecords?: number;
  };
}

const RingTooltip: React.FC<{ active?: boolean; payload?: CustomTooltipPayloadItem[] }> = ({
  active,
  payload,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div className="px-2.5 py-1.5 rounded-xs border border-[#D1D6CC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[11px] text-[#181B18] dark:text-[#ECEEEB] shadow-sm tabular-nums">
      <div className="font-medium">{item.name}</div>
      <div className="font-mono text-[#525A54] dark:text-[#9CA59E]">
        {Number(item.value ?? 0).toLocaleString()} records
        {item.payload?.percent !== undefined ? ` (${item.payload.percent}%)` : ''}
      </div>
    </div>
  );
};

const TickerTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: CustomTooltipPayloadItem[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div className="px-2.5 py-1.5 rounded-xs border border-[#D1D6CC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[11px] text-[#181B18] dark:text-[#ECEEEB] shadow-sm tabular-nums">
      <div className="font-medium max-w-[240px] truncate">{item.payload?.detail || label}</div>
      <div className="font-mono text-[#1B5E3F] dark:text-[#48B07E]">
        {Number(item.value ?? 0).toLocaleString()} rec/sec
      </div>
    </div>
  );
};

export const BatchStatusDashboard: React.FC<Props> = ({
  job,
  throughputSamples,
  queuedFileCount = 0,
  queuedRowCount = 0,
  onRunSampleBatch,
  onCancelJob,
  runningSample = false,
}) => {
  const telemetry = useMemo(
    () => (job ? buildBatchStatusTelemetry(job, throughputSamples) : null),
    [job, throughputSamples]
  );

  const activeRingSlices = useMemo(() => {
    if (!telemetry) {
      return [
        {
          key: 'remaining' as const,
          name: 'Idle',
          count: 1,
          percent: 100,
          color: '#D1D6CC',
        },
      ];
    }
    const nonZero = telemetry.ringData.filter((d) => d.count > 0);
    return nonZero.length > 0
      ? nonZero
      : [
          {
            key: 'remaining' as const,
            name: 'Pending',
            count: 1,
            percent: 100,
            color: '#CBD5E1',
          },
        ];
  }, [telemetry]);

  if (!job || !telemetry) {
    return (
      <section
        aria-label="Batch Status Dashboard"
        data-testid="batch-status-dashboard"
        className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Activity className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <h2 className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Batch Status Dashboard
              </h2>
              <span className="text-xs text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                · {queuedFileCount > 0
                  ? `${queuedFileCount} container${queuedFileCount === 1 ? '' : 's'} staged (${queuedRowCount.toLocaleString()} rows)`
                  : 'Ready for large-scale .mdb / .xlsx processing'}
              </span>
            </div>
            <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
              Drop a legacy Access (.mdb / .accdb) or Excel (.xlsx) container above to stream live conversion progress, success-vs-failure ring counts, and active record velocity.
            </p>
          </div>
          {onRunSampleBatch && (
            <button
              type="button"
              disabled={runningSample}
              onClick={onRunSampleBatch}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-60 transition-colors shrink-0"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {runningSample ? 'Running Batch...' : 'Run Sample Clinic Batch'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div
            data-testid="status-ring-chart-card"
            className="lg:col-span-5 bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 flex items-center gap-4"
          >
            <div className="h-[116px] w-[116px] relative shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeRingSlices}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={36}
                    outerRadius={50}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {activeRingSlices.map((s) => (
                      <Cell key={s.key} fill={s.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-sm font-mono font-semibold text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                  0%
                </span>
                <span className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">Idle</span>
              </div>
            </div>
            <div className="space-y-1 text-xs">
              <div className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                Real-Time Progress Ring
              </div>
              <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                Tracks completion percentage alongside clean Unicode recoveries, warning-flagged legacy rows, and unsupported or failed records.
              </p>
            </div>
          </div>

          <div
            data-testid="active-throughput-ticker"
            className="lg:col-span-7 bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 flex flex-col justify-between gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                <Gauge className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
                Active Throughput Ticker
              </div>
              <div
                data-testid="ticker-current-velocity"
                className="text-sm font-mono font-semibold text-[#525A54] dark:text-[#9CA59E] tabular-nums"
              >
                0 <span className="text-[11px] font-normal">rec/sec</span>
              </div>
            </div>
            <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
              Live velocity sparkline activates automatically when a batch conversion starts, sampling current, rolling average, and peak throughput across 100,000+ record containers.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E0E3DC] dark:border-[#2D322E] text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
              <span>Staged: {queuedFileCount} file{queuedFileCount === 1 ? '' : 's'}</span>
              <span>Estimated rows: {queuedRowCount.toLocaleString()}</span>
              <span>ETA: Standby</span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div
      data-testid="batch-status-dashboard"
      className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-3.5"
    >
      {/* Top Status & Live Progress Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Activity
            className={`w-4 h-4 ${
              telemetry.isActive
                ? 'text-[#1B5E3F] dark:text-[#48B07E] motion-safe:animate-pulse'
                : telemetry.failedCount > 0
                ? 'text-[#B42318] dark:text-[#F06A60]'
                : 'text-[#1B6B46] dark:text-[#48B07E]'
            }`}
            aria-hidden="true"
          />
          <h3 className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Batch Status Dashboard
          </h3>
          <span className="text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            · {telemetry.processedFiles}/{telemetry.totalFiles} container file
            {telemetry.totalFiles === 1 ? '' : 's'} · {telemetry.progressPercent}% complete
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-[#525A54] dark:text-[#9CA59E]">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3" aria-hidden="true" />
            Elapsed: {telemetry.elapsedLabel}
          </span>
          <span>ETA: {telemetry.etaLabel}</span>
          {telemetry.activeFilename && (
            <span className="max-w-[200px] truncate text-[#181B18] dark:text-[#ECEEEB]">
              {telemetry.isActive ? 'Active:' : 'Latest:'} {telemetry.activeFilename}
            </span>
          )}
          {telemetry.isActive && onCancelJob && (
            <button
              type="button"
              onClick={onCancelJob}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-[#B42318] text-[#B42318] dark:border-[#F06A60] dark:text-[#F06A60] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1717] font-sans text-[11px] font-medium"
            >
              <Square className="w-2.5 h-2.5" aria-hidden="true" />
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Recharts Real-Time Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left (5 cols): Success-vs-Failure Ring Chart */}
        <div
          data-testid="status-ring-chart-card"
          className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
              Real-Time Progress Ring
            </span>
            <span className="text-[11px] font-mono text-[#1B6B46] dark:text-[#48B07E] tabular-nums">
              {telemetry.successRatePercent.toFixed(1)}% recovered
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="h-[168px] w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeRingSlices}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={68}
                    startAngle={90}
                    endAngle={-270}
                    paddingAngle={activeRingSlices.length > 1 ? 2 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {activeRingSlices.map((slice) => (
                      <Cell key={slice.key} fill={slice.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<RingTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-base font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
                  {telemetry.progressPercent}%
                </span>
                <span className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">
                  {telemetry.isActive ? 'Running' : 'Processed'}
                </span>
              </div>
            </div>

            <ul aria-label="Success versus failure counts" className="space-y-2 text-xs tabular-nums">
              {telemetry.ringData.map((slice) => (
                <li
                  key={slice.key}
                  className="flex items-center justify-between gap-2 pb-1.5 border-b last:border-b-0 border-[#E0E3DC] dark:border-[#2D322E]"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[#181B18] dark:text-[#ECEEEB]">{slice.name}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] shrink-0">
                    {slice.count.toLocaleString()} ({slice.percent}%)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Right (7 cols): Active Throughput Ticker & Live Velocity AreaChart */}
        <div
          data-testid="active-throughput-ticker"
          className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 flex flex-col justify-between space-y-2.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                <Gauge className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
                Active Throughput Ticker
              </div>
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                Real-time record conversion velocity across container files
              </div>
            </div>

            <div className="flex items-baseline gap-3.5 tabular-nums">
              <div className="text-right">
                <div className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">Current Velocity</div>
                <div
                  data-testid="ticker-current-velocity"
                  className="text-lg font-mono font-semibold text-[#1B5E3F] dark:text-[#48B07E] leading-tight"
                >
                  {telemetry.currentRecPerSec.toLocaleString()}{' '}
                  <span className="text-[11px] font-normal text-[#525A54] dark:text-[#9CA59E]">
                    rec/sec
                  </span>
                </div>
              </div>
              <div className="text-right pl-3 border-l border-[#E0E3DC] dark:border-[#2D322E]">
                <div className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">Avg Velocity</div>
                <div className="text-sm font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-tight">
                  {telemetry.avgRecPerSec.toLocaleString()}{' '}
                  <span className="text-[10px] font-normal text-[#525A54] dark:text-[#9CA59E]">
                    rec/s
                  </span>
                </div>
              </div>
              <div className="text-right pl-3 border-l border-[#E0E3DC] dark:border-[#2D322E]">
                <div className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">Peak Velocity</div>
                <div className="text-sm font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-tight">
                  {telemetry.peakRecPerSec.toLocaleString()}{' '}
                  <span className="text-[10px] font-normal text-[#525A54] dark:text-[#9CA59E]">
                    rec/s
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="h-[132px] w-full text-[#424A44] dark:text-[#C8CFC9]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={telemetry.throughputTimeline}
                margin={{ top: 6, right: 12, left: 0, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="hexThroughputFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1B5E3F" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#1B5E3F" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  strokeOpacity={0.16}
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: 'currentColor' }}
                  axisLine={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  width={48}
                  tick={{ fontSize: 10, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<TickerTooltip />} />
                <Area
                  type="monotone"
                  dataKey="recPerSec"
                  name="Throughput"
                  stroke="#1B5E3F"
                  strokeWidth={2}
                  fill="url(#hexThroughputFill)"
                  dot={{ r: 3, fill: '#1B5E3F', strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E0E3DC] dark:border-[#2D322E] text-[11px] tabular-nums">
            {telemetry.failedCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-[#B42318] dark:text-[#F06A60]">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {telemetry.failedCount.toLocaleString()} failed item
                {telemetry.failedCount === 1 ? '' : 's'} flagged in container status table below
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#1B6B46] dark:text-[#48B07E]">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Zero hard conversion failures across {telemetry.processedFiles} file
                {telemetry.processedFiles === 1 ? '' : 's'}
              </span>
            )}
            <span className="font-mono text-[#525A54] dark:text-[#9CA59E]">
              {job.processedRecords.toLocaleString()} / {job.totalRecords.toLocaleString()} records
              {telemetry.remainingCount > 0
                ? ` · ${telemetry.remainingCount.toLocaleString()} remaining`
                : ''}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
