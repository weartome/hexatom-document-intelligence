# Design System & Visual Tokens

> Complete visual specification extracted directly from [`src/index.css`](../src/index.css) and [`index.html`](../index.html) for **Hexatom Universal Document Intelligence**.
> Return to [Master README](../README.md).

---

## 1. Aesthetic Direction & Profile

- **Design Profile**: **Restrained** (Clinical / Archival Precision Workbench).
- **Philosophy**: High-legibility, warm paper-neutral surfaces in Light mode and warm graphite surfaces in Dark mode, paired with a single disciplined botanical emerald accent (`#1B5E3F` / `#3A9668`) and high-contrast semantic status tones.
- **Deliberate Restraints**:
  - Zero decorative gradients, neon glows, or floating blobs.
  - Zero pill-badge clutter on dense tables and provenance strips.
  - Zero emojis in UI controls, labels, or diagnostics.
  - Strictly respects `prefers-reduced-motion: reduce`.

---

## 2. Color Palette Tokens

Defined as semantic CSS custom properties in [`src/index.css`](../src/index.css) (`:root` and `.dark`) with pre-first-paint theme bootstrapping in [`index.html`](../index.html):

| Token Variable | Light Mode Hex | Dark Mode Hex | Role & Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F8F8F6` | `#121413` | Main viewport background canvas |
| `--bg-surface` | `#FFFFFF` | `#191C1A` | Primary elevated workspace cards, header, footer |
| `--bg-subtle` | `#F1F2EE` | `#222623` | Segmented controls, table headers, hover fills, filename chips |
| `--border-hairline` | `#E0E3DC` | `#2D322E` | Crisp 1px structural dividers and card outlines |
| `--text-primary` | `#181B18` | `#ECEEEB` | Primary headings, labels, converted Unicode body |
| `--text-muted` | `#525A54` | `#9CA59E` | Secondary descriptions, timestamps, table metadata |
| `--accent-primary` | `#1B5E3F` | `#3A9668` | Primary CTA buttons, active navigation underline, active output tab |
| `--accent-hover` | `#144830` | `#4BAE7C` | Primary interactive hover state |
| `--status-ok` | `#1B6B46` | `#48B07E` | Completed stages, decoded runs, clean batch success |
| `--status-warn` | `#945B00` | `#E0A038` | Review-required flags, ambiguous runs, Wingdings symbol alerts |
| `--status-err` | `#B42318` | `#F06A60` | Failed files, unsupported formats, validation alerts |

---

## 3. Typography System

Loaded via Google Fonts (`display=swap`) in [`index.html`](../index.html) and mapped in [`src/index.css`](../src/index.css):

| Role | Font Family | Weights | Usage & Properties |
| :--- | :--- | :--- | :--- |
| **Display & Headings** | `Plus Jakarta Sans` | `500`, `600`, `700` | Brand wordmark, page `h1` (`20px`), section `h2` (`14px`) |
| **UI & Body Copy** | `DM Sans` | `400`–`700` | Controls, descriptions, navigation (`line-height: 1.5`) |
| **Indic / Unicode Output** | `Noto Sans Devanagari` | `400`, `500`, `600`, `700` | Clean Unicode reading pane & run comparator (`.font-devanagari`, `line-height: 1.75` to prevent matra/vowel clipping) |
| **Forensic Code & Data** | `JetBrains Mono` | `400`, `500`, `600` | Raw RTF source, SHA-256 hashes, code points (`U+XXXX`), UTF-8 bytes, tabular metrics (`font-variant-numeric: tabular-nums`) |

---

## 4. Spacing, Radii & Elevation

- **Container Max Width**: `1440px` centered (`max-w-[1440px] mx-auto px-4 sm:px-6`).
- **Primary Workbench Grid**: `grid-cols-1 lg:grid-cols-12 gap-5` (`Source Input`: 5 cols, `Conversion Output`: 7 cols), followed by a full-width bottom `Pipeline Stages` horizontal strip (`xl:grid-cols-7`).
- **Control Heights**:
  - Primary actions (`Convert Document`, `Clear`): `44px` (`h-11`) for accessible touch targets.
  - Selects & standard buttons: `40px` (`h-10`).
  - Compact toolbar & tab controls: `32px` (`h-8`).
- **Border Radii**: Disciplined architectural corners (`rounded-xs` `2px`, `rounded-sm` `4px`, `rounded-md` `6px`).
- **Elevation**: Subtle hairline borders (`1px solid var(--border-hairline)`) + ultra-light `shadow-[0_1px_2px_rgba(0,0,0,0.03)]` on primary cards; zero heavy drop shadows in Dark mode.

---

## 5. Responsive Breakpoints & Accessibility

- **Verified Viewports**: Mobile (`390x844`), Tablet (`768px`), Desktop (`1280x900`, `1440x900`).
- **Navigation Reflow**: Inline single-row primary nav on `lg:` (`>= 1024px`); accessible slide-down drawer on `< 1024px` with `aria-expanded`, `Escape`-to-close handler, and `44px` full-width touch targets.
- **Landmarks & Semantics**: `<header>`, `<nav aria-label>`, `<main>`, `<section aria-label>`, `role="tablist"` / `role="tab"`, `role="alert"`, `role="status"`, and `<footer>`.
- **Theme Persistence**: Three-state preference (`system`, `light`, `dark`) saved to `localStorage['hexatome_theme']` and applied synchronously in `<head>` before React mounts to eliminate light/dark flash.
