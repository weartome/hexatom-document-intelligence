import fs from 'fs';
import os from 'os';
import path from 'path';
import { createWorker, type Worker } from 'tesseract.js';
import { autoDetectDocumentEncoding, type AutoDetectionReport } from '../detection/encoding-autodetect';

export type OcrLanguageOption = 'eng' | 'hin' | 'eng+hin';

export interface OcrLineItem {
  text: string;
  confidence: number;
}

export interface OcrExtractionResult {
  extractedText: string;
  confidence: number;
  language: OcrLanguageOption;
  durationMs: number;
  imageFormat: 'png' | 'jpeg' | 'webp' | 'bmp' | 'tiff' | 'gif';
  byteSize: number;
  wordCount: number;
  lineCount: number;
  lines: OcrLineItem[];
  autoDetection: AutoDetectionReport;
  warnings: string[];
}

export interface ImageValidationResult {
  valid: boolean;
  format?: 'png' | 'jpeg' | 'webp' | 'bmp' | 'tiff' | 'gif';
  reason?: string;
}

export const MAX_OCR_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB strict upload ceiling
const OCR_TIMEOUT_MS = 45_000;

/**
 * Magic-byte verification for uploaded image buffers so spoofed/non-image uploads are rejected cleanly.
 */
export function validateOcrImageBuffer(buffer: Uint8Array): ImageValidationResult {
  if (!buffer || buffer.length < 12) {
    return { valid: false, reason: 'Uploaded image is empty or too small to be a valid raster image.' };
  }
  if (buffer.length > MAX_OCR_IMAGE_BYTES) {
    return {
      valid: false,
      reason: `Image exceeds the maximum OCR upload limit of ${Math.round(MAX_OCR_IMAGE_BYTES / (1024 * 1024))} MB.`,
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { valid: true, format: 'png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, format: 'jpeg' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { valid: true, format: 'webp' };
  }
  // BMP: 42 4D
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return { valid: true, format: 'bmp' };
  }
  // TIFF: 49 49 2A 00 or 4D 4D 00 2A
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return { valid: true, format: 'tiff' };
  }
  // GIF: GIF87a / GIF89a
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return { valid: true, format: 'gif' };
  }

  return {
    valid: false,
    reason: 'Unsupported image binary header. Upload a valid PNG, JPEG, WebP, BMP, TIFF, or GIF scan.',
  };
}

// Local-first traineddata cache directory & serialized worker queue (prevents memory spikes)
const TESS_CACHE_DIR = path.join(os.tmpdir(), 'hexatom-tesseract-cache');
const workerPool = new Map<OcrLanguageOption, Worker>();
let ocrQueue: Promise<unknown> = Promise.resolve();

function ensureCacheDir(): string {
  if (!fs.existsSync(TESS_CACHE_DIR)) {
    fs.mkdirSync(TESS_CACHE_DIR, { recursive: true });
  }
  return TESS_CACHE_DIR;
}

async function getOrCreateWorker(language: OcrLanguageOption): Promise<Worker> {
  const existing = workerPool.get(language);
  if (existing) return existing;

  const cachePath = ensureCacheDir();
  const worker = await createWorker(language, 1, {
    cachePath,
    errorHandler: () => {},
  });
  workerPool.set(language, worker);
  return worker;
}

export async function terminateOcrWorkers(): Promise<void> {
  const workers = Array.from(workerPool.values());
  workerPool.clear();
  await Promise.all(
    workers.map(async (w) => {
      try {
        await w.terminate();
      } catch {
        // ignore termination errors
      }
    })
  );
}

/**
 * Extracts text from a scanned legacy document image using local Tesseract WASM OCR,
 * then runs the deterministic encoding & font profile auto-detector on the extracted text.
 */
export async function extractTextFromImageBuffer(
  buffer: Uint8Array,
  options: {
    language?: OcrLanguageOption;
    filename?: string;
  } = {}
): Promise<OcrExtractionResult> {
  const validation = validateOcrImageBuffer(buffer);
  if (!validation.valid || !validation.format) {
    throw new Error(validation.reason || 'Invalid image buffer for OCR.');
  }

  const language: OcrLanguageOption = options.language ?? 'eng';
  const imageFormat = validation.format;

  const runTask = async (): Promise<OcrExtractionResult> => {
    const start = performance.now();
    const warnings: string[] = [];

    const recognizePromise = (async () => {
      const worker = await getOrCreateWorker(language);
      const nodeBuffer = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
      return worker.recognize(nodeBuffer);
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`OCR recognition timed out after ${Math.round(OCR_TIMEOUT_MS / 1000)}s.`));
      }, OCR_TIMEOUT_MS);
    });

    const recognition = await Promise.race([recognizePromise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    const rawText = (recognition.data.text ?? '').replace(/\r\n/g, '\n').trim();
    const confidence = Math.max(0, Math.min(100, Math.round(recognition.data.confidence ?? 0)));

    const rawLines = rawText
      ? rawText
          .split('\n')
          .map((l) => l.trimEnd())
          .filter((l) => l.trim().length > 0)
      : [];

    const lines: OcrLineItem[] = rawLines.map((lineText) => ({
      text: lineText,
      confidence,
    }));

    const wordCount = rawText ? rawText.split(/\s+/).filter(Boolean).length : 0;

    if (!rawText) {
      warnings.push(
        'No readable text detected in this image. Try enabling High-Contrast Binarize, rotating the scan, or selecting Hindi/Bilingual OCR language.'
      );
    } else if (confidence < 65) {
      warnings.push(
        `Low OCR confidence (${confidence}%). Review extracted characters carefully or enable Contrast Boost / Binarize before re-scanning.`
      );
    }

    const autoDetection = autoDetectDocumentEncoding(rawText, {
      filename: options.filename,
    });

    return {
      extractedText: rawText,
      confidence,
      language,
      durationMs: Number((performance.now() - start).toFixed(2)),
      imageFormat,
      byteSize: buffer.length,
      wordCount,
      lineCount: lines.length,
      lines,
      autoDetection,
      warnings,
    };
  };

  // Serialize OCR calls so concurrent uploads do not contend on a single WASM worker
  const next = ocrQueue.then(runTask, runTask);
  ocrQueue = next.catch(() => {});
  return next;
}
