import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ScanSearch, RotateCcw } from 'lucide-react';
import {
  autoDetectDocumentEncoding,
  type AutoDetectionReport,
} from '../../converter/detection/encoding-autodetect';
import type { LegacyFontProfileId, SourceEncodingOption } from '../../converter/types';

interface Props {
  sourceText: string;
  sourceEncoding: SourceEncodingOption;
  selectedProfile: LegacyFontProfileId;
  onSelectProfile: (profileId: LegacyFontProfileId) => void;
}

function confidenceBadgeStyle(report: AutoDetectionReport): string {
  if (report.evidenceLabel === 'Verified Profile Match' || report.confidence >= 85) {
    return 'bg-[#1B6B46]/12 text-[#1B6B46] dark:text-[#48B07E]';
  }
  if (report.evidenceLabel === 'Ambiguous' || report.evidenceLabel === 'Requires Review') {
    return 'bg-[#945B00]/12 text-[#945B00] dark:text-[#E0A038]';
  }
  if (report.evidenceLabel === 'Unsupported') {
    return 'bg-[#B42318]/12 text-[#B42318] dark:text-[#F06A60]';
  }
  return 'bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]';
}

export const EncodingAutoDetectBanner: React.FC<Props> = ({
  sourceText,
  sourceEncoding,
  selectedProfile,
  onSelectProfile,
}) => {
  const [expanded, setExpanded] = useState(false);

  const report = useMemo(() => {
    if (!sourceText.trim()) return null;
    // Bound live keystroke analysis to first 60KB for instant UI responsiveness
    return autoDetectDocumentEncoding(sourceText.slice(0, 60_000), { sourceEncoding });
  }, [sourceText, sourceEncoding]);

  if (!report || report.recommendedProfile === 'auto') {
    return null;
  }

  const isManualOverride =
    selectedProfile !== 'auto' && selectedProfile !== report.recommendedProfile;

  return (
    <div
      data-testid="encoding-autodetect-banner"
      className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] p-3 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <ScanSearch className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
            Auto-Detected:
          </span>
          <span
            data-testid="autodetect-recommended-profile"
            className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]"
          >
            {report.recommendedProfileName}
          </span>
          <span
            data-testid="autodetect-confidence"
            className={`px-1.5 py-0.5 text-[10.5px] font-mono rounded-xs tabular-nums ${confidenceBadgeStyle(report)}`}
          >
            {report.confidence}% · {report.detectedEncoding}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isManualOverride ? (
            <button
              type="button"
              onClick={() => onSelectProfile('auto')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B5E3F] dark:text-[#48B07E] hover:underline"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Use Auto
            </button>
          ) : (
            <span className="text-[10.5px] font-medium text-[#1B6B46] dark:text-[#48B07E]">
              {selectedProfile === 'auto' ? 'Auto-applied on convert' : 'Profile locked'}
            </span>
          )}
          {report.candidates.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              data-testid="autodetect-compare-toggle"
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              <span>Compare ({report.candidates.length})</span>
              {expanded ? (
                <ChevronUp className="w-3 h-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-[#525A54] dark:text-[#9CA59E]">
        {report.summary}
      </p>

      {report.distinguishingSignals.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {report.distinguishingSignals.slice(0, 3).map((sig) => (
            <span
              key={sig.id}
              title={sig.detail}
              className="px-1.5 py-0.5 text-[10.5px] font-mono rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-[#181B18] dark:text-[#ECEEEB]"
            >
              {sig.label}
            </span>
          ))}
          {report.sharedRemingtonEquivalent && (
            <span className="px-1.5 py-0.5 text-[10.5px] rounded-xs bg-[#1B6B46]/10 text-[#1B6B46] dark:text-[#48B07E]">
              Identical across Kruti Dev / DevLys
            </span>
          )}
        </div>
      )}

      {expanded && report.candidates.length > 0 && (
        <div
          data-testid="autodetect-candidates-list"
          className="pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] space-y-2"
        >
          {report.candidates.map((cand) => {
            const isActive =
              selectedProfile === cand.profileId ||
              (selectedProfile === 'auto' && report.recommendedProfile === cand.profileId);
            return (
              <div
                key={cand.profileId}
                className={`p-2 rounded-xs border text-xs space-y-1 ${
                  isActive
                    ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-white dark:bg-[#191C1A]'
                    : 'border-[#E0E3DC] dark:border-[#2D322E] bg-white/70 dark:bg-[#191C1A]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB] truncate">
                      {cand.profileName}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                      {cand.score}%
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectProfile(cand.profileId)}
                    className={`px-2 py-0.5 text-[10.5px] font-medium rounded-xs border transition-colors shrink-0 ${
                      selectedProfile === cand.profileId
                        ? 'border-[#1B5E3F] bg-[#1B5E3F] text-white'
                        : 'border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] text-[#181B18] dark:text-[#ECEEEB]'
                    }`}
                  >
                    {selectedProfile === cand.profileId ? 'Locked' : 'Lock Profile'}
                  </button>
                </div>
                <div className="font-devanagari text-[13px] text-[#181B18] dark:text-[#ECEEEB] truncate">
                  {cand.preview || '(No preview)'}
                </div>
                <div className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E]">{cand.reason}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
