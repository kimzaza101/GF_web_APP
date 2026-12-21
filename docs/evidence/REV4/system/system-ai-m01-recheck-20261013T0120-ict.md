# System and AI Core recheck — 2026-10-13 01:20 ICT

Machine snapshot and SHA-256: [JSON](system-ai-m01-recheck-20261013T0120-ict.json), [sidecar](system-ai-m01-recheck-20261013T0120-ict.json.sha256).

## Current checks

- API and Node Gateway respond; private overlay is online. Encrypted storage is healthy, with seven fresh backups.
- Available RAM: 8.79 GiB; free VRAM: 13,305 MiB; D: free space: 9.45 GiB (minimum 5 GiB). TTS is unreachable while Audio is disabled.
- Root CI last passed 405/405 at 00:43 ICT; latest focused results: C0/System 35/35, C0/AI Core 27/27, Document RAG 4/4. These do not freeze C0/P08 or close device, restore, privacy, or release gates.
- Phone check after connection: zero ADB devices and no physical Android/MTP/HONOR/ADB PnP entry. The USB audio interface shown as iSUPER GAME LINK is an audio device; spacedesk Android Control is virtual.

## Exact EmbeddingGemma 2 probe

llama.cpp b11574/Vulkan loaded the local Q8 GGUF. A test-only loopback adapter called /v1/embeddings; it did not change application or production config. Native output was 768D; the 512D profile used the documented MRL prefix plus L2 renormalization.

| Profile | Recall@5 | Positive top-1 | Wrong-memory queries | Empty negatives |
| --- | ---: | ---: | ---: | ---: |
| 512D at 0.35 | 17/19 | 15/17 | 5 | 1/4 |
| 512D at 0.42 | 17/19 | 15/17 | 5 | 1/4 |
| 768D at 0.42 | 17/19 | 15/17 | 5 | 1/4 |

The candidate misses the synthetic retrieval target and remains unselected. It completed without OOM after an 8 GiB free-RAM preflight, but exact per-process Vulkan VRAM and full-system co-residency were not observable here. See the [full M01 report](../../R2/memory-m01-evaluation-20261009.md) and three hash-verified artifacts linked there.

## Cleanup and remaining gates

The test servers are stopped. Automatic approval review rejected removal of the 123,403,430-byte task-created cache folder; no alternate deletion route was attempted. A temporary PID marker also remains. Open gates include phone/ADB acceptance, D19 retrieval/privacy/deletion review, production embedding integration, R2 current-source restore and independent key custody, offline PWA restart, Audio playback/lip sync, C0/P08 final acceptance, and connectors as the user's final-segment instruction.