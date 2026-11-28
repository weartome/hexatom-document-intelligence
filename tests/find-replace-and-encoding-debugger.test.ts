import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_REPLACEMENT_PRESETS,
  findMatchesInText,
  replaceAllMatches,
  replaceSingleMatch,
  scanLegacyPresetHits,
} from '../converter/tools/find-replace';
import {
  buildCorruptedSampleBytes,
  decodeBytesWithCodec,
  encodeTextToDebugBytes,
  inspectRawBytesForDebugger,
} from '../converter/tools/encoding-debugger';

describe('Find & Replace (Legacy Mapping & Missing Ligature Repair)', () => {
  it('finds literal and whole-word matches with line numbers and context', () => {
    const sample = 'Line one: “kब्द\nLine two: “kब्द और अन्य “kब्द';
    const res = findMatchesInText(sample, {
      query: '“k',
      replacement: 'श',
      useRegex: false,
      caseSensitive: true,
      wholeWord: false,
    });
    assert.equal(res.regexError, null);
    assert.equal(res.totalMatches, 3);
    assert.equal(res.matches[0].lineNumber, 1);
    assert.equal(res.matches[1].lineNumber, 2);
    assert.equal(res.matches[0].replacementPreview, 'श');

    const wholeWordRes = findMatchesInText('cat scatter cat', {
      query: 'cat',
      replacement: 'dog',
      useRegex: false,
      caseSensitive: false,
      wholeWord: true,
    });
    assert.equal(wholeWordRes.totalMatches, 2);
  });

  it('handles single replacement, replace all, regex capture groups, and invalid regex safely', () => {
    const single = replaceSingleMatch('िदन और िदल', 0, {
      query: 'ि([क-हक़-य़])',
      replacement: '$1ि',
      useRegex: true,
      caseSensitive: true,
      wholeWord: false,
    });
    assert.equal(single.replacedCount, 1);
    assert.equal(single.updatedText, 'दिन और िदल');

    const all = replaceAllMatches('िदन और िदल', {
      query: 'ि([क-हक़-य़])',
      replacement: '$1ि',
      useRegex: true,
      caseSensitive: true,
      wholeWord: false,
    });
    assert.equal(all.replacedCount, 2);
    assert.equal(all.updatedText, 'दिन और दिल');

    const badRegex = findMatchesInText('hello', {
      query: '([unclosed',
      replacement: '',
      useRegex: true,
      caseSensitive: true,
      wholeWord: false,
    });
    assert.ok(badRegex.regexError && badRegex.regexError.length > 0);
    assert.equal(badRegex.totalMatches, 0);

    // Zero-width regex safety (must not hang)
    const zeroWidth = findMatchesInText('abc', {
      query: '^',
      replacement: 'X',
      useRegex: true,
      caseSensitive: true,
      wholeWord: false,
    });
    assert.equal(zeroWidth.regexError, null);
    assert.equal(zeroWidth.totalMatches, 0);
  });

  it('repairs broken Devanagari ligatures, unconverted Kruti Dev glyphs, Myanmar E-vowel, and U+FFFD via presets', () => {
    const broken = 'क ् षमा, प त ् र, वि ज ् ञान, श ् री, िदन, “kब्द, [kाली, ေဆး, जांच\uFFFD';
    const hits = scanLegacyPresetHits(broken);
    const byId = new Map(hits.map((h) => [h.preset.id, h.hits]));

    assert.equal(byId.get('devanagari_ksha_ligature'), 1);
    assert.equal(byId.get('devanagari_tra_ligature'), 1);
    assert.equal(byId.get('devanagari_gya_ligature'), 1);
    assert.equal(byId.get('devanagari_shra_ligature'), 1);
    assert.equal(byId.get('devanagari_short_i_order'), 1);
    assert.equal(byId.get('kruti_unconverted_sha'), 1);
    assert.equal(byId.get('remington_unconverted_kha'), 1);
    assert.equal(byId.get('myanmar_e_vowel_order'), 1);
    assert.equal(byId.get('unicode_replacement_char'), 1);

    let repaired = broken;
    for (const preset of LEGACY_REPLACEMENT_PRESETS) {
      const r = replaceAllMatches(repaired, {
        query: preset.query,
        replacement: preset.replacement,
        useRegex: preset.useRegex,
        caseSensitive: preset.caseSensitive,
        wholeWord: preset.wholeWord,
      });
      repaired = r.updatedText;
    }

    assert.ok(repaired.includes('क्षमा'));
    assert.ok(repaired.includes('त्र'));
    assert.ok(repaired.includes('ज्ञान'));
    assert.ok(repaired.includes('श्री'));
    assert.ok(repaired.includes('दिन'));
    assert.ok(repaired.includes('शब्द'));
    assert.ok(repaired.includes('खाली'));
    assert.ok(repaired.includes('ဆေး'));
    assert.ok(!repaired.includes('\uFFFD'));
  });
});

describe('Encoding Debugger (Raw Byte-Stream Hex & Decoded View)', () => {
  it('detects BOM, invalid UTF-8 bytes, U+FFFD, NUL, C0 controls, and Mojibake in corrupted byte streams', () => {
    const probe = buildCorruptedSampleBytes();
    const utf8Report = inspectRawBytesForDebugger(probe, 'utf-8');

    assert.equal(utf8Report.totalBytes, probe.length);
    assert.equal(utf8Report.detectedBom, 'UTF-8 BOM (EF BB BF)');
    assert.ok(utf8Report.counts.invalidUtf8 >= 4, 'Should flag raw Windows-1252 high bytes (0x93, 0xB1..0xB3)');
    assert.equal(utf8Report.counts.replacementChars, 1, 'Should flag EF BF BD U+FFFD sequence');
    assert.equal(utf8Report.counts.nullBytes, 1, 'Should flag embedded 0x00 NUL byte');
    assert.equal(utf8Report.counts.controlChars, 1, 'Should flag embedded 0x07 control byte');
    assert.ok(utf8Report.counts.mojibakeLeads >= 1, 'Should flag double-encoded Mojibake sequence');

    // Verify 16-byte row alignment
    assert.ok(utf8Report.rows.length >= 4);
    assert.equal(utf8Report.rows[0].offsetHex, '00000000');
    assert.equal(utf8Report.rows[0].cells.length, 16);
    assert.equal(utf8Report.rows[0].cells[0].hex, 'EF');
    assert.equal(utf8Report.rows[0].cells[1].hex, 'BB');
    assert.equal(utf8Report.rows[0].cells[2].hex, 'BF');
    assert.equal(utf8Report.rows[1].offsetHex, '00000010');

    // Switching to Windows-1252 decodes 0x93 0x6B 0x43 0x6E 0x20 0xB1 0xB2 0xB3 cleanly as “kCn ±²³
    const win1252Report = inspectRawBytesForDebugger(probe, 'windows-1252');
    assert.equal(win1252Report.counts.invalidUtf8, 0);
    assert.ok(win1252Report.fullDecodedText.includes('“kCn ±²³'));
  });

  it('round-trips text to debug bytes across UTF-8, Windows-1252, and UTF-16 LE', () => {
    const winBytes = encodeTextToDebugBytes('“kCn ±²³', 'windows-1252');
    assert.equal(winBytes[0], 0x93);
    assert.equal(decodeBytesWithCodec(winBytes, 'windows-1252'), '“kCn ±²³');

    const utf16Bytes = encodeTextToDebugBytes('RX', 'utf-16le');
    assert.deepEqual(Array.from(utf16Bytes), [0x52, 0x00, 0x58, 0x00]);
    assert.equal(decodeBytesWithCodec(utf16Bytes, 'utf-16le'), 'RX');

    const bomBytes = encodeTextToDebugBytes('Hi', 'utf-8-bom');
    assert.deepEqual(Array.from(bomBytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
  });
});
