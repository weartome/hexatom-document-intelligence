import React, { useState } from 'react';
import { Check, FileDown, Printer, Stamp, X } from 'lucide-react';
import type {
  StudioPaperSize,
  StudioPdfTheme,
  StudioWatermarkColor,
  StudioWatermarkPlacement,
} from '../../converter/tools/document-studio';
import type { ConversionResult } from '../../converter/types';
import { downloadWorkbenchPdfApi, previewStudioDocumentApi } from '../services/api';

interface Props {
  sourceText: string;
  filename: string;
  result: ConversionResult | null;
  onClose: () => void;
  onExported?: (msg: string) => void;
}

const WATERMARK_HEX: Record<StudioWatermarkColor, string> = {
  slate: '#334155',
  emerald: '#1B5E3F',
  crimson: '#B42318',
  amber: '#945B00',
};

export const WorkbenchPdfExportPanel: React.FC<Props> = ({
  sourceText,
  filename,
  result,
  onClose,
  onExported,
}) => {
  const hasConverted = Boolean(result?.convertedText?.trim());
  const hasRaw = Boolean((result?.rawInput || sourceText).trim());

  const [sourceKind, setSourceKind] = useState<'converted' | 'raw'>(hasConverted ? 'converted' : 'raw');
  const [title, setTitle] = useState<string>(() => {
    const base = (result?.metadata.filename || filename || 'Hexatom Document').replace(/\.[^.]+$/, '');
    return base || 'Hexatom Document';
  });
  const [paperSize, setPaperSize] = useState<StudioPaperSize>('a4');
  const [theme, setTheme] = useState<StudioPdfTheme>('clean-light');
  const [includeProvenance, setIncludeProvenance] = useState(true);

  // Custom watermark settings
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkPlacement, setWatermarkPlacement] = useState<StudioWatermarkPlacement>('diagonal');
  const [watermarkColor, setWatermarkColor] = useState<StudioWatermarkColor>('slate');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.18);
  const [watermarkFontSize, setWatermarkFontSize] = useState(42);

  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeContent =
    sourceKind === 'converted' && result
      ? result.convertedText
      : result?.rawInput || sourceText;

  const pipelineMeta = {
    sourceKind,
    filename: result?.metadata.filename || filename || 'pasted-input.txt',
    profile: result?.metadata.settings?.legacyFont || (sourceKind === 'raw' ? 'raw-source' : undefined),
    status: result?.status,
    sha256: result?.metadata.sourceSha256,
    includeProvenance,
  };

  const watermarkConfig = {
    enabled: watermarkEnabled && watermarkText.trim().length > 0,
    text: watermarkText.trim(),
    placement: watermarkPlacement,
    opacity: watermarkOpacity,
    fontSize: watermarkFontSize,
    color: watermarkColor,
  };

  const handleDownloadPdf = async () => {
    if (!activeContent.trim()) {
      setErrorMsg('No content available to export. Paste text or run a conversion first.');
      return;
    }
    setExporting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const out = await downloadWorkbenchPdfApi({
        sourceKind,
        content: activeContent,
        title: title.trim() || 'Hexatom Document',
        paperSize,
        theme,
        includeProvenance,
        pipelineMeta,
        watermark: watermarkConfig,
      });
      const msg = `Exported ${out.filename} (${out.pageCount} page${out.pageCount === 1 ? '' : 's'}${
        out.watermarkApplied ? ', watermarked' : ''
      })`;
      setStatusMsg(msg);
      onExported?.(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleVectorPrint = async () => {
    if (!activeContent.trim()) {
      setErrorMsg('No content available to print.');
      return;
    }
    setPrinting(true);
    setErrorMsg(null);
    try {
      const preview = await previewStudioDocumentApi({
        mode: 'workbench-pdf',
        content: activeContent,
        title: title.trim() || 'Hexatom Document',
        paperSize,
        theme,
        pipelineMeta,
        watermark: watermarkConfig,
      });
      // Render inside an isolated hidden iframe and invoke print (zero window.open popups)
      const frame = document.createElement('iframe');
      frame.style.position = 'fixed';
      frame.style.right = '0';
      frame.style.bottom = '0';
      frame.style.width = '0';
      frame.style.height = '0';
      frame.style.border = '0';
      frame.setAttribute('sandbox', 'allow-modals allow-same-origin');
      document.body.appendChild(frame);
      const doc = frame.contentDocument;
      if (doc) {
        doc.open();
        doc.write(preview.fullDocumentHtml);
        doc.close();
        setTimeout(() => {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
          setTimeout(() => frame.remove(), 1200);
        }, 120);
      } else {
        frame.remove();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vector print preview failed.');
    } finally {
      setPrinting(false);
    }
  };

  const previewLines = activeContent
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(0, 7);

  return (
    <section
      aria-label="PDF Export and Custom Watermark Utility"
      data-testid="workbench-pdf-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex items-center gap-2">
          <Stamp className="w-4 h-4 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <div>
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              PDF Export &amp; Custom Watermark Utility
            </h2>
            <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
              Export raw source input or converted pipeline results directly to PDF with optional provenance header and custom watermark.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PDF export panel"
          className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Controls */}
        <div className="lg:col-span-7 space-y-3">
          {/* Source Selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!hasConverted}
              onClick={() => setSourceKind('converted')}
              data-testid="pdf-source-converted"
              className={`p-2.5 rounded-sm border text-left transition-colors disabled:opacity-45 ${
                sourceKind === 'converted'
                  ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F]/5 dark:bg-[#3A9668]/10'
                  : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
              }`}
            >
              <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Converted Result
              </div>
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                {hasConverted ? 'Clean Unicode output + pipeline provenance' : 'Run a conversion first'}
              </div>
            </button>
            <button
              type="button"
              disabled={!hasRaw}
              onClick={() => setSourceKind('raw')}
              data-testid="pdf-source-raw"
              className={`p-2.5 rounded-sm border text-left transition-colors disabled:opacity-45 ${
                sourceKind === 'raw'
                  ? 'border-[#1B5E3F] dark:border-[#3A9668] bg-[#1B5E3F]/5 dark:bg-[#3A9668]/10'
                  : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
              }`}
            >
              <div className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
                Raw Source Input
              </div>
              <div className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                Original pasted or uploaded legacy text
              </div>
            </button>
          </div>

          {/* Document Metadata & Layout */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="wb-pdf-title" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                PDF Title
              </label>
              <input
                id="wb-pdf-title"
                type="text"
                value={title}
                maxLength={140}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] focus:outline-none focus:border-[#1B5E3F]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="wb-pdf-paper" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Paper Size
              </label>
              <select
                id="wb-pdf-paper"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as StudioPaperSize)}
                className="w-full h-9 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]"
              >
                <option value="a4">A4 (210 x 297 mm)</option>
                <option value="letter">US Letter (8.5 x 11 in)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="wb-pdf-theme" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Typography
              </label>
              <select
                id="wb-pdf-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as StudioPdfTheme)}
                className="w-full h-9 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]"
              >
                <option value="clean-light">Clean Sans</option>
                <option value="editorial-serif">Editorial Serif</option>
                <option value="technical-mono">Technical Mono</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer text-[#181B18] dark:text-[#ECEEEB]">
            <input
              type="checkbox"
              checked={includeProvenance}
              onChange={(e) => setIncludeProvenance(e.target.checked)}
              className="accent-[#1B5E3F]"
            />
            <span>Include pipeline provenance banner (filename, profile, status, SHA-256)</span>
          </label>

          {/* Custom Watermark Controls */}
          <div className="p-3 rounded-sm bg-[#F8F8F6] dark:bg-[#121413] border border-[#E0E3DC] dark:border-[#2D322E] space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer text-[#181B18] dark:text-[#ECEEEB]">
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={(e) => setWatermarkEnabled(e.target.checked)}
                  data-testid="pdf-watermark-toggle"
                  className="accent-[#1B5E3F]"
                />
                <span>Apply Custom Watermark to Every Page</span>
              </label>
              <span className="text-[11px] font-mono text-[#525A54] dark:text-[#9CA59E]">
                {Math.round(watermarkOpacity * 100)}% opacity · {watermarkFontSize}pt
              </span>
            </div>

            {watermarkEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div className="space-y-1">
                  <label htmlFor="wb-wm-text" className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    Watermark Text
                  </label>
                  <input
                    id="wb-wm-text"
                    type="text"
                    value={watermarkText}
                    maxLength={80}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    placeholder="e.g. CONFIDENTIAL"
                    className="w-full h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="wb-wm-placement" className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    Placement
                  </label>
                  <select
                    id="wb-wm-placement"
                    value={watermarkPlacement}
                    onChange={(e) => setWatermarkPlacement(e.target.value as StudioWatermarkPlacement)}
                    className="w-full h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]"
                  >
                    <option value="diagonal">Diagonal Center</option>
                    <option value="tiled">Tiled Pattern</option>
                    <option value="header-footer">Header &amp; Footer Stamp</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="wb-wm-color" className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    Ink Tone
                  </label>
                  <select
                    id="wb-wm-color"
                    value={watermarkColor}
                    onChange={(e) => setWatermarkColor(e.target.value as StudioWatermarkColor)}
                    className="w-full h-8 px-2 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB]"
                  >
                    <option value="slate">Slate Neutral</option>
                    <option value="emerald">Hexatom Emerald</option>
                    <option value="crimson">Alert Crimson</option>
                    <option value="amber">Archive Amber</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor="wb-wm-opacity" className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    Opacity ({Math.round(watermarkOpacity * 100)}%)
                  </label>
                  <input
                    id="wb-wm-opacity"
                    type="range"
                    min={0.06}
                    max={0.45}
                    step={0.02}
                    value={watermarkOpacity}
                    onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                    className="w-full accent-[#1B5E3F]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="wb-wm-size" className="block text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    Font Size ({watermarkFontSize}pt)
                  </label>
                  <input
                    id="wb-wm-size"
                    type="range"
                    min={18}
                    max={64}
                    step={2}
                    value={watermarkFontSize}
                    onChange={(e) => setWatermarkFontSize(Number(e.target.value))}
                    className="w-full accent-[#1B5E3F]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || !activeContent.trim()}
              onClick={handleDownloadPdf}
              data-testid="workbench-download-pdf-btn"
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {exporting
                  ? 'Rendering PDF...'
                  : watermarkConfig.enabled
                  ? 'Download Watermarked PDF (.pdf)'
                  : 'Download PDF (.pdf)'}
              </span>
            </button>
            <button
              type="button"
              disabled={printing || !activeContent.trim()}
              onClick={handleVectorPrint}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] disabled:opacity-50 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{printing ? 'Preparing...' : 'Print / Vector PDF (Native Devanagari)'}</span>
            </button>
          </div>

          {statusMsg && (
            <div className="flex items-center gap-1.5 text-xs text-[#1B6B46] dark:text-[#48B07E]">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && <div className="text-xs text-[#B42318] dark:text-[#F06A60]">{errorMsg}</div>}
        </div>

        {/* Right Side: Live Page & Watermark Mini-Preview */}
        <div className="lg:col-span-5 flex flex-col">
          <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E] mb-1.5 flex items-center justify-between">
            <span>Live Page &amp; Watermark Preview</span>
            <span className="font-mono uppercase">{paperSize}</span>
          </div>
          <div className="relative flex-1 min-h-[220px] rounded-sm border border-[#D6DAD2] dark:border-[#2D322E] bg-white text-[#181B18] p-4 overflow-hidden select-none shadow-xs">
            {/* Watermark Preview Overlay */}
            {watermarkConfig.enabled && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{ color: WATERMARK_HEX[watermarkColor] }}
              >
                {watermarkPlacement === 'header-footer' ? (
                  <>
                    <div
                      className="absolute top-1.5 inset-x-0 text-center font-bold tracking-widest uppercase text-[10px]"
                      style={{ opacity: Math.min(0.75, watermarkOpacity + 0.18) }}
                    >
                      {watermarkConfig.text}
                    </div>
                    <div
                      className="absolute bottom-1.5 inset-x-0 text-center font-bold tracking-widest uppercase text-[10px]"
                      style={{ opacity: Math.min(0.75, watermarkOpacity + 0.18) }}
                    >
                      {watermarkConfig.text}
                    </div>
                  </>
                ) : watermarkPlacement === 'tiled' ? (
                  <div
                    className="grid grid-cols-2 gap-6 p-4 -rotate-24 scale-110"
                    style={{ opacity: watermarkOpacity }}
                  >
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div key={idx} className="text-xs font-bold tracking-wider uppercase truncate">
                        {watermarkConfig.text}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div
                      className="font-bold tracking-widest uppercase -rotate-35 whitespace-nowrap"
                      style={{
                        opacity: watermarkOpacity,
                        fontSize: `${Math.max(14, Math.round(watermarkFontSize * 0.55))}px`,
                      }}
                    >
                      {watermarkConfig.text}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Mini Document Sheet Content */}
            <div className="relative z-10 space-y-2">
              <div className="border-b-2 border-[#1B5E3F] pb-1">
                <div className="text-xs font-bold truncate">{title.trim() || 'Hexatom Document'}</div>
                {includeProvenance && (
                  <div className="text-[9.5px] font-mono text-[#525A54] truncate">
                    {sourceKind === 'converted' ? 'Converted Output' : 'Raw Input'} · {pipelineMeta.filename}
                    {pipelineMeta.sha256 ? ` · SHA-256 ${pipelineMeta.sha256.slice(0, 8)}` : ''}
                  </div>
                )}
              </div>
              <div
                className={`space-y-1 text-[10.5px] leading-relaxed ${
                  sourceKind === 'raw' || theme === 'technical-mono'
                    ? 'font-mono text-[9.5px]'
                    : theme === 'editorial-serif'
                    ? 'font-serif'
                    : 'font-devanagari'
                }`}
              >
                {previewLines.length > 0 ? (
                  previewLines.map((line, i) => (
                    <p key={i} className="truncate">
                      {line}
                    </p>
                  ))
                ) : (
                  <p className="text-[#525A54] italic">Paste text or convert a document to preview PDF output.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
