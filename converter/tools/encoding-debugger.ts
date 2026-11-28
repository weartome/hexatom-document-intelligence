import type { SourceEncodingOption } from '../types';

export type DebugCodec = 'utf-8' | 'windows-1252' | 'utf-16le' | 'iso-8859-1';

export type ByteAnomalyKind =
  | 'bom'
  | 'invalid-utf8'
  | 'replacement-char'
  | 'control-char'
  | 'null-byte'
  | 'mojibake-lead'
  | 'legacy-high-byte';

export interface DebugByteCell {
  offset: number;
  byte: number;
  hex: string;
  ascii: string;
  win1252Char: string;
  anomaly: ByteAnomalyKind | null;
  anomalyNote: string | null;
}

export interface DebugHexRow {
  rowIndex: number;
  offset: number;
  offsetHex: string;
  cells: DebugByteCell[];
  asciiLine: string;
  decodedLine: string;
  hasAnomaly: boolean;
}

export interface DebugByteAnomalyEntry {
  offset: number;
  offsetHex: string;
  hex: string;
  kind: ByteAnomalyKind;
  message: string;
}

export interface EncodingDebugReport {
  codec: DebugCodec;
  totalBytes: number;
  inspectedBytes: number;
  truncated: boolean;
  detectedBom: string | null;
  rows: DebugHexRow[];
  fullDecodedText: string;
  counts: {
    invalidUtf8: number;
    replacementChars: number;
    controlChars: number;
    nullBytes: number;
    mojibakeLeads: number;
    highBytes: number;
    totalAnomalies: number;
  };
  anomalies: DebugByteAnomalyEntry[];
}

// Windows-1252 (CP1252) 0x80..0x9F printable character table
const CP1252_HIGH_MAP: Record<number, string> = {
  0x80: '\u20AC', // €
  0x82: '\u201A', // ‚
  0x83: '\u0192', // ƒ
  0x84: '\u201E', // „
  0x85: '\u2026', // …
  0x86: '\u2020', // †
  0x87: '\u2021', // ‡
  0x88: '\u02C6', // ˆ
  0x89: '\u2030', // ‰
  0x8A: '\u0160', // Š
  0x8B: '\u2039', // ‹
  0x8C: '\u0152', // Œ
  0x8E: '\u017D', // Ž
  0x91: '\u2018', // ‘
  0x92: '\u2019', // ’
  0x93: '\u201C', // “
  0x94: '\u201D', // ”
  0x95: '\u2022', // •
  0x96: '\u2013', // –
  0x97: '\u2014', // —
  0x98: '\u02DC', // ˜
  0x99: '\u2122', // ™
  0x9A: '\u0161', // š
  0x9B: '\u203A', // ›
  0x9C: '\u0153', // œ
  0x9E: '\u017E', // ž
  0x9F: '\u0178', // Ÿ
};

const REVERSE_CP1252_MAP: Record<string, number> = Object.fromEntries(
  Object.entries(CP1252_HIGH_MAP).map(([k, v]) => [v, Number(k)])
);

export function decodeSingleWin1252Byte(byte: number): string {
  if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte);
  if (byte >= 0x80 && byte <= 0x9f) return CP1252_HIGH_MAP[byte] ?? '.';
  if (byte >= 0xa0 && byte <= 0xff) return String.fromCharCode(byte);
  if (byte === 0x0a) return '\\n';
  if (byte === 0x0d) return '\\r';
  if (byte === 0x09) return '\\t';
  return '.';
}

export function decodeBytesWithCodec(bytes: Uint8Array, codec: DebugCodec): string {
  if (bytes.length === 0) return '';
  if (codec === 'windows-1252') {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b >= 0x80 && b <= 0x9f) {
        out += CP1252_HIGH_MAP[b] ?? '\uFFFD';
      } else {
        out += String.fromCharCode(b);
      }
    }
    return out;
  }
  if (codec === 'iso-8859-1') {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }
  if (codec === 'utf-16le') {
    try {
      return new TextDecoder('utf-16le', { fatal: false }).decode(bytes);
    } catch {
      let out = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
      }
      return out;
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * Converts a string into raw bytes matching the selected source encoding hint so pasted text
 * can also be inspected in the Encoding Debugger when no binary file was uploaded.
 */
export function encodeTextToDebugBytes(
  text: string,
  sourceEncoding: SourceEncodingOption = 'auto'
): Uint8Array {
  if (!text) return new Uint8Array(0);
  if (sourceEncoding === 'windows-1252') {
    const out: number[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0x3f;
      if (cp <= 0xff) {
        out.push(cp);
      } else if (REVERSE_CP1252_MAP[ch] !== undefined) {
        out.push(REVERSE_CP1252_MAP[ch]);
      } else {
        // Fallback to UTF-8 bytes for non-CP1252 Unicode characters
        const encoded = new TextEncoder().encode(ch);
        for (const b of encoded) out.push(b);
      }
    }
    return new Uint8Array(out);
  }
  if (sourceEncoding === 'utf-16le') {
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      const cu = text.charCodeAt(i);
      out[i * 2] = cu & 0xff;
      out[i * 2 + 1] = (cu >> 8) & 0xff;
    }
    return out;
  }
  if (sourceEncoding === 'utf-8-bom') {
    const body = new TextEncoder().encode(text);
    const out = new Uint8Array(3 + body.length);
    out[0] = 0xef;
    out[1] = 0xbb;
    out[2] = 0xbf;
    out.set(body, 3);
    return out;
  }
  return new TextEncoder().encode(text);
}

/**
 * Generates a realistic synthetic byte stream containing UTF-8 BOM, valid UTF-8 Devanagari,
 * broken Windows-1252 high bytes (invalid UTF-8), a replacement char (EF BF BD), and a null byte
 * so users can immediately test the Encoding Debugger.
 */
export function buildCorruptedSampleBytes(): Uint8Array {
  const parts: number[] = [
    // UTF-8 BOM
    0xef, 0xbb, 0xbf,
    // "Patient: "
    ...Array.from(new TextEncoder().encode('Patient: ')),
    // Valid UTF-8 Devanagari "सुबह "
    ...Array.from(new TextEncoder().encode('सुबह ')),
    // Corrupted Windows-1252 Kruti Dev curly quote + Alt-numeral raw single bytes (invalid UTF-8!)
    0x93, 0x6b, 0x43, 0x6e, 0x20, 0xb1, 0xb2, 0xb3, 0x0a,
    // Double-encoded UTF-8 Mojibake ("CafÃ©")
    ...Array.from(new TextEncoder().encode('Note: CafÃ© ')),
    // Embedded U+FFFD replacement char (EF BF BD) + stray NUL byte (0x00) + C0 control (0x07)
    0xef, 0xbf, 0xbd, 0x20, 0x00, 0x07,
    // Clean ASCII tail
    ...Array.from(new TextEncoder().encode('RX-OK\n')),
  ];
  return new Uint8Array(parts);
}

function toHex2(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, '0');
}

function toHexOffset(n: number): string {
  return n.toString(16).toUpperCase().padStart(8, '0');
}

function detectBomInfo(bytes: Uint8Array): { label: string; length: number } | null {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { label: 'UTF-8 BOM (EF BB BF)', length: 3 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { label: 'UTF-16 LE BOM (FF FE)', length: 2 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { label: 'UTF-16 BE BOM (FE FF)', length: 2 };
  }
  return null;
}

/**
 * Inspects a raw byte stream, builds a 16-byte-per-row Hex View alongside decoded text,
 * and flags encoding anomalies (BOM, invalid UTF-8 bytes, U+FFFD, NUL, C0 controls, Mojibake leads).
 */
export function inspectRawBytesForDebugger(
  rawBytes: Uint8Array,
  codec: DebugCodec = 'utf-8',
  maxBytes = 32_768
): EncodingDebugReport {
  const totalBytes = rawBytes.length;
  const truncated = totalBytes > maxBytes;
  const slice = truncated ? rawBytes.subarray(0, maxBytes) : rawBytes;
  const inspectedBytes = slice.length;
  const bom = detectBomInfo(slice);

  const cellAnomalies: Array<{ kind: ByteAnomalyKind; note: string } | null> = new Array(inspectedBytes).fill(null);
  const anomalies: DebugByteAnomalyEntry[] = [];
  const counts = {
    invalidUtf8: 0,
    replacementChars: 0,
    controlChars: 0,
    nullBytes: 0,
    mojibakeLeads: 0,
    highBytes: 0,
    totalAnomalies: 0,
  };

  const flag = (offset: number, kind: ByteAnomalyKind, message: string) => {
    if (!cellAnomalies[offset]) {
      cellAnomalies[offset] = { kind, note: message };
    }
    if (anomalies.length < 300) {
      anomalies.push({
        offset,
        offsetHex: toHexOffset(offset),
        hex: toHex2(slice[offset]),
        kind,
        message,
      });
    }
  };

  let i = 0;
  if (bom) {
    for (let k = 0; k < bom.length; k++) {
      cellAnomalies[k] = { kind: 'bom', note: bom.label };
    }
    anomalies.push({
      offset: 0,
      offsetHex: toHexOffset(0),
      hex: Array.from(slice.subarray(0, bom.length)).map(toHex2).join(' '),
      kind: 'bom',
      message: `${bom.label} detected at byte 0.`,
    });
    i = bom.length;
  }

  // Pass 1: Walk byte stream for UTF-8 validity, U+FFFD, NUL, C0 controls, and Mojibake patterns
  while (i < inspectedBytes) {
    const b = slice[i];

    if (b === 0x00) {
      if (codec !== 'utf-16le') {
        counts.nullBytes++;
        counts.totalAnomalies++;
        flag(i, 'null-byte', 'Embedded NUL (0x00) byte — possible binary container or UTF-16 mis-decoding.');
      }
      i++;
      continue;
    }

    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
      counts.controlChars++;
      counts.totalAnomalies++;
      flag(i, 'control-char', `Non-printable C0 control byte 0x${toHex2(b)}.`);
      i++;
      continue;
    }

    if (b < 0x80) {
      i++;
      continue;
    }

    // High byte (0x80..0xFF)
    counts.highBytes++;

    if (codec === 'utf-8') {
      // Check U+FFFD (EF BF BD)
      if (b === 0xef && i + 2 < inspectedBytes && slice[i + 1] === 0xbf && slice[i + 2] === 0xbd) {
        counts.replacementChars++;
        counts.totalAnomalies++;
        flag(i, 'replacement-char', 'UTF-8 Replacement Character U+FFFD (EF BF BD) — prior decoding loss.');
        cellAnomalies[i + 1] = { kind: 'replacement-char', note: 'Continuation of U+FFFD (EF BF BD).' };
        cellAnomalies[i + 2] = { kind: 'replacement-char', note: 'Continuation of U+FFFD (EF BF BD).' };
        i += 3;
        continue;
      }

      // Check valid UTF-8 multi-byte sequence lengths
      let expectedLen = 0;
      if (b >= 0xc2 && b <= 0xdf) expectedLen = 2;
      else if (b >= 0xe0 && b <= 0xef) expectedLen = 3;
      else if (b >= 0xf0 && b <= 0xf4) expectedLen = 4;

      let validSeq = expectedLen > 0 && i + expectedLen <= inspectedBytes;
      if (validSeq) {
        for (let k = 1; k < expectedLen; k++) {
          if ((slice[i + k] & 0xc0) !== 0x80) {
            validSeq = false;
            break;
          }
        }
        // Reject overlong / surrogate ranges
        if (validSeq && expectedLen === 3) {
          const b1 = slice[i + 1];
          if ((b === 0xe0 && b1 < 0xa0) || (b === 0xed && b1 >= 0xa0)) validSeq = false;
        }
      }

      if (!validSeq) {
        counts.invalidUtf8++;
        counts.totalAnomalies++;
        const winChar = decodeSingleWin1252Byte(b);
        flag(
          i,
          'invalid-utf8',
          `Invalid UTF-8 byte 0x${toHex2(b)} (Windows-1252 decodes as "${winChar}"). Likely legacy CP1252 file.`
        );
        i++;
        continue;
      }

      // Valid UTF-8 — check for classic double-encoded UTF-8 Mojibake (Ã© -> C3 83 C2 A9 or C3 A9 in Latin)
      if (
        b === 0xc3 &&
        i + 3 < inspectedBytes &&
        slice[i + 1] >= 0x80 &&
        slice[i + 1] <= 0xbf &&
        slice[i + 2] === 0xc2 &&
        slice[i + 3] >= 0x80
      ) {
        counts.mojibakeLeads++;
        counts.totalAnomalies++;
        flag(i, 'mojibake-lead', 'Suspected double-encoded UTF-8 Mojibake sequence (C3 xx C2 xx).');
      } else if (
        b === 0xc3 &&
        i + 1 < inspectedBytes &&
        (slice[i + 1] === 0x83 || slice[i + 1] === 0xa0)
      ) {
        counts.mojibakeLeads++;
        counts.totalAnomalies++;
        flag(i, 'mojibake-lead', 'Suspected UTF-8 Mojibake lead sequence (Ã / à).');
      }

      i += expectedLen;
      continue;
    }

    // Non-UTF-8 codecs (Windows-1252 / ISO-8859-1 / UTF-16LE): mark legacy high bytes for visual clarity
    if (codec === 'windows-1252' && (b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d)) {
      counts.controlChars++;
      counts.totalAnomalies++;
      flag(i, 'control-char', `Undefined Windows-1252 slot 0x${toHex2(b)}.`);
    } else if (codec === 'windows-1252' || codec === 'iso-8859-1') {
      cellAnomalies[i] = {
        kind: 'legacy-high-byte',
        note: `High byte 0x${toHex2(b)} -> "${decodeSingleWin1252Byte(b)}"`,
      };
    }
    i++;
  }

  // Pass 2: Build 16-byte Hex Rows alongside decoded text
  const rows: DebugHexRow[] = [];
  const BYTES_PER_ROW = 16;

  for (let rowStart = 0; rowStart < inspectedBytes; rowStart += BYTES_PER_ROW) {
    const rowSlice = slice.subarray(rowStart, Math.min(rowStart + BYTES_PER_ROW, inspectedBytes));
    const cells: DebugByteCell[] = [];
    let asciiLine = '';
    let hasAnomaly = false;

    for (let j = 0; j < rowSlice.length; j++) {
      const offset = rowStart + j;
      const byte = rowSlice[j];
      const ascii = byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.';
      const an = cellAnomalies[offset];
      if (an && an.kind !== 'legacy-high-byte') {
        hasAnomaly = true;
      }
      cells.push({
        offset,
        byte,
        hex: toHex2(byte),
        ascii,
        win1252Char: decodeSingleWin1252Byte(byte),
        anomaly: an?.kind ?? null,
        anomalyNote: an?.note ?? null,
      });
      asciiLine += ascii;
    }

    const decodedLine = decodeBytesWithCodec(rowSlice, codec)
      .replace(/\r/g, '␍')
      .replace(/\n/g, '␊')
      .replace(/\t/g, '␉')
      .replace(/\0/g, '␀');

    rows.push({
      rowIndex: rows.length,
      offset: rowStart,
      offsetHex: toHexOffset(rowStart),
      cells,
      asciiLine,
      decodedLine,
      hasAnomaly,
    });
  }

  const fullDecodedText = decodeBytesWithCodec(slice, codec);

  return {
    codec,
    totalBytes,
    inspectedBytes,
    truncated,
    detectedBom: bom?.label ?? null,
    rows,
    fullDecodedText,
    counts,
    anomalies,
  };
}
