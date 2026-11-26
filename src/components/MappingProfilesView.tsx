import React, { useEffect, useState } from 'react';
import type { LegacyFontProfileId } from '../../converter/types';
import { UI_COPY, type UiLang } from '../i18n';
import { convertTextApi, fetchMappings, type ProfileSummary } from '../services/api';

interface Props {
  lang: UiLang;
}

export const MappingProfilesView: React.FC<Props> = ({ lang }) => {
  const t = UI_COPY[lang];
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [bundleVersion, setBundleVersion] = useState('');
  const [compareInput, setCompareInput] = useState('lqcg esa [kkyh isV “k');
  const [compareOutputs, setCompareOutputs] = useState<
    Array<{ id: LegacyFontProfileId; label: string; output: string; status: string; warnings: number }>
  >([]);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    fetchMappings()
      .then((data) => {
        setProfiles(data.profiles);
        setBundleVersion(data.mappingBundleVersion);
      })
      .catch(() => {});
  }, []);

  const runComparison = async (text = compareInput) => {
    if (!text.trim()) return;
    setComparing(true);
    try {
      const targetIds: Array<{ id: LegacyFontProfileId; label: string }> = [
        { id: 'devlys-020', label: 'DevLys 020 (Provisional)' },
        { id: 'devlys-010', label: 'DevLys 010' },
        { id: 'kruti-dev-010', label: 'Kruti Dev 010' },
        { id: 'myanmar-zawgyi', label: 'Myanmar Zawgyi' },
        { id: 'preserve-raw', label: 'Preserve Raw' },
      ];
      const results = await Promise.all(
        targetIds.map(async (item) => {
          const res = await convertTextApi({
            source: text,
            sourceEncoding: 'auto',
            legacyFont: item.id,
            mode: 'strict',
            normalizeUnicode: true,
            preserveLineBreaks: true,
            preserveSymbolRuns: true,
            saveHistory: false,
          });
          return {
            id: item.id,
            label: item.label,
            output: res.convertedText,
            status: res.status,
            warnings: res.warnings.length,
          };
        })
      );
      setCompareOutputs(results);
    } finally {
      setComparing(false);
    }
  };

  useEffect(() => {
    runComparison('lqcg esa [kkyh isV “k');
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            {t.profilesHeading}
          </h1>
          <p className="text-sm text-[#525A54] dark:text-[#9CA59E]">
            Versioned global encoding registry. Each profile honestly separates detection support, conversion availability, validated coverage, and known gaps.
          </p>
        </div>
        {bundleVersion && (
          <span className="text-xs font-mono text-[#525A54] dark:text-[#9CA59E]">
            Registry bundle {bundleVersion}
          </span>
        )}
      </div>

      {/* Live Side-by-Side Profile Comparator */}
      <section className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            Side-by-Side Mapping Comparator
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'DevLys vs Kruti quote diff', val: 'lqcg esa [kkyh isV “k' },
              { label: 'Short-i + Reph', val: 'fLFkfr o"kkZ deZ' },
              { label: 'Myanmar Zawgyi', val: '\u1031\u1019\u101C\u1039' },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setCompareInput(p.val);
                  runComparison(p.val);
                }}
                className="h-7 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="compare-input" className="sr-only">
            Ambiguous text to compare across profiles
          </label>
          <input
            id="compare-input"
            type="text"
            value={compareInput}
            onChange={(e) => setCompareInput(e.target.value)}
            className="flex-1 h-10 px-3 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
          />
          <button
            type="button"
            disabled={comparing}
            onClick={() => runComparison()}
            className="h-10 px-4 text-xs font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] text-white whitespace-nowrap"
          >
            {comparing ? 'Comparing...' : 'Compare Profiles'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {compareOutputs.map((item) => (
            <div
              key={item.id}
              className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-1.5"
            >
              <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">{item.label}</div>
              <div className="font-devanagari text-sm min-h-[2.5rem] break-words">{item.output}</div>
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                {item.status.replace('_', ' ')} · {item.warnings} warning(s)
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Profile Registry Table */}
      <div className="overflow-x-auto bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
            <tr>
              <th className="px-4 py-2.5 font-medium">Profile</th>
              <th className="px-4 py-2.5 font-medium">Verification</th>
              <th className="px-4 py-2.5 font-medium">Availability</th>
              <th className="px-4 py-2.5 font-medium text-right">Glyphs</th>
              <th className="px-4 py-2.5 font-medium">Coverage &amp; Limitations</th>
              <th className="px-4 py-2.5 font-medium">License</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id} className="border-t border-[#E0E3DC] dark:border-[#2D322E] align-top">
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">{p.name}</div>
                  <div className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    {p.id} · v{p.version}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap font-medium">
                  {p.verificationStatus}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {p.conversionAvailability || 'available'}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">{p.glyphEntryCount}</td>
                <td className="px-4 py-3 max-w-md space-y-1">
                  <p className="text-[#181B18] dark:text-[#ECEEEB]">{p.notes}</p>
                  {p.knownLimitations.length > 0 && (
                    <p className="text-[11px] text-[#945B00] dark:text-[#E0A038]">
                      Gap: {p.knownLimitations[0]}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-[#525A54] dark:text-[#9CA59E] max-w-[160px]">{p.license}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
