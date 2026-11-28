# Testing & Verification Report

This report records actual test runs executed inside the workspace for **`hexatom-document-intelligence` v1.0.0**. No check is marked PASS unless executed and observed.

## 1. Automated Test Suite (86 / 86 Passing)

### TypeScript Unit & API Integration Suite (82 / 82 PASS)
Command executed:
```bash
npm test
```
Result: **PASS — 82/82 passed, 0 failed, 0 skipped**

| Suite | Coverage Highlights | Status |
| :--- | :--- | :--- |
| `tests/rtf-parser.test.ts` | Empty/non-RTF, header-only RTF, nested group state restore, escaped braces/par/line/tab, Windows-1252 `\'hh` hex escapes, signed 16-bit `\uN` + `\ucN` fallback + surrogate pairs, `\binN` & `\*` ignorable skip, `\fldrslt` visible field preservation, malformed/truncated RTF recovery, large RTF throughput. | PASS |
| `tests/legacy-hindi-and-global.test.ts` | DevLys 020 dosing phrases (`सुबह में खाली पेट`, `एक गोली दिन मेदोबार`, `दिन मेतीन बार`, `रात मेंखानेकेबाद`), short-i matra reordering across consonant clusters, Reph (`Z`) & `ई` vowel reordering, Kruti Dev 010 vs DevLys 010 glyph differences, already-Unicode pass-through, non-destructive unknown character preservation, Myanmar Zawgyi vs Unicode, unsupported Chanakya/Preeti honest warnings. | PASS |
| `tests/medical-fixture.test.ts` | Prescription integrity invariants on the de-identified mixed-font clinical RTF: exact English medicine names (`TAB THYROX-25`, `TAB CEPOBUZZ-200 (PHARMAXIA)`, `TAB DOLOPAR-500`, `PANTOP-LS BD`, `TAB BILANTA-M`), Wingdings dosage markers (`0-----0`, `0--0--0`, `O`, `OO`) flagged without corruption, format-only cluster split, embedded `\uN` Unicode (`सुरक्षित`), zero leaked RTF tokens, SHA-256 provenance. | PASS |
| `tests/formats-batch-and-api.test.ts` | UTF-8 BOM / UTF-16 LE / Win-1252 detection; mixed-encoding CSV cell-level handling; XLSX multi-sheet ingestion & 7 export formats; read-only SQLite table/column extraction; Zip-Slip path traversal rejection; honest unsupported status for PDF; bounded performance benchmark (2,000 CSV records); live Express REST API (`/api/health`, `/api/mappings`, `/api/convert/text`, `/api/agent/manifest`, `/api/agent/skill`, `/api/jobs`, structured CSV/JSON/ZIP exports, 400 validation errors). | PASS |
| `tests/batch-analytics.test.ts` | Batch integrity analytics, success/warning/failure distribution, error clustering, structured CSV/JSON report export with custom metadata fields. | PASS |
| `tests/batch-container-and-dashboard.test.ts` | Container drop-zone parsing (`.mdb`/`.xlsx`), schema column mapping, batch container runner, and real-time throughput dashboard telemetry. | PASS |
| `tests/batch-metadata-and-preview.test.ts` | UTF-8 BOM RFC-4180 batch metadata CSV export with formula-injection neutralization, 50-line pre-processing preview cap on 75-line documents (`truncated: true`), RTF run preview, and Express integration (`GET /api/jobs/:id/metadata-csv`, `POST /api/jobs/preview`, 404/400 validation). | PASS |
| `tests/tsv-embedded-rtf-and-jspdf.test.ts` | Multi-row pasted Access/Excel TSV with leading orphan RTF tail, embedded multi-line RTF cells (`DevLys 020`), trailing truncated RTF header, English/dates/BP preservation, zero leaked RTF tags, embedded RTF auto-detection, and `jsPDF` Unicode report generation (`%PDF-` header & metadata). | PASS |
| `tests/data-inspector-and-snapshot.test.ts` | RTF brace-balance detection (balanced, unclosed, stray closing, escaped braces), pre-conversion live RTF preview & post-conversion intermediate state JSON payload, section slicing, and Input Snapshot RTF/Devanagari metrics. | PASS |

### Python Read-Only Database Parser Suite (4 / 4 PASS)
Command executed:
```bash
python3 -m unittest discover -s tests -p "test_*.py" -v
```
Result: **PASS — 4/4 passed (`OK`)**

| Suite | Coverage Highlights | Status |
| :--- | :--- | :--- |
| `tests/test_database_parser.py` | Read-only SQLite schema inspection (`mode=ro`), chunked streaming extraction, column mapping to Hexatom pipeline fields, and Access `.mdb` error/diagnostic handling. | PASS |

---

## 2. Typecheck, Production Build & Security Sanitization

| Check | Command | Status | Observed Result |
| :--- | :--- | :--- | :--- |
| TypeScript Typecheck | `npm run lint` (`tsc --noEmit`) | PASS | `0` errors |
| Production Build | `npm run build` (`vite build`) | PASS | Clean bundle built into `dist/` |
| Privacy & Brand Sanitization Scan | Workspace scan across all text files | PASS | `0` private/client/legacy-name hits |
| Secrets Regex Scan | Workspace scan for API keys, private keys, DB credentials | PASS | `0` secret hits |
| Markdown Relative Links Scan | All links in `README.md` & `docs/*.md` | PASS | `0` broken relative links |

---

## 3. Real Browser Verification (Headless Chromium via Playwright)

| Check | Viewport | Status | Observed Result |
| :--- | :--- | :--- | :--- |
| Initial Workbench & Branding | 1440×900 | PASS | `Hexatom` branding, decluttered `Utilities` menu, 7-stage pipeline anchored at bottom, zero horizontal overflow. |
| Clinical TSV + Embedded/Partial RTF Paste | 1440×900 | PASS | English columns, dates (`02-Oct-26`), BP (`130/80`), and medicines preserved verbatim; all DevLys 020 Hindi decoded cleanly (`सुबह में`, `खाली पेट`, `एक गोली दिन मेदोबार`, `दोचम्मच दिन मेंतीन बार`, `दिन में दो बार`); zero leaked RTF control words. |
| Export to PDF (`jsPDF`) | 1440×900 | PASS | Real `.pdf` downloaded (`pasted-input_unicode_report.pdf`, `123,515` bytes, valid `%PDF-` header with Devanagari rendering). |
| Global Keyboard Shortcuts | 1440×900 | PASS | `Ctrl+S` downloads `.txt` with toast; `Ctrl+Shift+H` toggles History and returns to Converter; `?` opens Shortcuts modal & `Esc` closes; `Alt+N` / `Ctrl+N` resets & focuses editor. |
| Temporary Data Inspector (JSON) & Show Input Snapshot | 1440×900 & 390×844 | PASS | Pre-conversion malformed RTF detected unclosed brace (`+1`), post-conversion rendered runs/stages/filter & downloaded `.json`; `Show Input Snapshot` toggled side-by-side raw RTF vs parsed Unicode with 0 mobile overflow and 0 console errors. |
| Light & Dark Modes | 1440×900 | PASS | Both Light and Dark themes render crisp contrast tokens across Converter and Batch Studio. |
| Batch & Excel Workspace | 1440×900 | PASS | Sample CSV batch completes, renders Recharts integrity/status dashboards, schema mapper, and export controls. |
| Mobile Responsive Layout | 390×844 | PASS | Clean single-column stack (`scrollWidth: 390 === clientWidth: 390`, zero overflow). |
| Browser Console Audit | All views | PASS | `Errors: 0, Warnings: 0` (including multi-RTF TSV font tables after composite React key fix). |

---

## 4. Manual Verification Script (For Local Workstation)

1. Run `npm install && cp .env.example .env && npm run dev` and open `http://localhost:3000`.
2. Click **Load Medical RTF Sample** and confirm English drug names, Hindi instructions, Wingdings markers, and the bottom 7-stage Pipeline Audit strip render accurately.
3. Open **Batch & Excel**, upload a copy of a local `.mdb`, `.xlsx`, `.csv`, or `.sqlite` file (never a live production database), map target columns, run batch conversion, and export CSV/JSON/XLSX/ZIP + Audit Report.
4. Confirm in browser DevTools Network tab that zero external third-party AI or telemetry requests are sent.
