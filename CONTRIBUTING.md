# Contributing to Hexatom Document Intelligence

Thank you for helping preserve legacy global documents as clean, auditable Unicode. We welcome bug fixes, new legacy font/script mapping profiles, format adapters, and test fixtures from contributors worldwide.

---

## Core Engineering Invariants

Before opening a pull request, please review [`docs/AI_AGENT_CONTEXT.md`](./docs/AI_AGENT_CONTEXT.md) and adhere to these non-negotiable rules:

1. **Deterministic & Local-Only**: Conversion logic in `converter/` and `engine/` must never call external LLM APIs or cloud services.
2. **Zero Proprietary Font Binaries**: Never commit commercial `.ttf` / `.otf` font files. Contribute clean-room MIT-licensed glyph mapping tables only.
3. **Zero Private Data**: Every fixture in `fixtures/` and `tests/` must be 100% synthetic and de-identified. Never commit real clinical records, personal names, phone numbers, or real `.mdb`/`.sqlite` dumps.
4. **Honest Evidence**: Never silently guess unsupported fonts or binary formats. Flag ambiguity explicitly so it routes cleanly to the Human Review Queue.

---

## Adding a New Legacy Font or Language Profile

Follow this 4-step workflow to add a new regional/legacy font profile (e.g., Shusha, Chanakya, Preeti, Tamil Bamini, Bengali Bijoy, or Sinhala FM):

1. **Register the Profile**:
   - Add the new profile ID to `LegacyFontProfileId` in [`converter/types.ts`](./converter/types.ts).
   - Register the profile metadata, glyph map, verification tier (`verified-core` or `provisional-variant`), license, and known gaps in [`converter/mappings/profiles.ts`](./converter/mappings/profiles.ts).
2. **Implement Reordering Rules (if visual-to-logical script)**:
   - Place pure transform logic in [`converter/transforms/`](./converter/transforms/) and guard already-valid Unicode codepoints so valid text is never double-converted.
3. **Add Synthetic Fixtures & Automated Tests**:
   - Add synthetic golden test cases (including happy paths, conjunct clusters, already-Unicode pass-through, and unknown-glyph preservation) in [`tests/`](./tests/).
4. **Verify Everything Passes**:
   ```bash
   npm run lint
   npm test
   python3 -m unittest discover -s tests -p "test_*.py" -v
   npm run build
   ```

---

## Local Development Workflow

```bash
git clone https://github.com/pranavsahu005/hexatom-document-intelligence.git
cd hexatom-document-intelligence
npm install
cp .env.example .env
npm run dev
```

Use concise commit messages in the format `type: what changed and why` (for example: `feat: add Preeti Nepali glyph map and regression tests`).

---

## Code of Conduct

Participation in this project is governed by our [Code of Conduct](./CODE_OF_CONDUCT.md).
