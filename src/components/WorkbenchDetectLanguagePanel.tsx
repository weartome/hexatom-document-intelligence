import React, { useMemo } from 'react';
import { Check, CheckCircle2, Languages, Play, Sparkles, X } from 'lucide-react';
import {
  detectLanguageAndEncodingHeuristics,
  type LanguageDetectionReport,
} from '../../converter/detection/language-heuristics';
import type { LegacyFontProfileId, SourceEncodingOption } from '../../converter/types';

interface Props {
  sourceText: string;
  sourceEncoding: SourceEncodingOption;
  selectedProfile: LegacyFontProfileId;
  onLoadSampleProbe: (sampleText: string, sampleName: string) => void;
  onApplyRecommendation: (profile: LegacyFontProfileId, encoding?: SourceEncodingOption) => void;
  onApplyAndConvert: (profile: LegacyFontProfileId, encoding?: SourceEncodingOption) => void;
  onClose: () => void;
}

const SAMPLE_PROBES: Array<{ label: string; filename: string; text: string }> = [
  {
    label: 'Kruti Dev 010',
    filename: 'probe_kruti_dev.txt',
    text: '“kCn ±²³ f“k{kk lqcg esa [kkyh isV',
  },
  {
    label: 'DevLys 010',
    filename: 'probe_devlys_010.txt',
    text: "'kCn f'k{kk lqcg esa [kkyh isV xksyh fnu esa nks ckj",
  },
  {
    label: 'Myanmar Zawgyi',
    filename: 'probe_zawgyi.txt',
    text: 'မဂၤလာပါ ေဆး႐ုံ မွတ္တမ္း',
  },
  {
    label: 'Unicode Hindi',
    filename: 'probe_unicode_hindi.txt',
    text: 'सुबह में खाली पेट एक गोली रोज़ाना पानी के साथ लें।',
  },
];

function categoryBadgeStyle(category: LanguageDetectionReport['matchedPatterns'][number]['category']): string {
  switch (category) {
    case 'legacy-font':
      return 'bg-[#1B5E3F]/10 text-[#1B5E3F] dark:bg-[#3A9668]/20 dark:text-[#48B07E]';
    case 'unicode-script':
      return 'bg-[#1B6B46]/10 text-[#1B6B46] dark:bg-[#48B07E]/20 dark:text-[#48B07E]';
    case 'encoding-anomaly':
      return 'bg-[#945B00]/15 text-[#945B00] dark:bg-[#E0A038]/20 dark:text-[#E0A038]';
    default:
      return 'bg-[#F1F2EE] text-[#525A54] dark:bg-[#222623] dark:text-[#9CA59E]';
  }
}

export const WorkbenchDetectLanguagePanel: React.FC<Props> = ({
  sourceText,
  sourceEncoding,
  selectedProfile,
  onLoadSampleProbe,
  onApplyRecommendation,
  onApplyAndConvert,
  onClose,
}) => {
  const report = useMemo(
    () => detectLanguageAndEncodingHeuristics(sourceText, sourceEncoding),
    [sourceText, sourceEncoding]
  );

  const hasText = sourceText.trim().length > 0;
  const isApplied =
    hasText &&
    report.recommendedProfile !== 'auto' &&
    selectedProfile === report.recommendedProfile;

  const canRecommend = hasText && report.recommendedProfile !== 'auto';

  const compositionBars = [
    { label: 'ASCII / Latin', pct: report.characterStats.asciiPercent },
    { label: 'Devanagari Unicode', pct: report.characterStats.devanagariPercent },
    { label: 'Myanmar Script', pct: report.characterStats.myanmarPercent },
    { label: 'High-Byte (0x80-0xFF)', pct: report.characterStats.highBytePercent },
  ];

  return (
    <section
      aria-label="Detect Language and Legacy Encoding"
      data-testid="workbench-detect-lang-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Languages className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Detect Language &amp; Legacy Encoding Heuristics
            </h2>
          </div>
          <span className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
            Deterministic pattern analysis (local)
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close detect language panel"
          className="p-1 shrink-0 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!hasText ? (
        <div className="p-4 rounded-sm border border-dashed border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-3">
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
            Paste legacy text into the Source Input box, or click a quick heuristic probe below to test language and font encoding detection:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {SAMPLE_PROBES.map((probe) => (
              <button
                key={probe.label}
                type="button"
                data-testid={`detect-lang-probe-${probe.label.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => onLoadSampleProbe(probe.text, probe.filename)}
                className="h-8 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] dark:hover:border-[#3A9668] transition-colors"
              >
                Try {probe.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Primary Recommendation Banner */}
          <div className="p-3.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-wide font-semibold text-[#525A54] dark:text-[#9CA59E]">
                  Detected Language:
                </span>
                <span
                  data-testid="detect-lang-language"
                  className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]"
                >
                  {report.detectedLanguage}
                </span>
                <span
                  data-testid="detect-lang-confidence"
                  className="px-1.5 py-0.5 text-[10.5px] font-mono font-semibold rounded-xs bg-[#1B5E3F]/10 dark:bg-[#3A9668]/20 text-[#1B5E3F] dark:text-[#48B07E] tabular-nums"
                >
                  {report.confidence}% confidence
                </span>
              </div>
              <div className="text-xs text-[#525A54] dark:text-[#9CA59E] flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Script / Encoding:{' '}
                  <strong data-testid="detect-lang-script" className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                    {report.detectedScript}
                  </strong>
                </span>
                <span>
                  Suggested Profile:{' '}
                  <strong data-testid="detect-lang-profile" className="font-mono font-medium text-[#1B5E3F] dark:text-[#48B07E]">
                    {report.recommendedProfileName}
                  </strong>
                </span>
                {report.recommendedEncoding !== 'auto' && (
                  <span>
                    Suggested Charset:{' '}
                    <strong className="font-mono font-medium text-[#181B18] dark:text-[#ECEEEB]">
                      {report.recommendedEncoding}
                    </strong>
                  </span>
                )}
              </div>
              <p className="text-[11.5px] text-[#525A54] dark:text-[#9CA59E]">
                {report.heuristicSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
              {isApplied ? (
                <span
                  data-testid="detect-lang-applied-badge"
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#1B6B46]/30 dark:border-[#48B07E]/30 bg-white dark:bg-[#191C1A] text-[#1B6B46] dark:text-[#48B07E] max-w-full"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Recommended Profile Active</span>
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="detect-lang-recommend-btn"
                  disabled={!canRecommend}
                  onClick={() =>
                    onApplyRecommendation(
                      report.recommendedProfile,
                      report.recommendedEncoding !== 'auto' ? report.recommendedEncoding : undefined
                    )
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors max-w-full"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Recommend ({report.recommendedProfileName})</span>
                </button>
              )}
              <button
                type="button"
                data-testid="detect-lang-recommend-convert-btn"
                disabled={!canRecommend}
                onClick={() =>
                  onApplyAndConvert(
                    report.recommendedProfile,
                    report.recommendedEncoding !== 'auto' ? report.recommendedEncoding : undefined
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] text-[#1B5E3F] dark:text-[#48B07E] bg-white dark:bg-[#191C1A] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Recommend &amp; Convert</span>
              </button>
            </div>
          </div>

          {/* Script Composition & Matched Heuristic Patterns Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* Character Script Composition (4 cols) */}
            <div className="lg:col-span-4 p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  Character Script Breakdown
                </span>
                <span className="font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                  {report.characterStats.totalChars.toLocaleString()} chars
                </span>
              </div>
              <div className="space-y-2">
                {compositionBars.map((bar) => (
                  <div key={bar.label} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-[#525A54] dark:text-[#9CA59E]">{bar.label}</span>
                      <span className="font-mono font-medium text-[#181B18] dark:text-[#ECEEEB]">
                        {bar.pct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-xs bg-[#E0E3DC] dark:bg-[#2D322E] overflow-hidden">
                      <div
                        className="h-full bg-[#1B5E3F] dark:bg-[#3A9668]"
                        style={{ width: `${Math.min(100, bar.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Matched Heuristic Patterns Table (8 cols) */}
            <div className="lg:col-span-8 p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-2 min-w-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                  Matched Heuristic Patterns ({report.matchedPatterns.length})
                </span>
                <span className="text-[#525A54] dark:text-[#9CA59E]">
                  Ordered by diagnostic weight
                </span>
              </div>
              {report.matchedPatterns.length === 0 ? (
                <p className="text-xs text-[#525A54] dark:text-[#9CA59E] py-2">
                  No distinctive legacy font or non-Latin heuristic markers matched; treating text as standard Latin / ASCII.
                </p>
              ) : (
                <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-xs bg-white dark:bg-[#191C1A]">
                  <table className="w-full text-[11px] text-left border-collapse">
                    <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Heuristic Pattern</th>
                        <th className="px-2 py-1.5 font-medium text-right">Hits</th>
                        <th className="px-2.5 py-1.5 font-medium">Sample Matches</th>
                        <th className="px-2.5 py-1.5 font-medium">Indicates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.matchedPatterns.slice(0, 6).map((pat) => (
                        <tr
                          key={pat.id}
                          className="border-t border-[#E0E3DC] dark:border-[#2D322E]"
                        >
                          <td className="px-2.5 py-1.5 text-[#181B18] dark:text-[#ECEEEB]">
                            <span
                              className={`inline-block mr-1.5 px-1.5 py-0.5 text-[10px] font-medium rounded-xs ${categoryBadgeStyle(
                                pat.category
                              )}`}
                            >
                              {pat.category.replace('-', ' ')}
                            </span>
                            {pat.patternName}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#181B18] dark:text-[#ECEEEB]">
                            {pat.hits}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[#525A54] dark:text-[#9CA59E] max-w-[160px] truncate" title={pat.sample}>
                            {pat.sample}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[#1B5E3F] dark:text-[#48B07E] whitespace-nowrap">
                            {pat.indicatesProfile}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Ranked Candidate Alternatives */}
          {report.alternatives.length > 1 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Alternative Candidate Mappings (click to apply manually)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {report.alternatives.slice(0, 3).map((alt) => {
                  const active = selectedProfile === alt.profileId;
                  return (
                    <button
                      key={alt.profileId}
                      type="button"
                      onClick={() => onApplyRecommendation(alt.profileId)}
                      className={`text-left p-2.5 rounded-sm border transition-colors space-y-1 ${
                        active
                          ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#EEF5F1] dark:bg-[#192820]'
                          : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB] truncate">
                          {alt.profileName}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#1B5E3F] dark:text-[#48B07E] tabular-nums shrink-0">
                          {active && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                          {alt.confidence}%
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">{alt.language}</div>
                      {alt.preview && (
                        <div className="text-[11px] font-mono text-[#181B18] dark:text-[#ECEEEB] truncate">
                          {alt.preview}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
