# Developer Quickstart

> Ultra-concise 2-minute onboarding guide for **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Prerequisites

| Requirement | Verified Version | Purpose |
| :--- | :--- | :--- |
| **Node.js** | `v20+` (ESM + `node:test`) | Express server, TypeScript converter engine, Vite SPA |
| **npm** | `v10+` | Dependency installation and script execution |
| **Python** *(optional)* | `3.11+` (`sqlite3` stdlib) | Standalone read-only database extractor (`engine/database_parser.py`) & Python SDK (`sdk/python/`) |
| **mdb-tools** *(optional)* | `mdb-tables`, `mdb-export` | Only needed when running `engine/database_parser.py` on `.mdb`/`.accdb` files from Python (Node.js reads `.mdb` natively via `mdb-reader`) |

---

## 2. Three-Step Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template (no secrets required for local conversion)
cp .env.example .env

# 3. Start the full-stack dev server (Express API + Vite React SPA on port 3000)
npm run dev
```

Open **`http://localhost:3000`** in your browser. Click **Load Medical RTF Sample** to run an immediate end-to-end conversion.

---

## 3. Environment Variables

Hexatom's conversion engine is **100% deterministic and local-only** — it never calls external AI APIs during conversion. See [`.env.example`](../.env.example):

| Variable | Default / Example | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | `3000` | Optional | HTTP port for Express server (`server.ts`) |
| `HOST` | `0.0.0.0` | Optional | Bind address (`127.0.0.1` recommended for strict single-host local isolation) |
| `NODE_ENV` | `development` / `production` | Optional | Switches between Vite dev middleware and static `dist/` serving |
| `APP_URL` | `http://localhost:3000` | Optional | Self-referential base URL when deployed behind a proxy |
| `GEMINI_API_KEY` | `MY_GEMINI_API_KEY` | Not used by converter | Present in workspace template only; conversion engine makes zero external LLM calls |

---

## 4. Exact Scripts & Verification Commands

All commands below are verified against [`package.json`](../package.json):

```bash
# Development server (Express + Vite middleware on port 3000)
npm run dev

# Production build (Vite client bundle -> dist/)
npm run build

# Start production server (serves dist/ + /api/* routes)
npm start

# TypeScript static type-check (strict tsc --noEmit)
npm run lint

# Run all 42 TypeScript unit & integration tests (node:test via tsx)
npm test

# Run Python read-only database parser tests (4 unittest cases)
python3 -m unittest discover -s tests -p "test_*.py" -v

# Run local CLI converter
npm run cli -- --help
npx tsx cli/hexatome-convert.ts path/to/file.rtf --format txt -o out.txt

# Inspect an Access (.mdb) or SQLite (.sqlite) schema from Python
python3 engine/database_parser.py path/to/clinic.sqlite --inspect
```

---

## 5. Key Entry-Point Files

| File Path | Role |
| :--- | :--- |
| [`server.ts`](../server.ts) | Express HTTP server, Zod validation, Multer uploads (250 MB cap), rate limiting, security headers, REST API (`/api/*`), and Vite dev middleware |
| [`converter/index.ts`](../converter/index.ts) | Public barrel export for the deterministic conversion engine (`convertText`, `convertBuffer`, `batchManager`, `exportConversionResult`) |
| [`converter/pipeline.ts`](../converter/pipeline.ts) | 7-stage deterministic pipeline orchestrator with SHA-256 provenance and run diagnostics |
| [`converter/parsers/rtf-parser.ts`](../converter/parsers/rtf-parser.ts) | Full state-machine RTF 1.9.1 parser preserving `\fonttbl`, `\fN` font runs, `\uN` escapes, and CP1252 hex bytes |
| [`converter/mappings/profiles.ts`](../converter/mappings/profiles.ts) | Versioned mapping bundle (`2026.11.1`) for DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi, and Unicode guards |
| [`converter/batch/batch-runner.ts`](../converter/batch/batch-runner.ts) | Chunked multi-file & lakh-scale tabular batch job manager with cancellation, execution logs, and ZIP packaging |
| [`engine/database_parser.py`](../engine/database_parser.py) | Python read-only `.sqlite` / `.mdb` schema inspector and chunked Hexatom pipeline payload streamer |
| [`src/App.tsx`](../src/App.tsx) | React 19 application shell, client router, Light/Dark theme state, and English/Hindi UI switcher |
| [`src/components/ConverterWorkbench.tsx`](../src/components/ConverterWorkbench.tsx) | 2-column converter workspace (`Source Input` + `Conversion Output`) with bottom horizontal 7-stage `Pipeline Stages` audit strip |
| [`src/components/BatchWorkspace.tsx`](../src/components/BatchWorkspace.tsx) | Drag-and-drop batch ingestion, Schema Visualizer, Recharts `BatchStatusDashboard`, `BatchIntegrityPanel`, and `BatchExecutionLogsPane` |

---

## Related Documentation

- [Features & Modules Deep-Dive](./FEATURES_AND_MODULES.md)
- [System Architecture & Diagrams](./ARCHITECTURE.md)
- [Security & Privacy](./SECURITY_AND_PRIVACY.md)
- [Design System & Tokens](./DESIGN_SYSTEM.md)
- [AI Agent Context](./AI_AGENT_CONTEXT.md)
