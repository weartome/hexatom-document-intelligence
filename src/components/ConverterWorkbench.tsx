import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Binary,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Eraser,
  FileText,
  FileUp,
  Info,
  Keyboard,
  Languages,
  Replace,
  ScanText,
  Search,
  SlidersHorizontal,
  Stamp,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_LEGACY_SCRUB_OPTIONS,
  scrubLegacyDocument,
  type LegacyScrubOptions,
} from '../../converter/tools/legacy-scrubber';
import type {
  ConversionMode,
  ConversionResult,
  LegacyFontProfileId,
  SourceEncodingOption,
  TextRun,
} from '../../converter/types';
import type { WorkbenchSample } from '../../fixtures/samples';
import { useKeyboardShortcuts, type KeyboardShortcutBinding } from '../hooks/useKeyboardShortcuts';
import { UI_COPY, type UiLang } from '../i18n';
import { convertFileApi, convertTextApi, downloadExportApi } from '../services/api';
import { EncodingAutoDetectBanner } from './EncodingAutoDetectBanner';
import { SideBySideDiffViewer } from './SideBySideDiffViewer';
import { WorkbenchDetectLanguagePanel } from './WorkbenchDetectLanguagePanel';
import { WorkbenchEncodingDebuggerPanel } from './WorkbenchEncodingDebuggerPanel';
import { WorkbenchFindReplacePanel } from './WorkbenchFindReplacePanel';
import { WorkbenchOcrPanel } from './WorkbenchOcrPanel';
import { WorkbenchPdfExportPanel } from './WorkbenchPdfExportPanel';
import { WorkbenchScrubPanel } from './WorkbenchScrubPanel';

interface Props {
  lang: UiLang;
  samples: WorkbenchSample[];
  result: ConversionResult | null;
  sourceText: string;
  filename: string;
  onSourceChange: (text: string, filename?: string) => void;
  onResultChange: (res: ConversionResult | null) => void;
  onReviewQueueUpdated: () => void;
}

type InputTab = 'paste' | 'upload' | 'samples';
type OutputTab = 'clean' | 'diff' | 'original' | 'extracted' | 'comparison' | 'structured' | 'warnings';

function statusTextColor(status: string): string {
  if (status === 'completed' || status === 'decoded' || status === 'preserved') {
    return 'text-[#1B6B46] dark:text-[#48B07E]';
  }
  if (status === 'warning' || status === 'review_required' || status === 'ambiguous' || status === 'partially_decoded') {
    return 'text-[#945B00] dark:text-[#E0A038]';
  }
  if (status === 'failed' || status === 'unsupported' || status === 'malformed') {
    return 'text-[#B42318] dark:text-[#F06A60]';
  }
  return 'text-[#525A54] dark:text-[#9CA59E]';
}

function formatCodePoint(ch: string): { codePoint: string; utf8Hex: string } {
  const cp = ch.codePointAt(0) ?? 0;
  const codePoint = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
  const bytes = new TextEncoder().encode(ch);
  const utf8Hex = Array.from(bytes)
    .map((b) => '0x' + b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
  return { codePoint, utf8Hex };
}

export const ConverterWorkbench: React.FC<Props> = ({
  lang,
  samples,
  result,
  sourceText,
  filename,
  onSourceChange,
  onResultChange,
  onReviewQueueUpdated,
}) => {
  const t = UI_COPY[lang];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [inputTab, setInputTab] = useState<InputTab>('paste');
  const [outputTab, setOutputTab] = useState<OutputTab>('clean');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawFileBytes, setRawFileBytes] = useState<Uint8Array | null>(null);
  const [rawFileLabel, setRawFileLabel] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Conversion settings
  const [sourceEncoding, setSourceEncoding] = useState<SourceEncodingOption>('auto');
  const [legacyFont, setLegacyFont] = useState<LegacyFontProfileId>('auto');
  const [mode, setMode] = useState<ConversionMode>('strict');
  const [normalizeUnicode, setNormalizeUnicode] = useState(true);
  const [preserveLineBreaks, setPreserveLineBreaks] = useState(true);
  const [preserveSymbolRuns, setPreserveSymbolRuns] = useState(true);
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);

  // UI states
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRun, setSelectedRun] = useState<TextRun | null>(null);
  const [inspectedCharIdx, setInspectedCharIdx] = useState<number>(0);

  // Utility panels: Shortcuts, Detect Language, OCR, Find & Replace, Encoding Debugger, Scrubber, PDF
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [detectLangPanelOpen, setDetectLangPanelOpen] = useState(false);
  const [ocrPanelOpen, setOcrPanelOpen] = useState(false);
  const [findReplacePanelOpen, setFindReplacePanelOpen] = useState(false);
  const [encodingDebuggerOpen, setEncodingDebuggerOpen] = useState(false);
  const [scrubPanelOpen, setScrubPanelOpen] = useState(false);
  const [pdfPanelOpen, setPdfPanelOpen] = useState(false);
  const [autoCleanBeforeConvert, setAutoCleanBeforeConvert] = useState(false);
  const [scrubOptions, setScrubOptions] = useState<LegacyScrubOptions>({ ...DEFAULT_LEGACY_SCRUB_OPTIONS });
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const detectedAnomalyCount = useMemo(() => {
    const activeTarget = result?.convertedText || sourceText;
    if (!activeTarget || activeTarget.length > 500_000) return 0;
    return scrubLegacyDocument(activeTarget, scrubOptions).totalRemoved;
  }, [result?.convertedText, sourceText, scrubOptions]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [exportMenuOpen]);

  const handleConvert = async (
    overrideText?: string,
    overrideFilename?: string,
    overrideFormat?: 'rtf' | 'txt' | 'csv',
    overrideLegacyFont?: LegacyFontProfileId,
    overrideEncoding?: SourceEncodingOption
  ) => {
    setErrorMsg(null);
    setSelectedRun(null);
    const effectiveLegacyFont = overrideLegacyFont ?? legacyFont;
    const effectiveSourceEncoding = overrideEncoding ?? sourceEncoding;

    if (inputTab === 'upload' && selectedFile && !overrideText) {
      setLoading(true);
      try {
        const res = await convertFileApi(selectedFile, {
          sourceEncoding: effectiveSourceEncoding,
          legacyFont: effectiveLegacyFont,
          mode,
          normalizeUnicode,
          preserveLineBreaks,
          preserveSymbolRuns,
        });
        onSourceChange(res.rawInput, res.metadata.filename);
        onResultChange(res);
        setOutputTab('clean');
        onReviewQueueUpdated();
        showToast(`Converted ${res.metadata.filename}`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    let textToConvert = overrideText ?? sourceText;
    if (!textToConvert.trim()) {
      setErrorMsg('Please paste text, upload a file, or select a sample document first.');
      return;
    }

    let preScrubRemoved = 0;
    if (autoCleanBeforeConvert) {
      const scrubbed = scrubLegacyDocument(textToConvert, scrubOptions);
      if (scrubbed.changed) {
        textToConvert = scrubbed.cleanedText;
        preScrubRemoved = scrubbed.totalRemoved;
        onSourceChange(textToConvert, overrideFilename ?? filename);
      }
    }

    setLoading(true);
    try {
      const res = await convertTextApi({
        source: textToConvert,
        sourceFormat: overrideFormat ?? 'auto',
        sourceEncoding: effectiveSourceEncoding,
        legacyFont: effectiveLegacyFont,
        mode,
        normalizeUnicode,
        preserveLineBreaks,
        preserveSymbolRuns,
        filename: overrideFilename ?? filename ?? 'pasted-input.txt',
        isBrowserPaste: inputTab === 'paste' && !overrideFilename,
        saveHistory: true,
      });
      onResultChange(res);
      setOutputTab('clean');
      onReviewQueueUpdated();
      showToast(
        preScrubRemoved > 0
          ? `Pre-cleaned ${preScrubRemoved} artifacts & converted (${res.metadata.durationMs} ms)`
          : `Conversion complete (${res.metadata.durationMs} ms)`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSample = async (sample: WorkbenchSample) => {
    onSourceChange(sample.content, sample.filename);
    setSelectedFile(null);
    setRawFileBytes(null);
    setRawFileLabel(null);
    setInputTab('paste');
    await handleConvert(sample.content, sample.filename, sample.format);
  };

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setRawFileLabel(file.name);
    setErrorMsg(null);
    setInputTab('upload');
    void file
      .arrayBuffer()
      .then((buf) => {
        setRawFileBytes(new Uint8Array(buf));
      })
      .catch(() => {
        setRawFileBytes(null);
      });
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Clipboard access unavailable in this browser context.');
    }
  };

  const handleClear = () => {
    onSourceChange('', 'pasted-input.txt');
    setSelectedFile(null);
    setRawFileBytes(null);
    setRawFileLabel(null);
    onResultChange(null);
    setSelectedRun(null);
    setErrorMsg(null);
    setExportMenuOpen(false);
    showToast('Cleared input and results');
  };

  const handleExport = async (
    fmt: 'docx' | 'txt' | 'csv' | 'html' | 'json' | 'jsonl' | 'xlsx' | 'report'
  ) => {
    if (!result) return;
    setExportMenuOpen(false);
    try {
      await downloadExportApi(result, fmt);
      showToast(`Exported .${fmt === 'report' ? 'json (audit)' : fmt}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const shortcutBindings: KeyboardShortcutBinding[] = [
    {
      id: 'convert',
      label: 'Convert Document',
      keysDisplay: 'Ctrl + Enter',
      description: 'Run the 7-stage deterministic conversion pipeline on the active input.',
      allowInInput: true,
      match: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'Enter',
      action: () => {
        if (!loading) void handleConvert();
      },
    },
    {
      id: 'clear',
      label: 'Clear Workbench',
      keysDisplay: 'Ctrl + Backspace',
      description: 'Clear source text, selected file, and conversion output.',
      allowInInput: true,
      match: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'Backspace',
      action: handleClear,
    },
    {
      id: 'copy-output',
      label: 'Copy Clean Unicode',
      keysDisplay: 'Ctrl + Shift + C',
      description: 'Copy converted Unicode text directly to clipboard.',
      allowInInput: true,
      match: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c',
      action: () => {
        if (result?.convertedText) {
          void handleCopy(result.convertedText);
          showToast('Copied Unicode via shortcut');
        }
      },
    },
    {
      id: 'export-menu',
      label: 'Open Export Result Menu',
      keysDisplay: 'Ctrl + S',
      description: 'Open the Export Result menu (.docx, .txt, .csv, .xlsx, .html).',
      allowInInput: true,
      match: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's',
      action: () => {
        if (result) setExportMenuOpen((v) => !v);
      },
    },
    {
      id: 'find-replace',
      label: 'Find & Replace Ligatures',
      keysDisplay: 'Ctrl + H',
      description: 'Open Find & Replace to fix broken ligatures and legacy mapping errors.',
      allowInInput: true,
      match: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'h',
      action: () => {
        setFindReplacePanelOpen((v) => !v);
        setEncodingDebuggerOpen(false);
        setDetectLangPanelOpen(false);
        setOcrPanelOpen(false);
        setScrubPanelOpen(false);
        setPdfPanelOpen(false);
        setShortcutsOpen(false);
      },
    },
    {
      id: 'help',
      label: 'Toggle Shortcuts Manager',
      keysDisplay: '?',
      description: 'Show or hide the Keyboard Shortcut Manager panel.',
      allowInInput: false,
      match: (e) => e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey,
      action: () => setShortcutsOpen((v) => !v),
    },
    {
      id: 'escape',
      label: 'Close Open Panels',
      keysDisplay: 'Esc',
      description: 'Dismiss open shortcut, find/replace, debugger, scrubber, PDF, or export menus.',
      allowInInput: true,
      match: (e) =>
        e.key === 'Escape' &&
        (shortcutsOpen ||
          exportMenuOpen ||
          detectLangPanelOpen ||
          ocrPanelOpen ||
          findReplacePanelOpen ||
          encodingDebuggerOpen ||
          scrubPanelOpen ||
          pdfPanelOpen),
      action: () => {
        setShortcutsOpen(false);
        setExportMenuOpen(false);
        setDetectLangPanelOpen(false);
        setOcrPanelOpen(false);
        setFindReplacePanelOpen(false);
        setEncodingDebuggerOpen(false);
        setScrubPanelOpen(false);
        setPdfPanelOpen(false);
      },
    },
  ];

  useKeyboardShortcuts(shortcutBindings, shortcutsEnabled);

  const visibleRuns = useMemo(
    () => (result ? result.runs.filter((r) => r.scriptClass !== 'control') : []),
    [result]
  );

  const filteredRuns = useMemo(() => {
    if (!searchQuery.trim()) return visibleRuns;
    const q = searchQuery.toLowerCase();
    return visibleRuns.filter(
      (r) =>
        r.extractedText.toLowerCase().includes(q) ||
        r.convertedText.toLowerCase().includes(q) ||
        r.sourceFontName.toLowerCase().includes(q)
    );
  }, [visibleRuns, searchQuery]);

  const inspectedChars = useMemo(() => {
    if (!selectedRun) return [];
    return Array.from(selectedRun.convertedText).slice(0, 64);
  }, [selectedRun]);

  const activeChar = inspectedChars[inspectedCharIdx] ?? inspectedChars[0] ?? '';
  const activeCharMeta = activeChar ? formatCodePoint(activeChar) : null;

  return (
    <div className="space-y-5">
      {/* Quick sample bar for immediate zero-friction evaluation */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#525A54] dark:text-[#9CA59E]">
          <span className="font-semibold text-[#181B18] dark:text-[#ECEEEB] mr-1">Quick fixtures:</span>
          {samples.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleLoadSample(s)}
              className="h-8 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] dark:hover:border-[#3A9668] hover:text-[#1B5E3F] dark:hover:text-[#48B07E] transition-colors whitespace-nowrap"
            >
              {s.category === 'clinical-rtf'
                ? 'Load Medical RTF Sample'
                : s.category === 'international-myanmar'
                ? 'Myanmar Zawgyi Sample'
                : s.category === 'mixed-csv'
                ? 'Mixed-Encoding CSV'
                : 'Unsupported Font RTF'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {toastMsg && (
            <span role="status" className="text-xs font-medium text-[#1B6B46] dark:text-[#48B07E]">
              {toastMsg}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setDetectLangPanelOpen((v) => !v);
              setOcrPanelOpen(false);
              setFindReplacePanelOpen(false);
              setEncodingDebuggerOpen(false);
              setScrubPanelOpen(false);
              setPdfPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={detectLangPanelOpen}
            data-testid="workbench-detect-lang-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              detectLangPanelOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <Languages className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Detect Language</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFindReplacePanelOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setOcrPanelOpen(false);
              setEncodingDebuggerOpen(false);
              setScrubPanelOpen(false);
              setPdfPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={findReplacePanelOpen}
            data-testid="workbench-find-replace-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              findReplacePanelOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <Replace className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Find &amp; Replace</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEncodingDebuggerOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setOcrPanelOpen(false);
              setFindReplacePanelOpen(false);
              setScrubPanelOpen(false);
              setPdfPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={encodingDebuggerOpen}
            data-testid="workbench-encoding-debugger-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              encodingDebuggerOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <Binary className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Encoding Debugger</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setOcrPanelOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setFindReplacePanelOpen(false);
              setEncodingDebuggerOpen(false);
              setScrubPanelOpen(false);
              setPdfPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={ocrPanelOpen}
            data-testid="workbench-ocr-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              ocrPanelOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <ScanText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Image OCR</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScrubPanelOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setOcrPanelOpen(false);
              setFindReplacePanelOpen(false);
              setEncodingDebuggerOpen(false);
              setPdfPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={scrubPanelOpen}
            data-testid="workbench-scrub-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              scrubPanelOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Scrub &amp; Clean</span>
            {detectedAnomalyCount > 0 && (
              <span
                className={`px-1.5 py-0.5 text-[10px] font-mono rounded-xs tabular-nums ${
                  scrubPanelOpen
                    ? 'bg-white/20 text-white'
                    : 'bg-[#945B00]/15 text-[#945B00] dark:text-[#E0A038]'
                }`}
              >
                {detectedAnomalyCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setPdfPanelOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setOcrPanelOpen(false);
              setFindReplacePanelOpen(false);
              setEncodingDebuggerOpen(false);
              setScrubPanelOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={pdfPanelOpen}
            data-testid="workbench-pdf-toggle"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap ${
              pdfPanelOpen
                ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
            }`}
          >
            <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShortcutsOpen((v) => !v);
              setDetectLangPanelOpen(false);
              setOcrPanelOpen(false);
              setFindReplacePanelOpen(false);
              setEncodingDebuggerOpen(false);
              setScrubPanelOpen(false);
              setPdfPanelOpen(false);
            }}
            aria-expanded={shortcutsOpen}
            data-testid="shortcuts-manager-toggle"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#525A54] dark:text-[#9CA59E] hover:border-[#1B5E3F] hover:text-[#181B18] dark:hover:text-[#ECEEEB] transition-colors whitespace-nowrap"
          >
            <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Shortcuts</span>
            <kbd className="hidden sm:inline px-1 py-0.5 text-[10px] font-mono rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
              ?
            </kbd>
          </button>
        </div>
      </div>

      {/* Find & Replace Panel (Legacy Mapping Errors & Missing Ligatures) */}
      {findReplacePanelOpen && (
        <WorkbenchFindReplacePanel
          sourceText={sourceText}
          convertedText={result?.convertedText ?? null}
          onUpdateSourceText={(updated, summary) => {
            setSelectedFile(null);
            setRawFileBytes(null);
            setRawFileLabel(null);
            onSourceChange(updated, filename);
            showToast(summary);
          }}
          onUpdateConvertedText={(updated, summary) => {
            if (result) {
              onResultChange({ ...result, convertedText: updated });
              showToast(summary);
            }
          }}
          onLoadBrokenLigatureSample={(sampleText, sampleName) => {
            setSelectedFile(null);
            setRawFileBytes(null);
            setRawFileLabel(null);
            setInputTab('paste');
            onSourceChange(sampleText, sampleName);
            showToast(`Loaded ${sampleName}`);
          }}
          onClose={() => setFindReplacePanelOpen(false)}
        />
      )}

      {/* Encoding Debugger Panel (Raw Byte-Stream Hex View + Decoded Text) */}
      {encodingDebuggerOpen && (
        <WorkbenchEncodingDebuggerPanel
          rawFileBytes={rawFileBytes}
          rawFileName={rawFileLabel ?? selectedFile?.name ?? filename}
          sourceText={sourceText}
          sourceEncoding={sourceEncoding}
          onLoadProbeBytes={(bytes, label) => {
            setRawFileBytes(bytes);
            setRawFileLabel(label);
            showToast(`Loaded ${bytes.length}-byte diagnostic probe (${label})`);
          }}
          onSelectEncoding={(enc) => {
            setSourceEncoding(enc);
            showToast(`Workbench source encoding set to ${enc}`);
          }}
          onClose={() => setEncodingDebuggerOpen(false)}
        />
      )}

      {/* Heuristic Language & Encoding Detection Utility Panel */}
      {detectLangPanelOpen && (
        <WorkbenchDetectLanguagePanel
          sourceText={sourceText}
          sourceEncoding={sourceEncoding}
          selectedProfile={legacyFont}
          onLoadSampleProbe={(sampleText, sampleName) => {
            setSelectedFile(null);
            setInputTab('paste');
            onSourceChange(sampleText, sampleName);
            showToast(`Loaded ${sampleName} for language heuristic analysis`);
          }}
          onApplyRecommendation={(profile, encoding) => {
            setLegacyFont(profile);
            if (encoding) setSourceEncoding(encoding);
            showToast(`Applied recommended mapping: ${profile}`);
          }}
          onApplyAndConvert={(profile, encoding) => {
            setLegacyFont(profile);
            if (encoding) setSourceEncoding(encoding);
            void handleConvert(undefined, undefined, undefined, profile, encoding);
          }}
          onClose={() => setDetectLangPanelOpen(false)}
        />
      )}

      {/* Legacy Document Image OCR & Auto-Conversion Panel */}
      {ocrPanelOpen && (
        <WorkbenchOcrPanel
          legacyFont={legacyFont}
          mode={mode}
          onTextExtracted={(extracted, outFilename) => {
            onSourceChange(extracted, outFilename);
            setSelectedFile(null);
            setInputTab('paste');
            setOcrPanelOpen(false);
            showToast(`Loaded OCR text from ${outFilename}`);
          }}
          onConverted={(extracted, outFilename, conversionResult, ocrSummary) => {
            onSourceChange(extracted, outFilename);
            setSelectedFile(null);
            setInputTab('paste');
            onResultChange(conversionResult);
            setOutputTab('clean');
            onReviewQueueUpdated();
            showToast(ocrSummary);
          }}
          onClose={() => setOcrPanelOpen(false)}
        />
      )}

      {/* Document Scrubber & Cleaner Panel (Pre / Post Conversion) */}
      {scrubPanelOpen && (
        <WorkbenchScrubPanel
          sourceText={sourceText}
          convertedText={result?.convertedText ?? null}
          autoCleanBeforeConvert={autoCleanBeforeConvert}
          scrubOptions={scrubOptions}
          onScrubOptionsChange={setScrubOptions}
          onAutoCleanChange={setAutoCleanBeforeConvert}
          onApplyCleanSource={(cleaned, summary) => {
            onSourceChange(cleaned, filename);
            showToast(
              summary.changed
                ? `Scrubbed source input (${summary.totalRemoved} items removed)`
                : 'Source input is already clean'
            );
          }}
          onApplyCleanConverted={(cleaned, summary) => {
            if (result) {
              onResultChange({ ...result, convertedText: cleaned });
              showToast(
                summary.changed
                  ? `Scrubbed converted output (${summary.totalRemoved} items removed)`
                  : 'Converted output is already clean'
              );
            }
          }}
          onClose={() => setScrubPanelOpen(false)}
        />
      )}

      {/* PDF Export & Custom Watermark Panel (Raw Input or Converted Result) */}
      {pdfPanelOpen && (
        <WorkbenchPdfExportPanel
          sourceText={sourceText}
          filename={selectedFile ? selectedFile.name : filename}
          result={result}
          onClose={() => setPdfPanelOpen(false)}
          onExported={(msg) => showToast(msg)}
        />
      )}

      {/* Keyboard Shortcut Manager Panel */}
      {shortcutsOpen && (
        <section
          aria-label="Keyboard Shortcut Manager"
          data-testid="shortcuts-manager-panel"
          className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
            <div className="flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Keyboard Shortcut Manager
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer text-[#525A54] dark:text-[#9CA59E]">
                <input
                  type="checkbox"
                  checked={shortcutsEnabled}
                  onChange={(e) => setShortcutsEnabled(e.target.checked)}
                  className="accent-[#1B5E3F]"
                />
                <span>{shortcutsEnabled ? 'Shortcuts Active' : 'Shortcuts Paused'}</span>
              </label>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts panel"
                className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {shortcutBindings
              .filter((b) => b.id !== 'escape')
              .map((b) => (
                <div
                  key={b.id}
                  className="flex items-start justify-between gap-2 p-2.5 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">{b.label}</div>
                    <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">{b.description}</div>
                  </div>
                  <kbd className="shrink-0 px-2 py-1 text-[10.5px] font-mono rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-[#181B18] dark:text-[#ECEEEB]">
                    {b.keysDisplay}
                  </kbd>
                </div>
              ))}
          </div>
        </section>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 px-4 py-3 text-sm rounded-md bg-white dark:bg-[#191C1A] border border-[#B42318] dark:border-[#F06A60] text-[#B42318] dark:text-[#F06A60]"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Spacious Workbench (Source Input + Conversion Output) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT PANEL: SOURCE INPUT (5 cols) */}
        <section
          aria-label={t.sourceHeading}
          className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              {t.sourceHeading}
            </h2>
            <span className="text-xs text-[#525A54] dark:text-[#9CA59E] truncate max-w-[220px] font-mono bg-[#F1F2EE] dark:bg-[#222623] px-2 py-0.5 rounded-xs">
              {selectedFile ? selectedFile.name : filename}
            </span>
          </div>

          {/* Input Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Input method"
            className="grid grid-cols-3 gap-1 p-1 bg-[#F1F2EE] dark:bg-[#222623] rounded-md"
          >
            {(['paste', 'upload', 'samples'] as InputTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={inputTab === tab}
                onClick={() => setInputTab(tab)}
                className={`h-8 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                  inputTab === tab
                    ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] shadow-xs'
                    : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]'
                }`}
              >
                {tab === 'paste' ? t.pasteTab : tab === 'upload' ? t.uploadTab : t.samplesTab}
              </button>
            ))}
          </div>

          {inputTab === 'paste' && (
            <div className="space-y-1.5 flex-1 flex flex-col">
              <label htmlFor="source-text-input" className="sr-only">
                Source text or raw RTF
              </label>
              <textarea
                id="source-text-input"
                value={sourceText}
                onChange={(e) => {
                  setSelectedFile(null);
                  setRawFileBytes(null);
                  setRawFileLabel(null);
                  onSourceChange(e.target.value, 'pasted-input.txt');
                }}
                placeholder="Paste raw RTF ({\rtf1...), DevLys / Kruti Dev text, Myanmar Zawgyi, or CSV rows here..."
                rows={12}
                className="w-full flex-1 min-h-[240px] p-3.5 text-xs font-mono leading-relaxed rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F] dark:focus:border-[#3A9668] resize-y"
              />
              <div className="flex items-center justify-between text-xs text-[#525A54] dark:text-[#9CA59E] tabular-nums pt-0.5">
                <span>{sourceText.length.toLocaleString()} chars</span>
                <span>{sourceText.trimStart().startsWith('{\\rtf') ? 'RTF header detected' : 'Plain text / paste'}</span>
              </div>
            </div>
          )}

          {inputTab === 'upload' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileChosen(f);
              }}
              className={`flex-1 min-h-[240px] flex flex-col items-center justify-center p-6 rounded-sm border border-dashed text-center space-y-3 transition-colors ${
                dragActive
                  ? 'border-[#1B5E3F] bg-[#F1F2EE] dark:bg-[#222623]'
                  : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
              }`}
            >
              <FileUp className="w-7 h-7 mx-auto text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#181B18] dark:text-[#ECEEEB]">
                  {selectedFile ? selectedFile.name : 'Drop a document or select from disk'}
                </p>
                <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-xs mx-auto">
                  Supports .rtf, .txt, .csv, .tsv, .json, .jsonl, .docx, .xlsx, .xls, .html, .md, .sqlite (read-only), .zip
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".rtf,.txt,.csv,.tsv,.json,.jsonl,.html,.htm,.md,.docx,.xlsx,.xls,.sqlite,.db,.zip,.pdf,.doc,.mdb"
                onChange={(e) => handleFileChosen(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 px-4 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F]"
              >
                Choose File
              </button>
              {selectedFile && (
                <p className="text-xs font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
              )}
            </div>
          )}

          {inputTab === 'samples' && (
            <div className="space-y-2 flex-1 min-h-[240px]">
              {samples.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleLoadSample(s)}
                  className="w-full text-left p-3.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] dark:hover:border-[#3A9668] bg-[#F8F8F6] dark:bg-[#121413] transition-colors space-y-1"
                >
                  <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">{s.title}</div>
                  <div className="text-xs text-[#525A54] dark:text-[#9CA59E]">{s.subtitle}</div>
                </button>
              ))}
            </div>
          )}

          {/* Live Automatic Encoding & Font Profile Detection Banner */}
          <EncodingAutoDetectBanner
            sourceText={sourceText}
            sourceEncoding={sourceEncoding}
            selectedProfile={legacyFont}
            onSelectProfile={setLegacyFont}
          />

          {/* Core Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label htmlFor="profile-select" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                {t.profileLabel}
              </label>
              <select
                id="profile-select"
                value={legacyFont}
                onChange={(e) => setLegacyFont(e.target.value as LegacyFontProfileId)}
                className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
              >
                <option value="auto">Automatic (Evidence Priority)</option>
                <option value="devlys-020">Force DevLys 020 (Provisional)</option>
                <option value="devlys-010">Force DevLys 010</option>
                <option value="kruti-dev-010">Force Kruti Dev 010</option>
                <option value="myanmar-zawgyi">Force Myanmar Zawgyi</option>
                <option value="unicode-myanmar">Force Unicode Myanmar</option>
                <option value="unicode-devanagari">Force Unicode Devanagari</option>
                <option value="preeti-nepali">Force Preeti (Nepali)</option>
                <option value="english-ascii">Force English / Latin</option>
                <option value="preserve-raw">Preserve Raw (No Remap)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="encoding-select" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
                {t.encodingLabel}
              </label>
              <select
                id="encoding-select"
                value={sourceEncoding}
                onChange={(e) => setSourceEncoding(e.target.value as SourceEncodingOption)}
                className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
              >
                <option value="auto">Auto (BOM / UTF-8 / Win-1252)</option>
                <option value="utf-8">UTF-8</option>
                <option value="windows-1252">Windows-1252 (CP1252)</option>
                <option value="utf-16le">UTF-16 LE</option>
                <option value="utf-16be">UTF-16 BE</option>
                <option value="ascii">US-ASCII</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="mode-select" className="block text-xs font-medium text-[#525A54] dark:text-[#9CA59E]">
              {t.modeLabel}
            </label>
            <select
              id="mode-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as ConversionMode)}
              className="w-full h-10 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
            >
              <option value="strict">{t.strictMode}</option>
              <option value="readability">{t.readabilityMode}</option>
            </select>
          </div>

          {/* Collapsible Advanced Options */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvancedSettings((v) => !v)}
              aria-expanded={showAdvancedSettings}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              {showAdvancedSettings ? 'Hide normalization options' : 'Normalization & safety options'}
            </button>
            {showAdvancedSettings && (
              <div className="mt-2.5 pt-2.5 border-t border-[#E0E3DC] dark:border-[#2D322E] space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={normalizeUnicode}
                    onChange={(e) => setNormalizeUnicode(e.target.checked)}
                    className="accent-[#1B5E3F]"
                  />
                  <span>Apply Unicode NFC normalization</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preserveLineBreaks}
                    onChange={(e) => setPreserveLineBreaks(e.target.checked)}
                    className="accent-[#1B5E3F]"
                  />
                  <span>Preserve original line &amp; medication row boundaries</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preserveSymbolRuns}
                    onChange={(e) => setPreserveSymbolRuns(e.target.checked)}
                    className="accent-[#1B5E3F]"
                  />
                  <span>Preserve Wingdings &amp; dosage markers for manual review</span>
                </label>
              </div>
            )}
          </div>

          {/* Primary Action */}
          <div className="flex items-center gap-2.5 pt-1 mt-auto">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleConvert()}
              className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 text-sm font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <span>{loading ? t.converting : t.convertAction}</span>
              {shortcutsEnabled && (
                <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-mono rounded-xs bg-white/15 text-white/90">
                  Ctrl+↵
                </kbd>
              )}
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 h-11 px-4 text-sm font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:border-[#525A54] transition-colors whitespace-nowrap"
            >
              <span>{t.clearAction}</span>
              {shortcutsEnabled && (
                <kbd className="hidden sm:inline px-1 py-0.5 text-[10px] font-mono rounded-xs bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]">
                  Ctrl+⌫
                </kbd>
              )}
            </button>
          </div>
        </section>

        {/* RIGHT PANEL: THREE-WAY RESULTS & FORENSIC INSPECTORS (7 cols) */}
        <section
          aria-label={t.resultsHeading}
          className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4 min-w-0 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              {t.resultsHeading}
            </h2>
            {result && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => handleCopy(result.convertedText)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] hover:border-[#1B5E3F] dark:hover:border-[#3A9668] font-medium transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#1B6B46] dark:text-[#48B07E]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? t.copiedAction : t.copyAction}
                </button>

                {/* Primary Global Export Result Dropdown (.docx, .txt, .csv & full formats) */}
                <div ref={exportMenuRef} className="relative">
                  <button
                    type="button"
                    data-testid="global-export-result-btn"
                    aria-haspopup="menu"
                    aria-expanded={exportMenuOpen}
                    onClick={() => setExportMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white font-medium transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Export Result</span>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  {exportMenuOpen && (
                    <div
                      role="menu"
                      data-testid="global-export-result-menu"
                      className="absolute right-0 mt-1.5 w-60 rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] shadow-lg py-1.5 z-30"
                    >
                      <div className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-[#525A54] dark:text-[#9CA59E]">
                        Primary Downloads
                      </div>
                      {(
                        [
                          ['docx', 'Word Document (.docx)', 'UTF-8 / Devanagari OpenXML'],
                          ['txt', 'Plain Unicode (.txt)', 'Clean converted text'],
                          ['csv', 'Structured Runs (.csv)', 'Excel UTF-8 BOM table'],
                        ] as const
                      ).map(([fmt, label, sub]) => (
                        <button
                          key={fmt}
                          type="button"
                          role="menuitem"
                          onClick={() => handleExport(fmt)}
                          className="w-full text-left px-3 py-2 hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors flex items-center justify-between gap-2"
                        >
                          <div>
                            <div className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">{label}</div>
                            <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">{sub}</div>
                          </div>
                          <span className="font-mono text-[10.5px] uppercase text-[#1B5E3F] dark:text-[#48B07E]">
                            .{fmt}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuOpen(false);
                          setPdfPanelOpen(true);
                          setScrubPanelOpen(false);
                          setShortcutsOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                            PDF Document (.pdf)
                          </div>
                          <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                            Converted or raw + custom watermark
                          </div>
                        </div>
                        <span className="font-mono text-[10.5px] uppercase text-[#1B5E3F] dark:text-[#48B07E]">
                          .PDF
                        </span>
                      </button>
                      <div className="my-1 border-t border-[#E0E3DC] dark:border-[#2D322E]" />
                      <div className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-[#525A54] dark:text-[#9CA59E]">
                        Additional Formats
                      </div>
                      {(
                        [
                          ['html', 'HTML Document (.html)'],
                          ['xlsx', 'Excel Workbook (.xlsx)'],
                          ['json', 'Structured JSON (.json)'],
                          ['report', 'Audit Manifest (.json)'],
                        ] as const
                      ).map(([fmt, label]) => (
                        <button
                          key={fmt}
                          type="button"
                          role="menuitem"
                          onClick={() => handleExport(fmt)}
                          className="w-full text-left px-3 py-1.5 text-xs text-[#181B18] dark:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623] transition-colors"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Output Tabs */}
          <div
            role="tablist"
            aria-label="Output views"
            className="flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {(
              [
                ['clean', t.tabClean],
                ['diff', 'Side-by-Side Diff'],
                ['original', t.tabOriginal],
                ['extracted', t.tabExtracted],
                ['comparison', t.tabComparison],
                ['structured', t.tabStructured],
                ['warnings', `${t.tabWarnings} (${result?.warnings.length ?? 0})`],
              ] as Array<[OutputTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={outputTab === key}
                onClick={() => setOutputTab(key)}
                className={`h-8 px-3 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  outputTab === key
                    ? 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                    : 'text-[#525A54] dark:text-[#9CA59E] bg-[#F1F2EE]/70 dark:bg-[#222623]/70 hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {!result ? (
            <div className="flex-1 min-h-[360px] flex flex-col items-center justify-center py-12 px-6 text-center space-y-2.5 border border-dashed border-[#E0E3DC] dark:border-[#2D322E] rounded-sm bg-[#F8F8F6] dark:bg-[#121413]">
              <FileText className="w-8 h-8 mx-auto text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
              <p className="text-sm font-medium text-[#181B18] dark:text-[#ECEEEB]">
                {t.emptyResultsTitle}
              </p>
              <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-md mx-auto leading-relaxed">
                {t.emptyResultsBody}
              </p>
            </div>
          ) : (
            <div className="space-y-4 flex-1 flex flex-col">
              {/* Metadata Provenance Line */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] text-xs text-[#525A54] dark:text-[#9CA59E]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`font-semibold uppercase tracking-wide text-[11px] ${statusTextColor(result.status)}`}>
                    {result.status.replace(/_/g, ' ')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{result.metadata.detectedFormat.toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.metadata.detectedEncoding}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">SHA-256: {result.metadata.sourceSha256.slice(0, 12)}</span>
                </div>
                <span className="font-mono text-[11px] tabular-nums">
                  {result.metadata.durationMs} ms
                </span>
              </div>

              {outputTab === 'clean' && (
                <div className="space-y-3 flex-1 flex flex-col">
                  <div
                    data-testid="clean-unicode-output"
                    className="flex-1 min-h-[320px] max-h-[480px] p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] font-devanagari text-[15.5px] leading-8 whitespace-pre-wrap break-words overflow-y-auto"
                  >
                    {result.convertedText || '(Empty output)'}
                  </div>
                  <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
                    {result.metadata.sourceOriginNote}
                  </p>
                </div>
              )}

              {outputTab === 'diff' && (
                <SideBySideDiffViewer
                  rawInput={result.rawInput}
                  extractedText={result.extractedText}
                  convertedText={result.convertedText}
                />
              )}

              {outputTab === 'original' && (
                <div className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] max-h-[460px] overflow-auto">
                  <table className="w-full text-xs font-mono border-collapse">
                    <tbody>
                      {result.rawInput.split('\n').map((line, idx) => (
                        <tr key={idx} className="border-b last:border-b-0 border-[#E0E3DC]/60 dark:border-[#2D322E]/60">
                          <td className="px-2.5 py-1 text-right text-[#525A54] dark:text-[#9CA59E] select-none w-10 border-r border-[#E0E3DC] dark:border-[#2D322E] tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-1 whitespace-pre-wrap break-all">{line}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {outputTab === 'extracted' && (
                <div className="space-y-2">
                  <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
                    Extracted after container/RTF parsing and before legacy font-table conversion.
                  </p>
                  <pre className="p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-xs font-mono whitespace-pre-wrap break-words max-h-[440px] overflow-y-auto">
                    {result.extractedText || '(No extracted visible text)'}
                  </pre>
                </div>
              )}

              {outputTab === 'comparison' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-[#525A54]" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter runs by source text, converted Unicode, or font..."
                      aria-label="Filter comparison runs"
                      className="w-full h-9 pl-8 pr-3 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] focus:outline-none focus:border-[#1B5E3F]"
                    />
                  </div>
                  <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm max-h-[360px] overflow-y-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E] sticky top-0">
                        <tr>
                          <th className="px-3 py-2 font-medium">Source Run</th>
                          <th className="px-3 py-2 font-medium">Font / Profile</th>
                          <th className="px-3 py-2 font-medium">Converted Output</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRuns.map((run) => {
                          const isSelected = selectedRun?.index === run.index;
                          return (
                            <tr
                              key={run.index}
                              onClick={() => {
                                setSelectedRun(run);
                                setInspectedCharIdx(0);
                              }}
                              className={`border-t border-[#E0E3DC] dark:border-[#2D322E] cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#F1F2EE] dark:bg-[#222623]'
                                  : 'hover:bg-[#F8F8F6] dark:hover:bg-[#121413]'
                              }`}
                            >
                              <td className="px-3 py-2 font-mono max-w-[180px] break-all">
                                {run.extractedText}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-medium text-[#181B18] dark:text-[#ECEEEB]">
                                  {run.sourceFontName}
                                </div>
                                <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                                  {run.mappingProfile}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-devanagari text-[13.5px] max-w-[240px] break-words">
                                {run.convertedText}
                              </td>
                              <td className={`px-3 py-2 font-medium whitespace-nowrap ${statusTextColor(run.status)}`}>
                                {run.status.replace(/_/g, ' ')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Interactive Character & Font-Run Inspector */}
                  {selectedRun && (
                    <div className="p-3.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                          {t.charInspector} · Run #{selectedRun.index}
                        </h3>
                        <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E]">
                          {selectedRun.sourceLocator}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {inspectedChars.map((ch, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setInspectedCharIdx(idx)}
                            className={`min-w-7 h-7 px-1.5 text-xs font-devanagari rounded-sm border transition-colors ${
                              inspectedCharIdx === idx
                                ? 'border-[#1B5E3F] bg-[#1B5E3F] text-white'
                                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A]'
                            }`}
                          >
                            {ch === ' ' ? '␣' : ch}
                          </button>
                        ))}
                      </div>

                      {activeCharMeta && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono pt-1">
                          <div>
                            <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Char</div>
                            <div className="font-devanagari text-sm">{activeChar === ' ' ? '(space)' : activeChar}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Code Point</div>
                            <div>{activeCharMeta.codePoint}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">UTF-8 Bytes</div>
                            <div>{activeCharMeta.utf8Hex}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Font / Profile</div>
                            <div className="truncate">{selectedRun.mappingProfile}</div>
                          </div>
                        </div>
                      )}

                      {selectedRun.candidates && selectedRun.candidates.length > 0 && (
                        <div className="pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] space-y-1.5">
                          <div className="text-[11px] font-semibold text-[#525A54] dark:text-[#9CA59E]">
                            Candidate Profile Comparison (Ambiguity Check)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {selectedRun.candidates.map((cand) => (
                              <div
                                key={cand.profileId}
                                className="p-2 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-xs"
                              >
                                <div className="font-medium truncate">{cand.profileName}</div>
                                <div className="font-devanagari mt-1">{cand.output}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {selectedRun.warnings.length > 0 && (
                        <div className="text-xs text-[#945B00] dark:text-[#E0A038]">
                          {selectedRun.warnings.join(' ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {outputTab === 'structured' && (
                <pre className="p-3.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[11px] font-mono overflow-auto max-h-[460px]">
                  {JSON.stringify(
                    {
                      id: result.id,
                      status: result.status,
                      evidenceLabel: result.evidenceLabel,
                      metadata: result.metadata,
                      summary: result.summary,
                      fontTable: result.fontTable,
                      runs: visibleRuns.slice(0, 60),
                    },
                    null,
                    2
                  )}
                </pre>
              )}

              {outputTab === 'warnings' && (
                <div className="space-y-2 max-h-[460px] overflow-y-auto">
                  {result.warnings.length === 0 ? (
                    <p className="text-xs text-[#1B6B46] dark:text-[#48B07E] py-4">
                      No conversion warnings or unresolved glyphs recorded for this document.
                    </p>
                  ) : (
                    result.warnings.map((w, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium inline-flex items-center gap-1.5">
                            <Info className="w-3.5 h-3.5" aria-hidden="true" />
                            {w.code}
                          </span>
                          <span className={`capitalize font-medium ${statusTextColor(w.severity)}`}>
                            {w.severity}
                          </span>
                        </div>
                        <p className="text-[#181B18] dark:text-[#ECEEEB]">{w.message}</p>
                        {w.originalFragment && (
                          <p className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                            Source fragment: {w.originalFragment}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* BOTTOM FULL-WIDTH SECTION: 7-STAGE PIPELINE & FORENSIC DIAGNOSTICS */}
      <section
        aria-label={t.pipelineHeading}
        data-testid="pipeline-stages-section"
        className="bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              {t.pipelineHeading}
            </h2>
            {result && (
              <span className={`text-xs font-medium ${statusTextColor(result.status)}`}>
                · {result.evidenceLabel}
              </span>
            )}
          </div>
          <span className="text-xs font-mono text-[#525A54] dark:text-[#9CA59E] tabular-nums">
            {result ? `Completed in ${result.metadata.durationMs} ms` : '7 deterministic stages'}
          </span>
        </div>

        {/* Horizontal 7-Stage Pipeline Audit Strip */}
        <ol className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {(
            result?.stages ?? [
              { id: 'detect', label: 'File detected', status: 'pending', detail: 'Waiting for input', durationMs: 0 },
              { id: 'parse', label: 'Source parsed', status: 'pending', detail: 'State-machine RTF or text', durationMs: 0 },
              { id: 'encoding', label: 'Encoding identified', status: 'pending', detail: 'Codec / BOM / CP1252', durationMs: 0 },
              { id: 'font-runs', label: 'Font runs extracted', status: 'pending', detail: 'Per-run font boundaries', durationMs: 0 },
              { id: 'convert', label: 'Legacy text converted', status: 'pending', detail: 'Versioned profile rules', durationMs: 0 },
              { id: 'normalize', label: 'Unicode normalized', status: 'pending', detail: 'Separate NFC stage', durationMs: 0 },
              { id: 'validate', label: 'Output validated', status: 'pending', detail: 'SHA-256 & warnings', durationMs: 0 },
            ]
          ).map((st, idx) => (
            <li
              key={st.id}
              className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E]">
                  {st.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#1B6B46] dark:text-[#48B07E] shrink-0" aria-hidden="true" />
                  ) : st.status === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#945B00] dark:text-[#E0A038] shrink-0" aria-hidden="true" />
                  ) : st.status === 'failed' ? (
                    <XCircle className="w-3.5 h-3.5 text-[#B42318] dark:text-[#F06A60] shrink-0" aria-hidden="true" />
                  ) : (
                    <span className="inline-block w-2 h-2 rounded-full bg-[#C4C9C0] dark:bg-[#3F4641] shrink-0" aria-hidden="true" />
                  )}
                  <span>0{idx + 1}</span>
                </span>
                <span className={`text-[11px] font-medium capitalize ${statusTextColor(st.status)}`}>
                  {st.status}
                </span>
              </div>
              <div>
                <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB] leading-snug">
                  {st.label}
                </div>
                <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E] mt-1 leading-relaxed break-words">
                  {st.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>

        {/* Bottom Diagnostics: Transformation Summary & Font Table */}
        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-4 border-t border-[#E0E3DC] dark:border-[#2D322E]">
            <div className={result.fontTable.length > 0 ? 'lg:col-span-7 space-y-2.5' : 'lg:col-span-12 space-y-2.5'}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#525A54] dark:text-[#9CA59E]">
                Transformation Summary
              </h3>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                {[
                  { label: 'RTF Controls', value: result.summary.rtfControlsRemoved },
                  { label: 'Content Runs', value: result.summary.totalRuns },
                  { label: 'Legacy Decoded', value: result.summary.legacyRunsConverted },
                  { label: 'Latin Preserved', value: result.summary.englishRunsPreserved },
                  { label: 'Unicode Preserved', value: result.summary.unicodeRunsPreserved },
                  { label: 'Symbols Flagged', value: result.summary.symbolRunsFlagged },
                  { label: 'Unresolved Chars', value: result.summary.unresolvedCharacters },
                  { label: 'Warnings', value: result.warnings.length },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="p-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                  >
                    <dt className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">{metric.label}</dt>
                    <dd className="font-mono text-sm font-semibold text-[#181B18] dark:text-[#ECEEEB] mt-0.5">
                      {metric.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {result.fontTable.length > 0 && (
              <div className="lg:col-span-5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#525A54] dark:text-[#9CA59E]">
                  {t.fontTableHeading}
                </h3>
                <div className="p-3 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] space-y-2">
                  <ul className="space-y-1.5 text-xs">
                    {result.fontTable.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 pb-1.5 last:pb-0 border-b last:border-b-0 border-[#E0E3DC]/70 dark:border-[#2D322E]/70">
                        <span className="font-mono truncate text-[#181B18] dark:text-[#ECEEEB]">
                          \f{f.id} {f.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E] shrink-0">
                          {f.mappedProfile}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E] pt-1">
                    Original legacy font visual preview unavailable (proprietary .ttf binaries not bundled).
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
