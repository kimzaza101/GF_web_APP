# P05 / G05 progress report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P05 **IN PROGRESS**; G05 **BLOCKED**.
- Entry gate: G04 is passed; see `docs/evidence/P04/report.md`.
- Branch: `codex/p05-live2d-loader`.
- Scope completed so far: current asset-tree inspection, repeatable manifest preflight, current-state documentation and handoff update.

## Current asset state

- Current model root: `model/sparks.model3.json`, Cubism manifest version 3.
- Manifest references the moc, two texture PNGs, physics/display-info files, 12 expressions, and two distinct motion files.
- Every referenced path exists with exact casing and non-zero size; both referenced texture files have valid PNG signatures.
- The manifest's `LipSync` group contains zero parameter IDs.
- The historical P00 asset table in `docs/asset-inventory.md` records the earlier Chinese filenames. Commit `07f4e27` migrated the current asset paths/manifest to English filenames; the original motion count remains two.

## Checks

| Command | Result | What it proves |
|---|---|---|
| `npm run check:live2d:assets` | PASS (exit 0) | Manifest structure and referenced-file existence/casing/PNG signatures only |
| `rg --files -uu -g "live2dcubismcore.js" -g "live2dcubismcore.min.js" -g "live2dcubismcore.d.ts" -g "!.git/**" .` | No matches (exit 1) | No SDK/Core files are present in the workspace |
| `D:\Live2D Cubism 5.3\CubismEditor5.exe` file metadata | `Live2D Cubism Editor 5.3`, version `5.3.04` | The installed application is the model editor, not the Cubism Web SDK/Core runtime; targeted file search in this folder and `D:\forzip` found no Core/runtime files |
| `npm run ci` | PASS (exit 0); 64 tests passed | Repository format, lint, typecheck, production builds, unit/contract tests, and API health smoke |

The preflight deliberately does not claim SDK compatibility, model rendering, working physics, expression appearance, or motion playback. The official Web SDK includes Cubism Core in its distribution package; Core is not published in the [public samples repository](https://github.com/Live2D/CubismWebSamples). Downloading requires accepting Live2D's license agreements, so this agent did not download or accept terms on the user's behalf. See the official [SDK manual](https://docs.live2d.com/en/cubism-sdk-manual/cubism-sdk-for-web/) and [SDK release license](https://www.live2d.com/en/sdk/license/).

## G05 blockers

1. **Runtime:** `D:\Live2D Cubism 5.3` contains Cubism Editor 5.3.04, but an authorized Cubism SDK for Web/Core package is not available in this workspace or the inspected D: asset folders. Web renderer, physics, expression, motion, resource-cleanup, and Android WebView checks are NOT RUN.
2. **Motion count:** only two distinct motion files are referenced; G05 requires at least three. No third motion or gate amendment is present.
3. **Rights:** model and SDK rights for release/distribution remain unverified. No public-asset release is approved by the current evidence.

## Files changed

- Added `scripts/live2d-assets-preflight.mjs` and root command `check:live2d:assets`.
- Updated `README.md`, `AI_Secretary_Execution_Plan_TH.md`, `docs/agent-handoff.md`, `docs/asset-inventory.md`, `docs/requirements-traceability.md`, and `docs/risk-register.md` to reflect the current asset tree and G05 state.
- Added this P05 progress report.

## Next work

Continue with the SDK-backed loader/debug page and web/Android visual checks once the authorized SDK/Core package is available on D:. Keep G05 blocked until rendering requirements are verified, the motion count reaches three distinct motions (or the user explicitly amends that criterion), and model/SDK rights are established for the intended distribution.
