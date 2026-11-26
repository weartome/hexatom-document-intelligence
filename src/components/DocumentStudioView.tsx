import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileDown,
  FileText,
  FileUp,
  Printer,
  ShieldCheck,
  Sigma,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_AI_SANITIZE_OPTIONS,
  SAMPLE_WATERMARKED_AI_TEXT,
  type AiSanitizeOptions,
  type AiSanitizeResult,
} from '../../converter/tools/ai-text-sanitizer';
import type {
  PdfToMarkdownResult,
  StudioPaperSize,
  StudioPdfTheme,
  StudioPreviewResult,
  StudioRenderMode,
} from '../../converter/tools/document-studio';
import type { UiLang } from '../i18n';
import {
  downloadStudioDocxApi,
  downloadStudioPdfApi,
  extractPdfToMdApi,
  previewStudioDocumentApi,
  sanitizeAiTextApi,
  triggerBlobDownload,
} from '../services/api';

type StudioTool = 'ai-cleaner' | 'md-to-pdf' | 'html-to-pdf' | 'latex-code-to-pdf' | 'pdf-to-md';

interface Props {
  lang: UiLang;
}

const SAMPLE_MARKDOWN = `# Hexatom Technical Specification

> Deterministic local-first document recovery & Unicode conversion pipeline.

## Key Capabilities
- **Zero External AI Calls**: All parsing and rendering run strictly offline.
- **Mixed-Script Preservation**: English identifiers, Devanagari Hindi, and symbolic markers stay intact.
- **Cryptographic Auditability**: Raw bytes are hashed with SHA-256 prior to extraction.

## Example Pipeline Invocation
\`\`\`typescript
import { convertText } from './converter';

const result = convertText('lqcg esa [kkyh isV', {
  legacyFont: 'devlys-020',
  mode: 'strict',
});
console.log(result.convertedText);
\`\`\`

## Benchmark Matrix
| Workload | Rows | Mode | Result |
| :--- | :--- | :--- | :--- |
| Clinical CSV | 2,000 | Strict | < 300 ms |
| Archive MDB | 100,000+ | Chunked | Streamed |
`;

const SAMPLE_HTML = `<!doctype html>
<html>
<body>
  <header style="border-bottom: 2px solid #1B5E3F; padding-bottom: 10px; margin-bottom: 18px;">
    <h1>Archive Migration Summary Report</h1>
    <p style="color: #525A54;">Generated locally via Hexatom HTML-to-PDF Engine &middot; Synthetic Fixture</p>
  </header>
  <h2>Batch Integrity Breakdown</h2>
  <table>
    <thead>
      <tr><th>Container</th><th>Records</th><th>Status</th></tr>
    </thead>
    <tbody>
      <tr><td>sample_archive_records.mdb</td><td>12,480</td><td>Verified</td></tr>
      <tr><td>mixed_clinic_export.csv</td><td>2,000</td><td>Verified</td></tr>
    </tbody>
  </table>
  <blockquote>Note: Any unsafe &lt;script&gt; tags or inline event handlers are automatically removed before rendering.</blockquote>
</body>
</html>`;

const SAMPLE_LATEX = `\\documentclass{article}
\\title{Deterministic Legacy Font Recovery}
\\author{Hexatom Engineering Notes}
\\date{November 2026}
\\begin{document}
\\maketitle

\\section{Objective}
Legacy non-Unicode encodings map glyphs positionally rather than semantically. Given an input byte stream $B$ and profile $P$, Hexatom defines a pure mapping:
$$U = \\mathcal{N}_{\\text{NFC}}\\bigl(\\mathcal{R}(M_P(B))\\bigr)$$

\\section{Pipeline Invariants}
\\begin{itemize}
  \\item \\textbf{Lossless Provenance:} Compute $H = \\text{SHA256}(B)$ before extraction.
  \\item \\textbf{Logical Reordering:} Reorder short-i matra and Reph clusters deterministically.
  \\item \\textbf{Review Routing:} Flag uncertain glyphs rather than silently guessing.
\\end{itemize}

\\subsection{Reference Snippet}
\\begin{verbatim}
const digest = sha256(rawBytes);
return normalizeNFC(reorderClusters(mapGlyphs(tokens)));
\\end{verbatim}
\\end{document}`;

const SAMPLE_AI_CODE = `// AI-Generated Deterministic Chunk Processor (TypeScript)
export interface RecordRow {
  id: string;
  legacyText: string;
}

export function processBatchChunk(rows: RecordRow[]): Array<{ id: string; cleanLength: number }> {
  return rows.map((row) => {
    const cleaned = row.legacyText
      .replace(/[\\u200B-\\u200D\\uFEFF]/g, '')
      .replace(/\\u202F/g, ' ')
      .trim();
    return { id: row.id, cleanLength: cleaned.length };
  });
}
`;

export const DocumentStudioView: React.FC<Props> = ({ lang }) => {
  const [activeTool, setActiveTool] = useState<StudioTool>('ai-cleaner');
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // 1. AI Watermark & Hidden Text Remover state
  const [aiInput, setAiInput] = useState<string>(SAMPLE_WATERMARKED_AI_TEXT);
  const [aiOptions, setAiOptions] = useState<AiSanitizeOptions>(DEFAULT_AI_SANITIZE_OPTIONS);
  const [aiResult, setAiResult] = useState<AiSanitizeResult | null>(null);
  const [aiViewTab, setAiViewTab] = useState<'clean' | 'xray' | 'table'>('xray');
  const [aiLoading, setAiLoading] = useState(false);

  // 2. Document-to-PDF Studio state (Markdown / HTML / LaTeX / Code)
  const [docTitle, setDocTitle] = useState<string>('Hexatom Technical Specification');
  const [mdSource, setMdSource] = useState<string>(SAMPLE_MARKDOWN);
  const [htmlSource, setHtmlSource] = useState<string>(SAMPLE_HTML);
  const [latexSource, setLatexSource] = useState<string>(SAMPLE_LATEX);
  const [codeSource, setCodeSource] = useState<string>(SAMPLE_AI_CODE);
  const [latexSubMode, setLatexSubMode] = useState<'latex-to-pdf' | 'code-to-pdf'>('latex-to-pdf');
  const [codeLanguage, setCodeLanguage] = useState<string>('typescript');
  const [paperSize, setPaperSize] = useState<StudioPaperSize>('a4');
  const [pdfTheme, setPdfTheme] = useState<StudioPdfTheme>('clean-light');
  const [preview, setPreview] = useState<StudioPreviewResult | null>(null);
  const [pdfExporting, setPdfExporting] = useState(false);
  const previewFrameRef = useRef<HTMLIFrameElement>(null);

  // 3. PDF -> Markdown state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfExtractLoading, setPdfExtractLoading] = useState(false);
  const [pdfExtractResult, setPdfExtractResult] = useState<PdfToMarkdownResult | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  };

  const copyText = async (text: string, label = 'Copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify(label);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard access unavailable in this browser context.');
    }
  };

  // Run AI Watermark Sanitizer
  const runAiSanitizer = useCallback(async (textVal: string, opts: AiSanitizeOptions) => {
    setError(null);
    setAiLoading(true);
    try {
      const res = await sanitizeAiTextApi(textVal, opts);
      setAiResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze text.');
    } finally {
      setAiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTool !== 'ai-cleaner') return;
    const timer = setTimeout(() => {
      runAiSanitizer(aiInput, aiOptions);
    }, 180);
    return () => clearTimeout(timer);
  }, [activeTool, aiInput, aiOptions, runAiSanitizer]);

  const activeRenderMode: StudioRenderMode =
    activeTool === 'md-to-pdf'
      ? 'md-to-pdf'
      : activeTool === 'html-to-pdf'
      ? 'html-to-pdf'
      : latexSubMode;

  const activeDocContent =
    activeTool === 'md-to-pdf'
      ? mdSource
      : activeTool === 'html-to-pdf'
      ? htmlSource
      : latexSubMode === 'latex-to-pdf'
      ? latexSource
      : codeSource;

  const setActiveDocContent = (val: string) => {
    if (activeTool === 'md-to-pdf') setMdSource(val);
    else if (activeTool === 'html-to-pdf') setHtmlSource(val);
    else if (latexSubMode === 'latex-to-pdf') setLatexSource(val);
    else setCodeSource(val);
  };

  // Live sanitized HTML preview for PDF builders
  useEffect(() => {
    if (activeTool !== 'md-to-pdf' && activeTool !== 'html-to-pdf' && activeTool !== 'latex-code-to-pdf') {
      return;
    }
    if (!activeDocContent.trim()) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await previewStudioDocumentApi({
          mode: activeRenderMode,
          content: activeDocContent,
          title: docTitle,
          language: codeLanguage,
          paperSize,
          theme: pdfTheme,
        });
        setPreview(res);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Preview compilation failed.');
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [activeTool, activeRenderMode, activeDocContent, docTitle, codeLanguage, paperSize, pdfTheme]);

  const handleDownloadPdf = async () => {
    if (!activeDocContent.trim()) {
      setError('Enter or paste source content before generating a PDF.');
      return;
    }
    setPdfExporting(true);
    setError(null);
    try {
      const res = await downloadStudioPdfApi({
        mode: activeRenderMode,
        content: activeDocContent,
        title: docTitle,
        language: codeLanguage,
        paperSize,
        theme: pdfTheme,
      });
      notify(`Downloaded ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setPdfExporting(false);
    }
  };

  const handleDownloadDocx = async (titleVal: string, textVal: string, subtitleVal?: string) => {
    if (!textVal.trim()) return;
    setError(null);
    try {
      const name = await downloadStudioDocxApi({
        title: titleVal,
        subtitle: subtitleVal,
        content: textVal,
      });
      notify(`Downloaded ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DOCX export failed.');
    }
  };

  const handlePrintPreview = () => {
    if (!previewFrameRef.current?.contentWindow) return;
    try {
      previewFrameRef.current.contentWindow.focus();
      previewFrameRef.current.contentWindow.print();
    } catch {
      notify('Use Download PDF for instant binary PDF export.');
    }
  };

  const handleExtractPdf = async (fileToUse?: File) => {
    const target = fileToUse ?? pdfFile;
    if (!target) {
      setError('Choose a .pdf file first.');
      return;
    }
    setPdfExtractLoading(true);
    setError(null);
    try {
      const res = await extractPdfToMdApi(target);
      setPdfExtractResult(res);
      notify(`Extracted ${res.pageCount} page(s) to Markdown`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse PDF file.');
    } finally {
      setPdfExtractLoading(false);
    }
  };

  const tools: Array<{ id: StudioTool; label: string; icon: React.ReactNode }> = [
    {
      id: 'ai-cleaner',
      label: lang === 'hi' ? 'AI वॉटरमार्क व हिडन टेक्स्ट रिमूवर' : 'AI Watermark & Hidden Text Remover',
      icon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'md-to-pdf',
      label: 'Markdown -> PDF',
      icon: <FileText className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'html-to-pdf',
      label: 'HTML -> PDF',
      icon: <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'latex-code-to-pdf',
      label: 'LaTeX / AI Code -> PDF',
      icon: <Sigma className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'pdf-to-md',
      label: 'PDF -> Markdown',
      icon: <FileUp className="w-3.5 h-3.5" aria-hidden="true" />,
    },
  ];

  const isPdfBuilderTool =
    activeTool === 'md-to-pdf' || activeTool === 'html-to-pdf' || activeTool === 'latex-code-to-pdf';

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight text-[#181B18] dark:text-[#ECEEEB]">
            {lang === 'hi' ? 'PDF स्टूडियो व AI टेक्स्ट क्लीनर' : 'Document & PDF Studio · AI Watermark Remover'}
          </h1>
          <p className="text-xs text-[#525A54] dark:text-[#9CA59E]">
            100% local offline tools: PDF to Markdown, Markdown / HTML / LaTeX / AI Code to PDF, DOCX export &amp; forensic AI watermark / hidden prompt-injection removal.
          </p>
        </div>
        {toast && (
          <span role="status" className="text-xs font-medium text-[#1B6B46] dark:text-[#48B07E]">
            {toast}
          </span>
        )}
      </div>

      {/* Tool Switcher Bar */}
      <div
        role="tablist"
        aria-label="Document studio tools"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]"
      >
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            role="tab"
            aria-selected={activeTool === tool.id}
            onClick={() => {
              setActiveTool(tool.id);
              setError(null);
              if (tool.id === 'md-to-pdf') setDocTitle('Hexatom Technical Specification');
              if (tool.id === 'html-to-pdf') setDocTitle('Archive Migration Summary Report');
              if (tool.id === 'latex-code-to-pdf') {
                setDocTitle(
                  latexSubMode === 'latex-to-pdf'
                    ? 'Deterministic Legacy Font Recovery'
                    : 'AI Generated TypeScript Module'
                );
              }
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
              activeTool === tool.id
                ? 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                : 'text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB] hover:bg-[#F1F2EE] dark:hover:bg-[#222623]'
            }`}
          >
            {tool.icon}
            {tool.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 px-4 py-3 text-sm rounded-md bg-white dark:bg-[#191C1A] border border-[#B42318] dark:border-[#F06A60] text-[#B42318] dark:text-[#F06A60]"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 1: AI WATERMARK & HIDDEN TEXT REMOVER                          */}
      {/* =================================================================== */}
      {activeTool === 'ai-cleaner' && (
        <div className="space-y-5">
          {/* Forensic Telemetry Strip */}
          {aiResult && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              <div className="p-3 rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]">
                <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">Cleanliness Score</div>
                <div
                  className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${
                    aiResult.cleanlinessScore >= 85
                      ? 'text-[#1B6B46] dark:text-[#48B07E]'
                      : aiResult.cleanlinessScore >= 50
                      ? 'text-[#945B00] dark:text-[#E0A038]'
                      : 'text-[#B42318] dark:text-[#F06A60]'
                  }`}
                >
                  {aiResult.cleanlinessScore}%
                </div>
              </div>
              {[
                ['Zero-Width', aiResult.categoryCounts.zero_width],
                ['Unicode Tags', aiResult.categoryCounts.unicode_tag],
                ['Bidi / Trojan', aiResult.categoryCounts.bidi_control],
                ['Unusual Spaces', aiResult.categoryCounts.unusual_space],
                ['Homoglyphs', aiResult.categoryCounts.homoglyph],
                ['Hidden HTML', aiResult.categoryCounts.hidden_html],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="p-3 rounded-md bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E]"
                >
                  <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">{label}</div>
                  <div className="text-lg font-semibold font-mono tabular-nums mt-0.5 text-[#181B18] dark:text-[#ECEEEB]">
                    {val}
                  </div>
                </div>
              ))}
            </div>
          )}

          {aiResult?.decodedTagPayload && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-md border border-[#945B00] dark:border-[#E0A038] bg-white dark:bg-[#191C1A] text-xs">
              <div className="flex items-center gap-2 text-[#945B00] dark:text-[#E0A038] font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Hidden Unicode Tag Steganography Payload Decoded:{' '}
                  <code className="font-mono px-1.5 py-0.5 rounded-xs bg-[#F1F2EE] dark:bg-[#222623] text-[#181B18] dark:text-[#ECEEEB]">
                    {aiResult.decodedTagPayload}
                  </code>
                </span>
              </div>
              <span className="text-[#525A54] dark:text-[#9CA59E]">Stripped cleanly from output</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Suspect Input & Sanitization Controls */}
            <section className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
                <h2 className="text-sm font-semibold">Suspect AI / Copied Text</h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAiInput(SAMPLE_WATERMARKED_AI_TEXT)}
                    className="h-7 px-2.5 text-[11px] font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
                  >
                    Load Watermarked Sample
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiInput('')}
                    className="h-7 px-2 text-[11px] rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] text-[#525A54] dark:text-[#9CA59E]"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <textarea
                aria-label="Suspect text to scan for AI watermarks and hidden characters"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                rows={10}
                placeholder="Paste ChatGPT / Claude / Gemini text, copied HTML, or documents to detect invisible watermarks, zero-width chars, Cyrillic homoglyphs, and hidden prompt injections..."
                className="w-full flex-1 min-h-[220px] p-3.5 text-xs font-mono leading-relaxed rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
              />

              {/* Granular Sanitizer Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#E0E3DC] dark:border-[#2D322E] text-xs">
                {(
                  [
                    ['removeZeroWidth', 'Strip Zero-Width (ZWSP/BOM/SHY)'],
                    ['preserveIndicJoiners', 'Preserve Hindi/Indic ZWNJ & ZWJ'],
                    ['stripUnicodeTags', 'Strip Unicode Tag Stego (U+E0000)'],
                    ['stripBidiOverrides', 'Strip Bidi / Trojan Source Overrides'],
                    ['normalizeSpaces', 'Normalize Narrow NBSP (U+202F)'],
                    ['repairHomoglyphs', 'Repair Cyrillic/Greek Homoglyphs'],
                    ['stripHiddenHtml', 'Remove Hidden HTML / Prompt Traps'],
                    ['normalizeTypography', 'Straighten Smart Quotes & Em-Dashes'],
                  ] as Array<[keyof AiSanitizeOptions, string]>
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiOptions[key]}
                      onChange={(e) => setAiOptions((prev) => ({ ...prev, [key]: e.target.checked }))}
                      className="accent-[#1B5E3F]"
                    />
                    <span className="text-[#181B18] dark:text-[#ECEEEB]">{label}</span>
                  </label>
                ))}
              </div>
            </section>

            {/* Right: X-Ray Inspector & Clean Output */}
            <section className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['xray', 'X-Ray Watermark View'],
                      ['clean', 'Cleaned Output'],
                      ['table', `Detected Artifacts (${aiResult?.artifacts.length ?? 0})`],
                    ] as const
                  ).map(([tabId, label]) => (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => setAiViewTab(tabId)}
                      className={`h-8 px-3 text-xs font-medium rounded-sm transition-colors ${
                        aiViewTab === tabId
                          ? 'bg-[#1B5E3F] dark:bg-[#3A9668] text-white'
                          : 'bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {aiResult && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => copyText(aiResult.cleanedText, 'Copied cleaned text')}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-medium"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#1B6B46]" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy Clean
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerBlobDownload(
                          new Blob([aiResult.cleanedText], { type: 'text/plain;charset=utf-8' }),
                          'hexatom_cleaned_text.txt'
                        )
                      }
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-mono text-[11px]"
                    >
                      <Download className="w-3 h-3" />
                      TXT
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadDocx(
                          'Sanitized Document',
                          aiResult.cleanedText,
                          `Removed ${aiResult.removedCount} hidden artifacts | Normalized ${aiResult.normalizedCount}`
                        )
                      }
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-mono text-[11px]"
                    >
                      <Download className="w-3 h-3" />
                      DOCX
                    </button>
                  </div>
                )}
              </div>

              {aiLoading && !aiResult ? (
                <div className="py-12 text-center text-xs text-[#525A54]">Scanning text bytes...</div>
              ) : aiResult && aiViewTab === 'xray' ? (
                <div className="space-y-3 flex-1 flex flex-col">
                  <div
                    data-testid="ai-xray-output"
                    className="flex-1 min-h-[260px] max-h-[420px] p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-xs font-mono leading-7 whitespace-pre-wrap break-words overflow-y-auto"
                  >
                    {aiResult.xraySegments.map((seg, i) =>
                      seg.kind === 'text' ? (
                        <React.Fragment key={i}>{seg.text}</React.Fragment>
                      ) : (
                        <span
                          key={i}
                          title={`${seg.label} (${seg.codePoint})`}
                          className="inline-block mx-0.5 px-1.5 py-0.2 rounded-xs bg-[#945B00]/15 dark:bg-[#E0A038]/20 text-[#945B00] dark:text-[#E0A038] border border-[#945B00]/30 font-semibold text-[10.5px]"
                        >
                          {seg.text}
                        </span>
                      )
                    )}
                  </div>
                  {aiResult.hiddenHtmlTraps.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#B42318] dark:text-[#F06A60]">
                        Hidden HTML / Prompt-Injection Traps Stripped ({aiResult.hiddenHtmlTraps.length})
                      </div>
                      {aiResult.hiddenHtmlTraps.map((trap, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-sm border border-[#B42318]/40 dark:border-[#F06A60]/40 bg-[#F8F8F6] dark:bg-[#121413] text-xs"
                        >
                          <div className="font-medium text-[#B42318] dark:text-[#F06A60]">{trap.reason}</div>
                          <div className="font-mono text-[11px] text-[#525A54] dark:text-[#9CA59E] break-all mt-0.5">
                            {trap.snippet}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : aiResult && aiViewTab === 'clean' ? (
                <div className="space-y-2 flex-1 flex flex-col">
                  <div
                    data-testid="ai-clean-output"
                    className="flex-1 min-h-[260px] max-h-[420px] p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] font-devanagari text-sm leading-7 whitespace-pre-wrap break-words overflow-y-auto"
                  >
                    {aiResult.cleanedText || '(Empty output)'}
                  </div>
                  <div className="text-xs text-[#525A54] dark:text-[#9CA59E] flex justify-between font-mono tabular-nums">
                    <span>
                      Removed: {aiResult.removedCount} · Normalized: {aiResult.normalizedCount}
                    </span>
                    <span>
                      {aiResult.originalLength} -&gt; {aiResult.cleanedLength} chars
                    </span>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E0E3DC] dark:border-[#2D322E] rounded-sm max-h-[400px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-[#F1F2EE] dark:bg-[#222623] text-[#525A54] dark:text-[#9CA59E] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-medium">Code Point</th>
                        <th className="px-3 py-2 font-medium">Category</th>
                        <th className="px-3 py-2 font-medium">Description</th>
                        <th className="px-3 py-2 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(aiResult?.artifacts ?? []).map((art, i) => (
                        <tr key={i} className="border-t border-[#E0E3DC] dark:border-[#2D322E]">
                          <td className="px-3 py-2 font-mono">{art.codePoint}</td>
                          <td className="px-3 py-2 font-mono text-[11px]">{art.category}</td>
                          <td className="px-3 py-2">{art.name}</td>
                          <td className="px-3 py-2 capitalize font-medium text-[#1B6B46] dark:text-[#48B07E]">
                            {art.action}
                          </td>
                        </tr>
                      ))}
                      {(aiResult?.artifacts.length ?? 0) === 0 && (
                        <tr>
                          <td colSpan={4} className="px-3 py-6 text-center text-[#1B6B46] dark:text-[#48B07E]">
                            No hidden watermarks, homoglyphs, or prompt traps detected.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOLS 2, 3, 4: MARKDOWN / HTML / LATEX / AI CODE -> PDF             */}
      {/* =================================================================== */}
      {isPdfBuilderTool && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Source Editor & PDF Layout Controls */}
          <section className="lg:col-span-6 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
              <h2 className="text-sm font-semibold">
                {activeTool === 'md-to-pdf'
                  ? 'Markdown Source (GFM + Math + Code)'
                  : activeTool === 'html-to-pdf'
                  ? 'HTML Document Source (XSS-Sanitized)'
                  : latexSubMode === 'latex-to-pdf'
                  ? 'LaTeX Document & KaTeX Equations'
                  : 'AI Code Snippet -> Formatted PDF'}
              </h2>
              {activeTool === 'latex-code-to-pdf' && (
                <div className="inline-flex items-center p-0.5 rounded-sm bg-[#F1F2EE] dark:bg-[#222623] border border-[#E0E3DC] dark:border-[#2D322E]">
                  <button
                    type="button"
                    onClick={() => {
                      setLatexSubMode('latex-to-pdf');
                      setDocTitle('Deterministic Legacy Font Recovery');
                    }}
                    className={`h-7 px-2.5 text-xs font-medium rounded-xs ${
                      latexSubMode === 'latex-to-pdf'
                        ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                        : 'text-[#525A54] dark:text-[#9CA59E]'
                    }`}
                  >
                    LaTeX + Math
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLatexSubMode('code-to-pdf');
                      setDocTitle('AI Generated TypeScript Module');
                    }}
                    className={`inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-xs ${
                      latexSubMode === 'code-to-pdf'
                        ? 'bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]'
                        : 'text-[#525A54] dark:text-[#9CA59E]'
                    }`}
                  >
                    <Code2 className="w-3 h-3" aria-hidden="true" />
                    AI Code -&gt; PDF
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-1 space-y-1">
                <label htmlFor="studio-doc-title" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                  Document Title
                </label>
                <input
                  id="studio-doc-title"
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="studio-paper-size" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                  Paper Size
                </label>
                <select
                  id="studio-paper-size"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as StudioPaperSize)}
                  className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
                >
                  <option value="a4">A4 (210 x 297 mm)</option>
                  <option value="letter">US Letter (8.5 x 11 in)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="studio-pdf-theme" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                  Typography Theme
                </label>
                <select
                  id="studio-pdf-theme"
                  value={pdfTheme}
                  onChange={(e) => setPdfTheme(e.target.value as StudioPdfTheme)}
                  className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
                >
                  <option value="clean-light">Clean Sans (Modern)</option>
                  <option value="editorial-serif">Editorial Serif (Academic)</option>
                  <option value="technical-mono">Technical Mono (Code)</option>
                </select>
              </div>
            </div>

            {activeTool === 'latex-code-to-pdf' && latexSubMode === 'code-to-pdf' && (
              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="studio-code-lang" className="text-[#525A54] dark:text-[#9CA59E] font-medium">
                  Language Label:
                </label>
                <select
                  id="studio-code-lang"
                  value={codeLanguage}
                  onChange={(e) => setCodeLanguage(e.target.value)}
                  className="h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#121413]"
                >
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python</option>
                  <option value="javascript">JavaScript</option>
                  <option value="sql">SQL</option>
                  <option value="json">JSON</option>
                  <option value="cpp">C / C++</option>
                  <option value="java">Java</option>
                  <option value="bash">Bash / Shell</option>
                </select>
              </div>
            )}

            <textarea
              aria-label="Document source editor"
              value={activeDocContent}
              onChange={(e) => setActiveDocContent(e.target.value)}
              rows={15}
              className="w-full flex-1 min-h-[320px] p-3.5 text-xs font-mono leading-relaxed rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
            />

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={pdfExporting}
                onClick={handleDownloadPdf}
                className="inline-flex items-center justify-center gap-1.5 flex-1 h-11 px-4 text-sm font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                {pdfExporting ? 'Generating PDF...' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDocx(docTitle, activeDocContent, `Exported from Hexatom ${activeRenderMode}`)}
                className="inline-flex items-center gap-1.5 h-11 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                DOCX
              </button>
              <button
                type="button"
                onClick={handlePrintPreview}
                title="Browser Print / High-Res Vector PDF (best for Devanagari & KaTeX math)"
                className="inline-flex items-center gap-1.5 h-11 px-3.5 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print PDF
              </button>
            </div>
          </section>

          {/* Right: Sandboxed Live Document Preview */}
          <section className="lg:col-span-6 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
              <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
                Live Sandboxed Document Preview
              </h2>
              {preview && (
                <button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([preview.fullDocumentHtml], { type: 'text/html;charset=utf-8' }),
                      `${docTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'document'}.html`
                    )
                  }
                  className="h-7 px-2.5 text-[11px] font-mono rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
                >
                  Download HTML
                </button>
              )}
            </div>

            {preview?.warnings && preview.warnings.length > 0 && (
              <div className="px-3 py-2 rounded-sm border border-[#945B00]/50 bg-[#F8F8F6] dark:bg-[#121413] text-xs text-[#945B00] dark:text-[#E0A038]">
                {preview.warnings.join(' ')}
              </div>
            )}

            <div className="flex-1 min-h-[420px] rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] overflow-hidden bg-white">
              {preview ? (
                <iframe
                  ref={previewFrameRef}
                  title="Sanitized PDF Document Preview"
                  sandbox="allow-modals"
                  srcDoc={preview.fullDocumentHtml}
                  className="w-full h-full min-h-[420px] border-0 bg-white"
                />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-[#525A54] p-8 text-center">
                  Start typing or paste Markdown, HTML, LaTeX, or AI-generated code on the left to preview your PDF live.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOOL 5: PDF -> MARKDOWN                                             */}
      {/* =================================================================== */}
      {activeTool === 'pdf-to-md' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <section className="lg:col-span-5 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4">
            <div className="pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
              <h2 className="text-sm font-semibold">Upload PDF Document</h2>
            </div>

            <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center p-6 rounded-sm border border-dashed border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-center space-y-3">
              <FileUp className="w-8 h-8 text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {pdfFile ? pdfFile.name : 'Select a local .pdf file to extract structured Markdown'}
                </p>
                <p className="text-xs text-[#525A54] dark:text-[#9CA59E] max-w-xs mx-auto">
                  Extracts headings, bullet lists, paragraphs, page markers, metadata, and SHA-256 hash 100% locally.
                </p>
              </div>
              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setPdfFile(f);
                  if (f) handleExtractPdf(f);
                }}
              />
              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                className="h-10 px-4 text-xs font-medium rounded-md border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
              >
                Choose PDF File
              </button>
            </div>

            <button
              type="button"
              disabled={!pdfFile || pdfExtractLoading}
              onClick={() => handleExtractPdf()}
              className="h-11 px-4 text-sm font-medium rounded-md bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] text-white disabled:opacity-60 transition-colors"
            >
              {pdfExtractLoading ? 'Extracting Markdown...' : 'Convert PDF to Markdown'}
            </button>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] rounded-md p-5 flex flex-col gap-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E3DC] dark:border-[#2D322E]">
              <h2 className="text-sm font-semibold">Extracted Markdown Output</h2>
              {pdfExtractResult && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => copyText(pdfExtractResult.markdown, 'Copied extracted Markdown')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy MD
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        new Blob([pdfExtractResult.markdown], { type: 'text/markdown;charset=utf-8' }),
                        `${pdfExtractResult.filename.replace(/\.pdf$/i, '')}.md`
                      )
                    }
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-mono text-[11px]"
                  >
                    <Download className="w-3 h-3" />
                    .MD
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadDocx(
                        pdfExtractResult.metadata.title || pdfExtractResult.filename,
                        pdfExtractResult.markdown,
                        `Extracted from ${pdfExtractResult.filename} (${pdfExtractResult.pageCount} pages)`
                      )
                    }
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] hover:border-[#1B5E3F] font-mono text-[11px]"
                  >
                    <Download className="w-3 h-3" />
                    .DOCX
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiInput(pdfExtractResult.markdown);
                      setActiveTool('ai-cleaner');
                      notify('Sent extracted Markdown to AI Watermark Remover');
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm bg-[#F1F2EE] dark:bg-[#222623] hover:border-[#1B5E3F] border border-transparent font-medium"
                  >
                    <Sparkles className="w-3 h-3 text-[#1B5E3F] dark:text-[#48B07E]" />
                    Scan Watermarks
                  </button>
                </div>
              )}
            </div>

            {!pdfExtractResult ? (
              <div className="flex-1 min-h-[300px] flex items-center justify-center text-xs text-[#525A54] dark:text-[#9CA59E] border border-dashed border-[#E0E3DC] dark:border-[#2D322E] rounded-sm bg-[#F8F8F6] dark:bg-[#121413]">
                Upload a PDF on the left to extract clean, structured Markdown.
              </div>
            ) : (
              <div className="space-y-3 flex-1 flex flex-col">
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#525A54] dark:text-[#9CA59E] px-3 py-2 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E]">
                  <span>{pdfExtractResult.pageCount} page(s)</span>
                  <span>·</span>
                  <span>{pdfExtractResult.wordCount.toLocaleString()} words</span>
                  <span>·</span>
                  <span>SHA-256: {pdfExtractResult.sha256.slice(0, 12)}</span>
                </div>
                {pdfExtractResult.warnings.length > 0 && (
                  <div className="text-xs text-[#945B00] dark:text-[#E0A038]">
                    {pdfExtractResult.warnings.join(' ')}
                  </div>
                )}
                <pre className="flex-1 min-h-[280px] max-h-[420px] p-4 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-xs font-mono whitespace-pre-wrap break-words overflow-y-auto">
                  {pdfExtractResult.markdown}
                </pre>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
