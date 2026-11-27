import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { BatchJob, BatchLogEntry, BatchRecordResult } from '../types';

export interface BatchSummaryPdfOptions {
  title?: string;
  paperSize?: 'a4' | 'letter';
  includeErrorLogs?: boolean;
  includeAnomalyRecords?: boolean;
  maxLogEntries?: number;
  maxAnomalyRows?: number;
}

export interface DetectedEncodingStat {
  encoding: string;
  fileCount: number;
  recordCount: number;
  sharePercent: number;
  affectedFiles: string[];
}

export interface BatchAnomalyItem {
  filename: string;
  recordId: string;
  sourceColumn: string;
  status: string;
  detectedFont: string;
  reason: string;
}

export interface BatchSummaryReportData {
  jobId: string;
  status: BatchJob['status'];
  createdAtUtc: string;
  completedAtUtc?: string;
  generatedAtUtc: string;
  totalFiles: number;
  processedFiles: number;
  succeededFiles: number;
  failedFiles: number;
  totalRecords: number;
  processedRecords: number;
  convertedRecords: number;
  warningRecords: number;
  failedRecords: number;
  successRatePercent: number;
  totalDurationMs: number;
  rowsPerSecond: number;
  files: Array<{
    filename: string;
    format: string;
    status: string;
    detectedFont: string;
    processedRecords: number;
    totalRecords: number;
    convertedRecords: number;
    warningRecords: number;
    failedRecords: number;
    durationMs: number;
    error?: string;
    plannedOutputsCount: number;
  }>;
  detectedEncodings: DetectedEncodingStat[];
  anomalies: BatchAnomalyItem[];
  errorLogs: BatchLogEntry[];
  totalLogCount: number;
  stderrCount: number;
}

export interface BatchSummaryPdfResult {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  pageCount: number;
  filesSummarized: number;
  encodingsDetected: number;
  anomaliesCount: number;
  errorLogsCount: number;
}

function toWinAnsiSafe(text: string): string {
  if (!text) return '';
  const replacements: Record<string, string> = {
    '\u2014': '--',
    '\u2013': '-',
    '\u2018': "'",
    '\u2019': "'",
    '\u201c': '"',
    '\u201d': '"',
    '\u2022': '*',
    '\u2026': '...',
    '\u00a0': ' ',
    '\u00b7': '|',
    '\u2192': '->',
    '\u2713': 'OK',
  };
  let out = '';
  for (const ch of text) {
    if (replacements[ch] !== undefined) {
      out += replacements[ch];
      continue;
    }
    const code = ch.codePointAt(0) ?? 32;
    if (code === 10 || code === 13 || code === 9) {
      out += ' ';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code >= 0xa1 && code <= 0xff) {
      out += ch;
    } else {
      out += `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
    }
  }
  return out;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = toWinAnsiSafe(text).trim();
  if (!safe) return [''];
  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(slice + ch, size) > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function truncateToWidth(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const safe = toWinAnsiSafe(text);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let out = '';
  for (const ch of safe) {
    if (font.widthOfTextAtSize(out + ch + '...', size) > maxWidth) break;
    out += ch;
  }
  return out ? `${out}...` : safe.slice(0, 6);
}

/**
 * Pure deterministic aggregator turning a BatchJob into structured Conversion Summary Report data.
 */
export function buildBatchSummaryReportData(job: BatchJob): BatchSummaryReportData {
  const totalDurationMs = Number(
    job.files.reduce((sum, f) => sum + Math.max(0, f.durationMs || 0), 0).toFixed(2)
  );
  const succeededFiles = job.files.filter(
    (f) => f.status === 'completed' || f.status === 'completed_with_warnings'
  ).length;
  const failedFiles = job.files.filter(
    (f) => f.status === 'failed' || f.status === 'unsupported'
  ).length;

  const successRatePercent =
    job.totalRecords > 0
      ? Math.round((job.convertedRecords / job.totalRecords) * 100)
      : job.totalFiles > 0
      ? Math.round((succeededFiles / job.totalFiles) * 100)
      : 0;

  // Aggregate detected encodings / font profiles across all files & records
  const encMap = new Map<string, { recordCount: number; files: Set<string> }>();
  let totalEncodedRecords = 0;

  for (const f of job.files) {
    if (f.records.length > 0) {
      for (const r of f.records) {
        const key = (r.detectedFont || f.detectedFont || 'unknown').trim() || 'unknown';
        const bucket = encMap.get(key) ?? { recordCount: 0, files: new Set<string>() };
        bucket.recordCount += 1;
        bucket.files.add(f.filename);
        encMap.set(key, bucket);
        totalEncodedRecords += 1;
      }
    } else {
      const tokens = (f.detectedFont || 'unknown')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const key of tokens.length > 0 ? tokens : ['unknown']) {
        const bucket = encMap.get(key) ?? { recordCount: 0, files: new Set<string>() };
        bucket.files.add(f.filename);
        encMap.set(key, bucket);
      }
    }
  }

  const detectedEncodings: DetectedEncodingStat[] = Array.from(encMap.entries())
    .map(([encoding, stats]) => ({
      encoding,
      fileCount: stats.files.size,
      recordCount: stats.recordCount,
      sharePercent:
        totalEncodedRecords > 0
          ? Math.round((stats.recordCount / totalEncodedRecords) * 100)
          : job.files.length > 0
          ? Math.round((stats.files.size / job.files.length) * 100)
          : 0,
      affectedFiles: Array.from(stats.files),
    }))
    .sort((a, b) => b.recordCount - a.recordCount || b.fileCount - a.fileCount || a.encoding.localeCompare(b.encoding));

  // Collect file-level and record-level anomalies
  const anomalies: BatchAnomalyItem[] = [];
  for (const f of job.files) {
    if (f.status === 'failed' || f.status === 'unsupported' || f.error) {
      anomalies.push({
        filename: f.filename,
        recordId: 'FILE',
        sourceColumn: '-',
        status: f.status,
        detectedFont: f.detectedFont || 'unknown',
        reason: f.error || `File processing ended with status "${f.status}".`,
      });
    }
    for (const r of f.records) {
      if (isAnomalousRecord(r)) {
        const codes = r.warningCodes && r.warningCodes.length > 0 ? r.warningCodes.join(', ') : '';
        const reason =
          r.error ||
          (codes
            ? `${codes} (${r.warningsCount} warning${r.warningsCount === 1 ? '' : 's'})`
            : `Flagged as ${r.status.replace(/_/g, ' ')}`);
        anomalies.push({
          filename: f.filename,
          recordId: r.recordId || `#${r.recordIndex + 1}`,
          sourceColumn: r.sourceColumn || '-',
          status: r.status,
          detectedFont: r.detectedFont || f.detectedFont || 'unknown',
          reason,
        });
      }
    }
  }

  // Collect warning & error execution logs
  const allLogs = job.files.flatMap((f) => f.logs ?? []);
  const errorLogs = allLogs.filter(
    (entry) => entry.stream === 'stderr' || entry.level === 'error' || entry.level === 'warn'
  );
  const stderrCount = allLogs.filter((entry) => entry.stream === 'stderr').length;

  return {
    jobId: job.id,
    status: job.status,
    createdAtUtc: job.createdAtUtc,
    completedAtUtc: job.completedAtUtc,
    generatedAtUtc: new Date().toISOString(),
    totalFiles: job.totalFiles,
    processedFiles: job.processedFiles,
    succeededFiles,
    failedFiles,
    totalRecords: job.totalRecords,
    processedRecords: job.processedRecords,
    convertedRecords: job.convertedRecords,
    warningRecords: job.warningRecords,
    failedRecords: job.failedRecords,
    successRatePercent,
    totalDurationMs,
    rowsPerSecond:
      job.rowsPerSecond ??
      (totalDurationMs > 0 ? Math.round(job.processedRecords / Math.max(totalDurationMs / 1000, 0.005)) : 0),
    files: job.files.map((f) => ({
      filename: f.filename,
      format: f.format,
      status: f.status,
      detectedFont: f.detectedFont || 'auto',
      processedRecords: f.processedRecords,
      totalRecords: f.totalRecords,
      convertedRecords: f.convertedRecords,
      warningRecords: f.warningRecords,
      failedRecords: f.failedRecords,
      durationMs: f.durationMs,
      error: f.error,
      plannedOutputsCount: (f.plannedOutputs ?? []).length,
    })),
    detectedEncodings,
    anomalies,
    errorLogs,
    totalLogCount: allLogs.length,
    stderrCount,
  };
}

function isAnomalousRecord(r: BatchRecordResult): boolean {
  return (
    Boolean(r.error) ||
    r.warningsCount > 0 ||
    r.status === 'review_required' ||
    r.status === 'malformed' ||
    r.status === 'unsupported' ||
    r.status === 'partially_decoded'
  );
}

/**
 * Generates a structured Conversion Summary Report PDF for a completed (or active) BatchJob,
 * listing files processed, detected encodings, anomalies, and error logs encountered.
 */
export async function generateBatchSummaryPdfBuffer(
  job: BatchJob,
  options: BatchSummaryPdfOptions = {}
): Promise<BatchSummaryPdfResult> {
  const data = buildBatchSummaryReportData(job);
  const paperSize = options.paperSize ?? 'a4';
  const includeErrorLogs = options.includeErrorLogs !== false;
  const includeAnomalyRecords = options.includeAnomalyRecords !== false;
  const maxLogEntries = Math.max(10, Math.min(250, options.maxLogEntries ?? 80));
  const maxAnomalyRows = Math.max(10, Math.min(250, options.maxAnomalyRows ?? 60));
  const title = (options.title || '').trim() || `Conversion Summary Report (${job.id})`;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(title));
  pdfDoc.setCreator('Hexatom Document Intelligence');
  pdfDoc.setProducer('Hexatom Batch Reporting Engine');

  const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = paperSize === 'letter' ? 612 : 595.28;
  const pageHeight = paperSize === 'letter' ? 792 : 841.89;
  const marginX = 44;
  const marginTop = 54;
  const marginBottom = 46;
  const contentWidth = pageWidth - marginX * 2;

  const emerald = rgb(0.106, 0.369, 0.247); // #1B5E3F
  const ink = rgb(0.094, 0.106, 0.094); // #181B18
  const muted = rgb(0.322, 0.353, 0.329); // #525A54
  const crimson = rgb(0.706, 0.137, 0.094); // #B42318
  const amber = rgb(0.58, 0.357, 0.0); // #945B00
  const border = rgb(0.84, 0.86, 0.83);
  const softFill = rgb(0.965, 0.969, 0.957);
  const headerFill = rgb(0.945, 0.953, 0.933);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - marginTop;

  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      pages.push(page);
      y = pageHeight - marginTop;
    }
  };

  const drawSectionHeading = (num: string, label: string, rightNote?: string) => {
    ensureSpace(34);
    y -= 6;
    page.drawText(`${num}. ${toWinAnsiSafe(label)}`, {
      x: marginX,
      y,
      size: 12,
      font: boldFont,
      color: ink,
    });
    if (rightNote) {
      const noteText = toWinAnsiSafe(rightNote);
      const nw = monoFont.widthOfTextAtSize(noteText, 8);
      page.drawText(noteText, {
        x: pageWidth - marginX - nw,
        y: y + 1,
        size: 8,
        font: monoFont,
        color: muted,
      });
    }
    y -= 7;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 0.9,
      color: emerald,
    });
    y -= 14;
  };

  // Title Banner
  page.drawText('HEXATOM DOCUMENT INTELLIGENCE', {
    x: marginX,
    y,
    size: 8.5,
    font: boldFont,
    color: emerald,
  });
  const statusTag = `STATUS: ${data.status.toUpperCase()}`;
  const stW = boldFont.widthOfTextAtSize(statusTag, 8.5);
  page.drawText(statusTag, {
    x: pageWidth - marginX - stW,
    y,
    size: 8.5,
    font: boldFont,
    color: data.failedFiles > 0 ? crimson : data.anomalies.length > 0 ? amber : emerald,
  });
  y -= 20;

  for (const ln of wrapText(title, boldFont, 16, contentWidth)) {
    page.drawText(ln, { x: marginX, y, size: 16, font: boldFont, color: ink });
    y -= 20;
  }

  page.drawText(
    toWinAnsiSafe(
      `Job ID: ${data.jobId}  |  Generated: ${data.generatedAtUtc}  |  Duration: ${data.totalDurationMs} ms  |  Throughput: ${data.rowsPerSecond.toLocaleString()} rec/sec`
    ),
    { x: marginX, y, size: 8.2, font: monoFont, color: muted }
  );
  y -= 18;

  // Section 1: Executive Summary Cards
  drawSectionHeading('1', 'Executive Bulk Processing Summary', `${data.successRatePercent}% record success`);
  ensureSpace(58);
  const cardGap = 8;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cardHeight = 46;
  const cards = [
    {
      label: 'Files Processed',
      value: `${data.processedFiles} / ${data.totalFiles}`,
      sub: `${data.succeededFiles} ok, ${data.failedFiles} failed`,
      color: ink,
    },
    {
      label: 'Records Converted',
      value: `${data.convertedRecords.toLocaleString()}`,
      sub: `of ${data.totalRecords.toLocaleString()} total`,
      color: emerald,
    },
    {
      label: 'Anomalies Flagged',
      value: `${data.anomalies.length.toLocaleString()}`,
      sub: `${data.warningRecords} warning rec(s)`,
      color: data.anomalies.length > 0 ? amber : ink,
    },
    {
      label: 'Error / Warn Logs',
      value: `${data.errorLogs.length.toLocaleString()}`,
      sub: `${data.stderrCount} stderr entries`,
      color: data.errorLogs.length > 0 ? crimson : emerald,
    },
  ];

  cards.forEach((c, idx) => {
    const cx = marginX + idx * (cardWidth + cardGap);
    page.drawRectangle({
      x: cx,
      y: y - cardHeight + 8,
      width: cardWidth,
      height: cardHeight,
      color: softFill,
      borderColor: border,
      borderWidth: 0.7,
    });
    page.drawText(c.label, { x: cx + 8, y: y - 4, size: 7.5, font: bodyFont, color: muted });
    page.drawText(c.value, { x: cx + 8, y: y - 20, size: 13, font: boldFont, color: c.color });
    page.drawText(c.sub, { x: cx + 8, y: y - 32, size: 7.2, font: monoFont, color: muted });
  });
  y -= cardHeight + 12;

  // Section 2: Files Processed
  drawSectionHeading('2', 'Files Processed', `${data.files.length} file(s)`);
  const fileCols = [
    { label: 'Filename', x: marginX, w: 150 },
    { label: 'Fmt', x: marginX + 154, w: 34 },
    { label: 'Status', x: marginX + 190, w: 82 },
    { label: 'Detected Encoding / Font', x: marginX + 276, w: 122 },
    { label: 'OK/W/F', x: marginX + 402, w: 58 },
    { label: 'Time', x: marginX + 464, w: 43 },
  ];

  const drawFileTableHeader = () => {
    ensureSpace(22);
    page.drawRectangle({
      x: marginX,
      y: y - 14,
      width: contentWidth,
      height: 17,
      color: headerFill,
      borderColor: border,
      borderWidth: 0.5,
    });
    for (const col of fileCols) {
      page.drawText(col.label, { x: col.x + 3, y: y - 9, size: 7.5, font: boldFont, color: ink });
    }
    y -= 20;
  };

  drawFileTableHeader();
  for (const f of data.files) {
    const rowNeeded = f.error ? 30 : 18;
    if (y - rowNeeded < marginBottom) {
      ensureSpace(rowNeeded + 24);
      drawFileTableHeader();
    }
    const statusColor =
      f.status === 'failed' || f.status === 'unsupported'
        ? crimson
        : f.status === 'completed_with_warnings'
        ? amber
        : emerald;

    page.drawText(truncateToWidth(f.filename, monoFont, 7.6, fileCols[0].w - 4), {
      x: fileCols[0].x + 3,
      y: y - 4,
      size: 7.6,
      font: monoFont,
      color: ink,
    });
    page.drawText(f.format.toUpperCase().slice(0, 6), {
      x: fileCols[1].x + 3,
      y: y - 4,
      size: 7.4,
      font: monoFont,
      color: muted,
    });
    page.drawText(truncateToWidth(f.status.replace(/_/g, ' '), boldFont, 7.3, fileCols[2].w - 4), {
      x: fileCols[2].x + 3,
      y: y - 4,
      size: 7.3,
      font: boldFont,
      color: statusColor,
    });
    page.drawText(truncateToWidth(f.detectedFont, bodyFont, 7.4, fileCols[3].w - 4), {
      x: fileCols[3].x + 3,
      y: y - 4,
      size: 7.4,
      font: bodyFont,
      color: ink,
    });
    page.drawText(`${f.convertedRecords}/${f.warningRecords}/${f.failedRecords}`, {
      x: fileCols[4].x + 3,
      y: y - 4,
      size: 7.4,
      font: monoFont,
      color: ink,
    });
    page.drawText(`${Math.round(f.durationMs)}ms`, {
      x: fileCols[5].x + 3,
      y: y - 4,
      size: 7.4,
      font: monoFont,
      color: muted,
    });
    y -= 14;

    if (f.error) {
      page.drawText(truncateToWidth(`Error: ${f.error}`, monoFont, 7.2, contentWidth - 12), {
        x: marginX + 8,
        y: y - 2,
        size: 7.2,
        font: monoFont,
        color: crimson,
      });
      y -= 12;
    }

    page.drawLine({
      start: { x: marginX, y: y + 2 },
      end: { x: pageWidth - marginX, y: y + 2 },
      thickness: 0.35,
      color: border,
    });
    y -= 4;
  }
  y -= 8;

  // Section 3: Detected Encodings & Font Profiles
  drawSectionHeading(
    '3',
    'Detected Encodings & Font Profiles',
    `${data.detectedEncodings.length} profile(s)`
  );
  if (data.detectedEncodings.length === 0) {
    ensureSpace(18);
    page.drawText('No encodings recorded for this batch job.', {
      x: marginX,
      y,
      size: 8.5,
      font: bodyFont,
      color: muted,
    });
    y -= 16;
  } else {
    const encCols = [
      { label: 'Encoding / Profile', x: marginX, w: 170 },
      { label: 'Records', x: marginX + 174, w: 60 },
      { label: 'Files', x: marginX + 238, w: 42 },
      { label: 'Share', x: marginX + 284, w: 46 },
      { label: 'Affected Files', x: marginX + 334, w: 173 },
    ];
    ensureSpace(22);
    page.drawRectangle({
      x: marginX,
      y: y - 14,
      width: contentWidth,
      height: 17,
      color: headerFill,
      borderColor: border,
      borderWidth: 0.5,
    });
    for (const c of encCols) {
      page.drawText(c.label, { x: c.x + 3, y: y - 9, size: 7.5, font: boldFont, color: ink });
    }
    y -= 20;

    for (const enc of data.detectedEncodings) {
      ensureSpace(18);
      page.drawText(truncateToWidth(enc.encoding, monoFont, 7.8, encCols[0].w - 4), {
        x: encCols[0].x + 3,
        y: y - 4,
        size: 7.8,
        font: monoFont,
        color: ink,
      });
      page.drawText(enc.recordCount.toLocaleString(), {
        x: encCols[1].x + 3,
        y: y - 4,
        size: 7.6,
        font: monoFont,
        color: emerald,
      });
      page.drawText(String(enc.fileCount), {
        x: encCols[2].x + 3,
        y: y - 4,
        size: 7.6,
        font: monoFont,
        color: ink,
      });
      page.drawText(`${enc.sharePercent}%`, {
        x: encCols[3].x + 3,
        y: y - 4,
        size: 7.6,
        font: monoFont,
        color: muted,
      });
      page.drawText(truncateToWidth(enc.affectedFiles.join(', '), bodyFont, 7.4, encCols[4].w - 4), {
        x: encCols[4].x + 3,
        y: y - 4,
        size: 7.4,
        font: bodyFont,
        color: muted,
      });
      y -= 15;
    }
  }
  y -= 8;

  // Section 4: Anomalies & Flagged Records
  if (includeAnomalyRecords) {
    drawSectionHeading(
      '4',
      'Anomalies & Flagged Records',
      `${data.anomalies.length} total${data.anomalies.length > maxAnomalyRows ? ` (showing first ${maxAnomalyRows})` : ''}`
    );
    if (data.anomalies.length === 0) {
      ensureSpace(18);
      page.drawText('No file errors, ambiguous profiles, or record-level anomalies detected.', {
        x: marginX,
        y,
        size: 8.5,
        font: bodyFont,
        color: emerald,
      });
      y -= 16;
    } else {
      const anCols = [
        { label: 'File', x: marginX, w: 112 },
        { label: 'Record', x: marginX + 116, w: 58 },
        { label: 'Column', x: marginX + 178, w: 72 },
        { label: 'Status', x: marginX + 254, w: 72 },
        { label: 'Anomaly / Reason', x: marginX + 330, w: 177 },
      ];
      const drawAnomalyHeader = () => {
        ensureSpace(22);
        page.drawRectangle({
          x: marginX,
          y: y - 14,
          width: contentWidth,
          height: 17,
          color: headerFill,
          borderColor: border,
          borderWidth: 0.5,
        });
        for (const c of anCols) {
          page.drawText(c.label, { x: c.x + 3, y: y - 9, size: 7.4, font: boldFont, color: ink });
        }
        y -= 20;
      };

      drawAnomalyHeader();
      for (const item of data.anomalies.slice(0, maxAnomalyRows)) {
        if (y - 18 < marginBottom) {
          ensureSpace(40);
          drawAnomalyHeader();
        }
        const stColor =
          item.status === 'failed' || item.status === 'malformed' || item.status === 'unsupported'
            ? crimson
            : amber;
        page.drawText(truncateToWidth(item.filename, monoFont, 7.2, anCols[0].w - 4), {
          x: anCols[0].x + 3,
          y: y - 4,
          size: 7.2,
          font: monoFont,
          color: ink,
        });
        page.drawText(truncateToWidth(item.recordId, monoFont, 7.2, anCols[1].w - 4), {
          x: anCols[1].x + 3,
          y: y - 4,
          size: 7.2,
          font: monoFont,
          color: ink,
        });
        page.drawText(truncateToWidth(item.sourceColumn, monoFont, 7.2, anCols[2].w - 4), {
          x: anCols[2].x + 3,
          y: y - 4,
          size: 7.2,
          font: monoFont,
          color: muted,
        });
        page.drawText(truncateToWidth(item.status.replace(/_/g, ' '), boldFont, 7.1, anCols[3].w - 4), {
          x: anCols[3].x + 3,
          y: y - 4,
          size: 7.1,
          font: boldFont,
          color: stColor,
        });
        page.drawText(truncateToWidth(item.reason, bodyFont, 7.2, anCols[4].w - 4), {
          x: anCols[4].x + 3,
          y: y - 4,
          size: 7.2,
          font: bodyFont,
          color: ink,
        });
        y -= 15;
      }
    }
    y -= 8;
  }

  // Section 5: Execution Error & Warning Logs
  if (includeErrorLogs) {
    drawSectionHeading(
      '5',
      'Error & Warning Execution Logs (stderr)',
      `${data.errorLogs.length} of ${data.totalLogCount} log entries`
    );
    if (data.errorLogs.length === 0) {
      ensureSpace(18);
      page.drawText('Zero error or warning log lines were emitted during batch execution.', {
        x: marginX,
        y,
        size: 8.5,
        font: bodyFont,
        color: emerald,
      });
      y -= 16;
    } else {
      const slice = data.errorLogs.slice(0, maxLogEntries);
      for (const entry of slice) {
        const recTag = entry.recordId ? ` [rec:${entry.recordId}]` : '';
        const codeTag = entry.code ? ` [${entry.code}]` : '';
        const logLine = `[${entry.level.toUpperCase()}] [${entry.stage}] ${entry.filename}${recTag}${codeTag}: ${entry.message}`;
        const wrapped = wrapText(logLine, monoFont, 7.3, contentWidth - 12);
        const blockH = wrapped.length * 10.5 + 6;
        ensureSpace(blockH + 2);
        page.drawRectangle({
          x: marginX,
          y: y - blockH + 6,
          width: contentWidth,
          height: blockH,
          color: softFill,
          borderColor: border,
          borderWidth: 0.4,
        });
        let ly = y - 4;
        const lineColor = entry.level === 'error' ? crimson : amber;
        for (const wln of wrapped) {
          page.drawText(wln, { x: marginX + 6, y: ly, size: 7.3, font: monoFont, color: lineColor });
          ly -= 10.5;
        }
        y -= blockH + 3;
      }
    }
  }

  // Running Header & Footer on every page
  const safeHeader = toWinAnsiSafe(`Hexatom Conversion Summary Report  |  ${data.jobId}`);
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    p.drawText(safeHeader, {
      x: marginX,
      y: pageHeight - 24,
      size: 7.8,
      font: bodyFont,
      color: muted,
    });
    const footerLeft = 'Local-First Processing Audit  |  Hexatom Document Intelligence';
    p.drawText(footerLeft, {
      x: marginX,
      y: 22,
      size: 7.5,
      font: bodyFont,
      color: muted,
    });
    const pageNum = `Page ${i + 1} of ${pages.length}`;
    const pw = bodyFont.widthOfTextAtSize(pageNum, 7.5);
    p.drawText(pageNum, {
      x: pageWidth - marginX - pw,
      y: 22,
      size: 7.5,
      font: bodyFont,
      color: muted,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const safeStem = job.id.replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    filename: `hexatom_summary_report_${safeStem}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(pdfBytes),
    pageCount: pages.length,
    filesSummarized: data.files.length,
    encodingsDetected: data.detectedEncodings.length,
    anomaliesCount: data.anomalies.length,
    errorLogsCount: data.errorLogs.length,
  };
}
