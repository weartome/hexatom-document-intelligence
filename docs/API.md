# REST API & CLI Reference

Base URL (local): `http://127.0.0.1:3000`
OpenAPI 3.1 Specification: `GET /api/openapi.json`
Error Envelope (all 4xx/5xx):
```json
{
  "error": {
    "code": "INVALID_INPUT",
    "message": "Human-readable explanation",
    "requestId": "a1b2c3d4e5f6"
  }
}
```

## Endpoints

### `GET /api/health` (also `/health`, `/ready`)
- **Auth**: Local loopback access (no external auth required when bound locally).
- **Response `200`**: Engine version, parser version, mapping bundle version, `localOnly: true`, `externalAiEnabled: false`, uptime.

### `GET /api/formats`
- **Response `200`**: Lists supported formats (with font-run preservation capability) and explicitly unsupported formats with reasons.

### `GET /api/mappings`
- **Response `200`**: Lists all versioned profiles, verification status, conversion availability, glyph counts, licenses, and known gaps.

### `POST /api/detect`
- **Body**: `{ "source": "string", "sourceEncoding": "auto" }`
- **Response `200`**: Detected container format, codec, RTF font table (if RTF), and candidate classifications.

### `POST /api/convert/text`
- **Body**:
  ```json
  {
    "source": "{\\rtf1\\ansi{\\fonttbl{\\f0 MS Sans Serif;}{\\f3 DevLys 020;}}\\f0 TAB THYROX-25 \\f3 lqcg esa [kkyh isV}",
    "sourceFormat": "auto",
    "sourceEncoding": "auto",
    "legacyFont": "auto",
    "mode": "strict",
    "normalizeUnicode": true,
    "preserveLineBreaks": true,
    "preserveSymbolRuns": true,
    "filename": "rx_01.rtf",
    "saveHistory": true
  }
  ```
- **Response `200`**: Full `ConversionResult` (`id`, `status`, `evidenceLabel`, `rawInput`, `extractedText`, `convertedText`, `cleanHtmlPreview`, `fontTable`, `runs`, `warnings`, `summary`, `stages`, `metadata`).
- **Errors**: `400 INVALID_INPUT`, `429 RATE_LIMITED`.

### `POST /api/convert/file`
- **Body**: `multipart/form-data` with field `file` (max 25 MB) and optional fields `sourceEncoding`, `legacyFont`, `mode`, `inspectOnly` (`"true"` returns sheet/table/column schema without running full conversion).
- **Response `200`**: `ConversionResult` + optional `tabular` metadata, or `FileInspectionResponse` when `inspectOnly=true`.
- **Errors**: `400 NO_FILE`, `413 FILE_TOO_LARGE`.

### `POST /api/export`
- **Body**: `{ "format": "txt|html|csv|json|jsonl|xlsx|report", "result": <ConversionResult> }`
- **Response `200`**: File download stream with `Content-Disposition: attachment`.

### `POST /api/jobs`
- **Body**: `multipart/form-data` with field `files` (up to 50 files) or `sampleId=mixed-csv`, plus optional `legacyFont`, `sourceEncoding`, `mode`, `sheetOrTable`, `idColumn`, `columns` (comma-separated).
- **Response `202`**: Initial `BatchJob` object (`id`, `status`, `progressPercent`).

### `GET /api/jobs`, `GET /api/jobs/:id`, `POST /api/jobs/:id/cancel`
- Inspect live job progress, per-file counts, and cancel running jobs safely.

### `GET /api/jobs/:id/results?format=csv|xlsx|jsonl|json` & `GET /api/jobs/:id/report`
- Download batch results or structured batch audit manifest JSON.

### `GET /api/jobs/:id/metadata-csv`
- **Response `200`**: UTF-8 BOM-prefixed RFC-4180 CSV attachment (`text/csv; charset=utf-8`, `X-Hexatom-Metadata-Rows` header) containing `original_file_name`, `detected_encoding`, `final_conversion_timestamp`, `detected_font_profile`, `container_format`, `status`, record counts, and `duration_ms` for every item in the batch.
- **Errors**: `404 JOB_NOT_FOUND`.

### `POST /api/jobs/preview`
- **Body**: `multipart/form-data` with field `file` (or `sampleId`), optional `legacyFont`, `sourceEncoding`, `mode`, `maxLines` (default `50`, capped `1..100`), `sheetOrTable`, and `mdbPassword`.
- **Response `200`**: `BatchPreprocessPreviewResult` with line-by-line `rawLegacy` vs `predictedUnicode` comparison (first 50 lines), `truncated` flag, `detectedEncoding`, `detectedFontProfile`, and change counts.
- **Errors**: `400 INVALID_INPUT` when neither `file` nor `sampleId` is supplied.

### `GET /api/review-queue`, `POST /api/review-queue/:id/decision`, `GET /api/review-queue/export`
- Inspect flagged symbol/ambiguous runs, record human decisions (`approved` / `unresolved` + `approvedUnicode` + `reviewerNote`), and export review decisions JSON.

### `GET /api/history`, `GET /api/history/:id`, `DELETE /api/history`
- Inspect, reopen, or clear in-memory local session conversion history.
