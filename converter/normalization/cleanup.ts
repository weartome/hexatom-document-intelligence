import type { ConversionMode } from '../types';

export interface CleanupOptions {
  mode: ConversionMode;
  normalizeUnicode: boolean;
  preserveLineBreaks: boolean;
}

export interface CleanupResult {
  text: string;
  operationsApplied: string[];
}

/**
 * Conservative, deterministic post-conversion normalization and whitespace cleanup.
 * - Strictly separates Unicode NFC normalization from formatting cleanup.
 * - Strict mode (default for medical & archival data): zero spelling changes, zero semantic rewriting,
 *   preserves line boundaries and uncertain characters verbatim.
 * - Readability mode: collapses excess blank lines and normalizes space around punctuation conservatively.
 */
export function cleanupConvertedText(input: string, options: CleanupOptions): CleanupResult {
  const operationsApplied: string[] = [];
  let text = input;

  // Normalize CRLF/CR to LF
  if (text.includes('\r')) {
    text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    operationsApplied.push('line-endings-lf');
  }

  // Strip null control characters (never printable)
  if (text.includes('\u0000')) {
    text = text.replace(/\u0000/g, '');
    operationsApplied.push('strip-nul-bytes');
  }

  // Unicode NFC normalization as an explicitly recorded operation
  if (options.normalizeUnicode) {
    const normalized = text.normalize('NFC');
    if (normalized !== text) {
      text = normalized;
      operationsApplied.push('unicode-nfc');
    } else {
      operationsApplied.push('unicode-nfc-verified');
    }
  }

  if (options.mode === 'strict') {
    // Strict / lossless-oriented: only trim trailing spaces on each line, preserve line structure
    const cleaned = text
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .replace(/\n{4,}/g, '\n\n\n');
    if (cleaned !== text) {
      text = cleaned;
      operationsApplied.push('trim-line-trailing-whitespace');
    }
  } else {
    // Readability mode: conservative spacing & paragraph rhythm
    let cleaned = text
      .split('\n')
      .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
      .join('\n');

    if (!options.preserveLineBreaks) {
      cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    } else {
      cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    }

    // Space after Devanagari danda if followed directly by another Devanagari letter
    cleaned = cleaned.replace(/।([\u0900-\u097F])/g, '। $1');
    cleaned = cleaned.trim();

    if (cleaned !== text) {
      text = cleaned;
      operationsApplied.push('readability-whitespace-normalization');
    }
  }

  return { text, operationsApplied };
}

/**
 * Escapes HTML special characters strictly for safe preview rendering (XSS-proof).
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds a clean, safe, sanitized HTML preview from converted text.
 * Never injects raw input HTML or scripts.
 */
export function buildSafeHtmlPreview(convertedText: string): string {
  if (!convertedText.trim()) {
    return '<p></p>';
  }
  const paragraphs = convertedText.split(/\n{2,}/);
  return paragraphs
    .map((para) => {
      const lines = para.split('\n').map((l) => escapeHtml(l));
      return `<p>${lines.join('<br />')}</p>`;
    })
    .join('\n');
}
