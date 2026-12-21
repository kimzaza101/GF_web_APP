# P08 resource-guard cancellation harness check — 2026-10-13 01:48 ICT

- Made the isolated live runner import-safe and exported its cancellation helper so the safety behavior can be tested without starting services or loading a model.
- Added `scripts/rev4-p08-live-harness.test.mjs` to the root test list. Its two synthetic tests verify that a resource-guard cancel sends `POST /runs/{id}/cancel`, and that a failed cancel records only a sanitized error name/status rather than a message or response body.
- `node --test scripts/rev4-p08-live-harness.test.mjs`: **2/2 passed**. Syntax, ESLint, Prettier, and `package.json` JSON validation passed.
- This validates the helper in isolation. A real resource-reserve trip through a live P08 run and System API remains unverified; full 9B-at-8K acceptance still requires at least 10 GiB free RAM at preflight.
