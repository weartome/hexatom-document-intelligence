export type SourceFormat =
  | 'auto'
  | 'rtf'
  | 'txt'
  | 'csv'
  | 'tsv'
  | 'json'
  | 'jsonl'
  | 'html'
  | 'md'
  | 'docx'
  | 'xlsx'
  | 'xls'
  | 'sqlite'
  | 'zip'
  | 'doc'
  | 'pdf'
  | 'mdb'
  | 'unknown';

export type LegacyFontProfileId =
  | 'auto'
  | 'unicode-devanagari'
  | 'unicode-myanmar'
  | 'devlys-010'
  | 'devlys-020'
  | 'kruti-dev-010'
  | 'myanmar-zawgyi'
  | 'chanakya-legacy'
  | 'preeti-nepali'
  | 'english-ascii'
  | 'windows-1252'
  | 'wingdings-symbol'
  | 'preserve-raw';

export type SourceEncodingOption =
  | 'auto'
  | 'utf-8'
  | 'utf-8-bom'
  | 'utf-16le'
  | 'utf-16be'
  | 'windows-1252'
  | 'ascii';

export type ConversionMode = 'strict' | 'readability';

export type EvidenceLabel =
  | 'Verified Profile Match'
  | 'Probable Match'
  | 'Ambiguous'
  | 'Unsupported'
  | 'Requires Review'
  | 'Preserved Unchanged';

export type RunStatus =
  | 'decoded'
  | 'partially_decoded'
  | 'preserved'
  | 'ambiguous'
  | 'unsupported'
  | 'review_required'
  | 'malformed';

export type PipelineStageStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'warning'
  | 'failed'
  | 'skipped';

export interface PipelineStageResult {
  id: string;
  label: string;
  status: PipelineStageStatus;
  detail: string;
  durationMs: number;
}

export interface FontTableEntry {
  id: number;
  name: string;
  family?: string;
  charset?: number;
  codepage?: number;
  mappedProfile: LegacyFontProfileId;
  verificationStatus: 'verified-core' | 'provisional-variant' | 'symbol-preserved' | 'latin-preserved' | 'unsupported';
}

export interface UnresolvedSegment {
  char: string;
  codePoint: string;
  index: number;
  reason: string;
  sourceByteHex?: string;
}

export interface TransformationStep {
  rule: string;
  from: string;
  to: string;
  position: number;
}

export interface CandidateConversion {
  profileId: LegacyFontProfileId;
  profileName: string;
  verificationStatus: string;
  output: string;
  warningsCount: number;
}

export interface TextRun {
  index: number;
  runId?: string;
  sourceSpan: { start: number; end: number };
  sourceLocator?: string;
  logicalLine: number;
  sourceFontId?: number;
  sourceFontName: string;
  originalEncoding: string;
  rawText: string;
  extractedText: string;
  convertedText: string;
  unicodeProtected?: boolean;
  scriptClass: 'devanagari-legacy' | 'devanagari-unicode' | 'myanmar-zawgyi' | 'myanmar-unicode' | 'latin' | 'symbol' | 'mojibake' | 'mixed' | 'control' | 'unknown';
  mappingProfile: LegacyFontProfileId;
  mappingVersion: string;
  evidenceLabel: EvidenceLabel;
  status: RunStatus;
  warnings: string[];
  unresolvedSegments: UnresolvedSegment[];
  candidates?: CandidateConversion[];
  formatting?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    fontSizePt?: number;
  };
}

export interface ConversionWarning {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
  runIndex?: number;
  position?: number;
  originalFragment?: string;
}

export interface ConversionSummary {
  rtfControlsRemoved: number;
  totalRuns: number;
  legacyRunsConverted: number;
  unicodeRunsPreserved: number;
  englishRunsPreserved: number;
  symbolRunsFlagged: number;
  ambiguousRuns: number;
  unresolvedCharacters: number;
  warningsCount: number;
}

export interface ConversionOptions {
  sourceFormat?: SourceFormat;
  sourceEncoding?: SourceEncodingOption;
  legacyFont?: LegacyFontProfileId;
  mode?: ConversionMode;
  normalizeUnicode?: boolean;
  preserveLineBreaks?: boolean;
  preserveSymbolRuns?: boolean;
  includeCandidates?: boolean;
  filename?: string;
  isBrowserPaste?: boolean;
}

export interface ConversionMetadata {
  engineVersion: string;
  parserVersion: string;
  mappingVersion: string;
  processedAtUtc: string;
  durationMs: number;
  filename: string;
  detectedFormat: SourceFormat;
  byteSize: number;
  sourceSha256: string;
  outputSha256: string;
  detectedEncoding: string;
  encodingEvidence: EvidenceLabel;
  sourceOriginNote: string;
  originalFontPreviewAvailable: boolean;
  codepage?: number;
  settings: Required<Omit<ConversionOptions, 'filename' | 'isBrowserPaste'>>;
}

export interface ConversionResult {
  id: string;
  status: 'decoded' | 'partially_decoded' | 'unsupported' | 'malformed' | 'review_required';
  evidenceLabel: EvidenceLabel;
  rawInput: string;
  extractedText: string;
  convertedText: string;
  cleanHtmlPreview: string;
  fontTable: FontTableEntry[];
  runs: TextRun[];
  warnings: ConversionWarning[];
  summary: ConversionSummary;
  stages: PipelineStageResult[];
  metadata: ConversionMetadata;
}

export interface MappingProfileDefinition {
  id: LegacyFontProfileId;
  name: string;
  version: string;
  family: 'devlys' | 'krutidev' | 'myanmar' | 'unicode' | 'latin' | 'symbol' | 'indic-legacy' | 'raw';
  verificationStatus: 'verified-core' | 'provisional-variant' | 'standard' | 'symbol-preserved' | 'identification-only';
  detectionSupport?: 'metadata-and-heuristics' | 'metadata-only' | 'heuristics-only' | 'standard';
  conversionAvailability?: 'available' | 'provisional' | 'identify-only' | 'preserve-only';
  validatedCoverage?: string;
  license: string;
  provenance: string;
  notes: string;
  knownLimitations: string[];
  fontNamePatterns: string[];
  /** Multi-character and single-character glyph replacements */
  glyphMap?: Record<string, string>;
  /** Post-tokenization sequence fixups (e.g., half-letter + aa-matra) */
  postRules?: Array<[string, string]>;
}

export interface TabularPreview {
  format: 'csv' | 'tsv' | 'xlsx' | 'xls' | 'sqlite' | 'mdb' | 'json' | 'jsonl';
  sheetsOrTables: Array<{
    name: string;
    columns: string[];
    rowCount: number;
    sampleRows: Array<Record<string, unknown>>;
    richTextNote?: string;
  }>;
  warnings: string[];
}

export type HexatomPipelineField =
  | 'record_id'
  | 'patient_ref'
  | 'legacy_text'
  | 'clinical_notes'
  | 'dosage_marker'
  | 'metadata_passthrough'
  | 'ignore';

export interface SchemaColumnMapping {
  sourceColumn: string;
  targetField: HexatomPipelineField;
  fontOverride?: LegacyFontProfileId;
}

export interface BatchRecordResult {
  recordIndex: number;
  recordId: string;
  sourceColumn: string;
  targetField?: HexatomPipelineField;
  originalValue: string;
  convertedValue: string;
  detectedFont: string;
  status: ConversionResult['status'];
  warningsCount: number;
  warningCodes?: string[];
  sourceSha256: string;
  error?: string;
}

export type BatchDirectoryStructure = 'flat' | 'by_format' | 'by_status' | 'mirror_source' | 'custom';
export type BatchOutputFormat = 'csv' | 'json' | 'txt' | 'jsonl' | 'xlsx';

export interface BatchOutputConfig {
  namingPattern: string;
  directoryStructure: BatchDirectoryStructure;
  directoryPattern?: string;
  outputFormats: BatchOutputFormat[];
}

export interface BatchLogEntry {
  timestampUtc: string;
  stream: 'stdout' | 'stderr';
  level: 'info' | 'warn' | 'error';
  filename: string;
  stage: 'ingest' | 'schema' | 'chunk' | 'convert' | 'export' | 'complete';
  message: string;
  recordId?: string;
  code?: string;
}

export interface BatchFileResult {
  filename: string;
  format: SourceFormat;
  detectedEncoding?: string;
  detectedFont: string;
  convertedAtUtc?: string;
  totalRecords: number;
  processedRecords: number;
  convertedRecords: number;
  warningRecords: number;
  failedRecords: number;
  reviewRequiredRecords: number;
  durationMs: number;
  status: 'pending' | 'processing' | 'completed' | 'completed_with_warnings' | 'failed' | 'unsupported';
  error?: string;
  plannedOutputs?: string[];
  logs: BatchLogEntry[];
  records: BatchRecordResult[];
}

export interface BatchJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  createdAtUtc: string;
  updatedAtUtc: string;
  completedAtUtc?: string;
  totalFiles: number;
  processedFiles: number;
  totalRecords: number;
  processedRecords: number;
  convertedRecords: number;
  warningRecords: number;
  failedRecords: number;
  progressPercent: number;
  rowsPerSecond?: number;
  etaSeconds?: number;
  currentFilename?: string;
  outputConfig: BatchOutputConfig;
  options: ConversionOptions & {
    sheetOrTable?: string;
    columns?: string[];
    idColumn?: string;
    columnMappings?: SchemaColumnMapping[];
    outputConfig?: Partial<BatchOutputConfig>;
  };
  files: BatchFileResult[];
  error?: string;
}

export interface ReviewItem {
  id: string;
  jobOrConversionId: string;
  filename: string;
  runIndex: number;
  sourceFontName: string;
  originalText: string;
  extractedText: string;
  currentConverted: string;
  reason: string;
  candidates: CandidateConversion[];
  decision: 'pending' | 'approved' | 'unresolved';
  approvedUnicode?: string;
  reviewerNote?: string;
  updatedAtUtc: string;
}
