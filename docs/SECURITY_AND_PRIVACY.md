# Security & Privacy Architecture

> Threat model, local-first data isolation, input validation controls, `.gitignore` hygiene, and production hardening boundaries for **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Local-First Privacy Guarantee

Hexatom is explicitly engineered for sensitive clinical prescriptions, hospital archives, and legacy government/legal records:

- **Zero External AI Calls**: The conversion engine (`converter/`) runs 100% deterministically on the local CPU. `GET /api/health` explicitly reports `localOnly: true` and `externalAiEnabled: false`.
- **Zero Telemetry or Analytics**: No third-party tracking scripts, crash reporters, or background beacons exist anywhere in `src/` or `server.ts`.
- **No Persistent Disk Writes of User Documents**: Uploaded files are processed in bounded Node.js memory buffers (`multer.memoryStorage()`), and session history / review queue state live strictly in bounded in-memory maps (`MAX_HISTORY_ITEMS = 40`). Clearing history (`DELETE /api/history`) or restarting the server immediately erases all session data.
- **Read-Only Database Access**: Both Node.js (`sql.js`, `mdb-reader`) and Python (`engine/database_parser.py` via `sqlite3.connect("file:...?mode=ro", uri=True)`) open legacy databases strictly in read-only mode so original clinical archives can never be mutated.
- **Zero Real Patient Data in Repository**: Every built-in fixture in [`fixtures/samples.ts`](../fixtures/samples.ts) and [`tests/`](../tests/) uses clearly labeled synthetic, de-identified test strings (`SYNTHETIC PRESCRIPTION FIXTURE (DE-IDENTIFIED)`).

---

## 2. Threat Model & Implemented Controls

| Threat Vector | Implemented Control | Verified Location |
| :--- | :--- | :--- |
| **Oversized Upload DoS** | Multer caps uploads at `250 MB` per file and `50` files per batch; JSON text payloads capped at `5 MB` (`MAX_TEXT_CHARS`) and `10 MB` Express body limit | [`server.ts`](../server.ts) (`L30–L39`, `L204`, `L768`) |
| **Malformed / Injection Input** | Strict `zod` schema validation on `/api/detect`, `/api/convert/text`, `/api/export`, `/api/jobs` (`columnMappings`), and `/api/review-queue/:id/decision` | [`server.ts`](../server.ts) (`L41–L110`, `L538–L554`) |
| **SQL Identifier Injection** | Python SQLite parser validates requested table names against live `sqlite_master` catalog before quoting identifiers | [`engine/database_parser.py`](../engine/database_parser.py) |
| **Zip Slip / Path Traversal** | ZIP extraction rejects `..` segments and absolute paths; batch output naming patterns (`resolveBatchOutputPath`) sanitize filenames and strip traversal sequences | [`converter/parsers/format-adapters.ts`](../converter/parsers/format-adapters.ts), [`converter/batch/batch-runner.ts`](../converter/batch/batch-runner.ts), [`server.ts`](../server.ts) (`sanitizeFilename`) |
| **XSS / Raw HTML Injection** | React renders text safely without `dangerouslySetInnerHTML`; HTML exports escape all characters through `escapeHtml()` in `buildSafeHtmlPreview()` | [`converter/normalization/cleanup.ts`](../converter/normalization/cleanup.ts) |
| **Runaway API Abuse** | Per-IP sliding-window mutation rate limiter (`240` non-GET requests per minute on `/api/*`, returning HTTP `429 RATE_LIMITED`) | [`server.ts`](../server.ts) (`L207–L224`) |
| **Information Leakage on Error** | Centralized Express error handler suppresses stack traces and attaches a per-request hex `X-Request-Id` | [`server.ts`](../server.ts) (`L194–L202`, `L767–L778`) |
| **MIME Sniffing & Browser APIs** | Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()` | [`server.ts`](../server.ts) (`L197–L200`) |

---

## 3. Secrets & Repository Hygiene

1. **No Secrets in Client Code**: Neither `src/` nor `converter/` embeds API keys, tokens, or credentials.
2. **`.gitignore` Coverage**: [`.gitignore`](../.gitignore) ignores `node_modules/`, `build/`, `dist/`, `coverage/`, `.DS_Store`, `*.log`, and `.env*` while explicitly allowing `!.env.example`.
3. **`.env.example` Policy**: Contains fake placeholder values only (`MY_GEMINI_API_KEY`, `MY_APP_URL`). Never commit `.env` or production database dumps.
4. **Proprietary Font Licensing**: Proprietary `.ttf` font binaries (such as commercial DevLys or Kruti Dev fonts) are **never** bundled in this repository. Only clean-room MIT-licensed glyph mapping tables are included in [`converter/mappings/profiles.ts`](../converter/mappings/profiles.ts).

---

## 4. Current Verified State vs. Multi-User Production Requirements

Hexatom is currently designed for **single-workstation local deployment**. Before deploying on a shared network or hospital intranet, implement the following production controls:

| Control Area | Current Verified State | Required for Multi-User / Network Deployment |
| :--- | :--- | :--- |
| **Network Binding** | Listens on `HOST` (default `0.0.0.0`) over HTTP | Bind to `127.0.0.1` behind a TLS-terminating reverse proxy (HTTPS + HSTS) |
| **Authentication & RBAC** | None (local single-operator workbench) | Add SSO/OIDC authentication, session cookies (`HttpOnly`, `Secure`, `SameSite=Lax`), and role checks for Review Queue approvals |
| **Audit Persistence** | Bounded in-memory session arrays (`40` items) | Persist immutable audit logs and review decisions to an encrypted database with retention policies |
| **CSP Header** | Standard security headers enabled (`nosniff`, `Referrer-Policy`, `Permissions-Policy`) | Add strict `Content-Security-Policy` (`default-src 'self'; frame-ancestors 'none'`) tuned for your static production host |
| **Dependency Audits** | Core engine uses pinned TypeScript/npm packages | Run `npm audit` and Python safety checks in CI on every PR |

---

## 5. Responsible Disclosure

If you discover a security vulnerability (such as a parser crash on crafted RTF/MDB input, path traversal bypass, or XSS in HTML exports):
1. Do **not** open a public issue containing exploit payloads or real patient data.
2. Report privately to the maintainer (see [Founder & Maintainer Contacts](../README.md#12-contributors-founder--ecosystem-attribution)) with a minimal synthetic reproduction file.
