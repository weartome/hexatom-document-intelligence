# Privacy & Data Handling Policy

## 1. Data Collected & Processed
- Hexatom processes only the text, RTF, spreadsheets, or read-only SQLite snapshots explicitly pasted or uploaded by the local operator during a session.
- Zero user accounts, zero analytics cookies, zero third-party tracking scripts, and zero external AI API transmissions exist.

## 2. Where Data Is Stored
- **During Processing**: Held strictly in local server RAM (`multer.memoryStorage()` and bounded in-memory session lists: max 40 recent conversions, max 50 batch jobs).
- **On Disk**: Uploaded files are NOT written to permanent disk storage by the web server. Only files explicitly downloaded by the user or written by the CLI `--output` flag are saved locally.
- **Original Source Protection**: Uploaded SQLite files are opened strictly in read-only memory (`sql.js`); original clinic databases and files are never modified.

## 3. Retention & Deletion Path
- Operators can clear in-memory session history at any time via **History -> Clear Session History** (`DELETE /api/history`).
- Stopping or restarting the local server immediately clears all in-memory history, batch jobs, and review queue items.

## 4. Clinical & Regulatory Note (DPDP Rules — India)
- When processing real patient records locally, operators must keep the server bound to `127.0.0.1`, keep real patient files out of Git repositories, screenshots, and external services, and obtain legal review before any public or multi-user deployment. This document is technical privacy documentation, not legal advice.
