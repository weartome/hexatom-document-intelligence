import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitBranch,
  Lock,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type {
  HexatomPipelineField,
  LegacyFontProfileId,
  SchemaColumnMapping,
} from '../../converter/types';
import {
  PIPELINE_FIELD_CATALOG,
  buildSchemaFlowTopology,
  inferColumnSampleClass,
  type DetectedColumnClass,
} from '../utils/batchAnalytics';

interface Props {
  sourceLabel?: string;
  tableName?: string;
  rowCount?: number;
  columns: string[];
  sampleRows: Array<Record<string, unknown>>;
  mappings: SchemaColumnMapping[];
  onChangeMappings: (next: SchemaColumnMapping[]) => void;
  onAutoMap: () => void;
  onUploadFile?: () => void;
  onLoadSampleWorkbook?: () => void;
  loadingSample?: boolean;
}

const FONT_OVERRIDE_OPTIONS: Array<{ id: LegacyFontProfileId; label: string }> = [
  { id: 'auto', label: 'Batch / Auto' },
  { id: 'devlys-020', label: 'DevLys 020' },
  { id: 'devlys-010', label: 'DevLys 010' },
  { id: 'kruti-dev-010', label: 'Kruti Dev 010' },
  { id: 'myanmar-zawgyi', label: 'Myanmar Zawgyi' },
  { id: 'preserve-raw', label: 'Preserve Raw' },
];

function classTextLabel(cls: DetectedColumnClass): { text: string; tone: string } {
  switch (cls) {
    case 'id-key':
      return {
        text: 'ID Key',
        tone: 'text-[#1B5E3F] dark:text-[#48B07E]',
      };
    case 'legacy-text':
      return {
        text: 'Legacy Font',
        tone: 'text-[#945B00] dark:text-[#E0A038]',
      };
    case 'unicode-text':
      return {
        text: 'Unicode',
        tone: 'text-[#1B6B46] dark:text-[#48B07E]',
      };
    case 'dosage-symbol':
      return {
        text: 'Dosage / Symbol',
        tone: 'text-[#181B18] dark:text-[#ECEEEB]',
      };
    case 'empty':
      return {
        text: 'Empty Sample',
        tone: 'text-[#525A54] dark:text-[#9CA59E]',
      };
    default:
      return {
        text: 'English / Meta',
        tone: 'text-[#525A54] dark:text-[#9CA59E]',
      };
  }
}

function isConvertibleTarget(target: HexatomPipelineField): boolean {
  return target === 'legacy_text' || target === 'clinical_notes' || target === 'dosage_marker';
}

function edgeStrokeColor(action: 'key' | 'convert' | 'preserve' | 'exclude'): string {
  switch (action) {
    case 'convert':
      return '#1B6B46';
    case 'key':
      return '#334155';
    case 'exclude':
      return '#9CA59E';
    default:
      return '#64748B';
  }
}

export const SchemaMappingVisualizer: React.FC<Props> = ({
  sourceLabel,
  tableName,
  rowCount = 0,
  columns,
  sampleRows,
  mappings,
  onChangeMappings,
  onAutoMap,
  onUploadFile,
  onLoadSampleWorkbook,
  loadingSample = false,
}) => {
  const [hoveredCol, setHoveredCol] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'both' | 'diagram' | 'table'>('both');

  const hintsByCol = useMemo(() => {
    const map = new Map<string, ReturnType<typeof inferColumnSampleClass>>();
    for (const col of columns) {
      map.set(col, inferColumnSampleClass(col, sampleRows));
    }
    return map;
  }, [columns, sampleRows]);

  const mappingByCol = useMemo(() => {
    const map = new Map<string, SchemaColumnMapping>();
    for (const m of mappings) {
      map.set(m.sourceColumn, m);
    }
    return map;
  }, [mappings]);

  const topology = useMemo(
    () => buildSchemaFlowTopology(columns, mappings),
    [columns, mappings]
  );

  const handleTargetChange = (col: string, nextTarget: HexatomPipelineField) => {
    const next = columns.map((c) => {
      const existing = mappingByCol.get(c) ?? {
        sourceColumn: c,
        targetField: 'metadata_passthrough' as HexatomPipelineField,
        fontOverride: 'auto' as LegacyFontProfileId,
      };
      if (c === col) {
        return { ...existing, targetField: nextTarget };
      }
      if (nextTarget === 'record_id' && existing.targetField === 'record_id') {
        return { ...existing, targetField: 'patient_ref' as HexatomPipelineField };
      }
      return existing;
    });
    onChangeMappings(next);
  };

  const handleFontChange = (col: string, nextFont: LegacyFontProfileId) => {
    const next = columns.map((c) => {
      const existing = mappingByCol.get(c) ?? {
        sourceColumn: c,
        targetField: 'legacy_text' as HexatomPipelineField,
        fontOverride: 'auto' as LegacyFontProfileId,
      };
      return c === col ? { ...existing, fontOverride: nextFont } : existing;
    });
    onChangeMappings(next);
  };

  const handleLockDevLysOnConvertible = () => {
    const next = columns.map((c) => {
      const existing = mappingByCol.get(c) ?? {
        sourceColumn: c,
        targetField: 'metadata_passthrough' as HexatomPipelineField,
        fontOverride: 'auto' as LegacyFontProfileId,
      };
      if (isConvertibleTarget(existing.targetField) && existing.targetField !== 'dosage_marker') {
        return { ...existing, fontOverride: 'devlys-020' as LegacyFontProfileId };
      }
      return existing;
    });
    onChangeMappings(next);
  };

  const handleExportMappingJson = () => {
    const payload = {
      schemaVersion: '1.0',
      source: sourceLabel || 'uploaded_file',
      tableOrSheet: tableName || 'default',
      generatedAtUtc: new Date().toISOString(),
      columnMappings: mappings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json; charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(tableName || 'schema').replace(/[^a-zA-Z0-9._-]/g, '_')}_hexatome_mapping.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Empty State — always visible in BatchWorkspace before an .mdb or .xlsx file is uploaded
  if (columns.length === 0) {
    return (
      <section
        aria-label="Schema Visualizer"
        data-testid="schema-visualizer-empty"
        className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Schema Visualizer
              </h2>
              <span className="text-xs text-[#525A54] dark:text-[#9CA59E]">
                · Map legacy .mdb / .xlsx columns to the standard Hexatom conversion pipeline
              </span>
            </div>
            <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-3xl">
              Upload a Microsoft Access database or Excel workbook above to inspect table schemas, visualize column-to-pipeline routing, and assign per-column legacy font overrides before running bulk recovery.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onUploadFile && (
              <button
                type="button"
                onClick={onUploadFile}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload .MDB / .XLSX
              </button>
            )}
            {onLoadSampleWorkbook && (
              <button
                type="button"
                data-testid="load-sample-schema-xlsx"
                disabled={loadingSample}
                onClick={onLoadSampleWorkbook}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                {loadingSample ? 'Loading Schema...' : 'Load Sample Clinic .XLSX'}
              </button>
            )}
          </div>
        </div>

        {/* Standard Hexatom Pipeline Target Catalog Preview */}
        <div className="border-t border-[#E0E3DC] dark:border-[#2D322E] pt-3">
          <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] mb-2">
            Standard Hexatom Pipeline Target Fields
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-xs">
            {PIPELINE_FIELD_CATALOG.filter((f) => f.id !== 'ignore').map((field) => (
              <div
                key={field.id}
                className="flex items-start justify-between gap-2 py-1.5 border-b border-[#E0E3DC]/70 dark:border-[#2D322E]/70"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                    {field.shortLabel}{' '}
                    <span className="font-mono text-[11px] font-normal text-[#525A54] dark:text-[#9CA59E]">
                      ({field.id})
                    </span>
                  </div>
                  <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    {field.description}
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono shrink-0 capitalize ${
                    field.action === 'convert'
                      ? 'text-[#1B6B46] dark:text-[#48B07E]'
                      : field.action === 'key'
                      ? 'text-[#181B18] dark:text-[#ECEEEB]'
                      : 'text-[#525A54] dark:text-[#9CA59E]'
                  }`}
                >
                  {field.action}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Geometry for SVG Node-to-Pipeline Visual Flow Diagram
  const nodeRowH = 38;
  const maxNodes = Math.max(topology.sourceColumns.length, topology.targetStages.length, 1);
  const svgHeight = Math.max(152, maxNodes * nodeRowH + 24);
  const svgWidth = 760;
  const leftBoxX = 8;
  const leftBoxW = 244;
  const rightBoxX = 508;
  const rightBoxW = 244;

  const sourceY = (idx: number) => {
    const totalH = topology.sourceColumns.length * nodeRowH;
    const startY = (svgHeight - totalH) / 2;
    return startY + idx * nodeRowH + nodeRowH / 2;
  };
  const targetY = (idx: number) => {
    const totalH = topology.targetStages.length * nodeRowH;
    const startY = (svgHeight - totalH) / 2;
    return startY + idx * nodeRowH + nodeRowH / 2;
  };

  return (
    <div
      data-testid="schema-mapping-visualizer"
      className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] space-y-4"
    >
      {/* Visual Source -> Pipeline Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <GitBranch className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <h3 className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Schema Visualizer
          </h3>
          <span className="text-[#525A54] dark:text-[#9CA59E]">·</span>
          <span className="font-mono text-[11px] text-[#181B18] dark:text-[#ECEEEB]">
            {sourceLabel} / {tableName}
          </span>
          <span className="text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            · {rowCount.toLocaleString()} rows · {columns.length} cols
          </span>
          <span className="text-[#525A54] dark:text-[#9CA59E]">·</span>
          <span className="text-[11px] font-medium text-[#1B6B46] dark:text-[#48B07E] tabular-nums">
            {topology.hasPrimaryKey ? '1' : '0'} ID / {topology.convertibleCount} Convert /{' '}
            {topology.preservedCount} Preserve / {topology.excludedCount} Excluded
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]">
            {(
              [
                { id: 'both', label: 'Flow + Mapper' },
                { id: 'diagram', label: 'Flow Only' },
                { id: 'table', label: 'Mapper Only' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`schema-view-${opt.id}`}
                onClick={() => setViewMode(opt.id)}
                className={`h-6 px-2 text-[11px] rounded-xs transition-colors whitespace-nowrap ${
                  viewMode === opt.id
                    ? 'bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] font-medium'
                    : 'text-[#525A54] dark:text-[#9CA59E]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="schema-lock-devlys-btn"
            onClick={handleLockDevLysOnConvertible}
            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F] text-[#181B18] dark:text-[#ECEEEB] whitespace-nowrap"
          >
            <Lock className="w-3 h-3" aria-hidden="true" />
            Lock DevLys 020
          </button>
          <button
            type="button"
            data-testid="schema-automap-btn"
            onClick={onAutoMap}
            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F] text-[#181B18] dark:text-[#ECEEEB] whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Auto-Map
          </button>
          <button
            type="button"
            data-testid="schema-export-json-btn"
            onClick={handleExportMappingJson}
            className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F] text-[#181B18] dark:text-[#ECEEEB] whitespace-nowrap"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            Map JSON
          </button>
        </div>
      </div>

      {/* Pipeline Coverage Validation Status */}
      {topology.validationWarnings.length > 0 ? (
        <div
          role="status"
          className="flex items-start gap-2 px-3 py-2 text-xs rounded-xs border border-[#945B00]/40 dark:border-[#E0A038]/40 bg-[#FEF8EE] dark:bg-[#241E14] text-[#945B00] dark:text-[#E0A038]"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{topology.validationWarnings.join(' ')}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525A54] dark:text-[#9CA59E]">
          <span className="inline-flex items-center gap-1.5 text-[#1B6B46] dark:text-[#48B07E] font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Schema mapping ready for bulk pipeline execution
          </span>
          <span className="tabular-nums">
            Green links route to Unicode conversion · Slate links preserve metadata verbatim
          </span>
        </div>
      )}

      {/* Interactive SVG Node-to-Pipeline Flow Diagram */}
      {(viewMode === 'both' || viewMode === 'diagram') && (
        <div
          data-testid="schema-flow-svg-container"
          className="overflow-x-auto rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] p-3"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] px-2 pb-1.5">
            <span>Source Columns ({tableName})</span>
            <span>Standard Hexatom Conversion Pipeline</span>
          </div>
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[600px] h-auto block"
            role="img"
            aria-label={`Visual schema mapping diagram from ${tableName} columns to Hexatom pipeline targets`}
          >
            {/* Curved Bezier Links */}
            {topology.edges.map((edge) => {
              const x1 = leftBoxX + leftBoxW;
              const y1 = sourceY(edge.sourceIndex);
              const x2 = rightBoxX;
              const y2 = targetY(edge.targetIndex);
              const cx1 = x1 + (x2 - x1) * 0.45;
              const cx2 = x2 - (x2 - x1) * 0.45;
              const isHighlighted = hoveredCol === null || hoveredCol === edge.sourceColumn;
              const stroke = edgeStrokeColor(edge.action);
              return (
                <path
                  key={`${edge.sourceColumn}->${edge.targetField}`}
                  d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={hoveredCol === edge.sourceColumn ? 2.5 : edge.action === 'convert' ? 2 : 1.4}
                  strokeDasharray={edge.action === 'exclude' ? '4 4' : undefined}
                  opacity={isHighlighted ? 0.9 : 0.22}
                />
              );
            })}

            {/* Left Column Nodes (Source .MDB / .XLSX Fields) */}
            {topology.sourceColumns.map((col, idx) => {
              const y = sourceY(idx);
              const edge = topology.edges[idx];
              const isConvert = edge?.action === 'convert';
              const isActive = hoveredCol === col;
              const shortCol = col.length > 22 ? `${col.slice(0, 20)}...` : col;
              const fontNote =
                isConvert && edge?.fontOverride && edge.fontOverride !== 'auto'
                  ? edge.fontOverride
                  : isConvert
                  ? 'auto'
                  : edge?.action ?? 'preserve';

              return (
                <g
                  key={col}
                  onMouseEnter={() => setHoveredCol(col)}
                  onMouseLeave={() => setHoveredCol(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={leftBoxX}
                    y={y - 14}
                    width={leftBoxW}
                    height={28}
                    rx={3}
                    className={
                      isConvert
                        ? 'fill-[#EEF5F1] dark:fill-[#16241D] stroke-[#1B5E3F] dark:stroke-[#3A9668]'
                        : 'fill-white dark:fill-[#191C1A] stroke-[#D1D6CC] dark:stroke-[#2D322E]'
                    }
                    strokeWidth={isActive ? 1.8 : 1}
                  />
                  <text
                    x={leftBoxX + 10}
                    y={y + 4}
                    fontSize={11}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    className="fill-[#181B18] dark:fill-[#ECEEEB] font-medium"
                  >
                    {shortCol}
                  </text>
                  <text
                    x={leftBoxX + leftBoxW - 10}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    className={
                      isConvert
                        ? 'fill-[#1B6B46] dark:fill-[#48B07E]'
                        : 'fill-[#525A54] dark:fill-[#9CA59E]'
                    }
                  >
                    {fontNote}
                  </text>
                  <circle
                    cx={leftBoxX + leftBoxW}
                    cy={y}
                    r={3.5}
                    fill={edgeStrokeColor(edge?.action ?? 'preserve')}
                  />
                </g>
              );
            })}

            {/* Right Target Nodes (Hexatom Pipeline Stages) */}
            {topology.targetStages.map((stage, idx) => {
              const y = targetY(idx);
              const count = stage.mappedColumns.length;
              const isHighlighted =
                hoveredCol !== null && stage.mappedColumns.includes(hoveredCol);
              const isConvert = stage.action === 'convert';

              return (
                <g key={stage.field}>
                  <circle
                    cx={rightBoxX}
                    cy={y}
                    r={3.5}
                    fill={count > 0 ? edgeStrokeColor(stage.action) : '#CBD5E1'}
                  />
                  <rect
                    x={rightBoxX}
                    y={y - 14}
                    width={rightBoxW}
                    height={28}
                    rx={3}
                    className={
                      count > 0 && isConvert
                        ? 'fill-[#EEF5F1] dark:fill-[#16241D] stroke-[#1B5E3F] dark:stroke-[#3A9668]'
                        : count > 0
                        ? 'fill-white dark:fill-[#191C1A] stroke-[#94A3B8] dark:stroke-[#475569]'
                        : 'fill-[#F8F8F6] dark:fill-[#121413] stroke-[#E0E3DC] dark:stroke-[#2D322E]'
                    }
                    strokeWidth={isHighlighted ? 2 : 1}
                    strokeDasharray={count === 0 ? '3 3' : undefined}
                  />
                  <text
                    x={rightBoxX + 10}
                    y={y + 4}
                    fontSize={11}
                    className={
                      count > 0
                        ? 'fill-[#181B18] dark:fill-[#ECEEEB] font-medium'
                        : 'fill-[#7C857E] dark:fill-[#6E7770]'
                    }
                  >
                    {stage.shortLabel}
                  </text>
                  <text
                    x={rightBoxX + rightBoxW - 10}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    className={
                      count > 0 && isConvert
                        ? 'fill-[#1B6B46] dark:fill-[#48B07E] font-medium'
                        : 'fill-[#525A54] dark:fill-[#9CA59E]'
                    }
                  >
                    {count === 0 ? 'unmapped' : `${count} col${count === 1 ? '' : 's'}`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Interactive Per-Column Mapping Controls */}
      {(viewMode === 'both' || viewMode === 'table') && (
        <div className="space-y-1.5">
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
            <div className="col-span-4">Source Column &amp; Sample Value</div>
            <div className="col-span-1 text-center">Route</div>
            <div className="col-span-4">Hexatom Pipeline Target</div>
            <div className="col-span-3">Font Profile Override</div>
          </div>

          <ul aria-label="Schema column mappings" className="divide-y divide-[#E0E3DC] dark:divide-[#2D322E] border border-[#E0E3DC] dark:border-[#2D322E] rounded-xs">
            {columns.map((col, idx) => {
              const mapping = mappingByCol.get(col) ?? {
                sourceColumn: col,
                targetField: 'metadata_passthrough' as HexatomPipelineField,
                fontOverride: 'auto' as LegacyFontProfileId,
              };
              const hint = hintsByCol.get(col);
              const clsLabel = classTextLabel(hint?.detectedClass ?? 'english-meta');
              const convertible = isConvertibleTarget(mapping.targetField);
              const isKey = mapping.targetField === 'record_id';
              const isIgnored = mapping.targetField === 'ignore';

              return (
                <li
                  key={col}
                  data-testid={`schema-map-row-${idx}`}
                  onMouseEnter={() => setHoveredCol(col)}
                  onMouseLeave={() => setHoveredCol(null)}
                  className={`grid grid-cols-1 sm:grid-cols-12 gap-2 items-center px-2.5 py-2 text-xs transition-colors ${
                    convertible
                      ? 'bg-[#F8FBF9] dark:bg-[#141D18]'
                      : isIgnored
                      ? 'bg-[#F8F8F6] dark:bg-[#121413] opacity-65'
                      : 'bg-white dark:bg-[#191C1A]'
                  }`}
                >
                  {/* Source Column Info + Real Sample Cell */}
                  <div className="sm:col-span-4 min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-semibold text-[#181B18] dark:text-[#ECEEEB] truncate">
                        {col}
                      </span>
                      <span className="text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true">·</span>
                      <span className={`text-[11px] font-medium shrink-0 ${clsLabel.tone}`}>
                        {clsLabel.text}
                      </span>
                    </div>
                    <div
                      className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] truncate"
                      title={hint?.sampleValue || '(empty)'}
                    >
                      {hint?.sampleValue ? `"${hint.sampleValue}"` : '(empty sample)'}
                    </div>
                  </div>

                  {/* Directional Connector */}
                  <div className="hidden sm:flex sm:col-span-1 justify-center">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-xs ${
                        convertible
                          ? 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                          : isKey
                          ? 'bg-[#2C342F] dark:bg-[#38403A] text-white'
                          : 'bg-[#E0E3DC] dark:bg-[#2D322E] text-[#525A54] dark:text-[#9CA59E]'
                      }`}
                      aria-hidden="true"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  {/* Standard Hexatom Pipeline Target Select */}
                  <div className="sm:col-span-4">
                    <label htmlFor={`schema-target-${idx}`} className="sr-only">
                      Pipeline target for {col}
                    </label>
                    <select
                      id={`schema-target-${idx}`}
                      data-testid={`schema-target-select-${col}`}
                      value={mapping.targetField}
                      onChange={(e) => handleTargetChange(col, e.target.value as HexatomPipelineField)}
                      className="w-full h-9 px-2 text-xs rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]"
                    >
                      {PIPELINE_FIELD_CATALOG.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Per-Column Font Profile Override */}
                  <div className="sm:col-span-3">
                    <label htmlFor={`schema-font-${idx}`} className="sr-only">
                      Font profile override for {col}
                    </label>
                    <select
                      id={`schema-font-${idx}`}
                      data-testid={`schema-font-select-${col}`}
                      disabled={!convertible}
                      value={mapping.fontOverride ?? 'auto'}
                      onChange={(e) => handleFontChange(col, e.target.value as LegacyFontProfileId)}
                      className="w-full h-9 px-1.5 text-[11px] rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] disabled:opacity-45"
                    >
                      {FONT_OVERRIDE_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
