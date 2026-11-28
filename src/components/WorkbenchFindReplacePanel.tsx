import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Replace,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  findMatchesInText,
  replaceAllMatches,
  replaceSingleMatch,
  scanLegacyPresetHits,
  type LegacyReplacementPreset,
} from '../../converter/tools/find-replace';

interface Props {
  sourceText: string;
  convertedText: string | null;
  onUpdateSourceText: (updated: string, summary: string) => void;
  onUpdateConvertedText: (updated: string, summary: string) => void;
  onLoadBrokenLigatureSample: (sampleText: string, filename: string) => void;
  onClose: () => void;
}

type TargetPane = 'converted' | 'source';
type PresetCategoryFilter = 'all' | LegacyReplacementPreset['category'];

interface UndoEntry {
  target: TargetPane;
  previousText: string;
  summary: string;
}

const BROKEN_LIGATURE_SAMPLE =
  'रोगी निर्देश: क ् षमा करें, वि ज ् ञान रिपोर्ट के अनुसार िदन में दो बार “kब्द स्पष्ट पढ़ें और [kाली पेट श ् री दवा लें। नोट: शब््द जांचें ';

const CATEGORY_LABELS: Record<PresetCategoryFilter, string> = {
  all: 'All Presets',
  ligature: 'Ligatures',
  matra: 'Matras',
  'legacy-glyph': 'Legacy Glyphs',
  myanmar: 'Myanmar',
  corruption: 'Corruption',
};

export const WorkbenchFindReplacePanel: React.FC<Props> = ({
  sourceText,
  convertedText,
  onUpdateSourceText,
  onUpdateConvertedText,
  onLoadBrokenLigatureSample,
  onClose,
}) => {
  const [targetPane, setTargetPane] = useState<TargetPane>(
    convertedText !== null ? 'converted' : 'source'
  );
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(true);
  const [wholeWord, setWholeWord] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<PresetCategoryFilter>('all');
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const effectiveTarget: TargetPane =
    targetPane === 'converted' && convertedText === null ? 'source' : targetPane;

  const activeText = effectiveTarget === 'converted' ? convertedText ?? '' : sourceText;

  const searchResult = useMemo(
    () =>
      findMatchesInText(activeText, {
        query,
        replacement,
        useRegex,
        caseSensitive,
        wholeWord,
      }),
    [activeText, query, replacement, useRegex, caseSensitive, wholeWord]
  );

  const clampedMatchIdx =
    searchResult.matches.length === 0
      ? 0
      : Math.min(activeMatchIdx, searchResult.matches.length - 1);

  const presetScans = useMemo(() => scanLegacyPresetHits(activeText), [activeText]);

  const filteredPresets = useMemo(() => {
    const base =
      categoryFilter === 'all'
        ? presetScans
        : presetScans.filter((item) => item.preset.category === categoryFilter);
    return [...base].sort((a, b) => b.hits - a.hits);
  }, [presetScans, categoryFilter]);

  const totalPresetHits = useMemo(
    () => presetScans.reduce((sum, item) => sum + item.hits, 0),
    [presetScans]
  );

  const commitTextChange = (target: TargetPane, previousText: string, updatedText: string, summary: string) => {
    setUndoStack((prev) => [...prev.slice(-19), { target, previousText, summary }]);
    setStatusMessage(summary);
    if (target === 'converted') {
      onUpdateConvertedText(updatedText, summary);
    } else {
      onUpdateSourceText(updatedText, summary);
    }
  };

  const handleReplaceCurrent = () => {
    if (searchResult.matches.length === 0 || searchResult.regexError) return;
    const res = replaceSingleMatch(activeText, clampedMatchIdx, {
      query,
      replacement,
      useRegex,
      caseSensitive,
      wholeWord,
    });
    if (res.replacedCount > 0) {
      commitTextChange(
        effectiveTarget,
        activeText,
        res.updatedText,
        `Replaced 1 match in ${effectiveTarget === 'converted' ? 'converted output' : 'source input'}`
      );
    }
  };

  const handleReplaceAll = () => {
    if (searchResult.totalMatches === 0 || searchResult.regexError) return;
    const res = replaceAllMatches(activeText, {
      query,
      replacement,
      useRegex,
      caseSensitive,
      wholeWord,
    });
    if (res.replacedCount > 0) {
      commitTextChange(
        effectiveTarget,
        activeText,
        res.updatedText,
        `Replaced ${res.replacedCount} match${res.replacedCount === 1 ? '' : 'es'} in ${
          effectiveTarget === 'converted' ? 'converted output' : 'source input'
        }`
      );
      setActiveMatchIdx(0);
    }
  };

  const handleLoadPreset = (preset: LegacyReplacementPreset) => {
    setQuery(preset.query);
    setReplacement(preset.replacement);
    setUseRegex(preset.useRegex);
    setCaseSensitive(preset.caseSensitive);
    setWholeWord(preset.wholeWord);
    setActiveMatchIdx(0);
    setStatusMessage(`Loaded preset: ${preset.label}`);
  };

  const handleApplyPreset = (preset: LegacyReplacementPreset) => {
    const res = replaceAllMatches(activeText, {
      query: preset.query,
      replacement: preset.replacement,
      useRegex: preset.useRegex,
      caseSensitive: preset.caseSensitive,
      wholeWord: preset.wholeWord,
    });
    if (res.replacedCount === 0) {
      setStatusMessage(`No matches found for "${preset.label}".`);
      return;
    }
    commitTextChange(
      effectiveTarget,
      activeText,
      res.updatedText,
      `Applied "${preset.label}" (${res.replacedCount} fix${res.replacedCount === 1 ? '' : 'es'})`
    );
  };

  const handleApplyAllMatchedPresets = () => {
    let working = activeText;
    let totalFixes = 0;
    let appliedRules = 0;
    for (const { preset, hits } of presetScans) {
      if (hits === 0) continue;
      const res = replaceAllMatches(working, {
        query: preset.query,
        replacement: preset.replacement,
        useRegex: preset.useRegex,
        caseSensitive: preset.caseSensitive,
        wholeWord: preset.wholeWord,
      });
      if (res.replacedCount > 0) {
        working = res.updatedText;
        totalFixes += res.replacedCount;
        appliedRules += 1;
      }
    }
    if (totalFixes > 0) {
      commitTextChange(
        effectiveTarget,
        activeText,
        working,
        `Applied ${appliedRules} ligature/mapping presets (${totalFixes} total fixes)`
      );
    }
  };

  const handleUndo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    const msg = `Undid: ${last.summary}`;
    setStatusMessage(msg);
    if (last.target === 'converted') {
      onUpdateConvertedText(last.previousText, msg);
    } else {
      onUpdateSourceText(last.previousText, msg);
    }
  };

  const handleStepMatch = (delta: number) => {
    if (searchResult.matches.length === 0) return;
    setActiveMatchIdx(
      (clampedMatchIdx + delta + searchResult.matches.length) % searchResult.matches.length
    );
  };

  return (
    <section
      aria-label="Find and Replace Legacy Mapping Errors"
      data-testid="workbench-find-replace-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4 min-w-0"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Replace className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Find &amp; Replace (Legacy Mapping &amp; Missing Ligature Repair)
            </h2>
          </div>
          {totalPresetHits > 0 && (
            <span
              data-testid="find-replace-preset-hits-total"
              className="px-1.5 py-0.5 text-[10.5px] font-mono rounded-xs bg-[#945B00]/15 text-[#945B00] dark:text-[#E0A038] tabular-nums"
            >
              {totalPresetHits} known issue{totalPresetHits === 1 ? '' : 's'} detected
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* Target Pane Selector */}
          <div
            role="group"
            aria-label="Find and replace target"
            className="inline-flex rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F1F2EE] dark:bg-[#222623] p-0.5 text-[11px]"
          >
            <button
              type="button"
              data-testid="find-replace-target-converted"
              disabled={convertedText === null}
              onClick={() => {
                setTargetPane('converted');
                setActiveMatchIdx(0);
              }}
              className={`px-2 py-1 rounded-xs font-medium transition-colors disabled:opacity-45 ${
                effectiveTarget === 'converted'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] shadow-2xs'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Converted Output
            </button>
            <button
              type="button"
              data-testid="find-replace-target-source"
              onClick={() => {
                setTargetPane('source');
                setActiveMatchIdx(0);
              }}
              className={`px-2 py-1 rounded-xs font-medium transition-colors ${
                effectiveTarget === 'source'
                  ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] shadow-2xs'
                  : 'text-[#525A54] dark:text-[#9CA59E]'
              }`}
            >
              Source Input
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close find and replace panel"
            className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Empty state helper */}
      {!activeText.trim() && (
        <div className="p-3 rounded-sm border border-dashed border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
            No text in the selected pane yet. Paste or convert a document, or load a broken-ligature sample to test instant Unicode repair.
          </p>
          <button
            type="button"
            data-testid="find-replace-load-sample"
            onClick={() => {
              onLoadBrokenLigatureSample(BROKEN_LIGATURE_SAMPLE, 'broken_ligatures_sample.txt');
              setTargetPane('source');
              setStatusMessage('Loaded broken Devanagari ligatures & Kruti Dev glyph sample.');
            }}
            className="h-8 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] text-[#1B5E3F] dark:text-[#48B07E] bg-white dark:bg-[#191C1A] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors whitespace-nowrap"
          >
            Load Broken Ligature Sample
          </button>
        </div>
      )}

      {/* Search & Replace Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
        <div className="lg:col-span-5 space-y-1 min-w-0">
          <label
            htmlFor="find-replace-query-input"
            className="flex items-center justify-between text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]"
          >
            <span>Find (legacy glyph, broken ligature, or pattern)</span>
            <span
              data-testid="find-replace-count"
              className="font-mono tabular-nums text-[#181B18] dark:text-[#ECEEEB]"
            >
              {query
                ? searchResult.regexError
                  ? 'Invalid regex'
                  : searchResult.totalMatches > 0
                  ? `${clampedMatchIdx + 1} / ${searchResult.totalMatches} match${
                      searchResult.totalMatches === 1 ? '' : 'es'
                    }`
                  : '0 matches'
                : 'Ready'}
            </span>
          </label>
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#525A54] dark:text-[#9CA59E]"
              aria-hidden="true"
            />
            <input
              id="find-replace-query-input"
              data-testid="find-replace-query"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              placeholder="e.g. क ् ष or “k or [k or \uFFFD"
              className="w-full h-10 pl-8 pr-3 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F] dark:focus:border-[#3A9668]"
            />
          </div>
        </div>

        <div className="lg:col-span-4 space-y-1 min-w-0">
          <label
            htmlFor="find-replace-replacement-input"
            className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]"
          >
            Replace with (Unicode equivalent{useRegex ? ', supports $1' : ''})
          </label>
          <input
            id="find-replace-replacement-input"
            data-testid="find-replace-replacement"
            type="text"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder="e.g. क्ष or श or ख"
            className="w-full h-10 px-3 text-xs font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F] dark:focus:border-[#3A9668]"
          />
        </div>

        <div className="lg:col-span-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="find-replace-one-btn"
            disabled={searchResult.matches.length === 0 || Boolean(searchResult.regexError)}
            onClick={handleReplaceCurrent}
            className="flex-1 h-10 px-3 text-xs font-medium rounded-sm border border-[#1B5E3F] dark:border-[#3A9668] text-[#1B5E3F] dark:text-[#48B07E] bg-white dark:bg-[#191C1A] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            Replace
          </button>
          <button
            type="button"
            data-testid="find-replace-all-btn"
            disabled={searchResult.totalMatches === 0 || Boolean(searchResult.regexError)}
            onClick={handleReplaceAll}
            className="flex-1 h-10 px-3 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            Replace All
          </button>
        </div>
      </div>

      {/* Options + Match Nav + Undo Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
            <input
              type="checkbox"
              data-testid="find-replace-regex-toggle"
              checked={useRegex}
              onChange={(e) => setUseRegex(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Regex</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
            <input
              type="checkbox"
              data-testid="find-replace-case-toggle"
              checked={caseSensitive}
              onChange={(e) => setCaseSensitive(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Match Case</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
            <input
              type="checkbox"
              data-testid="find-replace-word-toggle"
              checked={wholeWord}
              onChange={(e) => setWholeWord(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Whole Word</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] overflow-hidden">
            <button
              type="button"
              onClick={() => handleStepMatch(-1)}
              disabled={searchResult.matches.length === 0}
              aria-label="Previous match"
              className="h-8 px-2 bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] disabled:opacity-40"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleStepMatch(1)}
              disabled={searchResult.matches.length === 0}
              aria-label="Next match"
              className="h-8 px-2 border-l border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] disabled:opacity-40"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            data-testid="find-replace-undo-btn"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Undo Last{undoStack.length > 0 ? ` (${undoStack.length})` : ''}</span>
          </button>
        </div>
      </div>

      {/* Inline Regex Error or Feedback */}
      {searchResult.regexError && (
        <div
          role="alert"
          data-testid="find-replace-regex-error"
          className="flex items-center gap-2 px-3 py-2 text-xs rounded-sm border border-[#B42318] dark:border-[#F06A60] bg-[#B42318]/5 text-[#B42318] dark:text-[#F06A60]"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Regex syntax error: {searchResult.regexError}</span>
        </div>
      )}

      {statusMessage && !searchResult.regexError && (
        <div
          role="status"
          data-testid="find-replace-status"
          className="text-xs text-[#1B6B46] dark:text-[#48B07E] font-medium"
        >
          {statusMessage}
        </div>
      )}

      {/* Live Match Preview List */}
      {query && !searchResult.regexError && searchResult.matches.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#525A54] dark:text-[#9CA59E]">
            <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Live Match Preview ({searchResult.totalMatches} match{searchResult.totalMatches === 1 ? '' : 'es'})
            </span>
            <span>Click a row to target single replacement</span>
          </div>
          <div
            data-testid="find-replace-match-list"
            className="max-h-40 overflow-y-auto rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] divide-y divide-[#E0E3DC] dark:divide-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
          >
            {searchResult.matches.slice(0, 60).map((m, idx) => {
              const isSelected = idx === clampedMatchIdx;
              return (
                <button
                  key={`${m.start}-${m.end}-${idx}`}
                  type="button"
                  onClick={() => setActiveMatchIdx(idx)}
                  className={`w-full text-left px-3 py-1.5 text-xs font-mono flex flex-wrap items-center gap-x-2 gap-y-1 transition-colors ${
                    isSelected
                      ? 'bg-[#EEF5F1] dark:bg-[#192820]'
                      : 'hover:bg-white dark:hover:bg-[#191C1A]'
                  }`}
                >
                  <span className="text-[10.5px] text-[#525A54] dark:text-[#9CA59E] tabular-nums shrink-0">
                    L{m.lineNumber}
                  </span>
                  <span className="text-[#525A54] dark:text-[#9CA59E] truncate max-w-[140px]">
                    {m.contextBefore}
                  </span>
                  <span className="px-1 py-0.5 rounded-xs bg-[#B42318]/12 dark:bg-[#F06A60]/20 text-[#B42318] dark:text-[#F06A60] font-semibold">
                    {m.matchedText}
                  </span>
                  <ArrowRight className="w-3 h-3 text-[#525A54] shrink-0" aria-hidden="true" />
                  <span className="px-1 py-0.5 rounded-xs bg-[#1B6B46]/15 dark:bg-[#48B07E]/20 text-[#1B6B46] dark:text-[#48B07E] font-semibold">
                    {m.replacementPreview === '' ? '(delete)' : m.replacementPreview}
                  </span>
                  <span className="text-[#525A54] dark:text-[#9CA59E] truncate max-w-[140px]">
                    {m.contextAfter}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Curated Legacy Mapping & Missing Ligature Presets */}
      <div className="space-y-2.5 pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Common Legacy Mapping &amp; Missing Ligature Fixes
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {totalPresetHits > 0 && (
              <button
                type="button"
                data-testid="find-replace-apply-all-presets-btn"
                onClick={handleApplyAllMatchedPresets}
                className="h-7 px-2.5 text-[11px] font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white transition-colors whitespace-nowrap"
              >
                Apply All Matched ({totalPresetHits})
              </button>
            )}
            <div className="flex flex-wrap items-center gap-1">
              {(Object.keys(CATEGORY_LABELS) as PresetCategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`h-7 px-2 text-[11px] font-medium rounded-xs border transition-colors ${
                    categoryFilter === cat
                      ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#EEF5F1] dark:bg-[#192820] text-[#1B5E3F] dark:text-[#48B07E]'
                      : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
          {filteredPresets.map(({ preset, hits }) => (
            <div
              key={preset.id}
              data-testid={`find-replace-preset-${preset.id}`}
              className={`p-2.5 rounded-sm border flex flex-col justify-between gap-2 min-w-0 ${
                hits > 0
                  ? 'border-[#945B00]/50 dark:border-[#E0A038]/50 bg-[#FDF9F1] dark:bg-[#221D13]'
                  : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-snug">
                    {preset.label}
                  </span>
                  <span
                    className={`shrink-0 px-1.5 py-0.5 text-[10px] font-mono rounded-xs tabular-nums ${
                      hits > 0
                        ? 'bg-[#945B00]/15 text-[#945B00] dark:text-[#E0A038] font-semibold'
                        : 'bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]'
                    }`}
                  >
                    {hits} hit{hits === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E] leading-snug">
                  {preset.description}
                </p>
                <div className="text-[11px] font-mono text-[#181B18] dark:text-[#ECEEEB] flex items-center gap-1.5 pt-0.5">
                  <span className="px-1 rounded-xs bg-[#B42318]/10 text-[#B42318] dark:text-[#F06A60]">
                    {preset.exampleBefore}
                  </span>
                  <ArrowRight className="w-3 h-3 text-[#525A54] shrink-0" aria-hidden="true" />
                  <span className="px-1 rounded-xs bg-[#1B6B46]/12 text-[#1B6B46] dark:text-[#48B07E]">
                    {preset.exampleAfter}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  data-testid={`find-replace-load-${preset.id}`}
                  onClick={() => handleLoadPreset(preset)}
                  className="flex-1 h-7 px-2 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors"
                >
                  Load
                </button>
                <button
                  type="button"
                  data-testid={`find-replace-apply-${preset.id}`}
                  disabled={hits === 0}
                  onClick={() => handleApplyPreset(preset)}
                  className="flex-1 h-7 px-2 text-[11px] font-medium rounded-xs bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-40 transition-colors"
                >
                  Apply Fix
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
