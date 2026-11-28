export * from './types';
export {
  ENGINE_VERSION,
  PARSER_VERSION,
  MAPPING_BUNDLE_VERSION,
  MAPPING_PROFILES,
  getProfile,
  listProfiles,
  matchFontNameToProfile,
} from './mappings/profiles';
export {
  convertLegacyRun,
  reorderShortIMatra,
  reorderReph,
  containsDevanagariUnicode,
} from './transforms/legacy-devanagari';
export {
  classifyMyanmarText,
  convertZawgyiRun,
  containsMyanmarScript,
} from './transforms/myanmar-zawgyi';
export { parseRtf, looksLikeRtf, decodeAnsiByte } from './parsers/rtf-parser';
export {
  decodeBufferWithDetection,
  detectFileFormat,
  classifyPlainTextSegment,
  isDosageSymbolMarker,
  looksLikeUtf8Mojibake,
} from './detection/detector';
export {
  extractDocumentFromBuffer,
  parseDelimitedText,
  inspectSqliteBuffer,
  readSqliteTableRows,
  inspectMdbBuffer,
  readMdbTableChunk,
  extractSafeZipEntries,
} from './parsers/format-adapters';
export { cleanupConvertedText, buildSafeHtmlPreview, escapeHtml } from './normalization/cleanup';
export { convertText, convertBuffer, detectTextMetadata } from './pipeline';
export {
  exportConversionResult,
  exportConversionResultAsync,
  generateDocxBuffer,
  exportBatchJob,
  exportBatchPackageZip,
  type ExportFormat,
} from './exports/exporters';
export {
  LocalBatchManager,
  batchManager,
  normalizeOutputConfig,
  resolveBatchOutputPath,
} from './batch/batch-runner';
export {
  sanitizeAiText,
  DEFAULT_AI_SANITIZE_OPTIONS,
  SAMPLE_WATERMARKED_AI_TEXT,
  type AiSanitizeOptions,
  type AiSanitizeResult,
  type DetectedArtifact,
  type HiddenHtmlTrap,
  type WatermarkCategory,
  type XRaySegment,
} from './tools/ai-text-sanitizer';
export {
  extractPdfToMarkdown,
  compileStudioDocumentToHtml,
  compileLatexToHtml,
  sanitizeDocumentHtml,
  generatePdfBuffer,
  generateMergedBatchPdfBuffer,
  type MergedBatchDocumentItem,
  type MergedBatchPdfInput,
  type PdfToMarkdownResult,
  type StudioDocumentInput,
  type StudioPaperSize,
  type StudioPdfTheme,
  type StudioPdfWatermarkConfig,
  type StudioPipelineMeta,
  type StudioPreviewResult,
  type StudioRenderMode,
  type StudioWatermarkColor,
  type StudioWatermarkPlacement,
} from './tools/document-studio';
export {
  scrubLegacyDocument,
  DEFAULT_LEGACY_SCRUB_OPTIONS,
  type LegacyScrubFinding,
  type LegacyScrubOptions,
  type LegacyScrubResult,
} from './tools/legacy-scrubber';
export {
  computeSideBySideDiff,
  type DiffToken,
  type SideBySideDiffResult,
  type SideBySideDiffRow,
  type SideBySideDiffStats,
} from './tools/text-diff';
export {
  autoDetectDocumentEncoding,
  type AutoDetectCandidate,
  type AutoDetectionReport,
  type AutoDetectOptions,
  type DetectionSignal,
} from './detection/encoding-autodetect';
export {
  extractTextFromImageBuffer,
  validateOcrImageBuffer,
  terminateOcrWorkers,
  MAX_OCR_IMAGE_BYTES,
  type ImageValidationResult,
  type OcrExtractionResult,
  type OcrLanguageOption,
  type OcrLineItem,
} from './tools/image-ocr';
export {
  buildBatchSummaryReportData,
  generateBatchSummaryPdfBuffer,
  type BatchAnomalyItem,
  type BatchSummaryPdfOptions,
  type BatchSummaryPdfResult,
  type BatchSummaryReportData,
  type DetectedEncodingStat,
} from './tools/batch-summary-pdf';
export {
  detectLanguageAndEncodingHeuristics,
  type HeuristicPatternMatch,
  type LanguageDetectionReport,
  type LanguageHeuristicAlternative,
} from './detection/language-heuristics';
export {
  LEGACY_REPLACEMENT_PRESETS,
  buildSearchRegex,
  findMatchesInText,
  replaceSingleMatch,
  replaceAllMatches,
  scanLegacyPresetHits,
  type FindReplaceOptions,
  type FindMatchItem,
  type FindMatchesResult,
  type ReplaceResult,
  type LegacyReplacementPreset,
} from './tools/find-replace';
export {
  inspectRawBytesForDebugger,
  decodeBytesWithCodec,
  decodeSingleWin1252Byte,
  encodeTextToDebugBytes,
  buildCorruptedSampleBytes,
  type DebugCodec,
  type ByteAnomalyKind,
  type DebugByteCell,
  type DebugHexRow,
  type DebugByteAnomalyEntry,
  type EncodingDebugReport,
} from './tools/encoding-debugger';
export {
  buildBatchMetadataCsv,
  buildBatchPreprocessPreview,
  type BatchMetadataCsvExport,
  type BatchMetadataCsvRow,
  type BatchPreprocessPreviewOptions,
  type BatchPreprocessPreviewResult,
  type BatchPreviewLine,
} from './tools/batch-metadata-preview';



