import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Filter,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { BatchJob } from '../../converter/types';
import {
  computeBatchIntegrityMetrics,
  computeBatchThroughputMetrics,
  type ErrorCategoryId,
} from '../utils/batchAnalytics';

interface Props {
  job: BatchJob | null;
  activeErrorCategory?: ErrorCategoryId | null;
  onSelectErrorCategory?: (category: ErrorCategoryId | null) => void;
  onRunSampleBatch?: () => void;
  runningSample?: boolean;
}

export const BatchIntegrityPanel: React.FC<Props> = ({
  job,
  activeErrorCategory = null,
  onSelectErrorCategory,
  onRunSampleBatch,
  runningSample = false,
}) => {
  const [throughputChartMode, setThroughputChartMode] = useState<'throughput' | 'outcomes'>('throughput');

  const metrics = useMemo(
    () => (job ? computeBatchIntegrityMetrics(job) : null),
    [job]
  );

  const throughput = useMemo(
    () => (job && metrics ? computeBatchThroughputMetrics(job, metrics) : null),
    [job, metrics]
  );

  // Empty state before any batch job has been executed
  if (!job || !metrics || !throughput) {
    return (
      <section
        aria-label="Batch Integrity and Throughput Dashboard"
        data-testid="batch-integrity-empty"
        className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Batch Integrity &amp; Throughput Dashboard
              </h2>
              <span className="text-xs text-[#525A54] dark:text-[#9CA59E]">
                · Throughput, success rates &amp; active error clusters
              </span>
            </div>
            <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-3xl">
              Run a batch conversion to visualize live conversion throughput (records/sec), per-document success rates, and active error clusters (missing font mappings, mojibake corruption, ambiguous profiles, and unsupported containers) with click-to-filter record diagnostics.
            </p>
          </div>
          {onRunSampleBatch && (
            <button
              type="button"
              disabled={runningSample}
              onClick={onRunSampleBatch}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F] text-[#1B5E3F] dark:border-[#3A9668] dark:text-[#48B07E] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {runningSample ? 'Running Batch...' : 'Run Sample Clinic CSV'}
            </button>
          )}
        </div>
      </section>
    );
  }

  const activePieData = (() => {
    const nonZero = metrics.outcomeDistribution.filter((d) => d.count > 0);
    return nonZero.length > 0
      ? nonZero
      : [
          {
            key: 'clean_success' as const,
            name: 'No Records',
            count: 1,
            percent: 0,
            color: '#9CA59E',
          },
        ];
  })();

  const barData = metrics.errorBreakdown.map((item) => ({
    id: item.id,
    name: item.shortLabel,
    fullLabel: item.label,
    count: item.count,
    severity: item.severity,
    remediation: item.remediation,
  }));

  const nonZeroErrors = metrics.errorBreakdown.filter((e) => e.count > 0);

  const integrityScoreTextTone =
    metrics.failedCount > 0
      ? 'text-[#B42318] dark:text-[#F06A60]'
      : metrics.reviewWarningCount > 0
      ? 'text-[#945B00] dark:text-[#E0A038]'
      : 'text-[#1B6B46] dark:text-[#48B07E]';

  const handleToggleErrorFilter = (categoryId: ErrorCategoryId) => {
    if (!onSelectErrorCategory) return;
    onSelectErrorCategory(activeErrorCategory === categoryId ? null : categoryId);
  };

  return (
    <div
      data-testid="batch-integrity-panel"
      className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-4"
    >
      {/* Dashboard Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-2">
          {metrics.failedCount > 0 ? (
            <ShieldAlert className="w-4 h-4 text-[#B42318] dark:text-[#F06A60]" aria-hidden="true" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          )}
          <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Batch Integrity &amp; Throughput Dashboard
          </h3>
          <span className="text-[11px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            · {metrics.totalUnits.toLocaleString()} evaluated record
            {metrics.totalUnits === 1 ? '' : 's'} across {job.files.length} document
            {job.files.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeErrorCategory && onSelectErrorCategory && (
            <button
              type="button"
              data-testid="clear-integrity-filter-btn"
              onClick={() => onSelectErrorCategory(null)}
              className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#1B5E3F] dark:border-[#3A9668] text-[#1B5E3F] dark:text-[#48B07E] bg-white dark:bg-[#191C1A] whitespace-nowrap"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              Clear cluster filter
            </button>
          )}
        </div>
      </div>

      {/* 4-Metric Tabular KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="px-3 py-2.5 rounded-sm bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Conversion Throughput</div>
          <div data-testid="kpi-throughput" className="text-base font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            {throughput.averageThroughputRecPerSec.toLocaleString()}{' '}
            <span className="text-[11px] font-normal text-[#525A54] dark:text-[#9CA59E]">rec/sec</span>
          </div>
          <div className="text-[10px] font-mono text-[#525A54] dark:text-[#9CA59E]">
            Peak {throughput.peakThroughputRecPerSec.toLocaleString()} rec/sec · {throughput.totalDurationMs} ms
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-sm bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Overall Success Rate</div>
          <div data-testid="kpi-success-rate" className="text-base font-mono font-semibold text-[#1B6B46] dark:text-[#48B07E]">
            {throughput.overallSuccessRatePercent.toFixed(1)}%
          </div>
          <div className="text-[10px] font-mono text-[#525A54] dark:text-[#9CA59E]">
            {(metrics.cleanSuccessCount + metrics.reviewWarningCount).toLocaleString()} / {metrics.totalUnits.toLocaleString()} recovered
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-sm bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Active Error Clusters</div>
          <div
            data-testid="kpi-error-clusters"
            className={`text-base font-mono font-semibold ${
              throughput.activeErrorClusterCount > 0
                ? 'text-[#B42318] dark:text-[#F06A60]'
                : 'text-[#1B6B46] dark:text-[#48B07E]'
            }`}
          >
            {throughput.activeErrorClusterCount}
            <span className="text-[11px] font-normal text-[#525A54] dark:text-[#9CA59E]">
              {' '}
              ({metrics.totalIssues.toLocaleString()} findings)
            </span>
          </div>
          <div className="text-[10px] text-[#525A54] dark:text-[#9CA59E] truncate">
            {metrics.dominantIssue ? `Top: ${metrics.dominantIssue.shortLabel}` : 'No active clusters'}
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-sm bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Weighted Integrity Score</div>
          <div
            data-testid="batch-integrity-score"
            className={`text-base font-mono font-semibold ${integrityScoreTextTone}`}
          >
            {metrics.integrityScorePercent.toFixed(1)}%
          </div>
          <div className="text-[10px] font-mono text-[#525A54] dark:text-[#9CA59E]">
            {metrics.cleanSuccessCount.toLocaleString()} clean · {metrics.failedCount.toLocaleString()} failed
          </div>
        </div>
      </div>

      {/* Row 1: Success Rate Distribution Donut + Active Error Clusters BarChart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Conversion Outcome & Success Rate Distribution Donut (Recharts PieChart) */}
        <div className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
              Success Rate &amp; Outcome Distribution
            </span>
            <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
              n={metrics.totalUnits.toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="h-[176px] w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activePieData}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={68}
                    paddingAngle={activePieData.length > 1 ? 2 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {activePieData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      `${Number(value).toLocaleString()} records`,
                      String(name),
                    ]}
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: '1px solid #D1D6CC',
                      backgroundColor: '#FFFFFF',
                      color: '#181B18',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-sm font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] tabular-nums">
                  {throughput.overallSuccessRatePercent.toFixed(0)}%
                </span>
                <span className="text-[10px] text-[#525A54] dark:text-[#9CA59E]">Success</span>
              </div>
            </div>

            <ul
              aria-label="Conversion outcome breakdown"
              className="space-y-2 text-xs tabular-nums"
            >
              {metrics.outcomeDistribution.map((slice) => (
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

        {/* Right: Active Error Clusters Horizontal BarChart (Recharts BarChart) */}
        <div className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
              Active Error Clusters &amp; Diagnostic Categories
            </span>
            <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
              {throughput.activeErrorClusterCount} active cluster
              {throughput.activeErrorClusterCount === 1 ? '' : 's'} ·{' '}
              {metrics.totalIssues.toLocaleString()} findings
            </span>
          </div>

          <div className="h-[176px] w-full text-[#424A44] dark:text-[#C8CFC9]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={barData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  strokeOpacity={0.18}
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={138}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [
                    `${Number(value).toLocaleString()} occurrences`,
                    'Cluster Count',
                  ]}
                  labelFormatter={(_label, payload) =>
                    payload && payload[0]?.payload?.fullLabel
                      ? String(payload[0].payload.fullLabel)
                      : String(_label)
                  }
                  contentStyle={{
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: '1px solid #D1D6CC',
                    backgroundColor: '#FFFFFF',
                    color: '#181B18',
                  }}
                />
                <Bar
                  dataKey="count"
                  radius={[0, 3, 3, 0]}
                  barSize={18}
                  isAnimationActive={false}
                  className={onSelectErrorCategory ? 'cursor-pointer' : undefined}
                  onClick={(data) => {
                    const catId = (data as { id?: ErrorCategoryId })?.id;
                    const cnt = (data as { count?: number })?.count ?? 0;
                    if (catId && cnt > 0) handleToggleErrorFilter(catId);
                  }}
                >
                  {barData.map((entry) => {
                    const isSelected = activeErrorCategory === entry.id;
                    const baseFill =
                      entry.count === 0
                        ? '#7C857E'
                        : entry.severity === 'error'
                        ? '#B42318'
                        : '#B4690E';
                    return (
                      <Cell
                        key={entry.id}
                        fill={baseFill}
                        fillOpacity={activeErrorCategory && !isSelected ? 0.35 : 1}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Conversion Throughput (rec/sec) & Per-Document Success Rate ComposedChart */}
      <div
        data-testid="throughput-chart-card"
        className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
              {throughputChartMode === 'throughput'
                ? 'Conversion Throughput (rec/sec) & Success Rate (%) by Document'
                : 'Stacked Record Outcomes by Document'}
            </span>
            <span className="ml-2 text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
              · {throughput.perDocumentSeries.length} document
              {throughput.perDocumentSeries.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]">
            <button
              type="button"
              data-testid="chart-mode-throughput"
              onClick={() => setThroughputChartMode('throughput')}
              className={`h-6 px-2 text-[11px] rounded-xs transition-colors whitespace-nowrap ${
                throughputChartMode === 'throughput'
                  ? 'bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] font-medium'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Throughput &amp; Success %
            </button>
            <button
              type="button"
              data-testid="chart-mode-outcomes"
              onClick={() => setThroughputChartMode('outcomes')}
              className={`h-6 px-2 text-[11px] rounded-xs transition-colors whitespace-nowrap ${
                throughputChartMode === 'outcomes'
                  ? 'bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] font-medium'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Document Outcomes
            </button>
          </div>
        </div>

        <div className="h-[196px] w-full text-[#424A44] dark:text-[#C8CFC9]">
          <ResponsiveContainer width="100%" height="100%">
            {throughputChartMode === 'throughput' ? (
              <ComposedChart
                data={throughput.perDocumentSeries}
                margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  strokeOpacity={0.18}
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                  label={{
                    value: 'rec/sec',
                    angle: -90,
                    position: 'insideLeft',
                    style: { fontSize: 10, fill: 'currentColor' },
                  }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => {
                    const label = String(name);
                    if (label.includes('%')) return [`${Number(value).toFixed(1)}%`, label];
                    return [`${Number(value).toLocaleString()} rec/sec`, label];
                  }}
                  labelFormatter={(_label, payload) =>
                    payload && payload[0]?.payload?.fullFilename
                      ? `${String(payload[0].payload.fullFilename)} (${payload[0].payload.processedRecords} rec in ${payload[0].payload.durationMs} ms)`
                      : String(_label)
                  }
                  contentStyle={{
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: '1px solid #D1D6CC',
                    backgroundColor: '#FFFFFF',
                    color: '#181B18',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  yAxisId="left"
                  dataKey="throughputRecPerSec"
                  name="Throughput (rec/sec)"
                  fill="#1B5E3F"
                  barSize={26}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="successRatePercent"
                  name="Success Rate (%)"
                  stroke="#B4690E"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#B4690E', strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            ) : (
              <BarChart
                data={throughput.perDocumentSeries}
                margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  strokeOpacity={0.18}
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={{ stroke: 'currentColor', strokeOpacity: 0.25 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  labelFormatter={(_label, payload) =>
                    payload && payload[0]?.payload?.fullFilename
                      ? String(payload[0].payload.fullFilename)
                      : String(_label)
                  }
                  contentStyle={{
                    fontSize: '11px',
                    borderRadius: '4px',
                    border: '1px solid #D1D6CC',
                    backgroundColor: '#FFFFFF',
                    color: '#181B18',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="clean" name="Clean Success" stackId="a" fill="#1B6B46" barSize={28} isAnimationActive={false} />
                <Bar dataKey="warnings" name="Review / Warnings" stackId="a" fill="#B4690E" barSize={28} isAnimationActive={false} />
                <Bar dataKey="failed" name="Failed / Unsupported" stackId="a" fill="#B42318" barSize={28} isAnimationActive={false} />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 3: Actionable Active Error Clusters Table with One-Click Cross-Filter */}
      {nonZeroErrors.length > 0 ? (
        <div
          data-testid="integrity-diagnostics-breakdown"
          className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm overflow-x-auto"
        >
          <table className="w-full text-[11px] text-left border-collapse tabular-nums">
            <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
              <tr>
                <th className="px-3 py-1.5 font-medium">Active Error Cluster</th>
                <th className="px-3 py-1.5 font-medium text-right">Count</th>
                <th className="px-3 py-1.5 font-medium text-right">Share</th>
                <th className="px-3 py-1.5 font-medium">Affected Documents</th>
                <th className="px-3 py-1.5 font-medium">Recommended Remediation</th>
                {onSelectErrorCategory && (
                  <th className="px-3 py-1.5 font-medium text-right">Records</th>
                )}
              </tr>
            </thead>
            <tbody>
              {nonZeroErrors.map((err) => {
                const isActive = activeErrorCategory === err.id;
                return (
                  <tr
                    key={err.id}
                    className={`border-t border-[#E0E3DC] dark:border-[#2D322E] ${
                      isActive ? 'bg-[#EEF5F1] dark:bg-[#16241D]' : ''
                    }`}
                  >
                    <td className="px-3 py-2 font-medium text-[#181B18] dark:text-[#ECEEEB] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle
                          className={`w-3 h-3 shrink-0 ${
                            err.severity === 'error'
                              ? 'text-[#B42318] dark:text-[#F06A60]'
                              : 'text-[#945B00] dark:text-[#E0A038]'
                          }`}
                          aria-hidden="true"
                        />
                        {err.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                      {err.count.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#525A54] dark:text-[#9CA59E]">
                      {err.percentOfIssues}%
                    </td>
                    <td
                      className="px-3 py-2 font-mono text-[#525A54] dark:text-[#9CA59E] max-w-[180px] truncate"
                      title={err.affectedFiles.join(', ')}
                    >
                      {err.affectedFiles.join(', ') || '—'}
                    </td>
                    <td className="px-3 py-2 text-[#525A54] dark:text-[#9CA59E]">
                      {err.remediation}
                    </td>
                    {onSelectErrorCategory && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          data-testid={`filter-error-${err.id}`}
                          onClick={() => handleToggleErrorFilter(err.id)}
                          className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded-xs border transition-colors whitespace-nowrap ${
                            isActive
                              ? 'border-[#1B5E3F] bg-[#1B5E3F] dark:border-[#3A9668] dark:bg-[#3A9668] text-white'
                              : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F]'
                          }`}
                        >
                          <Filter className="w-2.5 h-2.5" aria-hidden="true" />
                          {isActive ? 'Filtered' : 'Filter'}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="inline-flex items-center gap-1.5 text-[11px] text-[#1B6B46] dark:text-[#48B07E]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Zero missing font mappings, encoding corruptions, or extraction failures detected in this batch.
          </span>
        </div>
      )}
    </div>
  );
};
