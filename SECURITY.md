# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.x` | Supported with active security fixes |
| `< 1.0` | Unsupported |

## Local-First Security Architecture

**Hexatom Document Intelligence** is engineered as a **local-first, offline-capable** conversion studio:

- **Zero External AI Calls**: No document contents are transmitted to external LLMs, cloud APIs, or telemetry endpoints.
- **Read-Only Database Access**: Microsoft Access (`.mdb`/`.accdb`) and SQLite (`.sqlite`/`.db`) files are opened strictly in read-only memory or `mode=ro` URIs and are never mutated.
- **Bounded Memory & Path Hygiene**: File uploads are capped at `250 MB` (`50` files per batch), filenames are sanitized, ZIP archives reject Zip-Slip path traversal (`..`), HTML exports escape all untrusted text, and all mutation endpoints enforce Zod schema validation and per-IP rate limiting.

For the full threat model and production deployment hardening checklist, see [`docs/SECURITY_AND_PRIVACY.md`](./docs/SECURITY_AND_PRIVACY.md).

## Reporting a Vulnerability

If you discover a security vulnerability (for example: parser crash on crafted RTF/MDB input, path traversal bypass, SQL identifier injection, or XSS in exported HTML):

1. **Do not** disclose the vulnerability in a public GitHub issue or attach real patient/private records.
2. Open a private security advisory via the **GitHub Security Advisories** tab on [`pranavsahu005/hexatom-document-intelligence`](https://github.com/pranavsahu005/hexatom-document-intelligence/security/advisories/new) or contact the maintainer privately via [LinkedIn](https://www.linkedin.com/in/pranav-sahu-bb86b8234).
3. Include a minimal **synthetic, de-identified** reproduction file, expected behavior, and observed behavior.
4. We aim to acknowledge reports within 72 hours and ship a verified fix with a regression test.
