<div align="center">

<img src="./docs/assets/hero-banner.svg" alt="Hexatom Universal Document Intelligence Banner" width="100%" />

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-1B5E3F?style=for-the-badge)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/weartome/hexatom-document-intelligence/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/weartome/hexatom-document-intelligence/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-1B5E3F?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-191C1A?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19.0.1-1B5E3F?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Python SDK](https://img.shields.io/badge/Python_SDK-3.11%2B-191C1A?style=for-the-badge&logo=python&logoColor=white)](./engine/database_parser.py)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio_Server-3A9668?style=for-the-badge)](./agent-tools/hexatome-mcp-server.ts)
[![Offline First](https://img.shields.io/badge/Privacy-100%25_Local_Offline-1B6B46?style=for-the-badge)](#11-security-non-negotiables--current-limits)

<p>
  <strong>Local-First Legacy Font to Unicode Converter &amp; Document Recovery Studio</strong><br />
  Deterministically recover mixed-encoding <strong>RTF</strong>, <strong>DevLys 010/020</strong>, <strong>Kruti Dev 010</strong>, <strong>Myanmar Zawgyi</strong>, <strong>Microsoft Access (<code>.mdb</code>/<code>.accdb</code>)</strong>, <strong>Excel</strong>, <strong>CSV</strong>, and read-only <strong>SQLite</strong> archives into verified, SHA-256 traceable Unicode — via Web UI, CLI, REST API, Python SDK, and Model Context Protocol (MCP) Server.
</p>

<p>
  <a href="#1-project-overview">Why Hexatom</a> &middot;
  <a href="#2-documentation-micro-files-index">Docs Suite</a> &middot;
  <a href="#4-visual-showcase-gallery">Visual Gallery</a> &middot;
  <a href="#6-system-architecture--infographics">Architecture</a> &middot;
  <a href="#10-quick-start--verification-commands">Quick Start</a> &middot;
  <a href="./docs/AI_AGENT_CONTEXT.md">AI Agent Context</a>
</p>

<br />

<img src="./docs/screenshots/app-showcase-banner.png" alt="Hexatom Universal Document Intelligence Multi-Screen Showcase" width="100%" />

</div>

<br />

<img src="./docs/assets/divider.svg" alt="" width="100%" />

## Table of Contents

1. [Project Overview & Why Hexatom](#1-project-overview)
2. [Documentation Micro-Files Index](#2-documentation-micro-files-index)
3. [Visual Identity & Design Tokens](#3-visual-identity--design-tokens)
4. [Visual Showcase Gallery](#4-visual-showcase-gallery)
5. [Core Modules & Feature Matrix](#5-core-modules--feature-matrix)
6. [System Architecture & Infographics](#6-system-architecture--infographics)
7. [Micro Folder Structure Preview](#7-micro-folder-structure-preview)
8. [Tech Stack & Tooling](#8-tech-stack--tooling)
9. [Micro Code Previews](#9-micro-code-previews)
10. [Quick Start & Verification Commands](#10-quick-start--verification-commands)
11. [Security, Non-Negotiables & Current Limits](#11-security-non-negotiables--current-limits)
12. [Contributors, Founder & Ecosystem Attribution](#12-contributors-founder--ecosystem-attribution)

<img src="./docs/assets/divider.svg" alt="" width="100%" />

## 1. Project Overview

### The Problem
Millions of legacy clinical prescriptions, municipal archives, legal filings, and enterprise databases are locked inside **non-Unicode legacy fonts** (`DevLys 010/020`, `Kruti Dev 010`, `Myanmar Zawgyi`) interleaved with English text and symbolic dosage markers inside **RTF**, **Microsoft Access (`.mdb`/`.accdb`)**, **Excel**, and **SQLite** files. Pasting these files into online converters leaks sensitive records to third-party servers, corrupts English drug names and already-Unicode text, strips Wingdings dosage markers, and breaks at scale.

### The Solution: Hexatom Document Intelligence
**Hexatom** is a **100% local-first, offline, deterministic document recovery studio** built around one authoritative TypeScript conversion engine — exposed simultaneously as a **React 19 Web Studio**, **Express REST API (OpenAPI 3.1)**, **Headless CLI**, **Python Read-Only Database Parser & SDK**, and **Model Context Protocol (MCP) Server**.

### Why Hexatom?

| Capability | Hexatom Document Intelligence | Typical Online Copy-Paste Converters |
| :--- | :--- | :--- |
| **Data Privacy & Compliance** | **100% offline local processing**; zero external AI calls, zero telemetry, read-only database inspection | Uploads sensitive clinical/legal text to remote web servers |
| **Mixed-Font RTF Preservation** | Full **RTF 1.9.1 state machine** preserves `\fonttbl` boundaries so English drug names, DevLys Hindi, and Unicode coexist cleanly | Blindly remaps entire string, corrupting English headers & numbers |
| **Bulk `.mdb` / `.xlsx` Migration** | Chunked **100,000+ row** migration with Schema Column Visualizer, Recharts throughput & error-cluster telemetry, and ZIP packaging | Manual one-record paste; crashes on large spreadsheets or Access DBs |
| **Forensic Provenance & Audit** | **SHA-256** source hashing, 7-stage pipeline audit strip, `U+XXXX` / UTF-8 character inspector, and Human Review Queue | No provenance, silent character drops, no review workflow |
| **Developer & Agent Automation** | Unified **CLI**, **REST API**, **Python SDK**, standalone **Python `.mdb`/`.sqlite` parser**, and **stdio MCP Server** | Browser form only — zero pipeline automation |

---

## 2. Documentation Micro-Files Index

Every technical concern is documented in a dedicated, cross-linked file inside [`docs/`](./docs/) and the repository root:

| Document | Audience | Purpose |
| :--- | :--- | :--- |
| [`docs/DEVELOPER_QUICKSTART.md`](./docs/DEVELOPER_QUICKSTART.md) | New Contributors | 2-minute setup, prerequisites, `.env` table, exact dev/lint/test/build commands, and key entry points |
| [`docs/FEATURES_AND_MODULES.md`](./docs/FEATURES_AND_MODULES.md) | Product & QA | Deep-dive into Converter Workbench, Batch Workspace, Mapping Profiles, Review Queue, CLI, MCP & Python parser |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Architects & Backend | Component topology, 7-stage pipeline diagram, domain ERD, complete REST API contract, and runtime modes |
| [`docs/SECURITY_AND_PRIVACY.md`](./docs/SECURITY_AND_PRIVACY.md) | Security & Compliance | Threat model, upload/path/SQL defenses, local-first data isolation, `.gitignore` hygiene, and production hardening |
| [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) | Designers & Frontend | Exact Light & Dark CSS hex tokens, typography scale, spacing/radii discipline, and accessibility rules |
| [`docs/AI_AGENT_CONTEXT.md`](./docs/AI_AGENT_CONTEXT.md) | AI Coding Agents | Machine-optimized invariants, canonical file map, styling rules, and mandatory verification gate |
| [`docs/PRE_PUSH_REPORT.md`](./docs/PRE_PUSH_REPORT.md) | Release Maintainers | Public release security/privacy audit report & recommended GitHub Topics |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) & [`SECURITY.md`](./SECURITY.md) | Open-Source Community | Guide to adding new legacy font profiles, vulnerability disclosure, and [Code of Conduct](./CODE_OF_CONDUCT.md) |
| [`LICENSE`](./LICENSE) | Legal & Licensing | Standard MIT License (`Copyright (c) 2026 Pranav Raj Sahu · Hexatom Team / Aronar AI`) |

---

## 3. Visual Identity & Design Tokens

Hexatom follows a **Restrained Clinical Precision** design language extracted directly from [`src/index.css`](./src/index.css) and [`index.html`](./index.html). Full specification in [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md).

### Verified Semantic Color Palette

| Role | CSS Variable | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas** | `--bg-canvas` | `#F8F8F6` | `#121413` | Warm paper / graphite workspace background |
| **Surface** | `--bg-surface` | `#FFFFFF` | `#191C1A` | Elevated panels, navigation header, footer |
| **Subtle Fill** | `--bg-subtle` | `#F1F2EE` | `#222623` | Segmented controls, table headers, hover states |
| **Hairline Border** | `--border-hairline` | `#E0E3DC` | `#2D322E` | 1px architectural borders and section rules |
| **Primary Text** | `--text-primary` | `#181B18` | `#ECEEEB` | Headings, labels, converted Unicode content |
| **Muted Text** | `--text-muted` | `#525A54` | `#9CA59E` | Metadata, provenance hashes, secondary captions |
| **Primary Accent** | `--accent-primary` | `#1B5E3F` | `#3A9668` | Primary buttons, active navigation, active tabs |
| **Success Status** | `--status-ok` | `#1B6B46` | `#48B07E` | Completed pipeline stages & clean conversions |
| **Warning Status** | `--status-warn` | `#945B00` | `#E0A038` | Review-required flags, ambiguity, dosage symbols |
| **Error Status** | `--status-err` | `#B42318` | `#F06A60` | Failed files, unsupported formats, form errors |

### Typography Pairing

| Role | Font Family | Purpose |
| :--- | :--- | :--- |
| **Display & Headings** | `Plus Jakarta Sans` | Brand wordmark, page titles, section headers |
| **Interface Copy** | `DM Sans` | Controls, forms, tables, body text (`line-height: 1.5`) |
| **Unicode Indic Output** | `Noto Sans Devanagari` | High-legibility Devanagari rendering (`line-height: 1.75`) |
| **Forensic Data & Code** | `JetBrains Mono` | Raw RTF source, SHA-256 hashes, `U+XXXX` code points, tabular metrics |

---

## 4. Visual Showcase Gallery

All screenshots below are **real rendered captures** taken directly from the running Hexatom application (`http://localhost:3000`) via headless Chromium.

### Part A: Real Application Previews

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Converter Workbench (Light Mode)</strong><br />
      <em>Spacious 2-column Source Input + Conversion Output with the 7-stage Pipeline Stages audit strip, Transformation Summary, and Detected Font Table cleanly anchored at the bottom.</em><br /><br />
      <img src="./docs/screenshots/converter-light.png" alt="Converter Workbench Light Mode" width="100%" />
    </td>
    <td width="50%" valign="top">
      <strong>Converter Workbench (Dark Mode)</strong><br />
      <em>Designed warm-graphite dark theme with softened off-white typography, crisp 1px borders, and high-contrast Devanagari rendering.</em><br /><br />
      <img src="./docs/screenshots/converter-dark.png" alt="Converter Workbench Dark Mode" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Batch Status Dashboard &amp; Integrity (Dark Mode)</strong><br />
      <em>Recharts Real-Time Progress Ring, Active Throughput Ticker (current/avg/peak rec/sec), and Batch Integrity Error Clusters across mixed .xlsx, .csv, and .pdf files.</em><br /><br />
      <img src="./docs/screenshots/batch-dashboard-dark.png" alt="Batch Status Dashboard and Integrity Dark Mode" width="100%" />
    </td>
    <td width="50%" valign="top">
      <strong>Global Mapping Profiles &amp; Comparator</strong><br />
      <em>Versioned registry (<code>2026.11.1</code>) with side-by-side live comparison across DevLys 020, DevLys 010, Kruti Dev 010, Myanmar Zawgyi, and Preserve Raw.</em><br /><br />
      <img src="./docs/screenshots/profiles-view.png" alt="Global Mapping Profiles and Comparator" width="100%" />
      <br /><br />
      <hr />
      <br />
      <strong>Side-by-Side Diff, Find &amp; Replace, Export to PDF &amp; Global Shortcuts (Dark Mode)</strong><br />
      <em>Decluttered workbench with consolidated <code>Utilities</code> menu, inline ligature repair, side-by-side legacy-vs-Unicode diff, one-click <code>Export to PDF</code> (jsPDF), and global shortcuts (<code>Ctrl+S</code>, <code>Ctrl+N</code>, <code>Ctrl+Shift+H</code>, <code>?</code>).</em><br /><br />
      <img src="./docs/screenshots/workbench-diff-pdf-dark.png" alt="Converter Workbench Side-by-Side Diff, Find and Replace, and Export to PDF Dark Mode" width="100%" />
    </td>
  </tr>
</table>

<details>
  <summary><strong>More Captures: Batch Workspace (Light), API &amp; CLI Reference, and Mobile Viewport (390px)</strong></summary>
  <br />
  <table>
    <tr>
      <td width="40%" valign="top">
        <strong>Batch &amp; Excel Dropzone (Light Mode)</strong><br /><br />
        <img src="./docs/screenshots/batch-workspace-light.png" alt="Batch Workspace Light Mode" width="100%" />
      </td>
      <td width="40%" valign="top">
        <strong>API, CLI, Python SDK &amp; MCP Docs View</strong><br /><br />
        <img src="./docs/screenshots/api-cli-view.png" alt="API and CLI Docs View" width="100%" />
      </td>
      <td width="20%" valign="top">
        <strong>Mobile (390&times;844)</strong><br /><br />
        <img src="./docs/screenshots/mobile-converter.png" alt="Mobile Responsive Converter View" width="100%" />
      </td>
    </tr>
  </table>
</details>

### Part B: Interactive UI & Feature Highlights

| Feature Area | Interactive Capability |
| :--- | :--- |
| **Bottom 7-Stage Pipeline Audit Strip** | Displays every deterministic stage (`01 File detected` through `07 Output validated`) in a uniform horizontal grid below the main converter panels, paired with an 8-metric Transformation Summary and RTF Font Table. |
| **Forensic Character & Run Inspector** | Clicking any row in the `Comparison` tab opens a per-character inspector displaying Unicode code point (`U+XXXX`), UTF-8 hex byte sequence, source locator, and candidate profile outputs for ambiguity checks. |
| **Schema Visualizer & Recharts Telemetry** | Automatically inspects `.mdb`/`.xlsx`/`.sqlite` headers, maps source columns to pipeline targets (`record_id`, `clinical_notes`, `legacy_text`, `dosage_marker`, `metadata_passthrough`), and visualizes live conversion ring progress, throughput velocity, and error clusters. |
| **Execution Logs (`stdout` / `stderr`)** | Streams per-file diagnostic logs with stream/file filters and one-click `.log` export via `GET /api/jobs/:id/logs`. |
| **Bilingual & Theme Controls** | Instant English (`EN`) / Hindi (`हिन्दी`) interface switcher and zero-flash Light / Dark / System theme persistence. |

---

## 5. Core Modules & Feature Matrix

| Module | Key Capabilities | Exact Source File(s) |
| :--- | :--- | :--- |
| **Single-Document Workbench** | 2-col input/output workspace, 6 output tabs, Character Inspector, 6 export formats, bottom 7-stage Pipeline Strip | [`src/components/ConverterWorkbench.tsx`](./src/components/ConverterWorkbench.tsx) |
| **Batch & Database Workspace** | `react-dropzone` ingestion (250 MB cap), cancellable pre-scan, chunk planner, Schema Visualizer, Recharts dashboards, Execution Logs, REST Integration Guide | [`src/components/BatchWorkspace.tsx`](./src/components/BatchWorkspace.tsx), [`src/components/BatchStatusDashboard.tsx`](./src/components/BatchStatusDashboard.tsx), [`src/components/BatchIntegrityPanel.tsx`](./src/components/BatchIntegrityPanel.tsx), [`src/components/SchemaMappingVisualizer.tsx`](./src/components/SchemaMappingVisualizer.tsx), [`src/components/BatchExecutionLogsPane.tsx`](./src/components/BatchExecutionLogsPane.tsx) |
| **Mapping Profiles & Comparator** | Versioned profile catalog (`2026.11.1`) and side-by-side live conversion comparator | [`src/components/MappingProfilesView.tsx`](./src/components/MappingProfilesView.tsx), [`converter/mappings/profiles.ts`](./converter/mappings/profiles.ts) |
| **Human Review Queue & History** | Approval workflow for flagged runs, JSON test-fixture export, bounded session history reopen | [`src/components/ReviewQueueView.tsx`](./src/components/ReviewQueueView.tsx), [`src/components/HistoryView.tsx`](./src/components/HistoryView.tsx) |
| **RTF 1.9.1 & Format Parsers** | Full RTF state machine (`\fonttbl`, `\uN`, `\'hh`, `\binN`, `\*`, `\fldrslt`) + XLSX, DOCX, CSV/TSV, JSONL, SQLite, MDB, safe ZIP adapters | [`converter/parsers/rtf-parser.ts`](./converter/parsers/rtf-parser.ts), [`converter/parsers/format-adapters.ts`](./converter/parsers/format-adapters.ts) |
| **Indic & Myanmar Transforms** | Remington Devanagari longest-first map, short-i matra & reph reordering, Myanmar Zawgyi classifier/converter, NFC cleanup | [`converter/transforms/legacy-devanagari.ts`](./converter/transforms/legacy-devanagari.ts), [`converter/transforms/myanmar-zawgyi.ts`](./converter/transforms/myanmar-zawgyi.ts), [`converter/normalization/cleanup.ts`](./converter/normalization/cleanup.ts) |
| **Local REST Server** | Express 4 API (`/api/*`), Zod schemas, Multer uploads, security headers, rate limiter, OpenAPI 3.1 spec | [`server.ts`](./server.ts) |
| **Headless CLI, Python & MCP** | Node CLI converter, standalone Python 3.11 read-only `.sqlite`/`.mdb` parser, Python REST SDK, stdio MCP server | [`cli/hexatome-convert.ts`](./cli/hexatome-convert.ts), [`engine/database_parser.py`](./engine/database_parser.py), [`sdk/python/`](./sdk/python/), [`agent-tools/hexatome-mcp-server.ts`](./agent-tools/hexatome-mcp-server.ts) |

---

## 6. System Architecture & Infographics

Standalone Mermaid sources are also maintained in [`docs/assets/architecture.mmd`](./docs/assets/architecture.mmd), [`docs/assets/data-flow.mmd`](./docs/assets/data-flow.mmd), and [`docs/assets/schema-erd.mmd`](./docs/assets/schema-erd.mmd).

### 6.1 High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["React 19 SPA (src/)"]
    Workbench["ConverterWorkbench"]
    BatchUI["BatchWorkspace + Recharts"]
    ProfilesUI["MappingProfiles + ReviewQueue"]
  end

  subgraph Server["Express Local API (server.ts)"]
    Middleware["Security Headers + Rate Limit + Zod"]
    RestAPI["REST Endpoints (/api/*)"]
  end

  subgraph Core["Deterministic Engine (converter/)"]
    Pipeline["7-Stage Pipeline + SHA-256"]
    Parsers["RTF 1.9.1 + XLSX/DOCX/SQLite/MDB/ZIP"]
    Transforms["DevLys / Kruti Dev / Zawgyi + NFC"]
    BatchMgr["Chunked BatchRunner + Exporters"]
  end

  subgraph Headless["Headless & External Tools"]
    CLI["cli/hexatome-convert.ts"]
    PyDB["engine/database_parser.py"]
    MCP["agent-tools/hexatome-mcp-server.ts"]
  end

  Workbench --> Middleware
  BatchUI --> Middleware
  ProfilesUI --> Middleware
  Middleware --> RestAPI
  RestAPI --> Pipeline
  RestAPI --> BatchMgr
  Pipeline --> Parsers
  Pipeline --> Transforms
  BatchMgr --> Pipeline
  CLI --> Pipeline
  MCP --> RestAPI
  PyDB -. "Read-Only Schema + Chunks" .-> RestAPI
```

### 6.2 Core Conversion & Batch Product Flow

```mermaid
flowchart TD
  Start["Upload File / Paste Text / Drop MDB or XLSX"] --> Hash["Compute SHA-256 & Detect Container Magic Bytes"]
  Hash --> Supported{"Supported Container?"}
  Supported -- "No (.pdf / .doc)" --> Reject["Return Honest Unsupported Status + Diagnostic"]
  Supported -- "Yes" --> Parse["Parse RTF State Machine or Extract Tabular Columns"]
  Parse --> Classify{"Per-Run Font / Script Evidence"}
  Classify -- "DevLys / Kruti Dev / Zawgyi" --> Convert["Deterministic Remap + Logical Reorder + NFC"]
  Classify -- "Valid Unicode / Latin" --> Keep["Preserve Verbatim Untouched"]
  Classify -- "Wingdings / Unsupported Font" --> Flag["Preserve Raw + Enqueue Human Review Item"]
  Convert --> Validate["Stage 07: Validate Counts, Warnings & Audit Report"]
  Keep --> Validate
  Flag --> Validate
  Validate --> Output["Render Unicode + Comparison + Export (CSV/JSON/XLSX/ZIP)"]
```

### 6.3 Core Data Schema & Domain Entities

```mermaid
erDiagram
  CONVERSION_RESULT ||--|{ TEXT_RUN : contains
  CONVERSION_RESULT ||--|{ PIPELINE_STAGE : audits
  CONVERSION_RESULT ||--o{ REVIEW_ITEM : enqueues
  BATCH_JOB ||--|{ BATCH_FILE_RESULT : tracks
  BATCH_FILE_RESULT ||--o{ EXECUTION_LOG : streams
  BATCH_JOB ||--o{ COLUMN_MAPPING : applies

  CONVERSION_RESULT {
    string id
    string status
    string sourceSha256
    string detectedFormat
    string detectedEncoding
    number durationMs
  }
  TEXT_RUN {
    number index
    string sourceFontName
    string mappingProfile
    string status
  }
  REVIEW_ITEM {
    string id
    string filename
    string decision
    string approvedUnicode
  }
  BATCH_JOB {
    string id
    string status
    number totalFiles
    number processedRecords
    number throughputRecPerSec
  }
  BATCH_FILE_RESULT {
    string filename
    string status
    number recordCount
    number warningCount
  }
  COLUMN_MAPPING {
    string sourceColumn
    string targetField
    string fontOverride
  }
```

### 6.4 Project Mind Map

```mermaid
mindmap
  root((Hexatom))
    Ingestion
      RTF 1.9.1 State Machine
      Access MDB and ACCDB
      Excel XLSX, CSV, TSV
      Read-Only SQLite and Safe ZIP
    Engine
      Versioned Profiles 2026.11.1
      DevLys 010/020 and Kruti Dev
      Myanmar Zawgyi
      Separate Unicode NFC Stage
    Workbench UI
      Two-Column Converter and Pipeline
      Batch Recharts Telemetry
      Schema Column Visualizer
      Human Review Queue EN and HI
    Automation
      Local REST API and OpenAPI 3.1
      Node CLI and Python DB Parser
      Stdio MCP Agent Server
```

### 6.5 Development & CI/CD Verification Workflow

```mermaid
flowchart LR
  Edit["Code Change (converter / server / src / engine)"] --> Lint["npm run lint (tsc --noEmit)"]
  Lint --> TestTS["npm test (42 node:test specs)"]
  TestTS --> TestPy["python3 -m unittest (4 DB parser specs)"]
  TestPy --> Build["npm run build (Vite production bundle)"]
  Build --> CI["GitHub Actions CI (.github/workflows/ci.yml)"]
  CI --> Ready["Verified Public Release"]
```

---

## 7. Micro Folder Structure Preview

```text
.
├── .github/
│   ├── workflows/ci.yml               # GitHub Actions CI (typecheck, 42 TS + 4 Python tests, build)
│   ├── ISSUE_TEMPLATE/                # Bug report & feature/font-profile request templates
│   └── PULL_REQUEST_TEMPLATE.md       # Contributor PR verification checklist
├── server.ts                          # Express 4 REST API, Zod validation, Multer uploads, Vite dev middleware
├── index.html                         # SPA entry with pre-paint theme script, OpenGraph & JSON-LD SEO
├── package.json                       # hexatom-document-intelligence v1.0.0 (MIT)
├── LICENSE                            # MIT License (Copyright 2026 Pranav Raj Sahu · Hexatom Team / Aronar AI)
├── SECURITY.md                        # Vulnerability disclosure & security policy
├── CONTRIBUTING.md                    # Open-source contributor & new font profile guide
├── CODE_OF_CONDUCT.md                 # Contributor Covenant v2.1
├── converter/                         # Authoritative deterministic conversion engine (zero UI coupling)
│   ├── index.ts                       # Public engine barrel exports
│   ├── types.ts                       # Shared domain contracts (ConversionResult, BatchJob, ReviewItem)
│   ├── pipeline.ts                    # 7-stage deterministic pipeline orchestrator
│   ├── detection/detector.ts          # Magic-byte, BOM, UTF-8/UTF-16/CP1252 & mojibake detection
│   ├── parsers/rtf-parser.ts          # State-machine RTF 1.9.1 parser
│   ├── parsers/format-adapters.ts     # XLSX, DOCX, CSV, SQLite (sql.js), MDB (mdb-reader), safe ZIP
│   ├── mappings/profiles.ts           # Versioned global profile registry (bundle 2026.11.1)
│   ├── transforms/legacy-devanagari.ts# Remington longest-first map + short-i & reph reordering
│   ├── transforms/myanmar-zawgyi.ts   # Myanmar Zawgyi classifier & deterministic converter
│   ├── normalization/cleanup.ts       # Separate Unicode NFC + strict/readability cleanup + escapeHtml
│   ├── batch/batch-runner.ts          # Chunked multi-file & lakh-scale batch job runner
│   └── exports/exporters.ts           # TXT, HTML, CSV (UTF-8 BOM), JSON, JSONL, XLSX, Audit Report, ZIP
├── engine/
│   └── database_parser.py             # Standalone Python 3.11 read-only .sqlite / .mdb inspector & streamer
├── cli/
│   └── hexatome-convert.ts            # Headless CLI for single files & recursive directories
├── agent-tools/
│   ├── hexatome-mcp-server.ts         # Stdio MCP server exposing conversion & inspection tools
│   └── ANTIGRAVITY_SKILL.md           # Agent integration skill served at /api/agent/skill
├── sdk/python/
│   └── hexatome_converter/            # Zero-dependency Python REST client
├── src/                               # React 19 + Tailwind CSS v4 studio UI
│   ├── App.tsx                        # Router, Light/Dark theme controller, EN/HI toggle, ErrorBoundary
│   ├── index.css                      # Tailwind v4 + Light/Dark CSS design tokens
│   ├── i18n.ts                        # English & Hindi UI copy
│   ├── services/api.ts                # Typed REST client
│   ├── utils/                         # batchAnalytics.ts, batchContainerProcessor.ts, batchDropParser.ts
│   └── components/                    # ConverterWorkbench, BatchWorkspace, Recharts Dashboards, Profiles, Review
├── fixtures/samples.ts                # Synthetic de-identified clinical, Myanmar & CSV fixtures
├── tests/                             # 42 TS tests (node:test) + 4 Python tests (unittest)
└── docs/                              # Modular documentation suite, SVG/Mermaid assets & real app screenshots
```

---

## 8. Tech Stack & Tooling

All versions below are verified directly against [`package.json`](./package.json) and the runtime environment:

| Layer | Technology | Exact Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend UI** | React / React DOM | `^19.0.1` | Component-driven SPA workbench |
| **Build Tool** | Vite / `@vitejs/plugin-react` | `^8.3.0` / `^6.1.1` | Dev middleware and optimized production bundling |
| **Styling** | Tailwind CSS / `@tailwindcss/vite` | `^4.3.3` | Utility-first styling with semantic Light/Dark tokens |
| **Data Visualization** | Recharts | `^3.11.1` | Real-Time Progress Ring, Active Throughput Ticker, Error Clusters |
| **File Ingestion UI** | `react-dropzone` | `^20.2.1` | Large `.mdb`/`.xlsx`/`.csv`/`.sqlite` drag-and-drop container ingestion |
| **Icons & Motion** | `lucide-react` / `motion` | `^0.546.0` / `^12.23.24` | Crisp architectural UI icons and restrained transitions |
| **Backend Server** | Express / Multer | `^4.21.2` / `^2.5.0` | Local REST API and bounded in-memory multipart uploads (250 MB cap) |
| **Validation** | Zod | `^4.6.7` | Strict server-side request schema validation |
| **Document Parsers** | `mdb-reader`, `xlsx`, `sql.js`, `mammoth`, `jszip` | `^3.2.2`, `^0.18.5`, `^1.17.0`, `^1.13.0`, `^3.10.2` | Native read-only Access, Excel, SQLite, Word OpenXML, and safe ZIP parsing |
| **Language & Runtime** | TypeScript / `tsx` / `esbuild` | `^7.0.2` / `^4.21.0` / `^0.25.0` | Strict static typing, fast ESM execution, and `node:test` runner |
| **Python Parser** | Python stdlib (`sqlite3`, `argparse`, `csv`) | `3.11+` | Standalone read-only `.sqlite` & `.mdb` schema mapper (`engine/database_parser.py`) |

---

## 9. Micro Code Previews

### 9.1 Versioned Remington Devanagari Mapping (`converter/mappings/profiles.ts`)

```ts
export const ENGINE_VERSION = '1.0.0';
export const PARSER_VERSION = '1.0.0-rtf-sm';
export const MAPPING_BUNDLE_VERSION = '2026.11.1';

const CORE_REMINGTON_GLYPHS: Record<string, string> = {
  // Multi-character vowel & conjunct combinations (matched longest-first)
  'vkS': 'औ',
  'vks': 'ओ',
  'vk': 'आ',
  'bZ': 'ई',
  '[k': 'ख',
  'Xk': 'ग',
};
```

### 9.2 Zod-Validated Deterministic Conversion Route (`server.ts`)

```ts
app.post('/api/convert/text', (req, res) => {
  const parsed = convertTextSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: {
        code: 'INVALID_INPUT',
        message: 'Invalid conversion parameters.',
        details: parsed.error.flatten(),
        requestId: res.locals.requestId,
      },
    });
  }

  const { saveHistory = true, ...opts } = parsed.data;
  const result = convertText(opts.source, {
    ...opts,
    filename: opts.filename ? sanitizeFilename(opts.filename) : undefined,
  });
  recordConversionAndQueue(result, saveHistory);
  res.json(result);
});
```

### 9.3 Python Read-Only Database Header Heuristics (`engine/database_parser.py`)

```python
_RECORD_ID_PAT = re.compile(
    r"^(id|row_?id|record_?id|visit_?id|rx_?id|sr_?no|s_?no|serial|pk|uid|key)$|(_id|_no|_key)$",
    re.IGNORECASE,
)
_CLINICAL_NOTE_PAT = re.compile(
    r"(hindi|devlys|kruti|note|notes|instruction|advice|remark|comment|rx|prescription|"
    r"diagnosis|complaint|symptom|history|direction|sig|text|body|desc|narrative|content)",
    re.IGNORECASE,
)
```

---

## 10. Quick Start & Verification Commands

Full onboarding details, environment variables, and CLI options are documented in [`docs/DEVELOPER_QUICKSTART.md`](./docs/DEVELOPER_QUICKSTART.md).

```bash
# 1. Install dependencies & copy local environment template
npm install && cp .env.example .env

# 2. Start full-stack studio (Express REST API + Vite React SPA on http://localhost:3000)
npm run dev

# 3. Verify typecheck, all 46 automated tests (42 TS + 4 Python), and production build
npm run lint && npm test && python3 -m unittest discover -s tests -p "test_*.py" -v && npm run build
```

---

## 11. Security, Non-Negotiables & Current Limits

Full threat model and security audit in [`docs/SECURITY_AND_PRIVACY.md`](./docs/SECURITY_AND_PRIVACY.md) and [`SECURITY.md`](./SECURITY.md).

| Area | Current Verified State | Production / Multi-User Requirements |
| :--- | :--- | :--- |
| **External Data Exfiltration** | Zero external AI calls, zero telemetry, in-memory processing only | Keep air-gapped or bind behind an internal VPC/intranet reverse proxy |
| **Database Safety** | Read-only SQLite (`sql.js` & Python `mode=ro`) and read-only Access (`mdb-reader`) | Enforce OS-level read-only filesystem permissions on archive mount points |
| **Upload & Path Defense** | 250 MB upload cap, 50-file batch cap, Zod validation, Zip-Slip path rejection, rate limiting | Tune reverse-proxy body limits and add antivirus scanning for untrusted external uploads |
| **Authentication & Persistence** | Single-operator local session (in-memory history capped at 40 entries, no login required) | Add OIDC/SSO authentication, `HttpOnly`/`Secure` sessions, and encrypted persistent audit storage |
| **Known Conversion Boundaries** | `DevLys 020` extended `>0x7F` slots marked provisional; `.pdf` & legacy `.doc` return honest `unsupported`; proprietary `.ttf` binaries not bundled | Pair with opt-in LibreOffice/OCR pre-adapters if legacy `.doc` or scanned `.pdf` recovery is required |

---

<img src="./docs/assets/divider.svg" alt="" width="100%" />

## 12. Contributors, Founder & Ecosystem Attribution

### Contributors
- **Pranav Raj Sahu** — [github.com/pranavsahu005](https://github.com/pranavsahu005)
- **Futures17** — [github.com/futures17](https://github.com/futures17)
- **Aarush** — [github.com/aarushxox](https://github.com/aarushxox)

### Founder Connect — Pranav Sahu
| Channel | Official Link |
|---|---|
| Portfolio | [pranav005-portfolio.netlify.app](https://pranav005-portfolio.netlify.app) |
| Hexatom Showcase | [hexatom.imaginefuture1-7.workers.dev](https://hexatom.imaginefuture1-7.workers.dev) |
| LinkedIn | [linkedin.com/in/pranav-sahu-bb86b8234](https://www.linkedin.com/in/pranav-sahu-bb86b8234) |
| Devpost | [devpost.com/pranavsahu005](https://devpost.com/pranavsahu005) |
| Instagram | [@the_future_of_explainer](https://www.instagram.com/the_future_of_explainer) |
| Facebook | [facebook.com/profile.php?id=100078424104712](https://www.facebook.com/profile.php?id=100078424104712) |

### Wear Tome — Official Channels
| Channel | Official Link |
|---|---|
| Website | [weartome.in](https://weartome.in) |
| Instagram | [@wear_tome](https://www.instagram.com/wear_tome) |
| Facebook | [facebook.com/profile.php?id=100091375722751](https://www.facebook.com/profile.php?id=100091375722751) |
| Pinterest | [in.pinterest.com/weartome](https://in.pinterest.com/weartome) |

### Engineered & Curated by Pranav Raj Sahu — Hexatom Team / Aronar AI
| Platform / Project | Official Link | Category |
|---|---|---|
| License | [LICENSE (MIT)](./LICENSE) | Usage Terms |
| Hexatom | [hexatom-org.vercel.app](https://hexatom-org.vercel.app) | Agency |
| Hexatom Portfolio | [hexatom.imaginefuture1-7.workers.dev](https://hexatom.imaginefuture1-7.workers.dev) | Showcase |
| Aronar AI | [aronar-ai.vercel.app](https://aronar-ai.vercel.app) | AI Venture |
| Wear Tome | [weartome.in](https://weartome.in) | Streetwear Brand |
| Pranav Sahu Portfolio | [pranav005-portfolio.netlify.app](https://pranav005-portfolio.netlify.app) | Founder |
| Hexatom Fonts | [the-fonts-hexatom.pranavsahu005.workers.dev](https://the-fonts-hexatom.pranavsahu005.workers.dev) | Typography Tool |
| Hexatom Colors | [hexatom-the-colors.base44.app](https://hexatom-the-colors.base44.app) | Color System Tool |
| CREVR Media Flow | [crevr-media-flow.base44.app](https://crevr-media-flow.base44.app) | CREVR Tool |
| CREVR Studio App | [crevr-807931817037.asia-southeast1.run.app](https://crevr-807931817037.asia-southeast1.run.app) | CREVR Tool |
| CREVR Tree | [crevr-tree.vercel.app](https://crevr-tree.vercel.app) | CREVR Links |

<p align="center">
  <a href="https://pranav005-portfolio.netlify.app">Portfolio</a> ·
  <a href="https://hexatom.imaginefuture1-7.workers.dev">Hexatom</a> ·
  <a href="https://www.linkedin.com/in/pranav-sahu-bb86b8234">LinkedIn</a> ·
  <a href="https://devpost.com/pranavsahu005">Devpost</a> ·
  <a href="https://www.instagram.com/the_future_of_explainer">Instagram</a> ·
  <a href="https://www.facebook.com/profile.php?id=100078424104712">Facebook</a>
</p>
<p align="center">
  Copyright © 2026 <strong>Pranav Raj Sahu</strong> · <strong>Hexatom Team / Aronar AI</strong>. All Rights Reserved.<br/>
  Licensed under the <a href="./LICENSE">MIT License</a>
</p>
