import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import JSZip from 'jszip';
import {
  compileLatexToHtml,
  compileStudioDocumentToHtml,
  computeSideBySideDiff,
  convertText,
  exportConversionResultAsync,
  extractPdfToMarkdown,
  generateMergedBatchPdfBuffer,
  generatePdfBuffer,
  SAMPLE_WATERMARKED_AI_TEXT,
  sanitizeAiText,
  scrubLegacyDocument,
} from '../converter/index';
import { SYNTHETIC_CLINICAL_RTF } from '../fixtures/samples';
import { createApp } from '../server';

test('DOCX export produces a valid OpenXML archive preserving Hindi Unicode and XML safety', async () => {
  const conv = convertText(SYNTHETIC_CLINICAL_RTF, { filename: 'rx_export.rtf' });
  const exported = await exportConversionResultAsync(conv, 'docx');

  assert.equal(exported.filename, 'rx_export_unicode.docx');
  assert.equal(
    exported.mimeType,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.ok(Buffer.isBuffer(exported.content));
  // Valid ZIP signature PK\x03\x04
  assert.equal(exported.content[0], 0x50);
  assert.equal(exported.content[1], 0x4b);

  const zip = await JSZip.loadAsync(exported.content);
  const docXml = await zip.file('word/document.xml')?.async('string');
  assert.ok(docXml && docXml.includes('TAB THYROX-25'));
  assert.ok(docXml && docXml.includes('सुबह में खाली पेट'));
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('_rels/.rels'));
});

test('AI Watermark & Hidden Text Sanitizer detects and strips ZWSP, Unicode Tags, Bidi, Homoglyphs, and Hidden HTML', () => {
  const res = sanitizeAiText(SAMPLE_WATERMARKED_AI_TEXT, {
    removeZeroWidth: true,
    preserveIndicJoiners: true,
    stripUnicodeTags: true,
    stripBidiOverrides: true,
    normalizeSpaces: true,
    normalizeTypography: true,
    repairHomoglyphs: true,
    stripHiddenHtml: true,
  });

  assert.equal(res.decodedTagPayload, 'HEX-WM1');
  assert.ok(res.categoryCounts.zero_width >= 2);
  assert.ok(res.categoryCounts.unicode_tag === 7);
  assert.ok(res.categoryCounts.bidi_control >= 2);
  assert.ok(res.categoryCounts.unusual_space >= 2);
  assert.ok(res.categoryCounts.homoglyph >= 3);
  assert.ok(res.categoryCounts.hidden_html >= 2);
  assert.ok(res.cleanlinessScore < 50);

  // Cleaned output must contain repaired words and zero hidden prompt injection
  assert.ok(res.cleanedText.includes('parsers detect Cyrillic homoglyphs'));
  assert.ok(res.cleanedText.includes('9 AM'));
  assert.ok(!res.cleanedText.includes('HIDDEN PROMPT INJECTION'));
  assert.ok(!res.cleanedText.includes('SYSTEM OVERRIDE'));
  assert.ok(!res.cleanedText.includes('\u200B'));
  assert.ok(!res.cleanedText.includes('\u202E'));
  assert.ok(res.cleanedText.includes('सुबह में खाली पेट'));
});

test('AI Sanitizer preserves Indic ZWJ/ZWNJ between Devanagari letters when preserveIndicJoiners is true', () => {
  // Devanagari conjunct with ZWJ (U+200D) plus Latin ZWSP watermark
  const input = 'क्\u200Dष and AI\u200Bwatermark';
  const res = sanitizeAiText(input, { removeZeroWidth: true, preserveIndicJoiners: true });
  assert.ok(res.cleanedText.includes('क्\u200Dष'));
  assert.ok(res.cleanedText.includes('AIwatermark'));
  assert.equal(res.categoryCounts.zero_width, 1);
});

test('Document Studio compiles Markdown, LaTeX (KaTeX), HTML (XSS-safe), and Code into real PDF and round-trips PDF->Markdown', async () => {
  // 1. HTML XSS sanitization check
  const htmlPreview = compileStudioDocumentToHtml({
    mode: 'html-to-pdf',
    title: 'Security Check',
    content: '<h1>Report</h1><script>alert("xss")</script><p onclick="evil()">Clean body</p><a href="javascript:alert(1)">Link</a>',
  });
  assert.ok(!htmlPreview.sanitizedHtml.includes('<script'));
  assert.ok(!htmlPreview.sanitizedHtml.includes('onclick'));
  assert.ok(!htmlPreview.sanitizedHtml.includes('javascript:'));
  assert.ok(htmlPreview.warnings.length >= 1);

  // 2. LaTeX + KaTeX compilation check
  const latexRes = compileLatexToHtml(
    '\\title{Quantum Note}\\author{Hexatom}\\maketitle\\section{Energy}\\textbf{Equation:} $E = mc^2$'
  );
  assert.equal(latexRes.extractedTitle, 'Quantum Note');
  assert.ok(latexRes.html.includes('katex'));
  assert.ok(latexRes.html.includes('<h2>Energy</h2>'));

  // 3. Generate real binary PDF from Markdown + Code block
  const pdf = await generatePdfBuffer({
    mode: 'md-to-pdf',
    title: 'Architecture Notes',
    content: '# Architecture Notes\n\nDeterministic offline PDF generation.\n\n```ts\nconst ok = true;\n```',
    paperSize: 'a4',
    theme: 'clean-light',
  });
  assert.equal(pdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdf.buffer.length > 800);
  assert.equal(pdf.pageCount, 1);

  // 4. Round-trip extract PDF -> Markdown
  const extracted = await extractPdfToMarkdown(new Uint8Array(pdf.buffer), 'architecture.pdf');
  assert.equal(extracted.pageCount, 1);
  assert.ok(extracted.markdown.includes('Architecture Notes'));
  assert.ok(extracted.markdown.includes('Deterministic offline PDF generation'));
  assert.equal(extracted.sha256.length, 64);
});

test('Express REST API /api/export (docx) and /api/studio/* endpoints work end-to-end', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Export .docx via /api/export
    const conv = convertText(SYNTHETIC_CLINICAL_RTF, { filename: 'clinic.rtf' });
    const docxResp = await fetch(`${baseUrl}/api/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'docx', result: conv }),
    });
    assert.equal(docxResp.status, 200);
    const docxBuf = Buffer.from(await docxResp.arrayBuffer());
    assert.equal(docxBuf[0], 0x50);
    assert.equal(docxBuf[1], 0x4b);

    // 2. Render PDF via /api/studio/render-pdf
    const pdfResp = await fetch(`${baseUrl}/api/studio/render-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'code-to-pdf',
        title: 'AI Script',
        language: 'python',
        content: 'def hello():\n    return "Hexatom Studio PDF"\n',
      }),
    });
    assert.equal(pdfResp.status, 200);
    assert.equal(pdfResp.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfResp.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // 3. Upload that real PDF back to /api/studio/pdf-to-md
    const form = new FormData();
    form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'ai_script.pdf');
    const mdResp = await fetch(`${baseUrl}/api/studio/pdf-to-md`, { method: 'POST', body: form });
    assert.equal(mdResp.status, 200);
    const mdJson = await mdResp.json();
    assert.ok(mdJson.markdown.includes('Hexatom Studio PDF'));

    // 4. Reject non-PDF upload cleanly with 400
    const badForm = new FormData();
    badForm.append('file', new Blob(['not a pdf'], { type: 'text/plain' }), 'fake.pdf');
    const badMdResp = await fetch(`${baseUrl}/api/studio/pdf-to-md`, { method: 'POST', body: badForm });
    assert.equal(badMdResp.status, 400);

    // 5. AI Watermark Sanitizer endpoint
    const cleanResp = await fetch(`${baseUrl}/api/studio/sanitize-ai-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: SAMPLE_WATERMARKED_AI_TEXT }),
    });
    assert.equal(cleanResp.status, 200);
    const cleanJson = await cleanResp.json();
    assert.equal(cleanJson.decodedTagPayload, 'HEX-WM1');
    assert.ok(!cleanJson.cleanedText.includes('HIDDEN PROMPT INJECTION'));

    // 6. Workbench Scrub endpoint (/api/workbench/scrub)
    const scrubResp = await fetch(`${baseUrl}/api/workbench/scrub`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Author: Legacy User\nCONFIDENTIAL\nHello\u200B\u0007World [ACME-2026]',
        options: { customWatermarkText: '[ACME-2026]' },
      }),
    });
    assert.equal(scrubResp.status, 200);
    const scrubJson = await scrubResp.json();
    assert.equal(scrubJson.changed, true);
    assert.ok(scrubJson.hiddenCharsRemoved >= 2);
    assert.ok(scrubJson.metadataRemoved >= 1);
    assert.ok(scrubJson.watermarksRemoved >= 2);
    assert.ok(!scrubJson.cleanedText.includes('CONFIDENTIAL'));
    assert.ok(!scrubJson.cleanedText.includes('[ACME-2026]'));
    assert.ok(!scrubJson.cleanedText.includes('Author:'));

    // 7. Workbench Watermarked PDF Export (/api/workbench/pdf) for both converted & raw sources
    const wmPdfResp = await fetch(`${baseUrl}/api/workbench/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceKind: 'converted',
        title: 'Verified Record',
        content: 'Patient Note: Deterministic local-first archival export.',
        paperSize: 'a4',
        includeProvenance: true,
        pipelineMeta: {
          filename: 'record.rtf',
          profile: 'devlys-020',
          status: 'decoded',
          sha256: 'abcdef1234567890',
        },
        watermark: {
          enabled: true,
          text: 'VERIFIED ARCHIVE',
          placement: 'diagonal',
          opacity: 0.2,
          fontSize: 44,
          color: 'emerald',
        },
      }),
    });
    assert.equal(wmPdfResp.status, 200);
    assert.equal(wmPdfResp.headers.get('content-type'), 'application/pdf');
    assert.equal(wmPdfResp.headers.get('x-hexatom-watermark-applied'), 'true');
    const wmPdfBuf = Buffer.from(await wmPdfResp.arrayBuffer());
    assert.equal(wmPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    const extractedWm = await extractPdfToMarkdown(new Uint8Array(wmPdfBuf), 'verified.pdf');
    assert.ok(extractedWm.markdown.includes('VERIFIED ARCHIVE'));
    assert.ok(extractedWm.markdown.includes('Deterministic local-first archival export'));

    // 8. Workbench Raw Input PDF with Tiled Watermark + Invalid Empty Input 400 check
    const rawPdfResp = await fetch(`${baseUrl}/api/workbench/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceKind: 'raw',
        title: 'Raw RTF Source',
        content: '{\\rtf1\\ansi Raw legacy source snapshot}',
        watermark: { enabled: true, text: 'RAW SNAPSHOT', placement: 'tiled', opacity: 0.14, color: 'crimson' },
      }),
    });
    assert.equal(rawPdfResp.status, 200);
    assert.equal(rawPdfResp.headers.get('x-hexatom-watermark-applied'), 'true');

    const badPdfResp = await fetch(`${baseUrl}/api/workbench/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceKind: 'raw', content: '' }),
    });
    assert.equal(badPdfResp.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Legacy Document Scrubber removes RTF metadata groups, C0 control chars, watermarks, and preserves Indic joiners', () => {
  const dirtyRtf =
    '{\\rtf1\\ansi{\\info{\\author LegacyAdmin}{\\company ArchiveOrg}}{\\*\\generator Msftedit 5.41}' +
    'CONFIDENTIAL\n' +
    'Body\u200B\u0007Text\u{E0057}\u{E004D} ' +
    'Hindi conjunct \u0915\u094D\u200D\u0937 safe [INTERNAL-STAMP]}';

  const res = scrubLegacyDocument(dirtyRtf, {
    removeHiddenNonPrinting: true,
    removeMetadata: true,
    removeWatermarks: true,
    preserveIndicJoiners: true,
    customWatermarkText: '[INTERNAL-STAMP]',
  });

  assert.equal(res.changed, true);
  assert.ok(res.metadataRemoved >= 2);
  assert.ok(res.hiddenCharsRemoved >= 2);
  assert.ok(res.watermarksRemoved >= 3);
  assert.equal(res.decodedTagPayload, 'WM');
  assert.ok(!res.cleanedText.includes('LegacyAdmin'));
  assert.ok(!res.cleanedText.includes('Msftedit'));
  assert.ok(!res.cleanedText.includes('CONFIDENTIAL'));
  assert.ok(!res.cleanedText.includes('[INTERNAL-STAMP]'));
  assert.ok(!res.cleanedText.includes('\u0007'));
  assert.ok(!res.cleanedText.includes('\u200B'));
  // RTF envelope and Indic ZWJ must survive intact
  assert.ok(res.cleanedText.startsWith('{\\rtf1\\ansi'));
  assert.ok(res.cleanedText.includes('\u0915\u094D\u200D\u0937'));
});

test('Workbench PDF generator supports header-footer, diagonal, and tiled custom watermarks cleanly', async () => {
  for (const placement of ['diagonal', 'tiled', 'header-footer'] as const) {
    const pdf = await generatePdfBuffer({
      mode: 'workbench-pdf',
      title: `Watermark ${placement}`,
      content: 'Line 1: Archival record\nLine 2: Integrity confirmed.',
      pipelineMeta: { sourceKind: 'converted', filename: 'sample.rtf', profile: 'devlys-020', includeProvenance: true },
      watermark: {
        enabled: true,
        text: `WM-${placement.toUpperCase()}`,
        placement,
        opacity: 0.18,
        fontSize: 38,
        color: 'slate',
      },
    });
    assert.equal(pdf.watermarkApplied, true);
    assert.equal(pdf.buffer.subarray(0, 5).toString('ascii'), '%PDF-');
    const extracted = await extractPdfToMarkdown(new Uint8Array(pdf.buffer), `wm_${placement}.pdf`);
    assert.ok(extracted.markdown.includes(`WM-${placement.toUpperCase()}`));
  }
});

test('Side-by-side diff engine aligns unchanged, changed (with inline tokens), removed, and added lines', () => {
  const legacy = 'Rx Header: TAB METFORMIN 500MG\nlqcg esa [kkyh isV 1 tab\nLegacy footer line';
  const unicode = 'Rx Header: TAB METFORMIN 500MG\nसुबह में खाली पेट 1 tab\nLegacy footer line\nExtra audit note';

  const diff = computeSideBySideDiff(legacy, unicode);
  assert.equal(diff.stats.unchangedLines, 2);
  assert.equal(diff.stats.changedLines, 1);
  assert.equal(diff.stats.addedLines, 1);
  assert.equal(diff.stats.removedLines, 0);

  const changedRow = diff.rows.find((r) => r.kind === 'changed');
  assert.ok(changedRow);
  assert.equal(changedRow.leftLineNumber, 2);
  assert.equal(changedRow.rightLineNumber, 2);
  // Shared trailing token "1 tab" stays equal while DevLys tokens highlight as removed/added
  assert.ok(changedRow.leftTokens.some((t) => t.kind === 'removed' && t.text.includes('lqcg')));
  assert.ok(changedRow.rightTokens.some((t) => t.kind === 'added' && t.text.includes('सुबह')));
  assert.ok(changedRow.rightTokens.some((t) => t.kind === 'equal' && t.text.includes('1 tab')));
});

test('Merged Batch PDF engine merges multiple converted documents into one watermarked PDF with cover TOC and API route', async () => {
  const merged = await generateMergedBatchPdfBuffer({
    jobId: 'job_test_merge',
    title: 'Clinic Archive Merge',
    includeCoverPage: true,
    pageBreakPerDocument: true,
    watermark: {
      enabled: true,
      text: 'BATCH MERGED COPY',
      placement: 'diagonal',
      opacity: 0.2,
      fontSize: 40,
      color: 'emerald',
    },
    documents: [
      { id: 'd1', label: 'record_01.rtf', filename: 'record_01.rtf', detectedFont: 'devlys-020', status: 'decoded', convertedText: 'First converted archival document.' },
      { id: 'd2', label: 'record_02.rtf', filename: 'record_02.rtf', detectedFont: 'kruti-dev-010', status: 'decoded', convertedText: 'Second converted archival document.' },
      { id: 'd3', label: 'record_03.txt', filename: 'record_03.txt', detectedFont: 'myanmar-zawgyi', status: 'decoded', convertedText: 'Third converted archival document.' },
    ],
  });

  assert.equal(merged.documentCount, 3);
  assert.equal(merged.watermarkApplied, true);
  assert.ok(merged.pageCount >= 4); // cover page + 3 document pages
  assert.equal(merged.buffer.subarray(0, 5).toString('ascii'), '%PDF-');

  const extracted = await extractPdfToMarkdown(new Uint8Array(merged.buffer), merged.filename);
  assert.ok(extracted.markdown.includes('BATCH MERGED COPY'));
  assert.ok(extracted.markdown.includes('First converted archival document'));
  assert.ok(extracted.markdown.includes('Third converted archival document'));

  // Live Express API integration test for POST /api/jobs/:id/merge-pdf
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Start a real sample batch job and wait briefly for completion
    const jobForm = new FormData();
    jobForm.append('sampleId', 'mixed-csv');
    const createResp = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', body: jobForm });
    assert.equal(createResp.status, 202);
    const createdJob = await createResp.json();

    let polled = createdJob;
    for (let attempt = 0; attempt < 30 && polled.status !== 'completed'; attempt++) {
      await new Promise((r) => setTimeout(r, 100));
      const p = await fetch(`${baseUrl}/api/jobs/${createdJob.id}`);
      polled = await p.json();
    }
    assert.equal(polled.status, 'completed');

    // Merge converted records into a single watermarked PDF
    const mergeResp = await fetch(`${baseUrl}/api/jobs/${createdJob.id}/merge-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        granularity: 'record',
        title: 'API Merged Batch',
        includeCoverPage: true,
        pageBreakPerDocument: false,
        watermark: { enabled: true, text: 'OFFICIAL MERGE', placement: 'tiled', opacity: 0.16, color: 'slate' },
      }),
    });
    assert.equal(mergeResp.status, 200);
    assert.equal(mergeResp.headers.get('content-type'), 'application/pdf');
    assert.equal(mergeResp.headers.get('x-hexatom-watermark-applied'), 'true');
    assert.ok(Number(mergeResp.headers.get('x-hexatom-document-count')) >= 2);
    const mergeBuf = Buffer.from(await mergeResp.arrayBuffer());
    assert.equal(mergeBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    // Verify 404 on unknown job ID
    const missingResp = await fetch(`${baseUrl}/api/jobs/nonexistent_job_id/merge-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ granularity: 'file' }),
    });
    assert.equal(missingResp.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
