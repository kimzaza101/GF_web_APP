# Rev4 P12 Node Gateway live health evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **temporary loopback Gateway and Ollama health check passed; no model inference or integrated G08 gate was performed**.

## Run

- Confirmed TCP port 3002 was free, then started `infra/home-ai-gateway/src/server.mjs` temporarily on `127.0.0.1:3002`.
- Called only `GET http://127.0.0.1:3002/health`. Gateway health performs GETs to Ollama `/api/version` and `/api/tags`; no prompt, generation, model load, tool call, or System mutation was sent.
- Result: HTTP 200, Gateway `ok`, Ollama `connected`, and configured default model was present in Ollama's tag list. Only a model count of 15 was retained; model names were not copied into this report.
- Stopped the temporary Gateway process immediately after the read-only probe.

## Limits

- The Gateway started with default local configuration and no Gateway bearer token; its health route is unauthenticated. The default model being present does **not** select or qualify that model for D05.
- No System API was connected, and no authenticated run, live model request, agenda tool, audio, overlay, or mobile call was attempted. G08 and G12 remain **NOT PASSED**.
