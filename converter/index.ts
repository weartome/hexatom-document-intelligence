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
