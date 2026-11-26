# AI Agent Context Reference

> Machine-optimized architectural specification for AI coding agents (Cursor, Antigravity, Claude, Gemini, Copilot). Read this file first before modifying code in **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Repository Identity & Core Invariants

- **Product**: Hexatom Universal Document Intelligence (`ENGINE_VERSION = "1.0.0"`, `PARSER_VERSION = "1.0.0-rtf-sm"`, `MAPPING_BUNDLE_VERSION = "2026.11.1"`).
- **Stack**: React `19.0.1` + Vite `8.3.0` + Tailwind CSS `4.3.3` + Express `4.21.2` + TypeScript `7.0.2` (ESM) + Python `3.11+` (`engine/database_parser.py`).
- **Non-Negotiable Invariants**:
  1. **Zero External AI Calls**: Never introduce LLM API calls into `converter/` or conversion endpoints. All text recovery must remain 100% deterministic, offline-capable, and auditable.
  2. **Evidence Priority Order**: Explicit RTF `\fonttbl` declarations -> byte/encoding markers (BOM, CP1252, UTF-16) -> character/script heuristics. Never overwrite already-valid Unicode (`U+0900..U+097F` or standard Unicode Myanmar).
  3. **Clinical Lossless Safety**: In `strict` mode, never fabricate missing spaces, never silently strip Wingdings/dosage markers (`0----0`, `O`), and never guess unsupported fonts (`Chanakya`, `Preeti`) or unsupported binaries (`.pdf`, `.doc`). Always flag them for `ReviewQueueView`.
  4. **Read-Only Databases**: `.sqlite` and `.mdb`/`.accdb` files must only be read in memory or URI `mode=ro`. Never write back to uploaded source files.
  5. **No Proprietary Font Binaries**: Never add `.ttf`/`.otf` commercial font files to the repo.
  6. **Review Queue Isolation**: Approved human review decisions are exported strictly as test fixtures; never auto-mutate global glyph mapping tables from user decisions.
  7. **No Emojis in UI or Copy**: Maintain a clean Swiss-utilitarian clinical aesthetic using Lucide icons and crisp typography only.

---

## 2. Canonical File Map

```text
server.ts                               # Express app factory createApp(), REST routes (/api/*), Zod schemas, Vite dev middleware
converter/
  index.ts                              # Public TypeScript barrel export
  types.ts                              # Shared domain types (ConversionResult, TextRun, BatchJob, ReviewItem)
  pipeline.ts                           # 7-stage deterministic orchestrator (convertText, convertBuffer, detectTextMetadata)
  detection/detector.ts                 # BOM, UTF-8/UTF-16/CP1252 detection, mojibake & dosage-marker classifiers
  parsers/rtf-parser.ts                 # RTF 1.9.1 state machine (nested groups, \fonttbl, \uN, \'hh, \binN, \*)
  parsers/format-adapters.ts            # XLSX, DOCX, CSV/TSV, JSON/JSONL, HTML, SQLite (sql.js), MDB (mdb-reader), safe ZIP
  mappings/profiles.ts                  # Versioned global mapping bundle (2026.11.1)
  transforms/legacy-devanagari.ts       # Remington longest-first map + short-i matra + reph reordering
  transforms/myanmar-zawgyi.ts          # Zawgyi vs Unicode classifier & deterministic converter
  normalization/cleanup.ts              # Separate NFC normalization + strict/readability cleanup + escapeHtml
  batch/batch-runner.ts                 # LocalBatchManager, chunked jobs, execution logs, naming patterns
  exports/exporters.ts                  # TXT, HTML, CSV, JSON, JSONL, XLSX, audit report, structured ZIP bundle
engine/
  database_parser.py                    # Standalone Python 3.11 read-only .sqlite / .mdb inspector & chunk streamer
cli/
  hexatome-convert.ts                   # Headless CLI for single files & recursive directories
agent-tools/
  hexatome-mcp-server.ts                # Stdio MCP server for AI agent pipelines
  ANTIGRAVITY_SKILL.md                  # Agent skill descriptor served at GET /api/agent/skill
src/
  App.tsx                               # Top-level router, Light/Dark theme controller, EN/HI toggle, ErrorBoundary
  index.css                             # Tailwind v4 (@import "tailwindcss") + semantic light/dark CSS custom properties
  i18n.ts                               # English ('en') & Hindi ('hi') UI dictionary
  services/api.ts                       # Typed fetch wrappers for /api/*
  utils/batchAnalytics.ts               # Batch Integrity metrics, error clustering, Schema column heuristics
  utils/batchContainerProcessor.ts      # Cancellable react-dropzone pre-scan & chunk plan estimator
  utils/batchDropParser.ts              # Client-side drop validation & table preview helpers
  components/ConverterWorkbench.tsx     # 2-col Source Input (5) + Conversion Output (7) + bottom 7-stage Pipeline Stages
  components/BatchWorkspace.tsx         # Batch dropzone, Schema Visualizer, BatchStatusDashboard, Integrity, Logs, Guide
  components/BatchStatusDashboard.tsx   # Recharts Real-Time Progress Ring + Active Throughput Ticker
  components/BatchIntegrityPanel.tsx    # Recharts Success Distribution + Error Clusters bar chart
  components/BatchExecutionLogsPane.tsx # Per-file stdout/stderr log console
  components/SchemaMappingVisualizer.tsx# Legacy table column-to-pipeline mapping editor
  components/PipelineIntegrationGuide.tsx # REST API / cURL / Python / JS batch examples
  components/MappingProfilesView.tsx    # Profile registry & side-by-side live comparator
  components/ReviewQueueView.tsx        # Human review queue & JSON fixture export
  components/HistoryView.tsx            # Local session history & reopen workflow
  components/ApiCliDocsView.tsx         # OpenAPI, CLI, Python SDK & MCP reference view
```

---

## 3. Coding & Styling Conventions

- **Design Tokens**: Always use the exact verified palette in [`src/index.css`](../src/index.css) (Light canvas `#F8F8F6`, surface `#FFFFFF`, border `#E0E3DC`, text `#181B18`, accent `#1B5E3F`; Dark canvas `#121413`, surface `#191C1A`, border `#2D322E`, text `#ECEEEB`, accent `#3A9668`). See [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).
- **Layout Discipline**: Keep `ConverterWorkbench.tsx` as a clean 2-column top workspace (`lg:col-span-5` + `lg:col-span-7`) with `Pipeline Stages` rendered horizontally **at the bottom** (`data-testid="pipeline-stages-section"`). Never wedge `Pipeline Stages` between Source Input and Conversion Output.
- **No Pill Clutter**: Avoid heavy rounded pill chips on status indicators or metadata rows; use clean sharp radii (`rounded-xs`, `rounded-sm`, `rounded-md`) and typographic contrast.
- **Pure Logic Separation**: Place all analytics, heuristics, and parsing logic in `converter/` or `src/utils/` so it is unit-tested via `node:test` (`npx tsx --test`) without requiring a DOM.
- **Server-Side Validation**: Any new API endpoint in `server.ts` MUST validate inputs with `zod`, sanitize filenames via `sanitizeFilename()`, and return the uniform `{ error: { code, message, requestId } }` error envelope.

---

## 4. Verification Gate (Run Before Every Commit)

```bash
# 1. Strict TypeScript check
npm run lint

# 2. All 42 TypeScript unit & API integration tests
npm test

# 3. All 4 Python read-only database parser tests
python3 -m unittest discover -s tests -p "test_*.py" -v

# 4. Production Vite client build
npm run build
```

All four checks must exit with code `0` before marking any task complete.
