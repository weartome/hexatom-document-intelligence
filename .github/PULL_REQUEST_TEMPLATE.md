## What Changed
Summarize the change and why it is needed.

## Verification Checklist
- [ ] `npm run lint` (`tsc --noEmit`) passes with zero errors
- [ ] `npm test` (TypeScript unit & API integration tests) passes
- [ ] `python3 -m unittest discover -s tests -p "test_*.py" -v` passes
- [ ] `npm run build` succeeds cleanly
- [ ] Zero private/clinical data, zero real `.mdb`/`.sqlite` dumps, zero `.env` secrets, and zero proprietary `.ttf` binaries added
- [ ] Documentation updated (`README.md` / `docs/`) if public behavior or API contracts changed
