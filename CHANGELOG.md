# Changelog

## 1.1.0 — 2026-11-26
- Added native read-only Microsoft Access (`.mdb` / `.accdb`) Jet/ACE reader via `mdb-reader` with chunked processing for 100,000+ (lakh-scale) visit tables and up to 250 MB upload support.
- Added Real-Time Progress Monitor in `BatchWorkspace` displaying per-document live status (`pending`, `processing`, `completed`, `completed with warnings`, `failed`, `unsupported`), successful/warning/failed counts, live throughput (`rec/sec`), and primary `Download Report` + `Download Bundle (ZIP)` actions.
- Added Bulk Output Configuration UI (`Output Naming Pattern` with sanitized token insertion, `Directory Structure`: `flat`, `by_format`, `by_status`, `mirror_source`, and multi-format selection: `CSV`, `JSON`, `TXT`, `JSONL`, `XLSX`) with live output path preview.
- Upgraded header and mobile drawer theme control to an explicit one-click `Light | Dark` (`लाइट | डार्क`) switcher.
- Added Antigravity / AI-Agent pipeline package: stdio MCP server (`agent-tools/hexatome-mcp-server.ts`), drop-in `agent-tools/ANTIGRAVITY_SKILL.md`, `/api/agent/manifest`, `/api/agent/skill`, and enhanced `--inspect`/`--table` CLI options.

## 1.0.0 — 2026-11-25
- Researched authoritative RTF 1.9.1, SIL TECkit, Unicode Devanagari/Myanmar, ICU charset detection, ECMA-376, SQLite, and OWASP standards (`docs/RESEARCH.md`).
- Implemented the single authoritative deterministic conversion engine (`converter/`): state-machine RTF 1.9.1 parser with `\uN` escape protection inside legacy runs, versioned global profile registry (`devlys-010`, `devlys-020`, `kruti-dev-010`, `myanmar-zawgyi`, `unicode-devanagari`, `unicode-myanmar`, `chanakya-legacy`, `preeti-nepali`, `wingdings-symbol`), Devanagari short-i and Reph logical reordering, separate NFC normalization, multi-format adapters (CSV/TSV/XLSX/XLS/DOCX/SQLite read-only/safe ZIP), bounded-memory chunked batch runner, and 7 export formats.
- Built Express REST API (`server.ts`) with Zod validation, security headers, OpenAPI 3.1 spec, CLI (`cli/hexatome-convert.ts`), and thin Python client (`sdk/python/hexatome_converter/`).
- Built the restrained, bilingual (English / Hindi), light/dark React + Tailwind v4 workbench UI with 3-zone Converter, Batch & Excel workspace, Global Profiles Comparator, Human Review Queue, Session History, and API/CLI Docs.
- Added automated unit, golden clinical RTF, Myanmar international, Excel/SQLite/ZIP, performance benchmark, and API integration tests plus full project documentation and Windows launch scripts.
