import React, { useState } from 'react';
import { Check, Download, HelpCircle } from 'lucide-react';
import type { ReviewItem } from '../../converter/types';
import { UI_COPY, type UiLang } from '../i18n';
import { submitReviewDecisionApi } from '../services/api';

interface Props {
  lang: UiLang;
  items: ReviewItem[];
  onRefresh: () => void;
}

export const ReviewQueueView: React.FC<Props> = ({ lang, items, onRefresh }) => {
  const t = UI_COPY[lang];
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'unresolved'>('all');
  const [draftUnicode, setDraftUnicode] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleItems = items.filter((item) => (filter === 'all' ? true : item.decision === filter));

  const handleDecision = async (item: ReviewItem, decision: 'approved' | 'unresolved') => {
    setSavingId(item.id);
    setErrorMsg(null);
    try {
      await submitReviewDecisionApi(item.id, {
        decision,
        approvedUnicode: draftUnicode[item.id] ?? item.approvedUnicode ?? item.currentConverted,
        reviewerNote: draftNotes[item.id] ?? item.reviewerNote ?? '',
      });
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save review decision.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-[#181B18] dark:text-[#ECEEEB]">
            {t.reviewHeading}
          </h1>
          <p className="text-sm text-[#525A54] dark:text-[#9CA59E] max-w-3xl">
            Collects Wingdings dosage markers, ambiguous plain-text runs, mojibake, and unresolved glyphs requiring human verification. Approved decisions are exported as review fixtures and never auto-generalized into global rules.
          </p>
        </div>
        <a
          href="/api/review-queue/export"
          className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F] whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Export Decisions JSON
        </a>
      </div>

      {errorMsg && (
        <div role="alert" className="px-4 py-3 text-sm rounded-md border border-[#B42318] text-[#B42318]">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center gap-1 p-1 bg-[#F1F2EE] dark:bg-[#222623] rounded-md w-fit">
        {(['all', 'pending', 'approved', 'unresolved'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`h-8 px-3 text-xs font-medium rounded-sm capitalize transition-colors ${
              filter === tab
                ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                : 'text-[#525A54] dark:text-[#9CA59E]'
            }`}
          >
            {tab} ({tab === 'all' ? items.length : items.filter((i) => i.decision === tab).length})
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <div className="py-12 px-6 text-center bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md space-y-2">
          <HelpCircle className="w-6 h-6 mx-auto text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
          <p className="text-sm font-medium text-[#181B18] dark:text-[#ECEEEB]">
            No items in this review filter
          </p>
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
            Convert a document with Wingdings symbols, unsupported legacy fonts, or ambiguous text to populate the review queue.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const currentVal = draftUnicode[item.id] ?? item.approvedUnicode ?? item.currentConverted;
            const currentNote = draftNotes[item.id] ?? item.reviewerNote ?? '';
            return (
              <div
                key={item.id}
                className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525A54] dark:text-[#9CA59E]">
                  <span>
                    <strong className="text-[#181B18] dark:text-[#ECEEEB] font-mono">{item.filename}</strong> · Run #{item.runIndex} · Font: {item.sourceFontName}
                  </span>
                  <span className="font-semibold capitalize text-[#181B18] dark:text-[#ECEEEB]">
                    Decision: {item.decision}
                  </span>
                </div>

                <p className="text-xs text-[#945B00] dark:text-[#E0A038]">{item.reason}</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
                    <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E] mb-1">Original Extracted Source</div>
                    <div className="font-mono break-all">{item.extractedText}</div>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`rev-uni-${item.id}`} className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                      Verified Unicode / Operator Transcription
                    </label>
                    <input
                      id={`rev-uni-${item.id}`}
                      type="text"
                      value={currentVal}
                      onChange={(e) => setDraftUnicode((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      className="w-full h-10 px-3 text-sm font-devanagari rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                    />
                  </div>
                </div>

                {item.candidates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[#525A54] dark:text-[#9CA59E]">Use candidate:</span>
                    {item.candidates.map((cand) => (
                      <button
                        key={cand.profileId}
                        type="button"
                        onClick={() => setDraftUnicode((prev) => ({ ...prev, [item.id]: cand.output }))}
                        className="h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-devanagari"
                      >
                        {cand.profileName}: {cand.output}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Optional reviewer note (e.g., confirmed against scanned prescription)..."
                    aria-label="Reviewer note"
                    value={currentNote}
                    onChange={(e) => setDraftNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    className="flex-1 h-9 px-3 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingId === item.id}
                      onClick={() => handleDecision(item, 'approved')}
                      className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] text-white"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={savingId === item.id}
                      onClick={() => handleDecision(item, 'unresolved')}
                      className="h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
                    >
                      Mark Unresolved
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
