---
name: hexatom-document-intelligence
description: Deterministic legacy font recovery and Unicode conversion pipeline for Microsoft Access (.mdb/.accdb), RTF, DevLys 010/020, Kruti Dev 010, Myanmar Zawgyi, Excel (.xlsx/.xls), CSV, and read-only SQLite archives (100,000+ rows).
---

# Hexatom Universal Document Intelligence — Antigravity Tool & Pipeline Skill

Use this tool whenever a task involves legacy Indian/international font corruption (DevLys 010/020, Kruti Dev 010, Wingdings dosage markers, Myanmar Zawgyi, Windows-1252 mojibake) inside `.mdb` Access databases (e.g., `sample_archive_records.mdb` with 100,000+ visit records), `.rtf` prescriptions, `.xlsx`/`.csv` spreadsheets, or `.sqlite` snapshots.

## Non-Negotiable Safety Rules

1. **Read-Only Access**: NEVER open or write back to a live clinic `.mdb` or `.sqlite` database. Hexatom reads `.mdb` and `.sqlite` strictly in read-only memory and writes converted outputs to new files.
2. **Strict Medical Fidelity**: Always default to `--mode strict`. Never rewrite English medicine names, never fabricate missing spaces in legacy Hindi, and never discard Wingdings dosage markers (`0-----0`, `0--0--0`, `O`, `OO`).
3. **No Speculative AI Rewriting**: Do not ask an LLM to guess or transliterate legacy font bytes. Route every record through Hexatom's deterministic engine (`converter/`) so SHA-256 provenance and audit logs are preserved.
4. **Honest Review Routing**: Records flagged `review_required`, `ambiguous`, or `malformed` must be reviewed from the generated `*_audit_report.json` rather than silently accepted.

## Option A: Direct MCP Tool Registration (Recommended for Antigravity)

Add Hexatom as a local stdio MCP server in Antigravity's MCP configuration:

```json
{
  "mcpServers": {
    "hexatome-converter": {
      "command": "npx",
      "args": ["tsx", "agent-tools/hexatome-mcp-server.ts"],
      "cwd": "<ABSOLUTE_PATH_TO_THIS_REPO>"
    }
  }
}
```

Exposed MCP tools:
- `hexatome_inspect_file`: Inspect `.mdb`, `.sqlite`, `.xlsx`, `.csv`, or `.rtf` to list table/sheet names, exact row counts, columns, and sample rows.
- `hexatome_convert_text`: Deterministically convert a raw RTF or legacy string and return clean Unicode, font table, runs, warnings, and SHA-256 hashes.
- `hexatome_convert_mdb_or_table`: Stream-convert 100,000+ rows from a `.mdb`/`.sqlite`/`.xlsx`/`.csv` table directly to disk (`csv`, `jsonl`, `txt`) plus an `audit_report.json` manifest.
- `hexatome_list_profiles`: List available versioned font mapping profiles and verification coverage.

## Option B: Direct CLI Pipeline (Best for 100,000+ Row `.mdb` Batches)

1. **Inspect tables & columns inside `sample_archive_records.mdb`:**
   ```bash
   npx tsx cli/hexatome-convert.ts ./sample_archive_records.mdb --inspect
   ```

2. **Stream-convert 100,000+ visit rows (chunked, low memory) with custom naming & formats:**
   ```bash
   npx tsx cli/hexatome-convert.ts ./sample_archive_records.mdb \
     --table Visits \
     --id-column VisitID \
     --column Treatment,Notes \
     --profile auto \
     --mode strict \
     --format csv \
     --naming-pattern "{date}_{stem}_{table}.{ext}" \
     --dir-structure by_format \
     --output ./recovered_output
   ```

3. **Verify output:**
   - Check the generated `*_audit_report.json` for `totals.converted`, `totals.warnings`, and `totals.failed`.
   - Spot-check 10–20 rows containing mixed English medicine names + Hindi instructions before importing into any downstream system.

## Option C: Local REST API (`http://127.0.0.1:3000`)

- `GET /api/agent/manifest` — Machine-readable JSON-Schema tool definitions
- `GET /api/openapi.json` — OpenAPI 3.1 specification
- `POST /api/convert/file` (`inspectOnly=true`) — Inspect `.mdb` / `.xlsx` / `.sqlite` schema
- `POST /api/jobs` — Start chunked bulk conversion job with `namingPattern`, `directoryStructure`, `outputFormats`
- `GET /api/jobs/:id` — Poll real-time progress, per-file status, `rowsPerSecond`, `etaSeconds`
- `GET /api/jobs/:id/results?format=zip` — Download configured output bundle (ZIP)
- `GET /api/jobs/:id/report` — Download verifiable audit manifest JSON
