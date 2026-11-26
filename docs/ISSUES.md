# Issues Log

Tracked issues discovered during design, implementation, testing, and browser verification.

| ID | Issue | Severity | Status | Fix or Reason Deferred |
| --- | --- | --- | --- | --- |
| I1 | `JSZip.loadAsync` normalizes leading `../` in `file.name`, which initially allowed a Zip-Slip path test entry to bypass a naive `name.includes('../')` check. | high | fixed | Updated `extractSafeZipEntries` in `converter/parsers/format-adapters.ts` to inspect raw `unsafeOriginalName` and path segments (`segments.includes('..')`, drive letters, leading `/`). Verified by unit test #5 passing. |
| I2 | Extended non-ASCII slots (`>0x7F`) in `DevLys 020` cannot be independently verified without an authorized reference glyph chart of the clinic's exact DevLys 020 TTF binary. | medium | open (documented) | Marked `devlys-020` explicitly as `provisional-variant` with automatic review warnings when high bytes appear, and routed uncertain runs to the Human Review Queue. |
| I3 | Proprietary DevLys/Kruti Dev `.ttf` binaries cannot legally be bundled in the repository, so original-font visual preview is unavailable inside the browser. | low | open (by design) | Explicitly labeled `originalFontPreviewAvailable: false` in UI and metadata rather than simulating a fake preview. |
| I4 | Legacy binary `.doc`, Microsoft Access `.mdb`/`.accdb`, and `.pdf` require external OS drivers/tools not bundled in Node runtime. | low | open (by design) | Magic-byte detection returns structured `unsupported` status with clear operator guidance (export to CSV/XLSX/SQLite or RTF/DOCX) instead of corrupting binary data. |
| I5 | Output tab bar in `ConverterWorkbench` wrapped `Warnings (4)` onto a second line on 1440px desktop in Round 1 browser check. | medium | fixed | Shortened tab labels (`Source`, `Extracted`, `JSON`) and switched tablist to single-row `overflow-x-auto`. Verified in Round 2 (`top: 291px` across all 6 tabs). |
| I6 | Synthetic clinical RTF line 5 wrapped `\uN` escape in DevLys-font ASCII parentheses, producing `;सुरक्षितः`. | low | fixed | Removed ASCII parentheses inside `\f3` run while keeping `\uN` directly inside active DevLys 020 run. Verified in Round 2 (`रात मेंखानेकेबाद सुरक्षित`). |
| I7 | Batch completion progress bar appeared mid-transition during fast local CSV jobs in Round 1 capture. | low | fixed | Added ARIA `progressbar` role and immediate `100%` width when `status === 'completed'`. Verified in Round 2 (`aria-valuenow="100"`). |

