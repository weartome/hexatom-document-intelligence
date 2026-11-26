import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { resolveBatchOutputPath } from '../batch/batch-runner';
import { escapeHtml } from '../normalization/cleanup';
import type { BatchFileResult, BatchJob, BatchOutputFormat, ConversionResult } from '../types';

export type ExportFormat = 'txt' | 'html' | 'csv' | 'json' | 'jsonl' | 'xlsx' | 'docx' | 'report';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Builds a valid, UTF-8 / Devanagari-safe OpenXML Word (.docx) archive using JSZip.
 */
export async function generateDocxBuffer(params: {
  title: string;
  bodyText: string;
  subtitle?: string;
}): Promise<Buffer> {
  const zip = new JSZip();
  const titleXml = escapeXml(params.title || 'Hexatom Converted Document');
  const subtitleXml = params.subtitle ? escapeXml(params.subtitle) : '';
  const paragraphs = params.bodyText.replace(/\r\n?/g, '\n').split('\n');

  const bodyParagraphsXml = paragraphs
    .map((line) => {
      const escaped = escapeXml(line);
      return `<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${escaped}</w:t></w:r></w:p>`;
    })
    .join('');

  const subtitleParaXml = subtitleXml
    ? `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:color w:val="525A54"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${subtitleXml}</w:t></w:r></w:p>`
    : '';

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:spacing w:after="120"/></w:pPr>
      <w:r>
        <w:rPr><w:b/><w:color w:val="1B5E3F"/><w:sz w:val="32"/></w:rPr>
        <w:t xml:space="preserve">${titleXml}</w:t>
      </w:r>
    </w:p>
    ${subtitleParaXml}
    ${bodyParagraphsXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('word/document.xml', documentXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function exportConversionResultAsync(
  result: ConversionResult,
  format: ExportFormat
): Promise<{ filename: string; mimeType: string; content: Buffer | string }> {
  const baseName = result.metadata.filename.replace(/\.[^.]+$/, '') || 'converted';
  if (format === 'docx') {
    const buf = await generateDocxBuffer({
      title: result.metadata.filename,
      subtitle: `Hexatom Unicode Output | Status: ${result.status} | SHA-256: ${result.metadata.sourceSha256.slice(0, 16)}`,
      bodyText: result.convertedText,
    });
    return {
      filename: `${baseName}_unicode.docx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: buf,
    };
  }
  return exportConversionResult(result, format);
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportConversionResult(
  result: ConversionResult,
  format: Exclude<ExportFormat, 'docx'>
): { filename: string; mimeType: string; content: Buffer | string } {
  const baseName = result.metadata.filename.replace(/\.[^.]+$/, '') || 'converted';

  if (format === 'txt') {
    return {
      filename: `${baseName}_unicode.txt`,
      mimeType: 'text/plain; charset=utf-8',
      content: result.convertedText,
    };
  }

  if (format === 'html') {
    const html = `<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(result.metadata.filename)} — Hexatom Unicode Output</title>
<style>
  body { font-family: "Noto Sans Devanagari", "DM Sans", system-ui, sans-serif; line-height: 1.65; color: #181B18; max-width: 78ch; margin: 2rem auto; padding: 0 1.25rem; background: #F8F8F6; }
  header { border-bottom: 1px solid #E0E3DC; padding-bottom: 0.75rem; margin-bottom: 1.5rem; font-size: 0.875rem; color: #525A54; }
  main { background: #FFFFFF; border: 1px solid #E0E3DC; padding: 1.5rem; border-radius: 6px; white-space: pre-wrap; }
</style>
</head>
<body>
<header>
  <strong>${escapeHtml(result.metadata.filename)}</strong> &middot; Status: ${escapeHtml(result.status)} &middot; Source SHA-256: <code>${escapeHtml(result.metadata.sourceSha256.slice(0, 16))}</code>
</header>
<main>${result.cleanHtmlPreview}</main>
</body>
</html>`;
    return {
      filename: `${baseName}_unicode.html`,
      mimeType: 'text/html; charset=utf-8',
      content: html,
    };
  }

  if (format === 'json') {
    return {
      filename: `${baseName}_structured.json`,
      mimeType: 'application/json; charset=utf-8',
      content: JSON.stringify(result, null, 2),
    };
  }

  if (format === 'jsonl') {
    const lines = result.runs
      .filter((r) => r.scriptClass !== 'control')
      .map((r) =>
        JSON.stringify({
          conversionId: result.id,
          sourceSha256: result.metadata.sourceSha256,
          runIndex: r.index,
          sourceLocator: r.sourceLocator,
          sourceFontName: r.sourceFontName,
          mappingProfile: r.mappingProfile,
          extractedText: r.extractedText,
          convertedText: r.convertedText,
          status: r.status,
          evidenceLabel: r.evidenceLabel,
          warnings: r.warnings,
        })
      );
    return {
      filename: `${baseName}_runs.jsonl`,
      mimeType: 'application/x-ndjson; charset=utf-8',
      content: lines.join('\n'),
    };
  }

  if (format === 'csv') {
    const headers = [
      'run_index',
      'line',
      'source_locator',
      'source_font',
      'mapping_profile',
      'status',
      'evidence_label',
      'extracted_text',
      'converted_unicode',
      'warnings',
    ];
    const rows = result.runs
      .filter((r) => r.scriptClass !== 'control')
      .map((r) =>
        [
          r.index,
          r.logicalLine,
          r.sourceLocator ?? '',
          r.sourceFontName,
          r.mappingProfile,
          r.status,
          r.evidenceLabel,
          r.extractedText,
          r.convertedText,
          r.warnings.join('; '),
        ]
          .map(csvCell)
          .join(',')
      );
    // Add UTF-8 BOM so Microsoft Excel on Windows displays Devanagari Unicode cleanly
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    return {
      filename: `${baseName}_runs.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: csv,
    };
  }

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const runRows = result.runs
      .filter((r) => r.scriptClass !== 'control')
      .map((r) => ({
        RunIndex: r.index,
        Line: r.logicalLine,
        SourceLocator: r.sourceLocator ?? '',
        SourceFont: r.sourceFontName,
        Profile: r.mappingProfile,
        Status: r.status,
        Evidence: r.evidenceLabel,
        ExtractedSource: r.extractedText,
        ConvertedUnicode: r.convertedText,
        Warnings: r.warnings.join('; '),
      }));
    const wsRuns = XLSX.utils.json_to_sheet(runRows);
    XLSX.utils.book_append_sheet(wb, wsRuns, 'ConvertedRuns');

    const metaRows = [
      { Field: 'Filename', Value: result.metadata.filename },
      { Field: 'Status', Value: result.status },
      { Field: 'EvidenceLabel', Value: result.evidenceLabel },
      { Field: 'DetectedFormat', Value: result.metadata.detectedFormat },
      { Field: 'DetectedEncoding', Value: result.metadata.detectedEncoding },
      { Field: 'SourceSHA256', Value: result.metadata.sourceSha256 },
      { Field: 'OutputSHA256', Value: result.metadata.outputSha256 },
      { Field: 'EngineVersion', Value: result.metadata.engineVersion },
      { Field: 'MappingVersion', Value: result.metadata.mappingVersion },
      { Field: 'ProcessedAtUTC', Value: result.metadata.processedAtUtc },
    ];
    const wsMeta = XLSX.utils.json_to_sheet(metaRows);
    XLSX.utils.book_append_sheet(wb, wsMeta, 'Provenance');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    return {
      filename: `${baseName}_unicode.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: buf,
    };
  }

  // Structured conversion audit report
  const report = {
    reportType: 'Hexatom Conversion Audit Manifest',
    generatedAtUtc: new Date().toISOString(),
    reproducibility: {
      engineVersion: result.metadata.engineVersion,
      parserVersion: result.metadata.parserVersion,
      mappingVersion: result.metadata.mappingVersion,
      settings: result.metadata.settings,
      sourceSha256: result.metadata.sourceSha256,
      outputSha256: result.metadata.outputSha256,
      sourceOriginNote: result.metadata.sourceOriginNote,
    },
    status: result.status,
    evidenceLabel: result.evidenceLabel,
    summary: result.summary,
    fontTable: result.fontTable,
    stages: result.stages,
    warnings: result.warnings,
    reviewRequiredRuns: result.runs
      .filter((r) => r.status !== 'decoded' && r.status !== 'preserved')
      .map((r) => ({
        runIndex: r.index,
        sourceLocator: r.sourceLocator,
        sourceFontName: r.sourceFontName,
        extractedText: r.extractedText,
        convertedText: r.convertedText,
        status: r.status,
        warnings: r.warnings,
        unresolvedSegments: r.unresolvedSegments,
      })),
  };

  return {
    filename: `${baseName}_audit_report.json`,
    mimeType: 'application/json; charset=utf-8',
    content: JSON.stringify(report, null, 2),
  };
}

function deriveConversionOutcome(status: string, warningsCount: number, error?: string): string {
  if (error || status === 'malformed' || status === 'failed' || status === 'unsupported') {
    return 'failed';
  }
  if (status === 'review_required' || status === 'partially_decoded') {
    return 'review_required';
  }
  return warningsCount > 0 ? 'succeeded_with_warnings' : 'succeeded';
}

interface BatchExportRow {
  job_id: string;
  source_reference: string;
  filename: string;
  format: string;
  file_status: string;
  processed_status: string;
  record_index: number;
  record_id: string;
  column: string;
  target_field: string;
  detected_font: string;
  status: string;
  conversion_outcome: string;
  warnings_count: number;
  warning_codes: string;
  source_sha256: string;
  original_value: string;
  final_unicode_text: string;
  converted_unicode: string;
  error: string;
}

export function exportBatchJob(
  job: BatchJob,
  format: 'csv' | 'json' | 'txt' | 'jsonl' | 'xlsx' | 'report'
): { filename: string; mimeType: string; content: Buffer | string } {
  const flatRows: BatchExportRow[] = job.files.flatMap((file): BatchExportRow[] => {
    if (file.records.length === 0) {
      const outcome = deriveConversionOutcome(file.status, file.warningRecords, file.error);
      return [
        {
          job_id: job.id,
          source_reference: file.filename,
          filename: file.filename,
          format: file.format,
          file_status: file.status,
          processed_status: outcome,
          record_index: 0,
          record_id: file.filename,
          column: 'document',
          target_field: 'legacy_text',
          detected_font: file.detectedFont,
          status: file.status,
          conversion_outcome: outcome,
          warnings_count: file.warningRecords,
          warning_codes: file.status === 'unsupported' ? 'UNSUPPORTED_FORMAT' : '',
          source_sha256: '',
          original_value: '',
          final_unicode_text: '',
          converted_unicode: '',
          error: file.error ?? '',
        },
      ];
    }
    return file.records.map((rec) => {
      const outcome = deriveConversionOutcome(rec.status, rec.warningsCount, rec.error);
      return {
        job_id: job.id,
        source_reference: `${file.filename}#${rec.recordId}:${rec.sourceColumn}`,
        filename: file.filename,
        format: file.format,
        file_status: file.status,
        processed_status: outcome,
        record_index: rec.recordIndex,
        record_id: rec.recordId,
        column: rec.sourceColumn,
        target_field: rec.targetField ?? '',
        detected_font: rec.detectedFont,
        status: rec.status,
        conversion_outcome: outcome,
        warnings_count: rec.warningsCount,
        warning_codes: (rec.warningCodes ?? []).join('; '),
        source_sha256: rec.sourceSha256,
        original_value: rec.originalValue,
        final_unicode_text: rec.convertedValue,
        converted_unicode: rec.convertedValue,
        error: rec.error ?? '',
      };
    });
  });

  if (format === 'txt') {
    const blocks = job.files.map((f) => {
      const header = `=== ${f.filename} (${f.status}) ===`;
      const body = f.records
        .map((r) => `[${r.recordId} | ${r.sourceColumn}] ${r.convertedValue}`)
        .join('\n');
      return `${header}\n${body}`;
    });
    return {
      filename: `${job.id}_results.txt`,
      mimeType: 'text/plain; charset=utf-8',
      content: blocks.join('\n\n'),
    };
  }

  if (format === 'json') {
    const failedFiles = job.files.filter(
      (f) => f.status === 'failed' || f.status === 'unsupported'
    ).length;
    return {
      filename: `${job.id}_results.json`,
      mimeType: 'application/json; charset=utf-8',
      content: JSON.stringify(
        {
          jobId: job.id,
          status: job.status,
          createdAtUtc: job.createdAtUtc,
          completedAtUtc: job.completedAtUtc,
          outputConfig: job.outputConfig,
          summary: {
            totalFiles: job.totalFiles,
            processedFiles: job.processedFiles,
            failedFiles,
            totalRecords: job.totalRecords,
            processedRecords: job.processedRecords,
            convertedRecords: job.convertedRecords,
            warningRecords: job.warningRecords,
            failedRecords: job.failedRecords,
          },
          files: job.files.map(({ records: _omit, ...fileSummary }) => fileSummary),
          results: flatRows,
        },
        null,
        2
      ),
    };
  }

  if (format === 'jsonl') {
    return {
      filename: `${job.id}_results.jsonl`,
      mimeType: 'application/x-ndjson; charset=utf-8',
      content: flatRows.map((r) => JSON.stringify(r)).join('\n'),
    };
  }

  if (format === 'csv') {
    const headers: (keyof BatchExportRow)[] = [
      'job_id',
      'source_reference',
      'filename',
      'format',
      'file_status',
      'processed_status',
      'record_index',
      'record_id',
      'column',
      'target_field',
      'detected_font',
      'status',
      'conversion_outcome',
      'warnings_count',
      'warning_codes',
      'source_sha256',
      'original_value',
      'final_unicode_text',
      'converted_unicode',
      'error',
    ];
    const lines = flatRows.map((r) => headers.map((h) => csvCell(r[h])).join(','));
    return {
      filename: `${job.id}_results.csv`,
      mimeType: 'text/csv; charset=utf-8',
      content: '\uFEFF' + [headers.join(','), ...lines].join('\r\n'),
    };
  }

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(flatRows);
    XLSX.utils.book_append_sheet(wb, ws, 'BatchConverted');
    const summaryRows = job.files.map((f) => ({
      Filename: f.filename,
      Format: f.format,
      DetectedFont: f.detectedFont,
      TotalRecords: f.totalRecords,
      Converted: f.convertedRecords,
      Warnings: f.warningRecords,
      ReviewRequired: f.reviewRequiredRecords,
      Failed: f.failedRecords,
      DurationMs: f.durationMs,
      Status: f.status,
    }));
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'FileSummary');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    return {
      filename: `${job.id}_results.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: buf,
    };
  }

  return {
    filename: `${job.id}_audit_report.json`,
    mimeType: 'application/json; charset=utf-8',
    content: JSON.stringify(
      {
        reportType: 'Hexatom Batch Processing Audit Manifest',
        jobId: job.id,
        status: job.status,
        createdAtUtc: job.createdAtUtc,
        completedAtUtc: job.completedAtUtc,
        outputConfig: job.outputConfig,
        totals: {
          files: job.totalFiles,
          records: job.totalRecords,
          converted: job.convertedRecords,
          warnings: job.warningRecords,
          failed: job.failedRecords,
        },
        options: job.options,
        fileSummaries: job.files.map(({ records: _omit, ...rest }) => rest),
      },
      null,
      2
    ),
  };
}

function renderSingleFileBatchOutput(
  file: BatchFileResult,
  format: BatchOutputFormat
): Buffer | string {
  if (format === 'txt') {
    return file.records
      .map((r) => `[${r.recordId} | ${r.sourceColumn}] ${r.convertedValue}`)
      .join('\n');
  }
  if (format === 'json') {
    return JSON.stringify(file, null, 2);
  }
  if (format === 'jsonl') {
    return file.records.map((r) => JSON.stringify({ filename: file.filename, ...r })).join('\n');
  }
  if (format === 'csv') {
    const headers = [
      'record_index',
      'record_id',
      'column',
      'detected_font',
      'status',
      'warnings_count',
      'source_sha256',
      'original_value',
      'converted_unicode',
      'error',
    ];
    const lines = file.records.map((r) =>
      [
        r.recordIndex,
        r.recordId,
        r.sourceColumn,
        r.detectedFont,
        r.status,
        r.warningsCount,
        r.sourceSha256,
        r.originalValue,
        r.convertedValue,
        r.error ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
    return '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
  }

  // xlsx
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    file.records.map((r) => ({
      RecordIndex: r.recordIndex,
      RecordID: r.recordId,
      Column: r.sourceColumn,
      DetectedFont: r.detectedFont,
      Status: r.status,
      Warnings: r.warningsCount,
      SourceSHA256: r.sourceSha256,
      OriginalValue: r.originalValue,
      ConvertedUnicode: r.convertedValue,
      Error: r.error ?? '',
    }))
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Converted');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * Generates a downloadable ZIP archive honoring the user's configured namingPattern,
 * directoryStructure (flat, by_format, by_status, mirror_source), and selected outputFormats.
 */
export async function exportBatchPackageZip(
  job: BatchJob
): Promise<{ filename: string; mimeType: string; content: Buffer }> {
  const zip = new JSZip();

  for (const file of job.files) {
    for (const fmt of job.outputConfig.outputFormats) {
      const targetPath = resolveBatchOutputPath({
        sourceFilename: file.filename,
        ext: fmt,
        status: file.status,
        outputConfig: job.outputConfig,
        jobId: job.id,
        tableName: job.options.sheetOrTable,
        dateUtc: job.createdAtUtc,
      });
      const content = renderSingleFileBatchOutput(file, fmt);
      zip.file(targetPath, content);
    }
  }

  // Always include the verifiable audit report inside the bundle
  const report = exportBatchJob(job, 'report');
  zip.file(`${job.id}_audit_report.json`, report.content);

  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return {
    filename: `${job.id}_output_bundle.zip`,
    mimeType: 'application/zip',
    content: buf,
  };
}
