# AI Core live profile and gate recheck — 2026-10-12 02:48 ICT

## Live Gateway profile

A read-only `GET http://127.0.0.1:3002/health` returned `status=ok`. Ollama 0.40.1 was connected, there were zero active inferences, and Gateway concurrency was one. The running profile reports:

- Persona: `scb10x/llama3.1-typhoon2-8b-instruct`
- Intent router: `qwen3:1.7b`
- Fast planner: `qwen3.5:4b`
- Deep planner: `qwen3.5:9b`
- Effective contexts: standard **8192**, router **2048**, Memory extraction **4096**
- Vector Memory: disabled; automatic capture: disabled; audio: disabled
- Current embedding profile: `embeddinggemma:latest`, **768 dimensions**

This confirms the running context now matches the owner's 8K direction. The installed `embeddinggemma-2:270m` is not selected by the running profile. The implementation and current index still use the 768-dimensional `embeddinggemma:latest` profile while the plan targets EmbeddingGemma 2; alignment, model pinning, and separate re-index/evaluation remain required before Memory can be enabled. Production Memory flags remain off.

The existing RAG route is bounded Personal Memory retrieval. It does not ingest arbitrary long files or conversation history: Local File Storage keeps opaque bytes, and document parsing, chunking, indexing, source citations, and document-RAG evaluation remain unimplemented. An 8K context plus Personal Memory retrieval therefore does not yet cover long documents.

## Qualification and resource gates

- Latest hash-verified isolated evidence remains composite Gateway **4/4** and hybrid router **80/80** at 8K; standalone Qwen3.5:9B remains **9/11**. D05 is still qualification-only, and no production model is selected. P08 evidence covers synthetic signed reads, receipt-based replanning, injection suppression, safety refusals, and opted-in synthetic Memory. The D05 and P08 artifact sidecars were rechecked and match.
- No new model inference was started: latest post-smoke diagnostics show **7.08 GiB available RAM**, below the **8 GiB** D05 reserve, and **13,651 MiB free VRAM**. API/Gateway, private overlay, encrypted storage, and three fresh backups are healthy. Separate read-only ACL verification passed for all **26** local-data objects and **3** secret files.
- The isolated F5 CUDA synthesis smoke passed at 02:44 ICT; it returned a validated non-silent WAV without fallback and cleaned up its loopback services. This proves synthesis only, not listening quality, Client playback, or lip sync.
- The signed-in Production Owner tab was re-paired with explicit approval. Fresh Notes, Calendar, and Home reads returned empty states without errors; no business data changed. This does not verify session survival across reload or live access-token refresh rotation.
- `adb devices -l` through the configured `E:\AndroidSDK` reports no attached device, so phone install, secure storage, pairing, and playback could not be checked.

## Still not accepted

C0/P08 and G08–G12 remain unaccepted. D05 has no selected production profile. Memory, audio, and document RAG are not enabled for production. Physical Android install/pairing/audio, active service-worker offline restart, backup restore/rollback with recovery-key custody, external-network acceptance, and production deployment/release are open. Real provider connectors remain deferred to the final segment by owner direction.
