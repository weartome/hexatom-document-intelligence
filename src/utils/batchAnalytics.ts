import type {
  BatchJob,
  HexatomPipelineField,
  LegacyFontProfileId,
  SchemaColumnMapping,
} from '../../converter/types';

export interface PipelineFieldDescriptor {
  id: HexatomPipelineField;
  label: string;
  shortLabel: string;
  action: 'key' | 'convert' | 'preserve' | 'exclude';
  description: string;
}

export const PIPELINE_FIELD_CATALOG: PipelineFieldDescriptor[] = [
  {
    id: 'record_id',
    label: 'Record ID (Primary Key)',
    shortLabel: 'Record ID',
    action: 'key',
    description: 'Preserved verbatim as the row identifier across exports and audit reports.',
  },
  {
    id: 'clinical_notes',
    label: 'Clinical Notes / Rx Instructions (Convert)',
    shortLabel: 'Clinical Notes',
    action: 'convert',
    description: 'Runs through Hexatom legacy font & Unicode recovery pipeline.',
  },
  {
    id: 'legacy_text',
    label: 'Legacy Text Field (Convert)',
    shortLabel: 'Legacy Text',
    action: 'convert',
    description: 'General legacy-encoded text (DevLys, Kruti Dev, Zawgyi, RTF) to Unicode.',
  },
  {
    id: 'dosage_marker',
    label: 'Dosage / Symbol Marker (Convert + Symbols)',
    shortLabel: 'Dosage Marker',
    action: 'convert',
    description: 'Converts text while strictly protecting Wingdings symbols and 0--0--0 dosing.',
  },
  {
    id: 'patient_ref',
    label: 'Patient / Entity Ref (Preserve)',
    shortLabel: 'Patient Ref',
    action: 'preserve',
    description: 'Retained untouched as reference metadata (excluded from legacy glyph mapping).',
  },
  {
    id: 'metadata_passthrough',
    label: 'Metadata Passthrough (Preserve)',
    shortLabel: 'Metadata',
    action: 'preserve',
    description: 'English labels, drug codes, dates, or numeric values kept verbatim.',
  },
  {
    id: 'ignore',
    label: 'Exclude from Pipeline',
    shortLabel: 'Exclude',
    action: 'exclude',
    description: 'Column is ignored during bulk conversion.',
  },
];

export type DetectedColumnClass =
  | 'id-key'
  | 'legacy-text'
  | 'unicode-text'
  | 'dosage-symbol'
  | 'english-meta'
  | 'empty';

export interface ColumnProfileHint {
  column: string;
  detectedClass: DetectedColumnClass;
  sampleValue: string;
  recommendedTarget: HexatomPipelineField;
}

const LEGACY_DEVLYS_SAMPLE_RE =
  /(?:lqcg|esa|\[kkyh|isV|fnu|rhu|ckj|jkr|\[kkus|ds|ckn|xksyh|vkSj|t;iqj|jktLFkku|dk|dh|gS|ikuh)/i;
const UNICODE_INDIC_OR_MYANMAR_RE = /[\u0900-\u097F\u1000-\u109F]/;
const DOSAGE_VALUE_RE = /^[0O123\s\-./+]+$/;

export function inferColumnSampleClass(
  colName: string,
  sampleRows: Array<Record<string, unknown>>
): ColumnProfileHint {
  const lower = colName.toLowerCase().trim();
  const nonEmptySamples = sampleRows
    .map((r) => String(r[colName] ?? '').trim())
    .filter((v) => v.length > 0);
  const sampleValue = nonEmptySamples[0] ?? '';

  if (
    /^(id|visit_id|record_id|rec_id|sr_no|serial|pk|uid|row_id|opd_no|bill_no)$/.test(lower) ||
    /(^|_)(id|pk|key)$/.test(lower)
  ) {
    return {
      column: colName,
      detectedClass: 'id-key',
      sampleValue,
      recommendedTarget: 'record_id',
    };
  }

  if (/(patient|uhid|mrn|reg_no|code|ref)/.test(lower)) {
    return {
      column: colName,
      detectedClass: 'english-meta',
      sampleValue,
      recommendedTarget: 'patient_ref',
    };
  }

  if (
    /(dose|dosage|freq|timing|marker|schedule)/.test(lower) ||
    (nonEmptySamples.length > 0 && nonEmptySamples.every((v) => v.length <= 14 && DOSAGE_VALUE_RE.test(v)))
  ) {
    return {
      column: colName,
      detectedClass: 'dosage-symbol',
      sampleValue,
      recommendedTarget: 'dosage_marker',
    };
  }

  if (nonEmptySamples.some((v) => LEGACY_DEVLYS_SAMPLE_RE.test(v))) {
    return {
      column: colName,
      detectedClass: 'legacy-text',
      sampleValue,
      recommendedTarget: /(note|rx|inst|advice|diag|clinic|hindi|remark)/.test(lower)
        ? 'clinical_notes'
        : 'legacy_text',
    };
  }

  if (nonEmptySamples.some((v) => UNICODE_INDIC_OR_MYANMAR_RE.test(v))) {
    return {
      column: colName,
      detectedClass: 'unicode-text',
      sampleValue,
      recommendedTarget: 'clinical_notes',
    };
  }

  if (/(note|rx|instruction|hindi|remark|diag|address|advice|comment|text|desc|history|complaint|legacy)/.test(lower)) {
    return {
      column: colName,
      detectedClass: 'legacy-text',
      sampleValue,
      recommendedTarget: /(note|rx|instruction|advice|diag|complaint)/.test(lower)
        ? 'clinical_notes'
        : 'legacy_text',
    };
  }

  if (nonEmptySamples.length === 0) {
    return {
      column: colName,
      detectedClass: 'empty',
      sampleValue: '',
      recommendedTarget: 'metadata_passthrough',
    };
  }

  return {
    column: colName,
    detectedClass: 'english-meta',
    sampleValue,
    recommendedTarget: 'metadata_passthrough',
  };
}

/**
 * Generates deterministic default schema column mappings for a table/sheet.
 * Guarantees at least one convertible column when columns exist.
 */
export function inferDefaultSchemaMappings(
  columns: string[],
  sampleRows: Array<Record<string, unknown>> = []
): SchemaColumnMapping[] {
  let assignedId = false;
  const mappings: SchemaColumnMapping[] = columns.map((col, idx) => {
    const hint = inferColumnSampleClass(col, sampleRows);
    let target = hint.recommendedTarget;

    if (target === 'record_id') {
      if (assignedId) {
        target = 'patient_ref';
      } else {
        assignedId = true;
      }
    } else if (!assignedId && idx === 0 && columns.length > 1) {
      target = 'record_id';
      assignedId = true;
    }

    return {
      sourceColumn: col,
      targetField: target,
      fontOverride: 'auto' as LegacyFontProfileId,
    };
  });

  // Ensure at least one column is mapped for conversion if none matched heuristics
  const hasConvertible = mappings.some(
    (m) =>
      m.targetField === 'legacy_text' ||
      m.targetField === 'clinical_notes' ||
      m.targetField === 'dosage_marker'
  );
  if (!hasConvertible && mappings.length > 0) {
    const candidate = mappings.find((m) => m.targetField !== 'record_id') ?? mappings[0];
    candidate.targetField = 'legacy_text';
  }

  return mappings;
}

export type ErrorCategoryId =
  | 'missing_font_mapping'
  | 'encoding_corruption'
  | 'unsupported_format'
  | 'ambiguous_profile'
  | 'extraction_error';

export interface IntegritySlice {
  key: 'clean_success' | 'warnings_review' | 'failed';
  name: string;
  count: number;
  percent: number;
  color: string;
}

export interface ErrorCategoryMetric {
  id: ErrorCategoryId;
  label: string;
  shortLabel: string;
  count: number;
  percentOfIssues: number;
  severity: 'error' | 'warning';
  affectedFiles: string[];
  remediation: string;
}

export interface BatchIntegrityMetrics {
  integrityScorePercent: number;
  totalUnits: number;
  cleanSuccessCount: number;
  reviewWarningCount: number;
  failedCount: number;
  outcomeDistribution: IntegritySlice[];
  errorBreakdown: ErrorCategoryMetric[];
  totalIssues: number;
  dominantIssue: ErrorCategoryMetric | null;
}

export interface SchemaFlowEdge {
  sourceColumn: string;
  sourceIndex: number;
  targetField: HexatomPipelineField;
  targetIndex: number;
  action: PipelineFieldDescriptor['action'];
  fontOverride: LegacyFontProfileId;
}

export interface SchemaFlowStageNode {
  field: HexatomPipelineField;
  label: string;
  shortLabel: string;
  action: PipelineFieldDescriptor['action'];
  mappedColumns: string[];
}

export interface SchemaFlowTopology {
  sourceColumns: string[];
  targetStages: SchemaFlowStageNode[];
  edges: SchemaFlowEdge[];
  hasPrimaryKey: boolean;
  hasConvertibleField: boolean;
  convertibleCount: number;
  preservedCount: number;
  excludedCount: number;
  validationWarnings: string[];
}

/**
 * Pure layout & validation model for the Schema Visualizer node-edge flow diagram.
 * Maps source .mdb/.xlsx columns to standard Hexatom conversion pipeline stages.
 */
export function buildSchemaFlowTopology(
  columns: string[],
  mappings: SchemaColumnMapping[]
): SchemaFlowTopology {
  const byCol = new Map<string, SchemaColumnMapping>();
  for (const m of mappings) {
    byCol.set(m.sourceColumn, m);
  }

  const stageMap = new Map<HexatomPipelineField, SchemaFlowStageNode>();
  for (const desc of PIPELINE_FIELD_CATALOG) {
    stageMap.set(desc.id, {
      field: desc.id,
      label: desc.label,
      shortLabel: desc.shortLabel,
      action: desc.action,
      mappedColumns: [],
    });
  }

  let hasPrimaryKey = false;
  let convertibleCount = 0;
  let preservedCount = 0;
  let excludedCount = 0;

  const resolvedPairs = columns.map((col, idx) => {
    const entry = byCol.get(col) ?? {
      sourceColumn: col,
      targetField: 'metadata_passthrough' as HexatomPipelineField,
      fontOverride: 'auto' as LegacyFontProfileId,
    };
    const stage = stageMap.get(entry.targetField) ?? stageMap.get('metadata_passthrough')!;
    stage.mappedColumns.push(col);

    if (entry.targetField === 'record_id') hasPrimaryKey = true;
    else if (stage.action === 'convert') convertibleCount++;
    else if (stage.action === 'exclude') excludedCount++;
    else preservedCount++;

    return {
      sourceColumn: col,
      sourceIndex: idx,
      targetField: stage.field,
      action: stage.action,
      fontOverride: entry.fontOverride ?? 'auto',
    };
  });

  // Always show the core conversion pipeline stages plus any active stages
  const coreVisibleFields = new Set<HexatomPipelineField>([
    'record_id',
    'clinical_notes',
    'legacy_text',
    'dosage_marker',
    'metadata_passthrough',
  ]);
  const targetStages = PIPELINE_FIELD_CATALOG.map((d) => stageMap.get(d.id)!).filter(
    (st) => st.mappedColumns.length > 0 || coreVisibleFields.has(st.field)
  );

  const stageIndexByField = new Map<HexatomPipelineField, number>();
  targetStages.forEach((st, i) => stageIndexByField.set(st.field, i));

  const edges: SchemaFlowEdge[] = resolvedPairs.map((pair) => ({
    sourceColumn: pair.sourceColumn,
    sourceIndex: pair.sourceIndex,
    targetField: pair.targetField,
    targetIndex: stageIndexByField.get(pair.targetField) ?? 0,
    action: pair.action,
    fontOverride: pair.fontOverride,
  }));

  const validationWarnings: string[] = [];
  if (columns.length > 0 && !hasPrimaryKey) {
    validationWarnings.push('No Record ID column mapped; row numbers will be used as fallback identifiers.');
  }
  if (columns.length > 0 && convertibleCount === 0) {
    validationWarnings.push('No column is mapped to a conversion stage (Clinical Notes, Legacy Text, or Dosage Marker).');
  }

  return {
    sourceColumns: columns,
    targetStages,
    edges,
    hasPrimaryKey,
    hasConvertibleField: convertibleCount > 0,
    convertibleCount,
    preservedCount,
    excludedCount,
    validationWarnings,
  };
}

/**
 * Classifies a single batch record's diagnostic error/warning categories deterministically.
 * Shared by BatchIntegrityMetrics aggregation and interactive record cross-filtering.
 */
export function classifyRecordErrorCategories(rec: {
  status: string;
  originalValue: string;
  warningCodes?: string[];
  error?: string;
}): ErrorCategoryId[] {
  const categories: ErrorCategoryId[] = [];
  const codes = rec.warningCodes ?? [];

  if (codes.length > 0) {
    for (const code of codes) {
      const upper = code.toUpperCase();
      if (
        upper.includes('UNSUPPORTED_LEGACY_FONT') ||
        upper.includes('UNRESOLVED_GLYPH') ||
        upper.includes('MISSING_FONT') ||
        upper.includes('UNMAPPED')
      ) {
        categories.push('missing_font_mapping');
      } else if (
        upper.includes('MOJIBAKE') ||
        upper.includes('MALFORMED') ||
        upper.includes('CORRUPT') ||
        upper.includes('ENCODING')
      ) {
        categories.push('encoding_corruption');
      } else if (upper.includes('AMBIGUOUS_PROFILE')) {
        categories.push('ambiguous_profile');
      } else if (upper.includes('REVIEW_REQUIRED')) {
        if (/à¤|à¥|Ã|â€/.test(rec.originalValue)) {
          categories.push('encoding_corruption');
        } else {
          categories.push('missing_font_mapping');
        }
      } else if (upper.includes('ERROR')) {
        categories.push('extraction_error');
      }
    }
  } else if (rec.error) {
    categories.push('extraction_error');
  } else if (rec.status === 'review_required' || rec.status === 'partially_decoded') {
    if (/à¤|à¥|Ã|â€/.test(rec.originalValue)) {
      categories.push('encoding_corruption');
    } else {
      categories.push('ambiguous_profile');
    }
  } else if (rec.status === 'malformed') {
    categories.push('encoding_corruption');
  } else if (rec.status === 'unsupported') {
    categories.push('unsupported_format');
  }

  return categories;
}

/**
 * Pure analytics aggregation for Recharts Batch Integrity visualizations.
 * Aggregates clean successes, review/warning items, hard failures, and common error categories
 * across records and file-level failures in large batch jobs.
 */
export function computeBatchIntegrityMetrics(job: BatchJob): BatchIntegrityMetrics {
  const counts: Record<ErrorCategoryId, number> = {
    missing_font_mapping: 0,
    encoding_corruption: 0,
    unsupported_format: 0,
    ambiguous_profile: 0,
    extraction_error: 0,
  };
  const filesByCategory: Record<ErrorCategoryId, Set<string>> = {
    missing_font_mapping: new Set(),
    encoding_corruption: new Set(),
    unsupported_format: new Set(),
    ambiguous_profile: new Set(),
    extraction_error: new Set(),
  };

  let cleanSuccessCount = 0;
  let reviewWarningCount = 0;
  let failedCount = 0;

  for (const file of job.files) {
    if (file.status === 'unsupported') {
      const errLower = (file.error || '').toLowerCase();
      const weight = Math.max(1, file.failedRecords);
      failedCount += weight;
      if (errLower.includes('corrupt') || errLower.includes('invalid') || errLower.includes('header')) {
        counts.encoding_corruption += weight;
        filesByCategory.encoding_corruption.add(file.filename);
      } else {
        counts.unsupported_format += weight;
        filesByCategory.unsupported_format.add(file.filename);
      }
      continue;
    }

    if (file.status === 'failed') {
      const errLower = (file.error || '').toLowerCase();
      const weight = Math.max(1, file.failedRecords);
      failedCount += weight;
      if (errLower.includes('corrupt') || errLower.includes('malformed') || errLower.includes('utf')) {
        counts.encoding_corruption += weight;
        filesByCategory.encoding_corruption.add(file.filename);
      } else if (errLower.includes('font') || errLower.includes('mapping')) {
        counts.missing_font_mapping += weight;
        filesByCategory.missing_font_mapping.add(file.filename);
      } else {
        counts.extraction_error += weight;
        filesByCategory.extraction_error.add(file.filename);
      }
      continue;
    }

    // Aggregate per-record outcomes when records are retained in memory
    if (file.records.length > 0) {
      for (const rec of file.records) {
        if (rec.status === 'malformed' || rec.status === 'unsupported' || rec.error) {
          failedCount++;
        } else if (
          rec.status === 'review_required' ||
          rec.status === 'partially_decoded' ||
          rec.warningsCount > 0
        ) {
          reviewWarningCount++;
        } else {
          cleanSuccessCount++;
        }

        const categories = classifyRecordErrorCategories(rec);
        for (const cat of categories) {
          counts[cat]++;
          filesByCategory[cat].add(file.filename);
        }
      }

      // Account for remaining records beyond the 25k in-memory preview cap on lakh-scale jobs
      const unretained = Math.max(0, file.processedRecords - file.records.length);
      if (unretained > 0) {
        const extraWarnings = Math.max(
          0,
          file.warningRecords - file.records.filter((r) => r.warningsCount > 0).length
        );
        const extraFailed = Math.max(
          0,
          file.failedRecords -
            file.records.filter((r) => r.status === 'malformed' || Boolean(r.error)).length
        );
        const extraClean = Math.max(0, unretained - extraWarnings - extraFailed);
        cleanSuccessCount += extraClean;
        reviewWarningCount += extraWarnings;
        failedCount += extraFailed;
      }
    } else {
      // Fallback to file-level totals (e.g. while running or empty file)
      const clean = Math.max(0, file.convertedRecords - file.warningRecords);
      cleanSuccessCount += clean;
      reviewWarningCount += file.warningRecords;
      failedCount += file.failedRecords;
    }
  }

  const totalUnits = cleanSuccessCount + reviewWarningCount + failedCount;
  const pct = (n: number) => (totalUnits > 0 ? Number(((n / totalUnits) * 100).toFixed(1)) : 0);

  // Integrity score: clean conversions count 1.0, review-flagged conversions count 0.65, hard failures 0
  const integrityScorePercent =
    totalUnits > 0
      ? Number((((cleanSuccessCount + reviewWarningCount * 0.65) / totalUnits) * 100).toFixed(1))
      : 100;

  const outcomeDistribution: IntegritySlice[] = [
    {
      key: 'clean_success',
      name: 'Clean Success',
      count: cleanSuccessCount,
      percent: pct(cleanSuccessCount),
      color: '#1B6B46',
    },
    {
      key: 'warnings_review',
      name: 'Review / Warnings',
      count: reviewWarningCount,
      percent: pct(reviewWarningCount),
      color: '#B4690E',
    },
    {
      key: 'failed',
      name: 'Failed / Unsupported',
      count: failedCount,
      percent: pct(failedCount),
      color: '#B42318',
    },
  ];

  const totalIssueRaw =
    counts.missing_font_mapping +
    counts.encoding_corruption +
    counts.ambiguous_profile +
    counts.unsupported_format +
    counts.extraction_error;
  const issuePct = (n: number) =>
    totalIssueRaw > 0 ? Number(((n / totalIssueRaw) * 100).toFixed(1)) : 0;

  const errorBreakdown: ErrorCategoryMetric[] = [
    {
      id: 'missing_font_mapping',
      label: 'Missing Font Mapping / Unresolved Glyph',
      shortLabel: 'Missing Font Map',
      count: counts.missing_font_mapping,
      percentOfIssues: issuePct(counts.missing_font_mapping),
      severity: 'error',
      affectedFiles: Array.from(filesByCategory.missing_font_mapping),
      remediation:
        'Assign a verified font profile per column in the Schema Visualizer or review unresolved glyphs.',
    },
    {
      id: 'encoding_corruption',
      label: 'Mojibake / Encoding Corruption',
      shortLabel: 'Corruption / Mojibake',
      count: counts.encoding_corruption,
      percentOfIssues: issuePct(counts.encoding_corruption),
      severity: 'error',
      affectedFiles: Array.from(filesByCategory.encoding_corruption),
      remediation:
        'Original bytes were preserved untouched; verify source encoding (Windows-1252 vs UTF-8) before export.',
    },
    {
      id: 'ambiguous_profile',
      label: 'Ambiguous Legacy Font Profile',
      shortLabel: 'Ambiguous Profile',
      count: counts.ambiguous_profile,
      percentOfIssues: issuePct(counts.ambiguous_profile),
      severity: 'warning',
      affectedFiles: Array.from(filesByCategory.ambiguous_profile),
      remediation:
        'Plain text lacked font metadata; lock DevLys 020 or Kruti Dev 010 per column to resolve ambiguity.',
    },
    {
      id: 'unsupported_format',
      label: 'Unsupported Binary / Container Format',
      shortLabel: 'Unsupported Format',
      count: counts.unsupported_format,
      percentOfIssues: issuePct(counts.unsupported_format),
      severity: 'error',
      affectedFiles: Array.from(filesByCategory.unsupported_format),
      remediation:
        'Convert legacy .doc or scanned .pdf externally before re-running deterministic recovery.',
    },
    {
      id: 'extraction_error',
      label: 'Schema / Table Extraction Failure',
      shortLabel: 'Extraction Error',
      count: counts.extraction_error,
      percentOfIssues: issuePct(counts.extraction_error),
      severity: 'error',
      affectedFiles: Array.from(filesByCategory.extraction_error),
      remediation:
        'Check database password, table name, or malformed row structure in the source archive.',
    },
  ];
  errorBreakdown.sort((a, b) => b.count - a.count);

  const totalIssues = totalIssueRaw;
  const dominantIssue = errorBreakdown.find((item) => item.count > 0) ?? null;

  return {
    integrityScorePercent,
    totalUnits,
    cleanSuccessCount,
    reviewWarningCount,
    failedCount,
    outcomeDistribution,
    errorBreakdown,
    totalIssues,
    dominantIssue,
  };
}

export interface ThroughputDocumentPoint {
  name: string;
  fullFilename: string;
  processedRecords: number;
  durationMs: number;
  throughputRecPerSec: number;
  successRatePercent: number;
  clean: number;
  warnings: number;
  failed: number;
}

export interface BatchThroughputMetrics {
  overallSuccessRatePercent: number;
  averageThroughputRecPerSec: number;
  peakThroughputRecPerSec: number;
  totalDurationMs: number;
  activeErrorClusterCount: number;
  perDocumentSeries: ThroughputDocumentPoint[];
}

/**
 * Computes real per-document conversion throughput (records/sec), success rates (%),
 * and active error cluster counts for the Recharts Batch Integrity & Throughput dashboard.
 */
export function computeBatchThroughputMetrics(
  job: BatchJob,
  integrity?: BatchIntegrityMetrics
): BatchThroughputMetrics {
  const resolvedIntegrity = integrity ?? computeBatchIntegrityMetrics(job);
  const perDocumentSeries: ThroughputDocumentPoint[] = job.files.slice(0, 14).map((f) => {
    const clean = Math.max(0, f.convertedRecords - f.warningRecords);
    const warnings = f.warningRecords;
    const failed =
      f.status === 'unsupported' || f.status === 'failed'
        ? Math.max(1, f.failedRecords)
        : f.failedRecords;
    const denom = clean + warnings + failed;
    const successRatePercent =
      denom > 0 ? Number((((clean + warnings) / denom) * 100).toFixed(1)) : 0;

    // Guard sub-millisecond durations with a 1 ms floor to keep throughput realistic and deterministic
    const effectiveSec = Math.max(f.durationMs, 1) / 1000;
    const throughputRecPerSec =
      f.processedRecords > 0 ? Math.round(f.processedRecords / effectiveSec) : 0;

    const shortName = f.filename.length > 20 ? `${f.filename.slice(0, 17)}...` : f.filename;
    return {
      name: shortName,
      fullFilename: f.filename,
      processedRecords: f.processedRecords,
      durationMs: Number(f.durationMs.toFixed(2)),
      throughputRecPerSec,
      successRatePercent,
      clean,
      warnings,
      failed,
    };
  });

  const totalDurationMs = Number(
    job.files.reduce((sum, f) => sum + Math.max(0, f.durationMs), 0).toFixed(2)
  );
  const computedAvgThroughput =
    job.processedRecords > 0
      ? Math.round(job.processedRecords / Math.max(totalDurationMs / 1000, 0.005))
      : 0;
  const averageThroughputRecPerSec =
    job.rowsPerSecond && job.rowsPerSecond > 0
      ? Math.round(job.rowsPerSecond)
      : computedAvgThroughput;

  const peakThroughputRecPerSec = perDocumentSeries.reduce(
    (max, item) => Math.max(max, item.throughputRecPerSec),
    averageThroughputRecPerSec
  );

  const overallSuccessRatePercent =
    resolvedIntegrity.totalUnits > 0
      ? Number(
          (
            ((resolvedIntegrity.cleanSuccessCount + resolvedIntegrity.reviewWarningCount) /
              resolvedIntegrity.totalUnits) *
            100
          ).toFixed(1)
        )
      : 100;

  const activeErrorClusterCount = resolvedIntegrity.errorBreakdown.filter(
    (e) => e.count > 0
  ).length;

  return {
    overallSuccessRatePercent,
    averageThroughputRecPerSec,
    peakThroughputRecPerSec,
    totalDurationMs,
    activeErrorClusterCount,
    perDocumentSeries,
  };
}

