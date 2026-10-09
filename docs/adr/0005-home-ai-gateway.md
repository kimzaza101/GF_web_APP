# ADR-0005: Home AI Gateway architecture and security boundary

- Status: Accepted for local gateway security; cloud-to-home tunnel superseded by ADR-0006
- Date: 2026-10-08
- Source: `AI_Personal_Secretary_Complete_Blueprint.md`, `AI_Secretary_Execution_Plan_TH.md`

## Context

P07 requires a secure Home AI Gateway that mediates requests between cloud services (such as n8n or NestJS) and a locally running Ollama instance hosting open-weight models. Ollama must never be exposed directly to the public internet on port 11434. The gateway must authenticate requests, validate input shapes, restrict allowed upstream models, handle timeouts, and manage concurrency for single-GPU/CPU home hardware.

## Decisions

1. **Standalone Service with Zero Runtime Dependencies:**
   Implement `infra/home-ai-gateway` using Node.js 24 ESM without external runtime dependencies, using standard `node:http`, `node:crypto`, and native `fetch`. This avoids dependency bloat, external package supply-chain risk, and maintains zero write footprint on `C:`.

2. **Loopback Only and No Public Ollama Exposure:**
   The gateway connects exclusively to loopback `http://127.0.0.1:11434`. It listens on loopback `127.0.0.1` by default (port `3002`). Public or cloud access must be established via an authenticated reverse tunnel (e.g., Cloudflare Tunnel or Tailscale) pointing to the gateway port, never by port-forwarding 11434.

3. **Bearer Token Authentication with Timing-Safe Comparison:**
   All inference endpoints (`/v1/chat`, `/v1/models`) require `Authorization: Bearer <GATEWAY_TOKEN>`. Tokens are verified using constant-time `crypto.timingSafeEqual` to eliminate timing side-channel attacks. Requests without a valid token are rejected with HTTP 401.

4. **Model Whitelisting & Upstream Restraint:**
   The gateway restricts the `model` parameter to locally verified and whitelisted models (`qwen2.5-coder:7b`, `qwen3.5:9b`, `qwen3:4b`, `qwen2.5-coder:1.5b`). Requests with arbitrary or unlisted models are rejected (HTTP 400), preventing arbitrary upstream model pulling or execution.

5. **Concurrency and Busy Guard:**
   Because home workstation hardware operates with dedicated VRAM/compute, concurrent inference requests beyond `MAX_CONCURRENT_REQUESTS` (default 1) are rejected immediately with HTTP 429 Too Many Requests and `Retry-After: 3`, protecting local hardware from memory overflow and thrashing.

6. **Hardware Compatibility and CPU Fallback:**
   GPU placement is left to Ollama by default; `OLLAMA_NUM_GPU=0` is an explicit CPU-only fallback. On the RTX 5060 Ti / Blackwell sm_120 host, the installed CUDA runner failed, while the official Ollama 0.35.1 Vulkan backend was verified for full-layer GPU inference. Keep Ollama on loopback and select the tested Vulkan runtime on this host.

7. **Structured Output and Tool Calling Normalization:**
   The gateway accepts standard `tools` and `response_schema` parameters, forwarding them to Ollama, and normalizes output into standard structured function call envelopes (`create_task`, etc.) for seamless orchestration by n8n and NestJS in P08/P09.

## Consequences

- Direct Ollama port 11434 remains closed to all non-loopback connections.
- Cloud n8n connects to the gateway via HTTPS tunnel with a shared `GATEWAY_TOKEN`.
- Thai instructions with tool calling and structured output are validated with live tests.
- Core NestJS health and database CRUD remain completely independent of AI Gateway availability.
