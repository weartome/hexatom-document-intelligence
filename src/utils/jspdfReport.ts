import { jsPDF } from 'jspdf';
import type { ConversionResult } from '../../converter/types';

export interface JsPdfReportOptions {
  title?: string;
  paperSize?: 'a4' | 'letter';
  includeProvenance?: boolean;
  includeWarnings?: boolean;
  watermarkText?: string;
}

export interface JsPdfReportSummary {
  title: string;
  outputFilename: string;
  sourceFilename: string;
  generatedAtUtc: string;
  detectedFormat: string;
  detectedEncoding: string;
  status: string;
  evidenceLabel: string;
  sha256Short: string;
  hasNonLatinUnicode: boolean;
  lineCount: number;
  metrics: Array<{ label: string; value: string }>;
}

export function sanitizePdfFilename(filename: string): string {
  const base = (filename || 'hexatom-report')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${base || 'hexatom_report'}_unicode_report.pdf`;
}

export function containsNonLatinUnicode(text: string): boolean {
  // Detects characters outside printable ASCII + basic Latin-1 (e.g., Devanagari U+0900..U+097F, Myanmar U+1000..U+109F)
  return /[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/.test(text);
}

export function buildPdfReportMetadata(
  result: ConversionResult,
  options: JsPdfReportOptions = {}
): JsPdfReportSummary {
  const sourceFilename = result.metadata.filename || 'pasted-input.txt';
  const defaultTitle = sourceFilename.replace(/\.[^.]+$/, '') || 'Unicode Conversion Report';
  const title = (options.title?.trim() || defaultTitle).slice(0, 120);
  const normalizedBody = (result.convertedText || '').replace(/\r\n?/g, '\n');

  return {
    title,
    outputFilename: sanitizePdfFilename(sourceFilename),
    sourceFilename,
    generatedAtUtc: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    detectedFormat: result.metadata.detectedFormat.toUpperCase(),
    detectedEncoding: result.metadata.detectedEncoding,
    status: result.status.replace(/_/g, ' '),
    evidenceLabel: result.evidenceLabel,
    sha256Short: result.metadata.sourceSha256.slice(0, 16),
    hasNonLatinUnicode: containsNonLatinUnicode(normalizedBody),
    lineCount: normalizedBody ? normalizedBody.split('\n').length : 0,
    metrics: [
      { label: 'Legacy Runs Decoded', value: String(result.summary.legacyRunsConverted) },
      { label: 'Latin Preserved', value: String(result.summary.englishRunsPreserved) },
      { label: 'Unicode Preserved', value: String(result.summary.unicodeRunsPreserved) },
      { label: 'Symbols / Warnings', value: `${result.summary.symbolRunsFlagged} / ${result.warnings.length}` },
    ],
  };
}

function drawHeaderAndFooter(
  doc: jsPDF,
  pageNumber: number,
  totalPages: number,
  meta: JsPdfReportSummary,
  watermarkText?: string
): void {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;

  if (watermarkText && watermarkText.trim()) {
    doc.saveGraphicsState();
    doc.setTextColor(210, 216, 212);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(34);
    doc.text(watermarkText.trim().slice(0, 48), pageW / 2, pageH / 2, {
      align: 'center',
      angle: 35,
    });
    doc.restoreGraphicsState();
  }

  // Subtle top bar on continuation pages
  if (pageNumber > 1) {
    doc.setDrawColor(224, 227, 220);
    doc.setLineWidth(0.3);
    doc.line(marginX, 13, pageW - marginX, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(82, 90, 84);
    doc.text(`Hexatom Document Intelligence  |  ${meta.title}`, marginX, 10.5);
    doc.text(meta.sha256Short, pageW - marginX, 10.5, { align: 'right' });
  }

  // Clean architectural footer on every page
  doc.setDrawColor(224, 227, 220);
  doc.setLineWidth(0.3);
  doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 90, 84);
  doc.text('Hexatom Document Intelligence  ·  Local-First Deterministic Unicode Pipeline', marginX, pageH - 9);
  doc.text(`Page ${pageNumber} of ${totalPages}`, pageW - marginX, pageH - 9, { align: 'right' });
}

interface CanvasPageSlice {
  dataUrl: string;
  heightMm: number;
}

/**
 * Renders Unicode text (including Devanagari / Myanmar complex shaping) into crisp high-DPI
 * canvas slices so jsPDF never garbles non-Latin glyphs with its default WinAnsi Helvetica font.
 */
function renderUnicodeSlicesForJsPdf(
  text: string,
  contentWidthMm: number,
  firstPageAvailableMm: number,
  subsequentPageAvailableMm: number
): CanvasPageSlice[] | null {
  if (typeof document === 'undefined') return null;

  const pxPerMm = 3.7795275591;
  const dpiScale = 2.5;
  const widthCssPx = Math.round(contentWidthMm * pxPerMm);
  const fontSizePx = 13.5;
  const lineHeightPx = 22;
  const fontStack = `'Noto Sans Devanagari', 'DM Sans', 'Segoe UI', system-ui, sans-serif`;

  // Measure and wrap text lines cleanly
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = `400 ${fontSizePx}px ${fontStack}`;

  const rawLines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const wrappedLines: string[] = [];
  const maxTextWidth = widthCssPx - 8;

  for (const rawLine of rawLines) {
    if (rawLine.trim().length === 0) {
      wrappedLines.push('');
      continue;
    }
    const words = rawLine.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (mCtx.measureText(candidate).width <= maxTextWidth) {
        current = candidate;
      } else {
        if (current) wrappedLines.push(current);
        // Break overly long single tokens cleanly
        if (mCtx.measureText(word).width > maxTextWidth) {
          let chunk = '';
          for (const ch of Array.from(word)) {
            if (mCtx.measureText(chunk + ch).width > maxTextWidth && chunk) {
              wrappedLines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) wrappedLines.push(current);
  }

  const slices: CanvasPageSlice[] = [];
  let lineIdx = 0;
  let isFirst = true;

  while (lineIdx < wrappedLines.length) {
    const availMm = isFirst ? firstPageAvailableMm : subsequentPageAvailableMm;
    const maxLinesThisPage = Math.max(1, Math.floor((availMm * pxPerMm) / lineHeightPx));
    const pageLines = wrappedLines.slice(lineIdx, lineIdx + maxLinesThisPage);
    lineIdx += pageLines.length;
    isFirst = false;

    const sliceHeightPx = Math.max(lineHeightPx, pageLines.length * lineHeightPx + 6);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(widthCssPx * dpiScale);
    canvas.height = Math.round(sliceHeightPx * dpiScale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(dpiScale, dpiScale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthCssPx, sliceHeightPx);
    ctx.fillStyle = '#181B18';
    ctx.font = `400 ${fontSizePx}px ${fontStack}`;
    ctx.textBaseline = 'top';

    pageLines.forEach((line, idx) => {
      if (line.length > 0) {
        ctx.fillText(line, 2, idx * lineHeightPx + 3);
      }
    });

    slices.push({
      dataUrl: canvas.toDataURL('image/png'),
      heightMm: sliceHeightPx / pxPerMm,
    });
  }

  return slices;
}

/**
 * Generates a structured, multi-page PDF report using jsPDF.
 * Supports full Unicode/Devanagari rendering in the browser and deterministic vector fallback in headless Node.
 */
export function generateUnicodePdfReport(
  result: ConversionResult,
  options: JsPdfReportOptions = {}
): { doc: jsPDF; meta: JsPdfReportSummary; pageCount: number } {
  const meta = buildPdfReportMetadata(result, options);
  const paper = options.paperSize ?? 'a4';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: paper,
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 20;

  // 1. Report Header Banner (Restrained Hexatom Emerald)
  doc.setFillColor(27, 94, 63);
  doc.rect(marginX, 14, contentW, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(27, 94, 63);
  doc.text('HEXATOM DOCUMENT INTELLIGENCE  ·  UNICODE CONVERSION REPORT', marginX, 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(24, 27, 24);
  const titleLines = doc.splitTextToSize(meta.title, contentW);
  doc.text(titleLines, marginX, 28);

  let y = 28 + titleLines.length * 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 90, 84);
  doc.text(
    `Generated: ${meta.generatedAtUtc}   ·   Source: ${meta.sourceFilename}   ·   SHA-256: ${meta.sha256Short}`,
    marginX,
    y
  );
  y += 5;

  // 2. Provenance & Summary Strip
  if (options.includeProvenance !== false) {
    doc.setFillColor(248, 248, 246);
    doc.setDrawColor(224, 227, 220);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, y, contentW, 21, 1.5, 1.5, 'FD');

    const colW = contentW / 4;
    const topMeta = [
      { k: 'FORMAT', v: meta.detectedFormat },
      { k: 'ENCODING', v: meta.detectedEncoding },
      { k: 'STATUS', v: meta.status.toUpperCase() },
      { k: 'EVIDENCE', v: meta.evidenceLabel },
    ];
    topMeta.forEach((item, idx) => {
      const cx = marginX + 3 + idx * colW;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(82, 90, 84);
      doc.text(item.k, cx, y + 5.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(24, 27, 24);
      doc.text(item.v.slice(0, 22), cx, y + 10.2);
    });

    doc.setDrawColor(224, 227, 220);
    doc.line(marginX + 3, y + 12.5, marginX + contentW - 3, y + 12.5);

    meta.metrics.forEach((m, idx) => {
      const cx = marginX + 3 + idx * colW;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(82, 90, 84);
      doc.text(`${m.label}: `, cx, y + 17.5);
      const labelW = doc.getTextWidth(`${m.label}: `);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(24, 27, 24);
      doc.text(m.value, cx + labelW, y + 17.5);
    });

    y += 27;
  } else {
    y += 3;
  }

  // 3. Converted Unicode Output Section
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(27, 94, 63);
  doc.text('Converted Unicode Output', marginX, y);
  doc.setDrawColor(224, 227, 220);
  doc.line(marginX, y + 2, pageW - marginX, y + 2);
  y += 7;

  const bodyText = (result.convertedText || '(Empty converted output)').replace(/\r\n?/g, '\n');

  const canvasSlices = meta.hasNonLatinUnicode
    ? renderUnicodeSlicesForJsPdf(bodyText, contentW, Math.max(30, bottomLimit - y), bottomLimit - 20)
    : null;

  if (canvasSlices && canvasSlices.length > 0) {
    canvasSlices.forEach((slice, idx) => {
      if (idx > 0) {
        doc.addPage();
        y = 18;
      }
      doc.addImage(slice.dataUrl, 'PNG', marginX, y, contentW, slice.heightMm, undefined, 'FAST');
      y += slice.heightMm + 4;
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(24, 27, 24);
    const safeAscii = bodyText.replace(/\t/g, '    ');
    const wrapped = doc.splitTextToSize(safeAscii, contentW) as string[];
    const lineHeightMm = 5.2;

    for (const line of wrapped) {
      if (y + lineHeightMm > bottomLimit) {
        doc.addPage();
        y = 19;
      }
      doc.text(line, marginX, y);
      y += lineHeightMm;
    }
    y += 4;
  }

  // 4. Optional Diagnostics & Warnings Section
  if (options.includeWarnings !== false && result.warnings.length > 0) {
    if (y + 20 > bottomLimit) {
      doc.addPage();
      y = 19;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(148, 91, 0);
    doc.text(`Pipeline Diagnostics & Review Flags (${result.warnings.length})`, marginX, y);
    doc.setDrawColor(224, 227, 220);
    doc.line(marginX, y + 2, pageW - marginX, y + 2);
    y += 6.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(60, 66, 62);
    for (const w of result.warnings.slice(0, 20)) {
      const entry = `[${w.severity.toUpperCase()}] ${w.code}: ${w.message}`;
      const lines = doc.splitTextToSize(entry, contentW) as string[];
      if (y + lines.length * 4.2 > bottomLimit) {
        doc.addPage();
        y = 19;
      }
      doc.text(lines, marginX, y);
      y += lines.length * 4.2 + 1.5;
    }
  }

  // Stamp consistent headers, watermarks, and "Page X of Y" footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawHeaderAndFooter(doc, p, totalPages, meta, options.watermarkText);
  }

  return { doc, meta, pageCount: totalPages };
}

export function downloadUnicodePdfReport(
  result: ConversionResult,
  options: JsPdfReportOptions = {}
): { filename: string; pageCount: number; usedUnicodeCanvas: boolean } {
  const { doc, meta, pageCount } = generateUnicodePdfReport(result, options);
  doc.save(meta.outputFilename);
  return {
    filename: meta.outputFilename,
    pageCount,
    usedUnicodeCanvas: meta.hasNonLatinUnicode,
  };
}
