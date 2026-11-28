import { autoDetectDocumentEncoding } from '../../converter/detection/encoding-autodetect';
import { looksLikeRtf, parseRtf } from '../../converter/parsers/rtf-parser';
import type {
  ConversionMode,
  ConversionResult,
  FontTableEntry,
  LegacyFontProfileId,
  SourceEncodingOption,
  UnresolvedSegment,
} from '../../converter/types';

export type InspectorSection = 'all' | 'raw' | 'runs' | 'stages' | 'warnings';

export interface DataInspectorSettingsSnapshot {
  sourceEncoding: SourceEncodingOption;
  legacyFont: LegacyFontProfileId;
  mode: ConversionMode;
  normalizeUnicode: boolean;
  preserveLineBreaks: boolean;
  preserveSymbolRuns: boolean;
}

export interface RtfSnapshotStats {
  rawChars: number;
  rawLines: number;
  rawUtf8Bytes: number;
  convertedChars: number;
  convertedLines: number;
  hasRtfHeader: boolean;
  hasEmbeddedRtf: boolean;
  rtfControlWordCount: number;
  braceDelta: number;
  devanagariCharCount: number;
}

export interface DataInspectorPayload {
  inspectorMeta: {
    temporaryDiagnostic: true;
    generatedAtUtc: string;
    filename: string;
    hasConversionResult: boolean;
    sourceState: 'post-conversion' | 'pre-conversion-live-preview';
  };
  rawInput: {
    charLength: number;
    utf8ByteLength: number;
    lineCount: number;
    hasRtfSignature: boolean;
    hasEmbeddedRtf: boolean;
    rtfControlWordCount: number;
    unbalancedBraceDelta: number;
    truncated: boolean;
    text: string;
  };
  workbenchSettings: DataInspectorSettingsSnapshot;
  intermediateState: {
    detectedFormat: string;
    detectedEncoding: string;
    autoDetection: {
      recommendedProfile: string;
      evidenceLabel: string;
      ambiguous: boolean;
      summary: string;
      signals: string[];
    };
    fontTable: FontTableEntry[];
    extractedText: string;
    pipelineStages: Array<{
      id: string;
      label: string;
      status: string;
      detail: string;
      durationMs: number;
    }>;
    intermediateRuns: Array<{
      index: number;
      runId: string;
      sourceLocator: string;
      sourceFontId?: number;
      sourceFontName: string;
      mappingProfile: string;
      scriptClass: string;
      status: string;
      evidenceLabel: string;
      rawText: string;
      extractedText: string;
      convertedText: string;
      warnings: string[];
      unresolvedSegments: UnresolvedSegment[];
    }>;
    warnings: Array<{
      code: string;
      severity: string;
      message: string;
      position?: number;
      originalFragment?: string;
    }>;
    summary: ConversionResult['summary'] | null;
    metadata: {
      engineVersion: string;
      parserVersion: string;
      mappingVersion: string;
      sourceSha256: string;
      outputSha256: string;
      codepage?: number;
      durationMs: number;
    } | null;
  };
}

/**
 * Counts unescaped RTF `{` minus `}` brace balance.
 * Zero means balanced; positive means unclosed opening braces; negative means stray closing braces.
 */
export function computeRtfBraceDelta(input: string): number {
  let delta = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\' && i + 1 < input.length) {
      i++; // Skip escaped char (\{, \}, \\)
      continue;
    }
    if (ch === '{') delta++;
    else if (ch === '}') delta--;
  }
  return delta;
}

export function countRtfControlWords(input: string): number {
  const matches = input.match(/\\[a-zA-Z]+-?\d*/g);
  return matches ? matches.length : 0;
}

export function buildRtfSnapshotStats(rawInput: string, convertedText: string): RtfSnapshotStats {
  const rawUtf8Bytes = new TextEncoder().encode(rawInput).length;
  const rawLines = rawInput.length === 0 ? 0 : rawInput.split(/\r?\n/).length;
  const convertedLines = convertedText.length === 0 ? 0 : convertedText.split(/\r?\n/).length;
  const devanagariMatches = convertedText.match(/[\u0900-\u097F]/g);

  return {
    rawChars: rawInput.length,
    rawLines,
    rawUtf8Bytes,
    convertedChars: convertedText.length,
    convertedLines,
    hasRtfHeader: looksLikeRtf(rawInput),
    hasEmbeddedRtf: /\{\\rtf/i.test(rawInput),
    rtfControlWordCount: countRtfControlWords(rawInput),
    braceDelta: computeRtfBraceDelta(rawInput),
    devanagariCharCount: devanagariMatches ? devanagariMatches.length : 0,
  };
}

export function buildDataInspectorPayload(params: {
  sourceText: string;
  filename: string;
  settings: DataInspectorSettingsSnapshot;
  result: ConversionResult | null;
  truncateRaw?: boolean;
  maxRawChars?: number;
}): DataInspectorPayload {
  const {
    sourceText,
    filename,
    settings,
    result,
    truncateRaw = false,
    maxRawChars = 4000,
  } = params;

  const rawSource = result?.rawInput ?? sourceText;
  const stats = buildRtfSnapshotStats(rawSource, result?.convertedText ?? '');
  const autoDetect = autoDetectDocumentEncoding(rawSource);

  const shouldTruncate = truncateRaw && rawSource.length > maxRawChars;
  const displayedRaw = shouldTruncate
    ? `${rawSource.slice(0, maxRawChars)}\n... [truncated ${rawSource.length - maxRawChars} chars]`
    : rawSource;

  // When no conversion result exists yet, still provide live client-side RTF parse preview for troubleshooting
  let previewFontTable: FontTableEntry[] = result?.fontTable ?? [];
  let previewExtracted = result?.extractedText ?? '';
  let previewWarnings: DataInspectorPayload['intermediateState']['warnings'] = result
    ? result.warnings.map((w) => ({
        code: w.code,
        severity: w.severity,
        message: w.message,
        position: w.position,
        originalFragment: w.originalFragment,
      }))
    : [];
  let previewRuns: DataInspectorPayload['intermediateState']['intermediateRuns'] = [];

  if (result) {
    previewRuns = result.runs
      .filter((r) => r.scriptClass !== 'control')
      .map((r) => ({
        index: r.index,
        runId: r.runId ?? `run_${r.index}`,
        sourceLocator: r.sourceLocator ?? '',
        sourceFontId: r.sourceFontId,
        sourceFontName: r.sourceFontName,
        mappingProfile: r.mappingProfile,
        scriptClass: r.scriptClass,
        status: r.status,
        evidenceLabel: r.evidenceLabel,
        rawText: r.rawText,
        extractedText: r.extractedText,
        convertedText: r.convertedText,
        warnings: r.warnings,
        unresolvedSegments: r.unresolvedSegments,
      }));
  } else if (rawSource.trim().length > 0 && looksLikeRtf(rawSource)) {
    const parsed = parseRtf(rawSource);
    previewFontTable = parsed.fontTable;
    previewExtracted = parsed.extractedText;
    previewWarnings = parsed.warnings.map((w) => ({
      code: w.code,
      severity: w.severity,
      message: w.message,
      position: w.position,
      originalFragment: w.originalFragment,
    }));
    previewRuns = parsed.runs
      .filter((r) => !r.isBreak)
      .map((r, idx) => ({
        index: idx,
        runId: `preview_run_${idx}`,
        sourceLocator: `rtf:offset:${r.sourceSpan.start}..${r.sourceSpan.end}`,
        sourceFontId: r.fontId,
        sourceFontName: r.fontName,
        mappingProfile: 'pending-conversion',
        scriptClass: r.unicodeProtected ? 'unicode-escape' : 'unclassified',
        status: 'pending',
        evidenceLabel: 'Requires Review',
        rawText: r.text,
        extractedText: r.text,
        convertedText: '',
        warnings: [],
        unresolvedSegments: [],
      }));
  }

  return {
    inspectorMeta: {
      temporaryDiagnostic: true,
      generatedAtUtc: result?.metadata.processedAtUtc ?? new Date().toISOString(),
      filename: result?.metadata.filename ?? filename,
      hasConversionResult: Boolean(result),
      sourceState: result ? 'post-conversion' : 'pre-conversion-live-preview',
    },
    rawInput: {
      charLength: stats.rawChars,
      utf8ByteLength: stats.rawUtf8Bytes,
      lineCount: stats.rawLines,
      hasRtfSignature: stats.hasRtfHeader,
      hasEmbeddedRtf: stats.hasEmbeddedRtf,
      rtfControlWordCount: stats.rtfControlWordCount,
      unbalancedBraceDelta: stats.braceDelta,
      truncated: shouldTruncate,
      text: displayedRaw,
    },
    workbenchSettings: settings,
    intermediateState: {
      detectedFormat: result?.metadata.detectedFormat ?? (stats.hasRtfHeader ? 'rtf' : 'pending'),
      detectedEncoding: result?.metadata.detectedEncoding ?? settings.sourceEncoding,
      autoDetection: {
        recommendedProfile: autoDetect.recommendedProfile,
        evidenceLabel: autoDetect.evidenceLabel,
        ambiguous: autoDetect.ambiguous,
        summary: autoDetect.summary,
        signals: (autoDetect.distinguishingSignals ?? []).map((s) => `${s.label}: ${s.detail}`),
      },
      fontTable: previewFontTable,
      extractedText: previewExtracted,
      pipelineStages: result?.stages ?? [],
      intermediateRuns: previewRuns,
      warnings: previewWarnings,
      summary: result?.summary ?? null,
      metadata: result
        ? {
            engineVersion: result.metadata.engineVersion,
            parserVersion: result.metadata.parserVersion,
            mappingVersion: result.metadata.mappingVersion,
            sourceSha256: result.metadata.sourceSha256,
            outputSha256: result.metadata.outputSha256,
            codepage: result.metadata.codepage,
            durationMs: result.metadata.durationMs,
          }
        : null,
    },
  };
}

export function selectInspectorSection(
  payload: DataInspectorPayload,
  section: InspectorSection
): unknown {
  switch (section) {
    case 'raw':
      return {
        inspectorMeta: payload.inspectorMeta,
        rawInput: payload.rawInput,
        workbenchSettings: payload.workbenchSettings,
      };
    case 'runs':
      return {
        detectedFormat: payload.intermediateState.detectedFormat,
        detectedEncoding: payload.intermediateState.detectedEncoding,
        runCount: payload.intermediateState.intermediateRuns.length,
        intermediateRuns: payload.intermediateState.intermediateRuns,
      };
    case 'stages':
      return {
        autoDetection: payload.intermediateState.autoDetection,
        fontTable: payload.intermediateState.fontTable,
        pipelineStages: payload.intermediateState.pipelineStages,
        summary: payload.intermediateState.summary,
        metadata: payload.intermediateState.metadata,
      };
    case 'warnings':
      return {
        unbalancedBraceDelta: payload.rawInput.unbalancedBraceDelta,
        warningCount: payload.intermediateState.warnings.length,
        warnings: payload.intermediateState.warnings,
      };
    case 'all':
    default:
      return payload;
  }
}
