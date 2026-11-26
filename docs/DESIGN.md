# Design Specification — Hexatom Universal Document Intelligence

## 1. Visual References (From Knowledge — No External Browsing Needed)
1. **Linear**: 1px hairline borders, crisp single-elevation surfaces, calm low-saturation neutral hierarchy, keyboard-first workspace feel.
2. **VS Code Diff / Overleaf**: Split document panes with monospaced line-numbered source alongside cleanly rendered document output, zero decorative clutter.
3. **Datasette**: Transparent, evidence-first inspection of tables, schemas, and structured records with tabular numerals and clear filtering.
4. **Stripe API Reference**: Calm technical documentation with crisp copyable request/response samples and clean typographic hierarchy.

## 2. Project Profile
**Restrained** (engineering document workbench & clinical data recovery tool).
- CSS transitions only (`150ms–200ms` on opacity, colors, transform). No animation libraries for decorative effects.
- Zero purple gradients, zero glowing blobs, zero emojis, zero pill-badge clutter on static metadata, zero fake telemetry tickers.

## 3. Color Tokens (WCAG AA Checked >= 4.5:1 body, >= 3:1 UI boundaries)
| Token | Light Mode | Dark Mode | Role |
| --- | --- | --- | --- |
| `--bg-canvas` | `#F8F8F6` | `#121413` | 60% primary page canvas |
| `--bg-surface` | `#FFFFFF` | `#191C1A` | 30% structural workbench panels |
| `--bg-subtle` | `#F1F2EE` | `#222623` | Recessed code/toolbar wells |
| `--border-hairline` | `#E0E3DC` | `#2D322E` | 1px panel/table dividers |
| `--text-primary` | `#181B18` | `#ECEEEB` | Primary prose & Devanagari (~15:1 light, ~13:1 dark) |
| `--text-muted` | `#525A54` | `#9CA59E` | Secondary metadata (~6.4:1 light, ~6.8:1 dark) |
| `--accent-primary` | `#1B5E3F` | `#3A9668` | 10% accent: primary CTA, active tabs |
| `--accent-hover` | `#144830` | `#4BAE7C` | Hover state for primary accent |
| `--status-ok` | `#1B6B46` | `#48B07E` | Verified / Completed (paired with text) |
| `--status-warn` | `#945B00` | `#E0A038` | Ambiguous / Review Required (paired with text) |
| `--status-err` | `#B42318` | `#F06A60` | Error / Unsupported (paired with text) |

## 4. Typography
- **Display & UI Headings**: `Plus Jakarta Sans` (weights 500, 600, 700)
- **Body & Devanagari Output**: `DM Sans` paired with `Noto Sans Devanagari` (weights 400, 500, 600, 700) for legible Hindi conjuncts, matras, and medical notes.
- **Source / RTF / Hex / Tabular Data**: `JetBrains Mono` with `font-variant-numeric: tabular-nums`.

## 5. Layout & Density
- Top navigation bar strictly 1 row, 3 zones: Brand wordmark (`Hexatom`), 6 concise single-line views (`Converter`, `Batch`, `Profiles`, `Review`, `History`, `API & CLI`), and concise right controls (EN/HI switch, Light/Dark/System theme switch).
- Converter Workspace: 3-column adaptive workbench on desktop (`>=1280px`) — Left Source Input, Center 7-Stage Pipeline Status, Right Multi-Tab Output & Inspectors; stacks cleanly on tablet and mobile (`360px+`) with zero horizontal overflow.
- Controls: 40–44px height, `rounded-md` (6px) or `rounded-sm` (2px), never giant pill shapes.

## 6. What We Deliberately Do Not Do
- No marketing hero banner or fake conversion percentages.
- No nested cards inside cards.
- No emojis in UI labels, warnings, or buttons.
- No auto-correcting medical drug names or fabricating missing spaces.
