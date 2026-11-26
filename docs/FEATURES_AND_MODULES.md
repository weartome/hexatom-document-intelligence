# Features & Modules Deep-Dive

> Complete breakdown of every user-facing workspace, backend engine module, CLI/MCP adapter, and edge-case invariant in **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Single-Document Converter Workbench

**Source:** [`src/components/ConverterWorkbench.tsx`](../src/components/ConverterWorkbench.tsx)

The primary workbench uses a spacious **2-column side-by-side workspace** (`Source Input` on the left, `Conversion Output` on the right) paired with a full-width **7-stage horizontal `Pipeline Stages` audit strip** and forensic diagnostics at the bottom.

### Capabilities & User Flows
- **Three Input Modes**:
  1. **Paste Text / RTF**: Raw RTF (`{\rtf1...`), legacy DevLys/Kruti Dev ASCII fragments, Myanmar Zawgyi, or CSV rows with live character count and RTF header detection.
  2. **Upload File**: Drag-and-drop or file picker supporting `.rtf`, `.txt`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.docx`, `.xlsx`, `.xls`, `.html`, `.md`, `.sqlite`, `.db`, `.mdb`, and `.zip` (up to 250 MB).
  3. **Quick Fixtures / Samples**: One-click synthetic clinical RTF prescription (mixed `MS Sans Serif` + `DevLys 020` + `Wingdings`), Myanmar Zawgyi sample, Mixed-Encoding CSV, and Unsupported Font RTF.
- **Evidence-Priority Controls**:
  - **Font Profile**: `Automatic (Evidence Priority)`, `Force DevLys 020 (Provisional)`, `Force DevLys 010`, `Force Kruti Dev 010`, `Force Myanmar Zawgyi`, `Force Unicode Devanagari`, or `Preserve Raw`.
  - **Source Encoding**: `Auto (BOM / UTF-8 / Win-1252)`, `UTF-8`, `Windows-1252 (CP1252)`, `UTF-16 LE`, `UTF-16 BE`, `US-ASCII`.
  - **Cleanup Mode**: `Strict (Lossless / Medical)` (never fabricates spaces or deletes dosage markers) or `Readability`.
  - **Advanced Safety Toggles**: Unicode NFC normalization, preserve original line & medication row boundaries, preserve Wingdings & dosage markers for manual review.
- **Six Forensic Output Views**:
  - **Clean Unicode**: High-legibility Devanagari/Unicode reading pane (`Noto Sans Devanagari`) with provenance bar (status, format, encoding, SHA-256 prefix, execution time).
  - **Source**: Line-numbered raw source bytes view.
  - **Extracted**: Post-parser, pre-conversion extracted text runs.
  - **Comparison**: Searchable run-by-run diff table (`Source Run`, `Font / Profile`, `Converted Output`, `Status`) with click-to-inspect **Character & Font-Run Inspector** (Unicode code point `U+XXXX`, UTF-8 hex bytes, source locator, and side-by-side candidate profile comparison for ambiguous runs).
  - **JSON**: Structured provenance JSON payload (`id`, `status`, `evidenceLabel`, `metadata`, `summary`, `fontTable`, `runs`).
  - **Warnings**: Severity-tagged diagnostics (`info`, `warning`, `error`) with offending source fragment.
- **One-Click Exports**: Copy to clipboard, plus server-generated downloads in `TXT`, `HTML`, `CSV`, `JSON`, `XLSX`, and structured audit `REPORT`.
- **Bottom 7-Stage Pipeline & Diagnostics**:
  1. `01 File detected` -> `02 Source parsed` -> `03 Encoding identified` -> `04 Font runs extracted` -> `05 Legacy text converted` -> `06 Unicode normalized` -> `07 Output validated`.
  2. **Transformation Summary**: 8 tabular metrics (`RTF Controls`, `Content Runs`, `Legacy Decoded`, `Latin Preserved`, `Unicode Preserved`, `Symbols Flagged`, `Unresolved Chars`, `Warnings`).
  3. **Detected Font Table**: Maps each RTF `\fN` declaration to its resolved profile and states honestly when proprietary `.ttf` binaries are unavailable for original visual preview.

---

## 2. Batch Processing, Spreadsheet & Database Recovery Workspace

**Sources:**
- [`src/components/BatchWorkspace.tsx`](../src/components/BatchWorkspace.tsx)
- [`src/components/SchemaMappingVisualizer.tsx`](../src/components/SchemaMappingVisualizer.tsx)
- [`src/components/BatchStatusDashboard.tsx`](../src/components/BatchStatusDashboard.tsx)
- [`src/components/BatchIntegrityPanel.tsx`](../src/components/BatchIntegrityPanel.tsx)
- [`src/components/BatchExecutionLogsPane.tsx`](../src/components/BatchExecutionLogsPane.tsx)
- [`src/components/PipelineIntegrationGuide.tsx`](../src/components/PipelineIntegrationGuide.tsx)
- [`src/utils/batchAnalytics.ts`](../src/utils/batchAnalytics.ts), [`src/utils/batchContainerProcessor.ts`](../src/utils/batchContainerProcessor.ts), [`src/utils/batchDropParser.ts`](../src/utils/batchDropParser.ts)

### Capabilities & User Flows
- **Large Container Drop Zone (`react-dropzone`)**: Accepts `.mdb`, `.accdb`, `.xlsx`, `.xls`, `.csv`, `.tsv`, `.sqlite`, `.db`, `.rtf`, `.txt`, `.zip`, and flags unsupported formats (`.pdf`, `.doc`) honestly without fabricating content.
- **Cancellable Pre-Scan & Chunk Planner**: Inspects uploaded `.mdb` / `.xlsx` / `.sqlite` containers via `POST /api/convert/file?inspectOnly=true` with `AbortController` cancel support and computes adaptive chunk sizes for lakh-scale (`100,000+` row) tables.
- **Schema Visualizer & Column Mapping**: Auto-classifies detected table/sheet headers (`record_id`, `patient_ref`, `legacy_text`, `clinical_notes`, `dosage_marker`, `metadata_passthrough`, `ignore`) with per-column font overrides (`auto`, `devlys-020`, `kruti-dev-010`, `preserve-raw`, etc.) and lets operators adjust mappings before triggering the pipeline.
- **Real-Time Batch Status Dashboard (Recharts)**:
  - **Real-Time Progress Ring**: Donut chart visualizing Clean Success, With Warnings, and Failed / Unsupported shares alongside overall recovery percentage.
  - **Active Throughput Ticker**: Live area chart displaying current velocity (`rec/sec`), rolling average velocity, peak velocity, elapsed time, and ETA.
- **Batch Integrity & Error Clusters (Recharts)**: Summarizes conversion throughput, overall success rate, weighted integrity score, and horizontal bar clustering of active error categories (e.g., `Ambiguous Profile`, `Unsupported Format`, `Missing Font Map`, `Malformed / Corrupt`, `Dosage Symbol Flag`).
- **Execution Logs Pane (`stdout` / `stderr`)**: Filterable per-file and per-stream execution log viewer backed by `GET /api/jobs/:id/logs` with `.log` plain-text export.
- **Structured Output & ZIP Packaging**: Exports batch results as `CSV`, `JSON`, `JSONL`, `TXT`, `XLSX`, audit `REPORT`, or structured `ZIP` bundles using configurable naming patterns (`{stem}_unicode.{ext}`) and directory structures (`flat`, `by_format`, `by_status`, `mirror_source`, or `custom`).
- **Embedded Pipeline Integration Guide**: Interactive REST API, cURL, Python, and JavaScript payload reference inside the Batch Workspace.

---

## 3. Global Mapping Profiles & Comparator

**Source:** [`src/components/MappingProfilesView.tsx`](../src/components/MappingProfilesView.tsx) & [`converter/mappings/profiles.ts`](../converter/mappings/profiles.ts)

- Displays every registered versioned profile in bundle `2026.11.1` with honest verification tiers (`verified-core`, `provisional-variant`, `standard`, `detection-only`), availability status, glyph count, license metadata, and known gaps.
- **Side-by-Side Mapping Comparator**: Evaluates any input string simultaneously across `DevLys 020`, `DevLys 010`, `Kruti Dev 010`, `Myanmar Zawgyi`, and `Preserve Raw` to verify subtle glyph differences (such as Kruti Dev curly-quote overrides or short-i matra + reph reordering).

---

## 4. Human Review Queue & Session History

**Sources:** [`src/components/ReviewQueueView.tsx`](../src/components/ReviewQueueView.tsx), [`src/components/HistoryView.tsx`](../src/components/HistoryView.tsx)

- **Human Review Queue**: Automatically receives runs flagged as `review_required`, `ambiguous`, `partially_decoded`, or `unsupported` (e.g., Wingdings dosage circles `0----0` or unmapped legacy fonts). Reviewers inspect original bytes, candidate outputs, record an explicit decision (`approved`, `unresolved`, `pending`) with notes, and export decisions as JSON fixtures (`GET /api/review-queue/export`). Approved decisions are **never** silently auto-generalized into global replacement rules.
- **Session History**: Bounded in-memory local session list (max 40 entries) allowing one-click reopen into the Converter Workbench or one-click session wipe (`DELETE /api/history`).

---

## 5. Deterministic Conversion Engine, CLI, Python Parser & MCP Server

| Module | File Path | Key Invariants & Edge Cases Handled |
| :--- | :--- | :--- |
| **RTF 1.9.1 State Machine** | [`converter/parsers/rtf-parser.ts`](../converter/parsers/rtf-parser.ts) | Tracks nested `{...}` font stacks, `\fonttbl`, `\ucN` fallback skipping, signed 16-bit `\uN` surrogate pairs, `\'hh` CP1252 hex bytes, `\binN` binary payload skipping, `\*` ignorable destinations, `\fldrslt` preservation vs `\fldinst` skipping, and truncated RTF recovery |
| **Legacy Devanagari Transform** | [`converter/transforms/legacy-devanagari.ts`](../converter/transforms/legacy-devanagari.ts) | Longest-first Remington glyph replacement, conjunct-aware short-i (`ि`) matra reordering, syllable-initial reph (`र्`) placement, already-Unicode guard (never double-converts `U+0900..U+097F`), and verbatim unknown-glyph preservation |
| **Myanmar Zawgyi Transform** | [`converter/transforms/myanmar-zawgyi.ts`](../converter/transforms/myanmar-zawgyi.ts) | Classifies Zawgyi vs standard Unicode Myanmar vs ambiguous strings; converts Zawgyi deterministically while preserving valid Unicode Myanmar |
| **Format Adapters** | [`converter/parsers/format-adapters.ts`](../converter/parsers/format-adapters.ts) | Multi-sheet `.xlsx`/`.xls` (`xlsx`), `.docx` (`mammoth`), read-only `.sqlite` (`sql.js`), read-only `.mdb`/`.accdb` (`mdb-reader`), safe `.zip` extraction with Zip-Slip path-traversal blocking (`jszip`), and honest unsupported responses for `.pdf`/`.doc` |
| **Python Database Parser** | [`engine/database_parser.py`](../engine/database_parser.py) | Standalone Python 3.11 read-only inspector (`file:...mode=ro`) and bounded chunked streamer for `.sqlite`/`.db` and `.mdb`/`.accdb` with SQL identifier injection validation and header anomaly detection |
| **CLI Tool** | [`cli/hexatome-convert.ts`](../cli/hexatome-convert.ts) | Headless single-file and recursive directory conversion, `--inspect`, `--formats`, `--naming-pattern`, `--dir-structure`, `--mdb-password` |
| **MCP Agent Tooling** | [`agent-tools/hexatome-mcp-server.ts`](../agent-tools/hexatome-mcp-server.ts) | Stdio Model Context Protocol server exposing `hexatome_inspect_file`, `hexatome_convert_text`, `hexatome_run_batch`, `hexatome_job_status`, and `hexatome_download_report` |
| **Python SDK** | [`sdk/python/hexatome_converter/`](../sdk/python/hexatome_converter/) | Lightweight Python client for invoking the local Hexatom REST API |
| **Bilingual & Accessible UI** | [`src/App.tsx`](../src/App.tsx), [`src/i18n.ts`](../src/i18n.ts) | English (`en`) and Hindi (`hi`) interface toggle, 3-state Light/Dark/System theme persisted in `localStorage` before first paint, keyboard-accessible mobile drawer, custom 404 route, and React `ErrorBoundary` |
