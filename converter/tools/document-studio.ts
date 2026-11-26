import crypto from 'node:crypto';
import katex from 'katex';
import { marked } from 'marked';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import sanitizeHtml from 'sanitize-html';
import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import { escapeHtml } from '../normalization/cleanup';

export type StudioRenderMode =
  | 'md-to-pdf'
  | 'html-to-pdf'
  | 'latex-to-pdf'
  | 'code-to-pdf'
  | 'workbench-pdf';
export type StudioPaperSize = 'a4' | 'letter';
export type StudioPdfTheme = 'clean-light' | 'editorial-serif' | 'technical-mono';
export type StudioWatermarkPlacement = 'diagonal' | 'tiled' | 'header-footer';
export type StudioWatermarkColor = 'slate' | 'emerald' | 'crimson' | 'amber';

export interface StudioPdfWatermarkConfig {
  enabled: boolean;
  text: string;
  placement?: StudioWatermarkPlacement;
  opacity?: number;
  fontSize?: number;
  color?: StudioWatermarkColor;
}

export interface StudioPipelineMeta {
  sourceKind?: 'converted' | 'raw';
  filename?: string;
  profile?: string;
  status?: string;
  sha256?: string;
  includeProvenance?: boolean;
}

export interface PdfToMarkdownResult {
  filename: string;
  sha256: string;
  pageCount: number;
  wordCount: number;
  charCount: number;
  metadata: {
    title?: string;
    author?: string;
    subject?: string;
    creator?: string;
  };
  markdown: string;
  pages: Array<{ pageNumber: number; text: string }>;
  warnings: string[];
}

export interface StudioDocumentInput {
  mode: StudioRenderMode;
  content: string;
  title?: string;
  language?: string;
  paperSize?: StudioPaperSize;
  theme?: StudioPdfTheme;
  watermark?: StudioPdfWatermarkConfig;
  pipelineMeta?: StudioPipelineMeta;
}

export interface StudioPreviewResult {
  mode: StudioRenderMode;
  title: string;
  sanitizedHtml: string;
  fullDocumentHtml: string;
  warnings: string[];
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Extracts structured Markdown from a binary PDF file using Mozilla pdf.js (via unpdf).
 */
export async function extractPdfToMarkdown(
  buffer: Uint8Array,
  filename = 'document.pdf'
): Promise<PdfToMarkdownResult> {
  const warnings: string[] = [];
  if (buffer.length < 5 || String.fromCharCode(...buffer.slice(0, 5)) !== '%PDF-') {
    throw new Error('Uploaded file does not start with a valid %PDF- signature.');
  }

  const hash = sha256Hex(buffer);
  const copy = new Uint8Array(buffer);
  const pdf = await getDocumentProxy(copy);
  const { totalPages, text: pageTexts } = await extractText(pdf, { mergePages: false });

  let metaInfo: PdfToMarkdownResult['metadata'] = {};
  try {
    const meta = await getMeta(pdf);
    const info = (meta?.info ?? {}) as unknown as Record<string, unknown>;
    metaInfo = {
      title: typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : undefined,
      author: typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : undefined,
      subject: typeof info.Subject === 'string' && info.Subject.trim() ? info.Subject.trim() : undefined,
      creator: typeof info.Creator === 'string' && info.Creator.trim() ? info.Creator.trim() : undefined,
    };
  } catch {
    warnings.push('PDF metadata dictionary could not be read; extracted text content only.');
  }

  const pages: Array<{ pageNumber: number; text: string }> = [];
  const mdSections: string[] = [];

  const docTitle = metaInfo.title || filename.replace(/\.pdf$/i, '');
  mdSections.push(`# ${docTitle}`);
  if (metaInfo.author) {
    mdSections.push(`> **Author:** ${metaInfo.author}  \n> **Pages:** ${totalPages}  \n> **Source SHA-256:** \`${hash.slice(0, 16)}\``);
  }

  const rawPages = Array.isArray(pageTexts) ? pageTexts : [String(pageTexts ?? '')];
  for (let i = 0; i < rawPages.length; i++) {
    const pageNum = i + 1;
    const rawPage = String(rawPages[i] ?? '').replace(/\r\n?/g, '\n').trim();
    pages.push({ pageNumber: pageNum, text: rawPage });

    if (rawPages.length > 1) {
      mdSections.push(`---\n\n## Page ${pageNum}`);
    }

    if (!rawPage) {
      warnings.push(`Page ${pageNum} contains no selectable text (may be a scanned image).`);
      mdSections.push(`*No selectable text extracted from page ${pageNum}.*`);
      continue;
    }

    const formatted = formatPageTextToMarkdown(rawPage);
    mdSections.push(formatted);
  }

  const markdown = mdSections.join('\n\n').trim() + '\n';
  const words = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;

  return {
    filename,
    sha256: hash,
    pageCount: totalPages || rawPages.length,
    wordCount: words,
    charCount: markdown.length,
    metadata: metaInfo,
    markdown,
    pages,
    warnings,
  };
}

function formatPageTextToMarkdown(raw: string): string {
  const lines = raw.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim());
  const out: string[] = [];
  let para: string[] = [];

  const flushPara = () => {
    if (para.length > 0) {
      out.push(para.join(' '));
      para = [];
    }
  };

  for (const line of lines) {
    if (!line) {
      flushPara();
      continue;
    }
    // Bullet lines
    if (/^[•▪◦‣–—*-]\s+/.test(line)) {
      flushPara();
      out.push(`- ${line.replace(/^[•▪◦‣–—*-]\s+/, '')}`);
      continue;
    }
    // Numbered list
    if (/^\d+[.)]\s+/.test(line)) {
      flushPara();
      out.push(line.replace(/^(\d+)\)\s+/, '$1. '));
      continue;
    }
    // Heuristic heading: short ALL-CAPS or numbered section title without ending punctuation
    const isAllCapsHeading =
      line.length >= 4 &&
      line.length <= 72 &&
      line === line.toUpperCase() &&
      /[A-Z]/.test(line) &&
      !/[.!?,;]$/.test(line);
    const isNumberedSection = /^\d+(?:\.\d+)*\s+[A-Z][A-Za-z0-9 ,:-]{2,64}$/.test(line) && !/[.;]$/.test(line);

    if (isAllCapsHeading || isNumberedSection) {
      flushPara();
      out.push(`### ${line}`);
      continue;
    }

    para.push(line);
  }

  flushPara();
  return out.join('\n\n');
}

/**
 * Strictly sanitizes user-provided HTML to eliminate XSS (<script>, event handlers, javascript:)
 * and SSRF (external image/link loads) while preserving clean document typography & tables.
 */
export function sanitizeDocumentHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'p', 'br', 'hr', 'blockquote', 'pre', 'code',
      'ul', 'ol', 'li', 'dl', 'dt', 'dd',
      'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'small', 'sub', 'sup', 'span', 'div', 'section', 'article', 'header', 'footer', 'main',
      'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
      'a', 'figure', 'figcaption',
      // KaTeX MathML/HTML tags
      'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd', 'mtext', 'mspace', 'annotation',
    ],
    allowedAttributes: {
      a: ['href', 'title'],
      th: ['colspan', 'rowspan', 'align'],
      td: ['colspan', 'rowspan', 'align'],
      code: ['class'],
      pre: ['class'],
      span: ['class', 'style', 'aria-hidden'],
      div: ['class', 'style'],
      p: ['class', 'style'],
      table: ['class', 'style'],
      section: ['class', 'style'],
      header: ['class', 'style'],
      math: ['xmlns', 'display'],
      annotation: ['encoding'],
      '*': ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesAppliedToAttributes: ['href'],
    allowProtocolRelative: false,
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-fA-F]{3,6}$/, /^rgb\(/],
        'background-color': [/^#[0-9a-fA-F]{3,6}$/, /^rgb\(/],
        'text-align': [/^(left|right|center|justify)$/],
        'font-weight': [/^(normal|bold|[1-9]00)$/],
        'font-style': [/^(normal|italic)$/],
        'font-size': [/^\d+(?:\.\d+)?(px|pt|em|rem|%)$/],
        margin: [/^[\d.\spxemrem%-]+$/],
        padding: [/^[\d.\spxemrem%-]+$/],
        border: [/^[\w\s#(),.-]+$/],
        'border-bottom': [/^[\w\s#(),.-]+$/],
      },
    },
    disallowedTagsMode: 'discard',
  });
}

function renderInlineLatexMath(text: string): string {
  // Replace display math $$...$$ and \[...\] first, then inline $...$
  let out = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    return `<div class="katex-block">${katex.renderToString(expr.trim(), {
      displayMode: true,
      output: 'mathml',
      throwOnError: false,
      strict: false,
      trust: false,
    })}</div>`;
  });
  out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) => {
    return `<div class="katex-block">${katex.renderToString(expr.trim(), {
      displayMode: true,
      output: 'mathml',
      throwOnError: false,
      strict: false,
      trust: false,
    })}</div>`;
  });
  out = out.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_m, expr: string) => {
    return katex.renderToString(expr.trim(), {
      displayMode: false,
      output: 'mathml',
      throwOnError: false,
      strict: false,
      trust: false,
    });
  });
  return out;
}

/**
 * Deterministic LaTeX-to-HTML compiler with real KaTeX math rendering.
 */
export function compileLatexToHtml(latexSource: string): { html: string; extractedTitle?: string } {
  let body = latexSource.replace(/\r\n?/g, '\n');

  const titleMatch = body.match(/\\title\{([^}]*)\}/);
  const authorMatch = body.match(/\\author\{([^}]*)\}/);
  const dateMatch = body.match(/\\date\{([^}]*)\}/);
  const extractedTitle = titleMatch?.[1]?.trim();

  // Extract inside \begin{document}...\end{document} if present
  const docMatch = body.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  if (docMatch) {
    body = docMatch[1];
  } else {
    body = body
      .replace(/\\documentclass(?:\[[^\]]*\])?\{[^}]*\}/g, '')
      .replace(/\\usepackage(?:\[[^\]]*\])?\{[^}]*\}/g, '')
      .replace(/\\(?:title|author|date)\{[^}]*\}/g, '');
  }

  // Strip LaTeX % comments (non-escaped)
  body = body.replace(/(^|[^\\])%[^\n]*/g, '$1');

  // Protect code blocks (verbatim / lstlisting) before escaping
  const codePlaceholders: string[] = [];
  body = body.replace(/\\begin\{(?:verbatim|lstlisting)\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{(?:verbatim|lstlisting)\}/g, (_m, code: string) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<pre><code>${escapeHtml(code.trim())}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  // Protect equation environments & math before HTML escaping
  const mathPlaceholders: string[] = [];
  const storeMath = (expr: string, displayMode: boolean) => {
    const idx = mathPlaceholders.length;
    const rendered = katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
    mathPlaceholders.push(displayMode ? `<div class="katex-block">${rendered}</div>` : rendered);
    return `@@MATH_${idx}@@`;
  };

  body = body.replace(/\\begin\{(?:equation\*?|align\*?)\}([\s\S]*?)\\end\{(?:equation\*?|align\*?)\}/g, (_m, expr: string) =>
    storeMath(expr, true)
  );
  body = body.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => storeMath(expr, true));
  body = body.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) => storeMath(expr, true));
  body = body.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_m, expr: string) => storeMath(expr, false));

  // Escape HTML special chars in remaining LaTeX body
  body = escapeHtml(body);

  // Header block for \maketitle
  const headerHtml =
    extractedTitle || authorMatch
      ? `<header class="latex-header">${extractedTitle ? `<h1>${escapeHtml(extractedTitle)}</h1>` : ''}${
          authorMatch ? `<p class="latex-meta">${escapeHtml(authorMatch[1])}${dateMatch ? ` &middot; ${escapeHtml(dateMatch[1])}` : ''}</p>` : ''
        }</header>`
      : '';
  body = body.replace(/\\maketitle/g, headerHtml);

  // Structural headings & inline formatting
  body = body
    .replace(/\\section\*?\{([^}]*)\}/g, '\n<h2>$1</h2>\n')
    .replace(/\\subsection\*?\{([^}]*)\}/g, '\n<h3>$1</h3>\n')
    .replace(/\\subsubsection\*?\{([^}]*)\}/g, '\n<h4>$1</h4>\n')
    .replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\emph\{([^}]*)\}/g, '<em>$1</em>')
    .replace(/\\underline\{([^}]*)\}/g, '<u>$1</u>')
    .replace(/\\texttt\{([^}]*)\}/g, '<code>$1</code>')
    .replace(/\\begin\{quote\}([\s\S]*?)\\end\{quote\}/g, '<blockquote>$1</blockquote>')
    .replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g, (_m, inner: string) => {
      const items = inner
        .split(/\\item\b/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `<li>${s}</li>`)
        .join('');
      return `<ul>${items}</ul>`;
    })
    .replace(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g, (_m, inner: string) => {
      const items = inner
        .split(/\\item\b/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `<li>${s}</li>`)
        .join('');
      return `<ol>${items}</ol>`;
    })
    .replace(/\\hline/g, '<hr />')
    .replace(/\\\\/g, '<br />');

  // Wrap plain paragraphs
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => (/^<(?:h[1-6]|ul|ol|blockquote|pre|header|hr|div)|^@@(?:CODEBLOCK|MATH)_/.test(b) ? b : `<p>${b}</p>`));

  let html = blocks.join('\n');
  if (headerHtml && !latexSource.includes('\\maketitle')) {
    html = `${headerHtml}\n${html}`;
  }

  html = html.replace(/@@CODEBLOCK_(\d+)@@/g, (_m, i: string) => codePlaceholders[Number(i)] ?? '');
  html = html.replace(/@@MATH_(\d+)@@/g, (_m, i: string) => mathPlaceholders[Number(i)] ?? '');

  return { html, extractedTitle };
}

function buildStandaloneHtmlDocument(title: string, bodyHtml: string, theme: StudioPdfTheme): string {
  const fontStack =
    theme === 'editorial-serif'
      ? 'Georgia, "Times New Roman", "Noto Sans Devanagari", serif'
      : theme === 'technical-mono'
      ? '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace'
      : '"DM Sans", "Plus Jakarta Sans", "Noto Sans Devanagari", system-ui, sans-serif';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    font-family: ${fontStack};
    color: #181B18;
    background: #FFFFFF;
    line-height: 1.65;
    font-size: ${theme === 'technical-mono' ? '13px' : '14.5px'};
    max-width: 820px;
    margin: 0 auto;
    padding: 28px 32px;
  }
  h1, h2, h3, h4 { color: #121413; line-height: 1.25; margin-top: 1.35em; margin-bottom: 0.5em; }
  h1 { font-size: 1.85em; border-bottom: 2px solid #1B5E3F; padding-bottom: 0.3em; margin-top: 0; }
  h2 { font-size: 1.35em; border-bottom: 1px solid #E0E3DC; padding-bottom: 0.2em; }
  h3 { font-size: 1.12em; }
  p { margin: 0.7em 0; }
  code { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 0.88em; background: #F1F2EE; padding: 1px 5px; border-radius: 3px; }
  pre { background: #141715; color: #ECEEEB; padding: 14px 16px; border-radius: 6px; overflow-x: auto; font-size: 12.5px; line-height: 1.55; }
  pre code { background: transparent; padding: 0; color: inherit; }
  blockquote { border-left: 3px solid #1B5E3F; margin: 1em 0; padding: 4px 14px; color: #525A54; background: #F8F8F6; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 0.92em; }
  th, td { border: 1px solid #D6DAD2; padding: 7px 10px; text-align: left; }
  th { background: #F1F2EE; font-weight: 600; }
  ul, ol { padding-left: 1.5em; margin: 0.6em 0; }
  hr { border: 0; border-top: 1px solid #E0E3DC; margin: 1.5em 0; }
  .latex-header { text-align: center; margin-bottom: 1.6em; border-bottom: 1px solid #E0E3DC; padding-bottom: 1em; }
  .latex-header h1 { border: none; margin-bottom: 0.2em; }
  .latex-meta { color: #525A54; font-size: 0.9em; }
  .katex-block { margin: 1.1em 0; text-align: center; overflow-x: auto; padding: 4px 0; }
  .katex-html, annotation { display: none; }
  math { font-size: 1.05em; }
  .katex-block math { font-size: 1.16em; }
  .code-doc-header { display: flex; justify-content: space-between; font-family: monospace; font-size: 11px; color: #525A54; border-bottom: 1px solid #E0E3DC; padding-bottom: 8px; margin-bottom: 14px; }
  .code-line { display: flex; gap: 14px; }
  .code-ln { color: #7C8780; user-select: none; min-width: 28px; text-align: right; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

export function compileStudioDocumentToHtml(input: StudioDocumentInput): StudioPreviewResult {
  const warnings: string[] = [];
  const theme = input.theme ?? 'clean-light';
  let title = (input.title || '').trim() || 'Hexatom Document';
  let bodyHtml = '';

  if (input.mode === 'md-to-pdf') {
    const withMath = renderInlineLatexMath(input.content);
    const rendered = marked.parse(withMath, { gfm: true, breaks: false, async: false }) as string;
    bodyHtml = sanitizeDocumentHtml(rendered);
  } else if (input.mode === 'html-to-pdf') {
    if (/<script\b|javascript:|on\w+\s*=/i.test(input.content)) {
      warnings.push('Unsafe scripts, inline event handlers, or javascript: links were stripped during sanitization.');
    }
    bodyHtml = sanitizeDocumentHtml(input.content);
  } else if (input.mode === 'latex-to-pdf') {
    const compiled = compileLatexToHtml(input.content);
    if (compiled.extractedTitle && !input.title) {
      title = compiled.extractedTitle;
    }
    bodyHtml = sanitizeDocumentHtml(compiled.html);
  } else if (input.mode === 'workbench-pdf') {
    const meta = input.pipelineMeta;
    const provParts: string[] = [];
    if (meta?.includeProvenance !== false) {
      if (meta?.sourceKind) provParts.push(`Source: ${meta.sourceKind === 'converted' ? 'Converted Unicode Output' : 'Raw Source Input'}`);
      if (meta?.filename) provParts.push(`File: ${meta.filename}`);
      if (meta?.profile) provParts.push(`Profile: ${meta.profile}`);
      if (meta?.status) provParts.push(`Status: ${meta.status}`);
      if (meta?.sha256) provParts.push(`SHA-256: ${meta.sha256.slice(0, 16)}`);
    }
    const provHtml =
      provParts.length > 0
        ? `<div class="code-doc-header"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(provParts.join(' · '))}</span></div>`
        : `<h1>${escapeHtml(title)}</h1>`;
    const isRawMonospace = meta?.sourceKind === 'raw';
    const bodyBlock = isRawMonospace
      ? `<pre><code>${escapeHtml(input.content)}</code></pre>`
      : input.content
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<br />'))
          .join('\n');
    const wm = input.watermark;
    const wmOverlay =
      wm?.enabled && wm.text.trim()
        ? `<div style="position:fixed;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;z-index:99;overflow:hidden;"><div style="font-size:${Math.min(72, Math.max(18, wm.fontSize ?? 44))}px;font-weight:700;letter-spacing:0.14em;opacity:${Math.min(0.5, Math.max(0.05, wm.opacity ?? 0.16))};color:${wm.color === 'crimson' ? '#B42318' : wm.color === 'emerald' ? '#1B5E3F' : wm.color === 'amber' ? '#945B00' : '#334155'};transform:${wm.placement === 'header-footer' ? 'none' : 'rotate(-38deg)'};text-transform:uppercase;white-space:nowrap;">${escapeHtml(wm.text.trim().slice(0, 80))}</div></div>`
        : '';
    bodyHtml = `${wmOverlay}${provHtml}${bodyBlock}`;
  } else {
    // code-to-pdf
    const lang = (input.language || 'typescript').trim();
    const lines = input.content.replace(/\r\n?/g, '\n').split('\n');
    const codeRows = lines
      .map(
        (line, idx) =>
          `<div class="code-line"><span class="code-ln">${idx + 1}</span><span>${escapeHtml(line) || ' '}</span></div>`
      )
      .join('');
    bodyHtml = `<div class="code-doc-header"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(lang.toUpperCase())} &middot; ${lines.length} lines</span></div><pre><code>${codeRows}</code></pre>`;
  }

  return {
    mode: input.mode,
    title,
    sanitizedHtml: bodyHtml,
    fullDocumentHtml: buildStandaloneHtmlDocument(title, bodyHtml, theme),
    warnings,
  };
}

/**
 * Converts Unicode text into WinAnsi-safe text for pdf-lib StandardFonts without ever crashing.
 */
function toPdfWinAnsiSafe(text: string): { safe: string; hadNonLatin: boolean } {
  const replacements: Record<string, string> = {
    '\u2018': "'",
    '\u2019': "'",
    '\u201C': '"',
    '\u201D': '"',
    '\u2013': '-',
    '\u2014': '--',
    '\u2026': '...',
    '\u2022': '*',
    '\u2192': '->',
    '\u2190': '<-',
    '\u2264': '<=',
    '\u2265': '>=',
    '\u2260': '!=',
    '\u00D7': 'x',
    '\u00B1': '+/-',
    '\u00A0': ' ',
    '\u202F': ' ',
    '\u00B7': '.',
    '\t': '    ',
  };

  let hadNonLatin = false;
  let out = '';
  for (const ch of text) {
    if (replacements[ch] !== undefined) {
      out += replacements[ch];
      continue;
    }
    const code = ch.charCodeAt(0);
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += ch;
    } else if (ch === '\n' || ch === '\r') {
      out += ch;
    } else {
      hadNonLatin = true;
      out += `[U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`;
    }
  }
  return { safe: out, hadNonLatin };
}

interface PdfBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'bullet' | 'code' | 'quote' | 'hr';
  text: string;
}

function parseContentToPdfBlocks(input: StudioDocumentInput): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  const raw = input.content.replace(/\r\n?/g, '\n');

  if (input.mode === 'code-to-pdf') {
    if (input.title) blocks.push({ kind: 'h1', text: input.title });
    const lines = raw.split('\n').map((l, idx) => `${String(idx + 1).padStart(3, ' ')} | ${l}`);
    blocks.push({ kind: 'code', text: lines.join('\n') });
    return blocks;
  }

  if (input.mode === 'workbench-pdf') {
    const meta = input.pipelineMeta;
    if (input.title) blocks.push({ kind: 'h1', text: input.title });
    if (meta && meta.includeProvenance !== false) {
      const provParts: string[] = [];
      if (meta.sourceKind) {
        provParts.push(`Source: ${meta.sourceKind === 'converted' ? 'Converted Output' : 'Raw Input'}`);
      }
      if (meta.filename) provParts.push(`File: ${meta.filename}`);
      if (meta.profile) provParts.push(`Profile: ${meta.profile}`);
      if (meta.status) provParts.push(`Status: ${meta.status}`);
      if (meta.sha256) provParts.push(`SHA-256: ${meta.sha256.slice(0, 16)}`);
      if (provParts.length > 0) {
        blocks.push({ kind: 'quote', text: provParts.join('  |  ') });
      }
    }
    if (meta?.sourceKind === 'raw') {
      blocks.push({ kind: 'code', text: raw });
    } else {
      for (const line of raw.split('\n')) {
        if (line.trim()) {
          blocks.push({ kind: 'p', text: line });
        }
      }
    }
    return blocks;
  }

  if (input.mode === 'html-to-pdf') {
    const cleanHtml = sanitizeDocumentHtml(raw);
    const tokenized = cleanHtml
      .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n@@H1@@$1\n')
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n@@H2@@$1\n')
      .replace(/<h[3-6][^>]*>([\s\S]*?)<\/h[3-6]>/gi, '\n@@H3@@$1\n')
      .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, c: string) => `\n@@CODE@@${c.replace(/<[^>]+>/g, '').replace(/\n/g, '\\n')}\n`)
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n@@BULLET@@$1\n')
      .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n@@QUOTE@@$1\n')
      .replace(/<hr\s*\/?>/gi, '\n@@HR@@\n')
      .replace(/<\/(?:p|div|tr|section|header)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');

    for (const line of tokenized.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('@@H1@@')) blocks.push({ kind: 'h1', text: t.slice(6).trim() });
      else if (t.startsWith('@@H2@@')) blocks.push({ kind: 'h2', text: t.slice(6).trim() });
      else if (t.startsWith('@@H3@@')) blocks.push({ kind: 'h3', text: t.slice(6).trim() });
      else if (t.startsWith('@@BULLET@@')) blocks.push({ kind: 'bullet', text: t.slice(10).trim() });
      else if (t.startsWith('@@QUOTE@@')) blocks.push({ kind: 'quote', text: t.slice(9).trim() });
      else if (t.startsWith('@@CODE@@')) blocks.push({ kind: 'code', text: t.slice(8).replace(/\\n/g, '\n') });
      else if (t === '@@HR@@') blocks.push({ kind: 'hr', text: '' });
      else blocks.push({ kind: 'p', text: t });
    }
    return blocks;
  }

  if (input.mode === 'latex-to-pdf') {
    const { html, extractedTitle } = compileLatexToHtml(raw);
    if (extractedTitle && !input.title) {
      blocks.push({ kind: 'h1', text: extractedTitle });
    }
    return parseContentToPdfBlocks({ ...input, mode: 'html-to-pdf', content: html });
  }

  // md-to-pdf
  const lines = raw.split('\n');
  let inCode = false;
  let codeLines: string[] = [];

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        blocks.push({ kind: 'code', text: codeLines.join('\n') });
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^---+$|^\*\*\*+$/.test(trimmed)) {
      blocks.push({ kind: 'hr', text: '' });
    } else if (trimmed.startsWith('### ')) {
      blocks.push({ kind: 'h3', text: trimmed.slice(4).replace(/[*`]/g, '') });
    } else if (trimmed.startsWith('## ')) {
      blocks.push({ kind: 'h2', text: trimmed.slice(3).replace(/[*`]/g, '') });
    } else if (trimmed.startsWith('# ')) {
      blocks.push({ kind: 'h1', text: trimmed.slice(2).replace(/[*`]/g, '') });
    } else if (/^[-*+]\s+/.test(trimmed)) {
      blocks.push({ kind: 'bullet', text: trimmed.replace(/^[-*+]\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1') });
    } else if (trimmed.startsWith('> ')) {
      blocks.push({ kind: 'quote', text: trimmed.slice(2).replace(/\*\*(.*?)\*\*/g, '$1') });
    } else {
      blocks.push({
        kind: 'p',
        text: trimmed
          .replace(/\*\*(.*?)\*\*/g, '$1')
          .replace(/__(.*?)__/g, '$1')
          .replace(/`([^`]+)`/g, '$1'),
      });
    }
  }
  if (inCode && codeLines.length > 0) {
    blocks.push({ kind: 'code', text: codeLines.join('\n') });
  }

  return blocks;
}

function wrapTextLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break ultra-long tokens safely
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(slice + ch, fontSize) > maxWidth && slice) {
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

/**
 * Generates a real binary %PDF-1.7 document using pdf-lib with wrapped paragraphs,
 * headings, shaded code panels, quotes, page headers, and page numbers.
 */
export async function generatePdfBuffer(input: StudioDocumentInput): Promise<{
  filename: string;
  mimeType: string;
  buffer: Buffer;
  pageCount: number;
  watermarkApplied: boolean;
  warnings: string[];
}> {
  const pdfDoc = await PDFDocument.create();
  const title = (input.title || '').trim() || 'Hexatom Document';
  const theme = input.theme ?? 'clean-light';
  const paper = input.paperSize ?? 'a4';

  const pageWidth = paper === 'letter' ? 612 : 595.28;
  const pageHeight = paper === 'letter' ? 792 : 841.89;
  const marginX = 48;
  const marginTop = 56;
  const marginBottom = 52;
  const maxWidth = pageWidth - marginX * 2;

  pdfDoc.setTitle(toPdfWinAnsiSafe(title).safe);
  pdfDoc.setCreator('Hexatom Document Intelligence Studio');
  pdfDoc.setProducer('Hexatom pdf-lib Engine');

  const bodyFont = await pdfDoc.embedFont(
    theme === 'editorial-serif'
      ? StandardFonts.TimesRoman
      : theme === 'technical-mono'
      ? StandardFonts.Courier
      : StandardFonts.Helvetica
  );
  const boldFont = await pdfDoc.embedFont(
    theme === 'editorial-serif'
      ? StandardFonts.TimesRomanBold
      : theme === 'technical-mono'
      ? StandardFonts.CourierBold
      : StandardFonts.HelveticaBold
  );
  const italicFont = await pdfDoc.embedFont(
    theme === 'editorial-serif' ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique
  );
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - marginTop;

  const accentColor = rgb(0.106, 0.369, 0.247); // #1B5E3F
  const textColor = rgb(0.094, 0.106, 0.094); // #181B18
  const mutedColor = rgb(0.322, 0.353, 0.329); // #525A54
  const borderColor = rgb(0.84, 0.86, 0.83);
  const codeBgColor = rgb(0.95, 0.96, 0.94);

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < marginBottom) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      pages.push(page);
      y = pageHeight - marginTop;
    }
  };

  const blocks = parseContentToPdfBlocks(input);
  const warnings: string[] = [];
  let hadAnyNonLatin = false;

  if (blocks.length === 0 || blocks[0].kind !== 'h1') {
    const safeTitle = toPdfWinAnsiSafe(title);
    hadAnyNonLatin = hadAnyNonLatin || safeTitle.hadNonLatin;
    page.drawText(safeTitle.safe.slice(0, 90), {
      x: marginX,
      y,
      size: 18,
      font: boldFont,
      color: textColor,
    });
    y -= 10;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 1.5,
      color: accentColor,
    });
    y -= 20;
  }

  for (const block of blocks) {
    if (block.kind === 'hr') {
      ensureSpace(16);
      page.drawLine({
        start: { x: marginX, y: y - 4 },
        end: { x: pageWidth - marginX, y: y - 4 },
        thickness: 0.75,
        color: borderColor,
      });
      y -= 16;
      continue;
    }

    const safeConv = toPdfWinAnsiSafe(block.text);
    if (safeConv.hadNonLatin) hadAnyNonLatin = true;

    if (block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3') {
      const size = block.kind === 'h1' ? 17 : block.kind === 'h2' ? 13.5 : 11.5;
      const wrapped = wrapTextLines(safeConv.safe, boldFont, size, maxWidth);
      ensureSpace(wrapped.length * (size + 5) + 14);
      y -= 6;
      for (const ln of wrapped) {
        page.drawText(ln, { x: marginX, y, size, font: boldFont, color: textColor });
        y -= size + 5;
      }
      if (block.kind === 'h1') {
        page.drawLine({
          start: { x: marginX, y: y + 2 },
          end: { x: pageWidth - marginX, y: y + 2 },
          thickness: 1.25,
          color: accentColor,
        });
        y -= 10;
      } else {
        y -= 4;
      }
      continue;
    }

    if (block.kind === 'code') {
      const rawCodeLines = safeConv.safe.split('\n');
      const codeSize = 8.8;
      const lineHeight = 12.5;
      const maxChars = Math.floor((maxWidth - 18) / monoFont.widthOfTextAtSize('M', codeSize));
      const wrappedCode: string[] = [];
      for (const cl of rawCodeLines) {
        if (cl.length <= maxChars) {
          wrappedCode.push(cl);
        } else {
          for (let pos = 0; pos < cl.length; pos += maxChars) {
            wrappedCode.push(cl.slice(pos, pos + maxChars));
          }
        }
      }

      // Render code lines in chunks that fit page height
      let idx = 0;
      while (idx < wrappedCode.length) {
        const availableLines = Math.max(1, Math.floor((y - marginBottom - 16) / lineHeight));
        const chunk = wrappedCode.slice(idx, idx + availableLines);
        const boxHeight = chunk.length * lineHeight + 12;
        ensureSpace(boxHeight);
        page.drawRectangle({
          x: marginX,
          y: y - boxHeight + 6,
          width: maxWidth,
          height: boxHeight,
          color: codeBgColor,
          borderColor,
          borderWidth: 0.6,
        });
        let cy = y - 8;
        for (const cl of chunk) {
          page.drawText(cl, { x: marginX + 9, y: cy, size: codeSize, font: monoFont, color: textColor });
          cy -= lineHeight;
        }
        y -= boxHeight + 8;
        idx += chunk.length;
      }
      continue;
    }

    if (block.kind === 'quote') {
      const size = 10;
      const wrapped = wrapTextLines(safeConv.safe, italicFont, size, maxWidth - 18);
      const height = wrapped.length * 14 + 6;
      ensureSpace(height);
      page.drawLine({
        start: { x: marginX + 3, y: y + 6 },
        end: { x: marginX + 3, y: y - height + 10 },
        thickness: 2,
        color: accentColor,
      });
      for (const ln of wrapped) {
        page.drawText(ln, { x: marginX + 14, y, size, font: italicFont, color: mutedColor });
        y -= 14;
      }
      y -= 6;
      continue;
    }

    const size = 10.5;
    const indent = block.kind === 'bullet' ? 14 : 0;
    const prefix = block.kind === 'bullet' ? '* ' : '';
    const wrapped = wrapTextLines(prefix + safeConv.safe, bodyFont, size, maxWidth - indent);
    ensureSpace(wrapped.length * 15 + 6);
    for (const ln of wrapped) {
      page.drawText(ln, { x: marginX + indent, y, size, font: bodyFont, color: textColor });
      y -= 15;
    }
    y -= 5;
  }

  const watermarkApplied = applyPdfWatermarkToPages(
    pages,
    input.watermark,
    boldFont,
    pageWidth,
    pageHeight,
    marginX
  );

  // Add subtle page headers & footers across all pages
  const safeHeaderTitle = toPdfWinAnsiSafe(title).safe.slice(0, 64);
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    p.drawText(`Hexatom Studio  |  ${safeHeaderTitle}`, {
      x: marginX,
      y: pageHeight - 28,
      size: 8,
      font: bodyFont,
      color: mutedColor,
    });
    const footerRight = `Page ${i + 1} of ${pages.length}`;
    const footerWidth = bodyFont.widthOfTextAtSize(footerRight, 8);
    p.drawText(footerRight, {
      x: pageWidth - marginX - footerWidth,
      y: 26,
      size: 8,
      font: bodyFont,
      color: mutedColor,
    });
  }

  if (hadAnyNonLatin) {
    warnings.push(
      'Some non-Latin/Unicode glyphs were marked with [U+XXXX] in the instant pdf-lib output; use "Print / Vector PDF" for native Devanagari & KaTeX glyph rendering.'
    );
  }

  const bytes = await pdfDoc.save();
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'hexatom_document';
  return {
    filename: `${slug}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(bytes),
    pageCount: pages.length,
    watermarkApplied,
    warnings,
  };
}

function applyPdfWatermarkToPages(
  pages: PDFPage[],
  wm: StudioPdfWatermarkConfig | undefined,
  boldFont: PDFFont,
  pageWidth: number,
  pageHeight: number,
  marginX: number
): boolean {
  if (!wm?.enabled || wm.text.trim().length === 0) return false;
  const safeWm = toPdfWinAnsiSafe(wm.text.trim().slice(0, 80)).safe;
  if (safeWm.length === 0) return false;

  const wmOpacity = Math.min(0.5, Math.max(0.05, Number(wm.opacity ?? 0.16)));
  const wmSize = Math.min(72, Math.max(14, Number(wm.fontSize ?? 42)));
  const wmPlacement = wm.placement ?? 'diagonal';
  const wmColor =
    wm.color === 'crimson'
      ? rgb(0.706, 0.137, 0.094)
      : wm.color === 'emerald'
      ? rgb(0.106, 0.369, 0.247)
      : wm.color === 'amber'
      ? rgb(0.58, 0.357, 0.0)
      : rgb(0.25, 0.29, 0.33);

  for (const p of pages) {
    if (wmPlacement === 'header-footer') {
      const stampSize = Math.min(14, Math.max(9, Math.round(wmSize * 0.28)));
      const stampWidth = boldFont.widthOfTextAtSize(safeWm, stampSize);
      const centerX = Math.max(marginX, (pageWidth - stampWidth) / 2);
      p.drawText(safeWm, {
        x: centerX,
        y: pageHeight - 40,
        size: stampSize,
        font: boldFont,
        color: wmColor,
        opacity: Math.min(0.65, wmOpacity + 0.15),
      });
      p.drawText(safeWm, {
        x: centerX,
        y: 38,
        size: stampSize,
        font: boldFont,
        color: wmColor,
        opacity: Math.min(0.65, wmOpacity + 0.15),
      });
    } else if (wmPlacement === 'tiled') {
      const tileSize = Math.min(34, Math.max(14, Math.round(wmSize * 0.62)));
      const tileWidth = boldFont.widthOfTextAtSize(safeWm, tileSize);
      const stepX = Math.max(190, tileWidth + 70);
      const stepY = 175;
      for (let ty = 90; ty < pageHeight - 40; ty += stepY) {
        for (let tx = 40; tx < pageWidth - 30; tx += stepX) {
          p.drawText(safeWm, {
            x: tx,
            y: ty,
            size: tileSize,
            font: boldFont,
            color: wmColor,
            opacity: wmOpacity,
            rotate: degrees(35),
          });
        }
      }
    } else {
      const wmWidth = boldFont.widthOfTextAtSize(safeWm, wmSize);
      const rad = (40 * Math.PI) / 180;
      const x = pageWidth / 2 - (wmWidth / 2) * Math.cos(rad);
      const yCenter = pageHeight / 2 - (wmWidth / 2) * Math.sin(rad);
      p.drawText(safeWm, {
        x: Math.max(24, x),
        y: Math.max(80, yCenter),
        size: wmSize,
        font: boldFont,
        color: wmColor,
        opacity: wmOpacity,
        rotate: degrees(40),
      });
    }
  }
  return true;
}

export interface MergedBatchDocumentItem {
  id: string;
  label: string;
  filename: string;
  detectedFont?: string;
  status?: string;
  sourceSha256?: string;
  convertedText: string;
}

export interface MergedBatchPdfInput {
  jobId?: string;
  title?: string;
  paperSize?: StudioPaperSize;
  theme?: StudioPdfTheme;
  includeCoverPage?: boolean;
  pageBreakPerDocument?: boolean;
  watermark?: StudioPdfWatermarkConfig;
  documents: MergedBatchDocumentItem[];
}

/**
 * Merges multiple converted batch document outputs into a single deterministic,
 * watermarked %PDF-1.7 file with optional cover page, table of contents, and per-document provenance headers.
 */
export async function generateMergedBatchPdfBuffer(input: MergedBatchPdfInput): Promise<{
  filename: string;
  mimeType: string;
  buffer: Buffer;
  pageCount: number;
  documentCount: number;
  watermarkApplied: boolean;
  warnings: string[];
}> {
  if (!input.documents || input.documents.length === 0) {
    throw new Error('At least one converted document output is required to build a merged PDF.');
  }

  const boundedDocs = input.documents.slice(0, 500);
  const warnings: string[] = [];
  if (input.documents.length > 500) {
    warnings.push(`Merged PDF capped at first 500 documents (${input.documents.length} provided).`);
  }

  const pdfDoc = await PDFDocument.create();
  const title = (input.title || '').trim() || `Hexatom Merged Batch ${input.jobId || 'Archive'}`;
  const theme = input.theme ?? 'clean-light';
  const paper = input.paperSize ?? 'a4';
  const includeCoverPage = input.includeCoverPage !== false;
  const pageBreakPerDocument = input.pageBreakPerDocument !== false;

  const pageWidth = paper === 'letter' ? 612 : 595.28;
  const pageHeight = paper === 'letter' ? 792 : 841.89;
  const marginX = 48;
  const marginTop = 58;
  const marginBottom = 52;
  const maxWidth = pageWidth - marginX * 2;

  pdfDoc.setTitle(toPdfWinAnsiSafe(title).safe);
  pdfDoc.setCreator('Hexatom Document Intelligence Batch Merger');
  pdfDoc.setProducer('Hexatom pdf-lib Engine');

  const bodyFont = await pdfDoc.embedFont(
    theme === 'editorial-serif'
      ? StandardFonts.TimesRoman
      : theme === 'technical-mono'
      ? StandardFonts.Courier
      : StandardFonts.Helvetica
  );
  const boldFont = await pdfDoc.embedFont(
    theme === 'editorial-serif'
      ? StandardFonts.TimesRomanBold
      : theme === 'technical-mono'
      ? StandardFonts.CourierBold
      : StandardFonts.HelveticaBold
  );
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

  const accentColor = rgb(0.106, 0.369, 0.247);
  const textColor = rgb(0.094, 0.106, 0.094);
  const mutedColor = rgb(0.322, 0.353, 0.329);
  const borderColor = rgb(0.84, 0.86, 0.83);
  const panelBg = rgb(0.96, 0.965, 0.955);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - marginTop;
  let hadAnyNonLatin = false;

  const addFreshPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = pageHeight - marginTop;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) {
      addFreshPage();
    }
  };

  // Optional Cover Page + Table of Contents
  if (includeCoverPage) {
    const safeTitle = toPdfWinAnsiSafe(title);
    hadAnyNonLatin = hadAnyNonLatin || safeTitle.hadNonLatin;
    page.drawText('HEXATOM DOCUMENT INTELLIGENCE', {
      x: marginX,
      y,
      size: 9,
      font: boldFont,
      color: accentColor,
    });
    y -= 24;

    const wrappedTitle = wrapTextLines(safeTitle.safe, boldFont, 20, maxWidth);
    for (const ln of wrappedTitle) {
      page.drawText(ln, { x: marginX, y, size: 20, font: boldFont, color: textColor });
      y -= 26;
    }
    y -= 4;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 1.5,
      color: accentColor,
    });
    y -= 20;

    const metaSummary = [
      input.jobId ? `Batch Job: ${input.jobId}` : null,
      `Merged Outputs: ${boundedDocs.length}`,
      `Generated UTC: ${new Date().toISOString().replace('T', ' ').slice(0, 19)}Z`,
      input.watermark?.enabled && input.watermark.text.trim()
        ? `Watermark: ${toPdfWinAnsiSafe(input.watermark.text.trim()).safe}`
        : 'Watermark: None',
    ]
      .filter(Boolean)
      .join('  |  ');

    for (const ln of wrapTextLines(metaSummary, bodyFont, 9.5, maxWidth)) {
      page.drawText(ln, { x: marginX, y, size: 9.5, font: bodyFont, color: mutedColor });
      y -= 14;
    }
    y -= 14;

    page.drawText('Merged Document Index', {
      x: marginX,
      y,
      size: 12,
      font: boldFont,
      color: textColor,
    });
    y -= 18;

    for (let idx = 0; idx < boundedDocs.length; idx++) {
      const doc = boundedDocs[idx];
      ensureSpace(16);
      const safeLabel = toPdfWinAnsiSafe(
        `${String(idx + 1).padStart(2, '0')}. ${doc.label}  [${doc.status || 'decoded'}${
          doc.detectedFont ? ` / ${doc.detectedFont}` : ''
        }]`
      );
      hadAnyNonLatin = hadAnyNonLatin || safeLabel.hadNonLatin;
      page.drawText(safeLabel.safe.slice(0, 95), {
        x: marginX + 6,
        y,
        size: 9,
        font: monoFont,
        color: textColor,
      });
      y -= 14;
    }

    addFreshPage();
  }

  // Render each merged converted document output
  for (let i = 0; i < boundedDocs.length; i++) {
    const doc = boundedDocs[i];
    if (i > 0) {
      if (pageBreakPerDocument) {
        addFreshPage();
      } else {
        ensureSpace(56);
        y -= 8;
        page.drawLine({
          start: { x: marginX, y },
          end: { x: pageWidth - marginX, y },
          thickness: 0.75,
          color: borderColor,
        });
        y -= 16;
      }
    }

    // Document section header box
    ensureSpace(46);
    page.drawRectangle({
      x: marginX,
      y: y - 30,
      width: maxWidth,
      height: 36,
      color: panelBg,
      borderColor,
      borderWidth: 0.6,
    });
    const safeDocLabel = toPdfWinAnsiSafe(`Document ${i + 1} of ${boundedDocs.length}  |  ${doc.label}`);
    hadAnyNonLatin = hadAnyNonLatin || safeDocLabel.hadNonLatin;
    page.drawText(safeDocLabel.safe.slice(0, 88), {
      x: marginX + 10,
      y: y - 10,
      size: 10.5,
      font: boldFont,
      color: textColor,
    });
    const metaSub = [
      `File: ${doc.filename}`,
      doc.detectedFont ? `Font: ${doc.detectedFont}` : null,
      doc.status ? `Status: ${doc.status}` : null,
      doc.sourceSha256 ? `SHA-256: ${doc.sourceSha256.slice(0, 12)}` : null,
    ]
      .filter(Boolean)
      .join('  ·  ');
    const safeMetaSub = toPdfWinAnsiSafe(metaSub);
    hadAnyNonLatin = hadAnyNonLatin || safeMetaSub.hadNonLatin;
    page.drawText(safeMetaSub.safe.slice(0, 100), {
      x: marginX + 10,
      y: y - 24,
      size: 8,
      font: monoFont,
      color: mutedColor,
    });
    y -= 48;

    const safeBody = toPdfWinAnsiSafe(doc.convertedText || '(Empty converted output)');
    hadAnyNonLatin = hadAnyNonLatin || safeBody.hadNonLatin;
    const paragraphs = safeBody.safe.replace(/\r\n?/g, '\n').split('\n');
    for (const para of paragraphs) {
      if (!para.trim()) {
        y -= 8;
        continue;
      }
      const wrapped = wrapTextLines(para, bodyFont, 10, maxWidth);
      for (const ln of wrapped) {
        ensureSpace(15);
        page.drawText(ln, { x: marginX, y, size: 10, font: bodyFont, color: textColor });
        y -= 14.5;
      }
      y -= 3;
    }
  }

  const watermarkApplied = applyPdfWatermarkToPages(
    pages,
    input.watermark,
    boldFont,
    pageWidth,
    pageHeight,
    marginX
  );

  // Consistent headers & footers across every page
  const safeHeader = toPdfWinAnsiSafe(title).safe.slice(0, 62);
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    p.drawText(`Hexatom Batch Merge  |  ${safeHeader}`, {
      x: marginX,
      y: pageHeight - 28,
      size: 8,
      font: bodyFont,
      color: mutedColor,
    });
    const footerRight = `Page ${i + 1} of ${pages.length}`;
    const footerWidth = bodyFont.widthOfTextAtSize(footerRight, 8);
    p.drawText(footerRight, {
      x: pageWidth - marginX - footerWidth,
      y: 26,
      size: 8,
      font: bodyFont,
      color: mutedColor,
    });
  }

  if (hadAnyNonLatin) {
    warnings.push(
      'Non-Latin/Unicode glyphs were preserved with [U+XXXX] markers in the instant binary pdf-lib merge.'
    );
  }

  const bytes = await pdfDoc.save();
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'hexatom_merged_batch';
  return {
    filename: `${slug}.pdf`,
    mimeType: 'application/pdf',
    buffer: Buffer.from(bytes),
    pageCount: pages.length,
    documentCount: boundedDocs.length,
    watermarkApplied,
    warnings,
  };
}
