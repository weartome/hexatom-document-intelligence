import React, { useCallback, useEffect, useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import type { ConversionResult, ReviewItem } from '../converter/types';
import type { WorkbenchSample } from '../fixtures/samples';
import { ApiCliDocsView } from './components/ApiCliDocsView';
import { BatchWorkspace } from './components/BatchWorkspace';
import { ConverterWorkbench } from './components/ConverterWorkbench';
import { DocumentStudioView } from './components/DocumentStudioView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HistoryView } from './components/HistoryView';
import { MappingProfilesView } from './components/MappingProfilesView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { UI_COPY, type UiLang } from './i18n';
import { fetchHistory, fetchReviewQueue, fetchSamples, type HistorySummary } from './services/api';

type ActiveView = 'converter' | 'studio' | 'batch' | 'profiles' | 'review' | 'history' | 'docs' | 'not-found';
type ThemeMode = 'system' | 'light' | 'dark';

function resolveInitialView(): ActiveView {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/converter') return 'converter';
  if (path === '/studio') return 'studio';
  if (path === '/batch') return 'batch';
  if (path === '/profiles') return 'profiles';
  if (path === '/review') return 'review';
  if (path === '/history') return 'history';
  if (path === '/docs') return 'docs';
  return 'not-found';
}

export default function App() {
  const [view, setView] = useState<ActiveView>(() => resolveInitialView());
  const [lang, setLang] = useState<UiLang>('en');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('hexatome_theme') as ThemeMode | null;
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [samples, setSamples] = useState<WorkbenchSample[]>([]);
  const [sourceText, setSourceText] = useState('');
  const [filename, setFilename] = useState('pasted-input.txt');
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [history, setHistory] = useState<HistorySummary[]>([]);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);

  const t = UI_COPY[lang];

  // Apply three-state theme cleanly
  useEffect(() => {
    const apply = () => {
      const isDark =
        theme === 'dark' ||
        (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', isDark);
    };
    apply();
    try {
      localStorage.setItem('hexatome_theme', theme);
    } catch {}
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const refreshHistory = useCallback(() => {
    fetchHistory().then(setHistory).catch(() => {});
  }, []);

  const refreshReview = useCallback(() => {
    fetchReviewQueue().then(setReviewItems).catch(() => {});
  }, []);

  useEffect(() => {
    fetchSamples().then(setSamples).catch(() => {});
    refreshHistory();
    refreshReview();
  }, [refreshHistory, refreshReview]);

  const navigate = (next: ActiveView) => {
    setView(next);
    setMobileMenuOpen(false);
    const urlPath = next === 'converter' ? '/' : `/${next}`;
    if (window.location.pathname !== urlPath && next !== 'not-found') {
      window.history.pushState({}, '', urlPath);
    }
    if (next === 'history') refreshHistory();
    if (next === 'review') refreshReview();
  };

  useEffect(() => {
    const onPop = () => setView(resolveInitialView());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const pendingReviewCount = reviewItems.filter((i) => i.decision === 'pending').length;

  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'converter', label: t.navConverter },
    { id: 'studio', label: t.navStudio },
    { id: 'batch', label: t.navBatch },
    { id: 'profiles', label: t.navProfiles },
    { id: 'review', label: pendingReviewCount > 0 ? `${t.navReview} (${pendingReviewCount})` : t.navReview },
    { id: 'history', label: t.navHistory },
    { id: 'docs', label: t.navDocs },
  ];

  const isDarkEffective =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <ErrorBoundary>
      <div className="min-h-[100dvh] flex flex-col bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]">
        {/* Top Bar Contract: 1 row, 3 clean zones */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#191C1A]/95 backdrop-blur-xs border-b border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3 lg:gap-5">
            {/* Zone 1: Single-element Brand Wordmark */}
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('converter');
              }}
              className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-[#181B18] dark:text-[#ECEEEB] whitespace-nowrap shrink-0"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
                className="text-[#1B5E3F] dark:text-[#3A9668] shrink-0"
              >
                <polygon
                  points="12,2 21,7 21,17 12,22 3,17 3,7"
                  stroke="currentColor"
                  strokeWidth="2"
                  fill="currentColor"
                  fillOpacity="0.12"
                />
                <circle cx="12" cy="12" r="3" fill="currentColor" />
              </svg>
              <span>Hexatom</span>
            </a>

            {/* Zone 2: Concise single-line navigation links */}
            <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-4 xl:gap-6 text-[13px] xl:text-sm font-medium min-w-0">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  aria-current={view === item.id ? 'page' : undefined}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    view === item.id
                      ? 'border-[#1B5E3F] dark:border-[#3A9668] text-[#181B18] dark:text-[#ECEEEB]'
                      : 'border-transparent text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            {/* Zone 3: Compact utility action controls + Mobile Menu trigger */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
                aria-label={lang === 'en' ? 'Switch interface to Hindi' : 'Switch interface to English'}
                className="h-9 px-2.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] whitespace-nowrap"
              >
                {lang === 'en' ? 'हिन्दी' : 'English'}
              </button>
              {/* Clear Light / Dark Mode Switcher */}
              <div
                role="group"
                aria-label="Theme mode"
                className="inline-flex items-center p-0.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F1F2EE] dark:bg-[#222623]"
              >
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  aria-pressed={!isDarkEffective}
                  className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                    !isDarkEffective
                      ? 'bg-white text-[#181B18] shadow-xs'
                      : 'text-[#9CA59E] hover:text-[#ECEEEB]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{lang === 'hi' ? 'लाइट' : 'Light'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  aria-pressed={isDarkEffective}
                  className={`inline-flex items-center gap-1 h-8 px-2 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                    isDarkEffective
                      ? 'bg-[#191C1A] text-[#ECEEEB] shadow-xs'
                      : 'text-[#525A54] hover:text-[#181B18]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{lang === 'hi' ? 'डार्क' : 'Dark'}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                className="lg:hidden h-10 w-10 inline-flex items-center justify-center rounded-sm border border-[#E0E3DC] dark:border-[#2D322E]"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Real Mobile Navigation Drawer */}
          {mobileMenuOpen && (
            <nav
              aria-label="Mobile navigation"
              className="lg:hidden border-t border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] px-4 py-3 space-y-1"
            >
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full text-left h-11 px-3 rounded-sm text-sm font-medium transition-colors ${
                    view === item.id
                      ? 'bg-[#F1F2EE] dark:bg-[#222623] text-[#1B5E3F] dark:text-[#3A9668]'
                      : 'text-[#181B18] dark:text-[#ECEEEB]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <div className="pt-2 mt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex-1 h-10 text-xs font-medium rounded-sm border ${
                    !isDarkEffective
                      ? 'border-[#1B5E3F] bg-[#F1F2EE] text-[#181B18]'
                      : 'border-[#2D322E] text-[#9CA59E]'
                  }`}
                >
                  {lang === 'hi' ? 'लाइट मोड' : 'Light Mode'}
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex-1 h-10 text-xs font-medium rounded-sm border ${
                    isDarkEffective
                      ? 'border-[#3A9668] bg-[#222623] text-[#ECEEEB]'
                      : 'border-[#E0E3DC] text-[#525A54]'
                  }`}
                >
                  {lang === 'hi' ? 'डार्क मोड' : 'Dark Mode'}
                </button>
              </div>
            </nav>
          )}
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
          {view === 'converter' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="space-y-0.5">
                  <h1 className="text-xl font-semibold tracking-tight text-[#181B18] dark:text-[#ECEEEB]">
                    {t.brandSub}
                  </h1>
                  <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
                    Legacy Text Recovery &amp; Unicode Conversion Studio · RTF, DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi, Access (.mdb), Excel &amp; SQLite
                  </p>
                </div>
                <span className="text-xs font-medium text-[#1B6B46] dark:text-[#48B07E]">{t.localPrivate}</span>
              </div>

              <ConverterWorkbench
                lang={lang}
                samples={samples}
                result={result}
                sourceText={sourceText}
                filename={filename}
                onSourceChange={(txt, name) => {
                  setSourceText(txt);
                  if (name) setFilename(name);
                }}
                onResultChange={(res) => {
                  setResult(res);
                  refreshHistory();
                }}
                onReviewQueueUpdated={refreshReview}
              />
            </div>
          )}

          {view === 'studio' && <DocumentStudioView lang={lang} />}
          {view === 'batch' && <BatchWorkspace lang={lang} />}
          {view === 'profiles' && <MappingProfilesView lang={lang} />}
          {view === 'review' && (
            <ReviewQueueView lang={lang} items={reviewItems} onRefresh={refreshReview} />
          )}
          {view === 'history' && (
            <HistoryView
              lang={lang}
              items={history}
              onRefresh={refreshHistory}
              onReopen={(full) => {
                setSourceText(full.rawInput);
                setFilename(full.metadata.filename);
                setResult(full);
                navigate('converter');
              }}
            />
          )}
          {view === 'docs' && <ApiCliDocsView lang={lang} />}
          {view === 'not-found' && (
            <div className="max-w-md mx-auto my-16 p-6 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md space-y-3 text-center">
              <h1 className="text-lg font-semibold">404 — Page not found</h1>
              <p className="text-sm text-[#525A54] dark:text-[#9CA59E]">
                The requested workbench route does not exist.
              </p>
              <button
                type="button"
                onClick={() => navigate('converter')}
                className="h-10 px-4 text-xs font-medium rounded-md bg-[#1B5E3F] text-white hover:bg-[#144830]"
              >
                Return to Converter
              </button>
            </div>
          )}
        </main>

        {/* Quiet Privacy & Provenance Footer */}
        <footer className="border-t border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] mt-auto">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#525A54] dark:text-[#9CA59E]">
            <span>{t.privacyFooter}</span>
            <span>&copy; {new Date().getFullYear()} Hexatom Document Intelligence</span>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
