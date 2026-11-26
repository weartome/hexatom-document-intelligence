# Security Architecture & Threat Controls

## 1. Threats Considered
1. **Malicious Document / Macro Execution**: Uploaded `.docx`, `.xlsx`, `.rtf`, or `.html` files containing embedded macros, scripts, external links, or OLE objects.
2. **Archive Attacks (Zip Slip & ZIP Bombs)**: Malicious `.zip` entries using `../` traversal paths or extreme compression ratios.
3. **Cross-Site Scripting (XSS)**: Raw RTF/HTML or converted text injected into HTML preview or exported HTML files.
4. **SQL Injection & Database Mutation**: Uploaded `.sqlite` databases queried with untrusted table names or mutated on disk.
5. **Memory / CPU Exhaustion**: Oversized uploads or runaway API loops freezing the local host.
6. **Sensitive Clinical Data Leakage**: Accidental transmission of medical prescriptions to third-party AI services, analytics, or verbose server logs.

## 2. Controls Implemented
- **Zero External Transmission**: No external LLM/AI SDK is invoked; no analytics or telemetry scripts exist.
- **Upload & Parser Hardening**:
  - Magic-byte container detection (never trusts filename extensions alone).
  - 25 MB single-file upload cap (`multer`) and 5 MB JSON text payload cap (`zod`).
  - Safe ZIP extraction (`extractSafeZipEntries`) inspects both normalized names and raw `unsafeOriginalName` to block `..`, absolute paths, and Windows drive prefixes, plus enforces a 200-file and 50 MB uncompressed cap.
  - HTML tags, `<script>`, and `<style>` blocks are stripped during extraction; exported/preview HTML escapes all `& < > " '` characters (`escapeHtml`).
  - Formulas in `.xlsx`/`.xls` are read as text/cached values and never executed.
- **Read-Only SQLite Handling**: `sql.js` loads uploaded SQLite snapshots into isolated memory buffers only; table names are strictly validated against `sqlite_master` before quoted identifier queries. Source databases on disk are never opened for write.
- **Server Hardening**:
  - Strict `zod` schema validation on all JSON payloads.
  - Filename sanitization via `path.basename` and character allowlist.
  - Security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`).
  - Consistent error envelope with `X-Request-Id` and zero stack traces exposed to clients.
  - Per-IP mutation rate limiting (240 requests/min).
  - No patient names or document text logged to stdout/stderr.
- **Secrets Handling**: No API keys or secrets are stored in client or server source code. `.env` is gitignored; `.env.example` holds placeholder values only.

## 3. Not Covered Yet (Owner Action Before Any Multi-User / Public Deployment)
- Authentication / RBAC / TLS termination: Intended for local loopback (`127.0.0.1`) private use in v1. If ever exposed beyond loopback, add TLS, authentication, authorization, and independent penetration testing.
