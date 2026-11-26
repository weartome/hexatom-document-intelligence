# Architectural Decisions

## D1 Single Authoritative Conversion Engine in TypeScript / Node.js (2026-11-25)
Decision: Implement the core conversion engine (`converter/`) once in strict TypeScript running on Node.js, and invoke that single engine from the Express REST API (`server.ts`), the CLI (`cli/hexatome-convert.ts`), and the web UI (via `/api/*`). Provide a thin zero-dependency Python HTTP client (`sdk/python/hexatome_client.py`) for Python workflows and AI agents.
Alternatives: Building a separate Python FastAPI backend alongside the Node/Vite container runtime, or duplicating the conversion logic in both Python and TypeScript.
Reason: The AI Studio Build runtime serves the full-stack application through Node.js (`server.ts` on port 3000) and requires a single authoritative engine ("Do not create three different converters"). Running one TypeScript engine ensures byte-for-byte deterministic parity across Web, REST API, CLI, and downstream Python clients while keeping local Windows/Linux/Cloud Run deployment simple.

## D2 Separate Versioned Mapping Tables for Kruti Dev 010, DevLys 010, and DevLys 020 (2026-11-25)
Decision: Store legacy font mapping profiles as separate versioned data definitions under `converter/mappings/profiles/`, keeping `kruti-dev-010`, `devlys-010`, and `devlys-020` distinct with explicit verification status (`verified-core` vs `provisional-variant`), provenance notes, and known glyph discrepancies.
Alternatives: Using one merged hardcoded regex table and claiming 100% compatibility across all Remington fonts.
Reason: Research confirms DevLys 010 and DevLys 020 share core Remington code slots while differing from Kruti Dev 010 on specific extended slots and punctuation. Keeping profiles explicit and versioned allows transparent ambiguity comparison and incremental verified updates without silent clinical corruption.

## D3 Read-Only In-Memory SQLite Inspection via sql.js (2026-11-25)
Decision: Use `sql.js` (WebAssembly SQLite) to open uploaded `.sqlite`/`.db` snapshots in read-only memory buffers rather than modifying files on disk.
Alternatives: Native `better-sqlite3` C++ addon or shelling out to `sqlite3` CLI.
Reason: Zero native compilation failures across Windows/Linux, guaranteed non-destructive read-only extraction (never writes back to clinic databases), and zero command-injection surface.

## D4 Zero External AI Calls in Deterministic Conversion Core (2026-11-25)
Decision: Perform all parsing, encoding detection, legacy Devanagari decoding, and normalization deterministically on the local server with zero LLM calls and zero third-party telemetry.
Alternatives: Sending raw RTF or unclear Hindi fragments to an external LLM API to "guess" text.
Reason: Medical prescription recovery demands deterministic reproducibility, strict privacy, and zero hallucinated characters. Uncertain segments are flagged and routed to the human Review Queue instead.

## D5 Open-Source Dependency Licenses (2026-11-25)
Decision: Use permissively licensed open-source packages: React (MIT), Express (MIT), Vite (MIT), Tailwind CSS (MIT), Lucide Icons (ISC), Zod (MIT), Multer (MIT), Mammoth (BSD-2-Clause), JSZip (MIT/GPLv3 dual — used under MIT), SheetJS/xlsx (Apache-2.0), sql.js (MIT), Google Fonts `Plus Jakarta Sans`, `DM Sans`, `Noto Sans Devanagari`, `JetBrains Mono` (SIL Open Font License 1.1).
Alternatives: Proprietary font binaries or commercial conversion SDKs.
Reason: Legally clean for private and commercial clinical/archival use; zero proprietary DevLys/Kruti Dev font binaries are bundled in the repository.
