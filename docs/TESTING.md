# Testing & Verification Report

This report records actual test runs executed inside the workspace. No check is marked PASS unless executed and observed.

## 1. Automated Test Suite

Command executed:
```bash
npx --yes tsx --test tests/rtf-parser.test.ts tests/legacy-hindi-and-global.test.ts tests/medical-fixture.test.ts tests/formats-batch-and-api.test.ts
```

Last run result: **PASS (26/26 passed, 0 failed, 0 skipped — 3.18 s total)**

| Suite | Tests | Status | Highlights Verified |
| --- | --- | --- | --- |
| `tests/rtf-parser.test.ts` | 10 | PASS | Empty/non-RTF, header-only RTF, nested group state restore, escaped braces/par/line/tab, Windows-1252 `\'hh` hex escapes, signed 16-bit `\uN` + `\ucN` fallback + surrogate pairs, `\binN` & `\*` ignorable skip, `\fldrslt` visible field preservation, malformed/truncated RTF recovery, large RTF throughput (~28 ms). |
| `tests/legacy-hindi-and-global.test.ts` | 8 | PASS | Exact owner DevLys 020 fragments (`सुबह में खाली पेट`, `एक गोली दिन मेदोबार`, `दिन मेतीन बार`, `रात मेंखानेकेबाद`), short-i matra reordering across consonant clusters, reph (`Z`) & `ई` vowel reordering, Kruti Dev 010 vs DevLys 010 glyph differences, already-Unicode Devanagari pass-through, non-destructive unknown character preservation (`unresolvedSegments`), Myanmar Zawgyi vs Unicode + Ambiguous international case, unsupported Chanakya/Preeti honest preservation. |
| `tests/medical-fixture.test.ts` | 1 | PASS | All 10 prescription integrity invariants on the de-identified mixed-font clinical RTF: exact English medicine names (`TAB THYROX-25`, `TAB CEPOBUZZ-200 (PHARMAXIA)`, `TAB DOLOPAR-500`, `PANTOP-LS BD`, `TAB BILANTA-M`), Wingdings dosage markers (`0-----0`, `0--0--0`, `O`, `OO`) flagged without corruption, format-only cluster split (`{\b f}nu` -> `दिन`), embedded `\uN` Unicode (`सुरक्षित`) surviving inside an active `\f3` DevLys 020 run, zero leaked RTF tokens, SHA-256 provenance, Review Queue entries. |
| `tests/formats-batch-and-api.test.ts` | 7 | PASS | UTF-8 BOM / UTF-16 LE / Win-1252 detection; mixed-encoding CSV cell-level handling (DevLys + Unicode Hindi + UTF-8 mojibake in neighboring cells); XLSX multi-sheet ingestion & XLSX/CSV/JSONL/HTML/Audit exports; read-only SQLite table/column extraction; ZIP path traversal (Zip-Slip) rejection & honest unsupported status for PDF/MDB; bounded performance benchmark (**2,000 CSV records converted in 240.3 ms**); live Express REST API integration (`/api/health`, `/api/detect`, `/api/convert/text`, `/api/jobs`, 400 validation errors). |

## 2. Typecheck, Production Build & CLI Check

| Check | Command | Status | Observed Output |
| --- | --- | --- | --- |
| TypeScript Lint | `npm run lint` (`tsc --noEmit`) | PASS | 0 errors |
| Production Build | `npm run build` (`vite build`) | PASS | Clean bundle built into `dist/` |
| CLI End-to-End | `npx --yes tsx cli/hexatome-convert.ts <sample.rtf> --out <out.txt> --report <report.json>` | PASS | Decoded synthetic clinical RTF identically to Web UI and API; wrote UTF-8 text and structured JSON report. |
| Python SDK (`sdk/python`) | Thin stdlib HTTP client | NOT RUN | Python runtime check against local server should be run on the target workstation (`python3 -m pip install -e sdk/python`). |

## 3. Real Browser Verification (Chromium via Playwright)

Two full verification rounds were executed against the live server at `http://localhost:3000`:

| Check | Viewport | Result | Evidence |
| --- | --- | --- | --- |
| Initial Workbench Load | 1440×900 | PASS | Warm off-white canvas, zero console errors, zero horizontal overflow. |
| Synthetic Clinical RTF Conversion | 1440×900 | PASS | All 7 pipeline stages completed (~9–15 ms), exact Hindi + English + Wingdings markers rendered, embedded `\uN` rendered cleanly as `सुरक्षित`, all 6 output tabs aligned on one single row (`top: 291px`). |
| Comparison & Character Inspector | 1440×900 | PASS | Clicked DevLys run row; Character Inspector displayed Unicode code points (`U+0938`), UTF-8 hex bytes (`0xE0 0xA4 0xB8`), and source locator. |
| Dark Mode & Bilingual Hindi UI | 1440×900 | PASS | Toggled `हिन्दी` and Dark theme (`document.documentElement.classList.contains('dark') === true`); crisp warm charcoal palette with readable Devanagari and zero tab wrapping. |
| Batch & Excel Workspace | 1440×900 | PASS | Executed `Run Sample Clinic CSV`; 10 records processed in ~3 ms, progress bar at `100%`, per-cell DevLys decoded, Unicode Hindi preserved (`decoded`), mojibake & symbols flagged (`review required`). |
| Mobile Responsive Layout | 390×844 | PASS | Clean single-column stack, accessible mobile drawer menu, `overflowX: false`. |
| Custom 404 Fallback | 1440×900 | PASS | Navigated to `/non-existent-route`; rendered `404 — Page not found` with working return button. |
| Browser Console & Network | All rounds | PASS | 0 console errors, 0 console warnings. |

## 4. Manual Test Script (For Local Workstation Verification)

1. Start the server (`npm run dev` or `scripts/start-windows.bat`) and open `http://localhost:3000`.
2. Click **Load Medical RTF Sample** and confirm English medicine names, Hindi instructions, and Wingdings markers match expected outputs.
3. Open **Batch & Excel**, upload a real local `.xlsx` or `.sqlite` copy (never a live production database), pick the target sheet/table and text columns, run batch conversion, and download `.xlsx` + Audit Report.
4. Confirm in browser DevTools Network tab that zero external third-party API requests are sent during conversion.
