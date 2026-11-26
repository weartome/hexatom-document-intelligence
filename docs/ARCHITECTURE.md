# System Architecture & Infographics

> Architectural topology, 7-stage pipeline flow, data contracts, REST API inventory, and deployment boundaries for **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Architectural Philosophy

Hexatom is built as a **local-first modular monolith** with strict separation between presentation and deterministic processing:

1. **Zero External AI Calls**: All parsing, script detection, glyph remapping, normalization, and audit hashing run deterministically on the local Node.js runtime (and optionally Python for standalone database extraction).
2. **Evidence-First Conversion**: Font declarations (`\fonttbl`) take precedence over byte/encoding headers, which take precedence over character heuristics. Ambiguity is always flagged rather than guessed.
3. **Immutable Source Provenance**: Every document is hashed with `SHA-256` before extraction. Original source bytes are never mutated; `.sqlite` and `.mdb` files are opened strictly in read-only memory buffers.
4. **Honest Boundaries**: Unsupported binary containers (`.pdf`, legacy `.doc`) and unsupported proprietary fonts (`Chanakya`, `Preeti`) return explicit diagnostic statuses rather than mangled text.

---

## 2. High-Level Component Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite SPA (src/)"]
    UI_Conv["ConverterWorkbench.tsx"]
    UI_Batch["BatchWorkspace.tsx"]
    UI_Prof["MappingProfilesView.tsx"]
    UI_Rev["ReviewQueueView.tsx"]
    UI_Hist["HistoryView.tsx"]
    UI_Api["ApiCliDocsView.tsx"]
    API_Client["src/services/api.ts"]
  end

  subgraph Server["Express 4 Local Server (server.ts)"]
    Sec["Security Headers + Rate Limiter + Zod"]
    Multer["Multer Memory Upload (250 MB Cap)"]
    Routes["REST API (/api/*)"]
    MemStore["Bounded Session History + Review Queue"]
  end

  subgraph Engine["Deterministic Core Engine (converter/)"]
    Pipe["pipeline.ts (7-Stage Orchestrator)"]
    Adapters["format-adapters.ts (XLSX/DOCX/SQLite/MDB/ZIP)"]
    RtfSM["rtf-parser.ts (RTF 1.9.1 State Machine)"]
    Detect["detector.ts (BOM/UTF-8/CP1252/Heuristics)"]
    Maps["profiles.ts + Devanagari + Zawgyi Transforms"]
    Clean["cleanup.ts (Unicode NFC + Strict Mode)"]
    Batch["batch-runner.ts (Chunked Job Manager)"]
    Export["exporters.ts (TXT/HTML/CSV/JSON/XLSX/ZIP)"]
  end

  subgraph Headless["Headless Adapters"]
    CLI["cli/hexatome-convert.ts"]
    MCP["agent-tools/hexatome-mcp-server.ts"]
    PyDB["engine/database_parser.py"]
    PySDK["sdk/python/hexatome_converter"]
  end

  UI_Conv --> API_Client
  UI_Batch --> API_Client
  UI_Prof --> API_Client
  UI_Rev --> API_Client
  UI_Hist --> API_Client
  API_Client --> Sec
  Sec --> Multer --> Routes
  Routes --> Pipe
  Routes --> Batch
  Routes --> Export
  Routes --> MemStore
  Pipe --> Adapters
  Pipe --> RtfSM
  Pipe --> Detect
  Pipe --> Maps
  Pipe --> Clean
  Batch --> Pipe
  Batch --> Export
  CLI --> Pipe
  CLI --> Batch
  MCP --> Routes
  PySDK --> Routes
  PyDB -. "Normalized JSON / CSV Payload" .-> Routes
```

---

## 3. Seven-Stage Deterministic Conversion Flow

```mermaid
flowchart TD
  S0["Raw Input Bytes / Pasted Text"] --> S1["Stage 01: File Detected (SHA-256 + Magic Bytes)"]
  S1 --> S2["Stage 02: Source Parsed (RTF 1.9.1 State Machine or Format Adapter)"]
  S2 --> S3["Stage 03: Encoding Identified (BOM / UTF-8 / UTF-16 / CP1252)"]
  S3 --> S4["Stage 04: Font Runs Extracted (Per-Run Font Boundaries)"]
  S4 --> S5{"Stage 05: Script & Profile Resolution"}
  S5 -- "DevLys / Kruti Dev" --> T1["Remington Longest-First + Short-i + Reph Reorder"]
  S5 -- "Myanmar Zawgyi" --> T2["Zawgyi-to-Unicode Transform"]
  S5 -- "Already Unicode / Latin" --> T3["Pass Through Untouched"]
  S5 -- "Wingdings / Unsupported" --> T4["Preserve Verbatim + Enqueue Review Item"]
  T1 --> S6["Stage 06: Unicode Normalized (Separate NFC Stage + Strict/Readability Cleanup)"]
  T2 --> S6
  T3 --> S6
  T4 --> S6
  S6 --> S7["Stage 07: Output Validated (Counts, Warnings, Provenance Manifest)"]
```

---

## 4. Core Domain Entities & Data Contracts

```mermaid
erDiagram
  CONVERSION_RESULT ||--|{ TEXT_RUN : contains
  CONVERSION_RESULT ||--|{ PIPELINE_STAGE : records
  CONVERSION_RESULT ||--|{ FONT_TABLE_ENTRY : declares
  CONVERSION_RESULT ||--o{ CONVERSION_WARNING : emits
  TEXT_RUN ||--o{ CANDIDATE_CONVERSION : compares
  CONVERSION_RESULT ||--o{ REVIEW_ITEM : enqueues

  BATCH_JOB ||--|{ BATCH_FILE_RESULT : tracks
  BATCH_FILE_RESULT ||--o{ BATCH_EXECUTION_LOG : streams
  BATCH_JOB ||--o{ COLUMN_MAPPING : applies

  CONVERSION_RESULT {
    string id
    string status
    string evidenceLabel
    string sourceSha256
    string detectedFormat
    string detectedEncoding
    string convertedText
    number durationMs
  }
  TEXT_RUN {
    number index
    string sourceFontName
    string mappingProfile
    string scriptClass
    string status
    string extractedText
    string convertedText
  }
  REVIEW_ITEM {
    string id
    string filename
    number runIndex
    string decision
    string approvedUnicode
    string updatedAtUtc
  }
  BATCH_JOB {
    string id
    string status
    number totalFiles
    number processedFiles
    number totalRecords
    number processedRecords
    number throughputRecPerSec
  }
  BATCH_FILE_RESULT {
    string filename
    string format
    string status
    number recordCount
    number warningCount
    string error
  }
  COLUMN_MAPPING {
    string sourceColumn
    string targetField
    string fontOverride
  }
```

---

## 5. REST API Contract Summary

All routes are served by [`server.ts`](../server.ts) with `X-Request-Id`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, Zod payload validation, and per-IP mutation rate limiting (240 requests/min).

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health`, `/ready`, `/api/health` | Health, readiness, engine/parser/mapping versions, `localOnly: true` |
| `GET` | `/api/openapi.json` | Machine-readable OpenAPI 3.1 specification |
| `GET` | `/api/formats` | Supported container formats and explicitly unsupported formats with reasons |
| `GET` | `/api/mappings` | Versioned mapping profiles (`2026.11.1`) with glyph & post-rule counts |
| `GET` | `/api/samples` | Built-in synthetic clinical & international fixtures |
| `GET` | `/api/agent/manifest` | MCP / AI agent tool manifest |
| `GET` | `/api/agent/skill` | Downloads `agent-tools/ANTIGRAVITY_SKILL.md` |
| `POST` | `/api/detect` | Detects format, encoding, RTF font table, and candidate profiles |
| `POST` | `/api/convert/text` | Deterministically converts raw text or RTF string |
| `POST` | `/api/convert/file` | Multipart single-file upload (`file`, max 250 MB) for conversion or `inspectOnly=true` schema scan |
| `POST` | `/api/export` | Downloads single conversion in `txt`, `html`, `csv`, `json`, `jsonl`, `xlsx`, or `report` |
| `GET` | `/api/jobs` | Lists active and completed batch jobs |
| `POST` | `/api/jobs` | Starts a chunked batch job (up to 50 files, `columnMappings`, `namingPattern`, `directoryStructure`, `outputFormats`) |
| `GET` | `/api/jobs/:id` | Polls real-time job status, per-file results, and throughput telemetry |
| `GET` | `/api/jobs/:id/logs` | Fetches per-file `stdout`/`stderr` execution logs (`format=json` or `format=txt`) |
| `POST` | `/api/jobs/:id/cancel` | Cancels an in-progress batch job cleanly |
| `GET` | `/api/jobs/:id/results` | Downloads batch results (`json`, `csv`, `jsonl`, `xlsx`, `txt`, or packaged `zip`) |
| `GET` | `/api/jobs/:id/report` | Downloads structured batch audit manifest JSON |
| `GET` | `/api/history`, `/api/history/:id` | Lists or fetches a stored local session conversion |
| `DELETE` | `/api/history` | Clears in-memory local session history |
| `GET` | `/api/review-queue` | Lists flagged runs awaiting human review |
| `POST` | `/api/review-queue/:id/decision` | Records `approved`, `unresolved`, or `pending` decision with note |
| `GET` | `/api/review-queue/export` | Exports review decisions as candidate test fixtures (JSON) |

---

## 6. Deployment & Runtime Topology

- **Local Development (`npm run dev`)**: `tsx server.ts` runs Express on port `3000` with Vite mounted in middleware mode (`hmr: false`) so frontend assets and `/api/*` share one origin with zero CORS complexity.
- **Production (`npm run build && npm start`)**: Vite builds static assets into `dist/`; `NODE_ENV=production tsx server.ts` serves `dist/` statically with SPA fallback and graceful shutdown on `SIGTERM` / `SIGINT`.
- **Headless / Air-Gapped Batch (`cli/` & `engine/`)**: Runs entirely offline without booting an HTTP listener, suitable for clinical archive migrations on locked-down workstations.
