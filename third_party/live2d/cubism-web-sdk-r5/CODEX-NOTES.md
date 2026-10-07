# Cubism Web SDK 5-r.5 integration notes

This directory contains the Cubism Framework and TypeScript sample sources selected from the official Live2D Cubism SDK for Web 5-r.5 package. Original copyright and license headers remain in the source files. Refer to `LICENSE.md`, `NOTICE.md`, and the Framework's own license files for the applicable terms.

The downloaded SDK package itself is kept locally at `D:\GF_web_APP\CubismSdkForWeb-5-r.5` and is ignored by Git. In particular, the separately licensed Cubism Core runtime is copied from that local package by `scripts/copy-live2d-core.mjs`; it is not checked into this repository. Users must obtain and accept the official SDK terms themselves.

The upstream sample targets its own TypeScript compiler settings. Its vendored TypeScript files carry `// @ts-nocheck` after their original license headers so that SDK internals do not weaken the app's strict TypeScript checks. Application code remains checked by the repository's normal typecheck and Angular build.

`scripts/prepare-live2d-assets.mjs` copies the repository's model assets and the Framework's WebGL shaders into ignored `apps/client/src/assets/live2d/` output directories before client start/build. Keep all SDK, generated asset, build, and temp paths on D: for this workspace.
