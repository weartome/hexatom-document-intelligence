import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ImageUp,
  Loader2,
  RotateCw,
  ScanText,
  Sparkles,
  X,
} from 'lucide-react';
import type { OcrExtractionResult, OcrLanguageOption } from '../../converter/tools/image-ocr';
import type { ConversionMode, ConversionResult, LegacyFontProfileId } from '../../converter/types';
import { extractOcrImageApi } from '../services/api';

interface Props {
  legacyFont: LegacyFontProfileId;
  mode: ConversionMode;
  onTextExtracted: (text: string, filename: string, recommendedProfile?: LegacyFontProfileId) => void;
  onConverted: (
    text: string,
    filename: string,
    result: ConversionResult,
    ocrSummary: string
  ) => void;
  onClose: () => void;
}

export const WorkbenchOcrPanel: React.FC<Props> = ({
  legacyFont,
  mode,
  onTextExtracted,
  onConverted,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Client-side preprocessing controls for degraded legacy scans
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageOption>('eng');
  const [enhanceContrast, setEnhanceContrast] = useState(true);
  const [binarizeScan, setBinarizeScan] = useState(false);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);

  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrExtractionResult | null>(null);

  // Clean up object URL on change/unmount
  useEffect(() => {
    return () => {
      if (rawImageUrl) URL.revokeObjectURL(rawImageUrl);
    };
  }, [rawImageUrl]);

  // Render live preprocessed preview onto canvas whenever source image or filters change
  useEffect(() => {
    if (!rawImageUrl || !previewCanvasRef.current) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled || !previewCanvasRef.current) return;
      const canvas = previewCanvasRef.current;
      const rotated = rotationDeg === 90 || rotationDeg === 270;
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const drawW = Math.max(1, Math.round(img.width * scale));
      const drawH = Math.max(1, Math.round(img.height * scale));

      canvas.width = rotated ? drawH : drawW;
      canvas.height = rotated ? drawW : drawH;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      if (enhanceContrast || binarizeScan) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        const contrastFactor = 1.38;
        for (let i = 0; i < d.length; i += 4) {
          // Luminance grayscale
          let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (enhanceContrast) {
            lum = (lum - 128) * contrastFactor + 128;
          }
          if (binarizeScan) {
            lum = lum > 168 ? 255 : 0;
          }
          const clamped = Math.max(0, Math.min(255, Math.round(lum)));
          d[i] = clamped;
          d[i + 1] = clamped;
          d[i + 2] = clamped;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    };
    img.src = rawImageUrl;
    return () => {
      cancelled = true;
    };
  }, [rawImageUrl, enhanceContrast, binarizeScan, rotationDeg]);

  const loadImageFile = (file: File) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|bmp|tiff?|gif)$/i.test(file.name)) {
      setErrorMsg('Please select a valid raster image (.png, .jpg, .webp, .bmp, .tiff).');
      return;
    }
    setErrorMsg(null);
    setOcrResult(null);
    setRotationDeg(0);
    setImageFile(file);
    setImageName(file.name);
    setRawImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  /**
   * Generates a crisp synthetic scanned legacy prescription image on an offscreen canvas
   * so users can test OCR -> Auto-Detect -> Unicode Conversion immediately in 1 click.
   */
  const handleGenerateSampleScan = () => {
    const off = document.createElement('canvas');
    off.width = 920;
    off.height = 340;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    // Warm archival scan paper background
    ctx.fillStyle = '#FBF9F2';
    ctx.fillRect(0, 0, off.width, off.height);

    // Subtle document border
    ctx.strokeStyle = '#C8C5B8';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, off.width - 36, off.height - 36);

    ctx.fillStyle = '#181B18';
    ctx.font = 'bold 26px "Courier New", monospace';
    ctx.fillText('ARCHIVE RECORD #SYN-204', 44, 72);

    ctx.font = '24px "Courier New", monospace';
    ctx.fillText('1. TAB THYROX-25 BEFORE BREAKFAST', 44, 132);
    ctx.fillText('lqcg esa [kkyh isV', 44, 186);
    ctx.fillText('2. TAB DOLOPAR-500 THRICE DAILY', 44, 242);
    ctx.fillText('fnu esa rhu ckj', 44, 294);

    off.toBlob((blob) => {
      if (!blob) return;
      const sampleFile = new File([blob], 'sample_legacy_scan.png', { type: 'image/png' });
      setOcrLanguage('eng');
      loadImageFile(sampleFile);
    }, 'image/png');
  };

  const getProcessedBlob = async (): Promise<Blob> => {
    const canvas = previewCanvasRef.current;
    if (canvas && canvas.width > 0 && canvas.height > 0 && (enhanceContrast || binarizeScan || rotationDeg !== 0)) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob) return blob;
    }
    if (!imageFile) throw new Error('Select or generate a scanned document image first.');
    return imageFile;
  };

  const handleRunOcr = async (autoConvert: boolean) => {
    if (!imageFile) {
      setErrorMsg('Upload a document image or generate a sample scan first.');
      return;
    }
    setProcessing(true);
    setErrorMsg(null);
    try {
      const uploadBlob = await getProcessedBlob();
      const resp = await extractOcrImageApi(uploadBlob, {
        filename: imageName || imageFile.name,
        language: ocrLanguage,
        legacyFont,
        mode,
        autoConvert,
      });
      setOcrResult(resp.ocr);

      if (autoConvert && resp.conversion) {
        const outName = `${(imageName || imageFile.name).replace(/\.[^.]+$/, '')}_ocr.txt`;
        onConverted(
          resp.ocr.extractedText,
          outName,
          resp.conversion,
          `OCR extracted ${resp.ocr.wordCount} words (${resp.ocr.confidence}% confidence) & converted via ${resp.ocr.autoDetection.recommendedProfileName}`
        );
      } else if (autoConvert && !resp.ocr.extractedText.trim()) {
        setErrorMsg(
          resp.ocr.warnings[0] ||
            'OCR completed but no readable text was detected in the image.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR extraction failed.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <section
      aria-label="OCR Image Text Extraction Utility"
      data-testid="workbench-ocr-panel"
      className="p-4 rounded-md bg-white dark:bg-[#191C1A] border border-[#1B5E3F]/40 dark:border-[#3A9668]/40 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#E0E3DC] dark:border-[#2D322E]">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <ScanText className="w-4 h-4 shrink-0 mt-0.5 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-[#181B18] dark:text-[#ECEEEB]">
              Legacy Document Image OCR &amp; Auto-Conversion
            </h2>
            <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
              Upload a scanned image (.png, .jpg, .webp, .bmp, .tiff) for local Tesseract OCR extraction, automatic encoding detection, and pipeline conversion.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleGenerateSampleScan}
            data-testid="ocr-generate-sample-btn"
            className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-medium rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] transition-colors"
          >
            <Sparkles className="w-3 h-3 text-[#1B5E3F] dark:text-[#48B07E]" aria-hidden="true" />
            <span>Generate Sample Legacy Scan</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close OCR panel"
            className="p-1 text-[#525A54] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Image Dropzone & Preprocessed Canvas Preview (6 cols) */}
        <div className="lg:col-span-6 space-y-2.5">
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
              if (f) loadImageFile(f);
            }}
            className={`rounded-sm border border-dashed p-4 text-center transition-colors ${
              dragActive
                ? 'border-[#1B5E3F] bg-[#F1F2EE] dark:bg-[#222623]'
                : 'border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              data-testid="ocr-file-input"
              accept="image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/gif,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadImageFile(f);
              }}
            />
            {!rawImageUrl ? (
              <div className="py-5 space-y-2.5">
                <ImageUp className="w-7 h-7 mx-auto text-[#525A54] dark:text-[#9CA59E]" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-[#181B18] dark:text-[#ECEEEB]">
                    Drop a scanned prescription, archive photo, or legacy document image
                  </p>
                  <p className="text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                    PNG, JPEG, WebP, BMP, TIFF up to 15 MB · Processed locally
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] hover:border-[#1B5E3F]"
                >
                  Choose Image
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#525A54] dark:text-[#9CA59E]">
                  <span className="font-mono truncate text-[#181B18] dark:text-[#ECEEEB]">
                    {imageName}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[#1B5E3F] dark:text-[#48B07E] hover:underline shrink-0"
                  >
                    Replace image
                  </button>
                </div>
                <div className="rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] p-1.5 flex items-center justify-center max-h-[220px] overflow-hidden">
                  <canvas
                    ref={previewCanvasRef}
                    data-testid="ocr-preview-canvas"
                    className="max-w-full max-h-[205px] object-contain"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Scan Preprocessing Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[11px]">
            <div className="flex flex-wrap items-center gap-3 text-[#181B18] dark:text-[#ECEEEB]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enhanceContrast}
                  onChange={(e) => setEnhanceContrast(e.target.checked)}
                  className="accent-[#1B5E3F]"
                />
                <span>Contrast &amp; Grayscale</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={binarizeScan}
                  onChange={(e) => setBinarizeScan(e.target.checked)}
                  className="accent-[#1B5E3F]"
                />
                <span>High-Contrast Binarize</span>
              </label>
            </div>
            <button
              type="button"
              onClick={() => setRotationDeg((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270))}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-[#525A54] dark:text-[#9CA59E] hover:text-[#181B18] dark:hover:text-[#ECEEEB]"
            >
              <RotateCw className="w-3 h-3" aria-hidden="true" />
              <span>Rotate ({rotationDeg}°)</span>
            </button>
          </div>
        </div>

        {/* Right: OCR Language, Actions & Extracted Text Preview (6 cols) */}
        <div className="lg:col-span-6 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="ocr-lang-select" className="block text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                OCR Recognition Script
              </label>
              <select
                id="ocr-lang-select"
                value={ocrLanguage}
                onChange={(e) => setOcrLanguage(e.target.value as OcrLanguageOption)}
                className="w-full h-9 px-2.5 text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB]"
              >
                <option value="eng">English / Legacy ASCII Fonts (eng)</option>
                <option value="hin">Hindi / Printed Devanagari (hin)</option>
                <option value="eng+hin">Bilingual Hindi + English (eng+hin)</option>
              </select>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-[#525A54] dark:text-[#9CA59E]">
                Post-OCR Conversion Profile
              </div>
              <div className="h-9 px-2.5 flex items-center text-xs rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] truncate">
                {legacyFont === 'auto' ? 'Auto-Detect (Kruti Dev / DevLys / Unicode)' : legacyFont}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={processing || !imageFile}
              onClick={() => void handleRunOcr(true)}
              data-testid="ocr-extract-convert-btn"
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium rounded-sm bg-[#1B5E3F] hover:bg-[#144830] dark:bg-[#3A9668] dark:hover:bg-[#4BAE7C] text-white disabled:opacity-50 transition-colors"
            >
              {processing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ScanText className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{processing ? 'Running Local OCR...' : 'Extract & Convert Document'}</span>
            </button>
            <button
              type="button"
              disabled={processing || !imageFile}
              onClick={() => void handleRunOcr(false)}
              data-testid="ocr-extract-only-btn"
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] text-[#181B18] dark:text-[#ECEEEB] hover:border-[#1B5E3F] disabled:opacity-50 transition-colors"
            >
              <span>Extract Text Only</span>
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="px-3 py-2 text-xs rounded-sm border border-[#B42318] dark:border-[#F06A60] text-[#B42318] dark:text-[#F06A60] bg-[#FFF5F4] dark:bg-[#2A1918]/50"
            >
              {errorMsg}
            </div>
          )}

          {ocrResult && (
            <div
              data-testid="ocr-extraction-result"
              className="rounded-sm border border-[#E0E3DC] dark:border-[#2D322E] bg-[#F8F8F6] dark:bg-[#121413] p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1 text-[#1B6B46] dark:text-[#48B07E] font-semibold">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    OCR {ocrResult.confidence}%
                  </span>
                  <span className="text-[#525A54] dark:text-[#9CA59E]">
                    {ocrResult.wordCount} words · {ocrResult.lineCount} lines · {ocrResult.durationMs} ms
                  </span>
                </div>
                <span className="px-1.5 py-0.5 rounded-xs bg-white dark:bg-[#191C1A] border border-[#E0E3DC] dark:border-[#2D322E] text-[10.5px] font-medium text-[#181B18] dark:text-[#ECEEEB]">
                  Detected: {ocrResult.autoDetection.recommendedProfileName}
                </span>
              </div>

              <pre className="p-2.5 rounded-xs border border-[#E0E3DC] dark:border-[#2D322E] bg-white dark:bg-[#191C1A] text-xs font-mono whitespace-pre-wrap break-words max-h-[140px] overflow-y-auto text-[#181B18] dark:text-[#ECEEEB]">
                {ocrResult.extractedText || '(No text recognized)'}
              </pre>

              {ocrResult.warnings.length > 0 && (
                <p className="text-[11px] text-[#945B00] dark:text-[#E0A038]">
                  {ocrResult.warnings[0]}
                </p>
              )}

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() =>
                    onTextExtracted(
                      ocrResult.extractedText,
                      `${(imageName || 'scanned').replace(/\.[^.]+$/, '')}_ocr.txt`,
                      ocrResult.autoDetection.recommendedProfile
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B5E3F] dark:text-[#48B07E] hover:underline"
                >
                  <span>Load into Source Editor</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
