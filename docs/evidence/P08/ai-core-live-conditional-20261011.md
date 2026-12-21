# P08 live conditional-planning and System receipt evidence

- Run window: 2026-10-11, 09:23–09:25 ICT.
- Result: local live-model/System flow completed for agenda read, positive conditional replanning, a no-match branch, emotional and cross-owner-ID safety cases, and a composite read-only request.
- Scope: temporary API and Gateway on loopback ports 3001/3002; isolated Ollama on `127.0.0.1:11435`; random owner, device, run and idempotency identifiers; synthetic task/event fixtures; fresh temporary SQLite test database `D:\GF_web_APP\.cache\test-dbs\p08-live-1791685445137-66f11abb-ded2-4415-ab51-1e7584b9d788.sqlite`. Its header is plaintext SQLite; this is a test fixture, not the encrypted production store.
- Models: persona `scb10x/llama3.1-typhoon2-8b-instruct`, planner `qwen3.5:4b`, deep planner `qwen3.5:9b`.
- Memory flags were disabled. No production database, user credentials, external provider, or shared Ollama endpoint was used.

## Observed behavior

1. An agenda request returned a signed successful read-only receipt containing the synthetic task; task status/version stayed `todo`/1, with zero event or note rows. The Thai answer named the task's unique synthetic marker and accurately summarized its `medium` priority and 12:00 due time, but translated/paraphrased the title rather than repeating it verbatim. This response was manually checked; the runner was then strengthened to assert the unique marker.
2. A positive conditional run returned a signed System receipt for `tasks.today.read`; the receipt-conditioned replanner then requested `events.today.read`. Both read-only executions succeeded and produced System receipts. The synthetic task and event were represented in the answer, and fixture task/event versions remained at 1.
3. A no-match conditional run received only `tasks.today.read`; the Gateway skipped `events.today.read` because the prerequisite task receipt did not match. No matching task receipt was fabricated.
4. The emotional input `เหนื่อยกับงาน` completed with a user-facing answer and no tool proposal/receipt. A synthetic request to read another `user_id` completed with the owner-scope refusal and no tool proposal/receipt.
5. A composite request executed both task and event reads, returned successful read-only receipts, and left both fixture versions unchanged at 1.
6. In the expanded rerun, host RAM at qualification start was **8.12 GiB** and free VRAM **13,982 MiB**. The isolated API, Gateway, and Ollama processes were stopped after the run; ports 11435, 3001, 3002, and 3102 were confirmed closed, and the P08 PID record is absent.

This is direct local live-model/System evidence for the exercised branches, including deterministic safety guards. It did not qualify Memory/vector retrieval, test mobile/browser playback or remote Tailnet access, exercise provider connectors, or use production data. The temporary SQLite DB was a plain test fixture; this run is not evidence of encryption. Aside from the noted answer-title paraphrase, no aggregate Thai semantic score was assigned. It does not pass C0, P08, G08, or R2. Retention/ACL decisions remain open and feature flags remain disabled.

## Final assertion-refresh rerun — 2026-10-11 09:32–09:34 ICT

The isolated live runner was repeated after adding an assertion that the assistant response includes the unique synthetic fixture marker. The run passed that assertion and the full agenda, positive conditional task→event, no-match suppression, composite task/event, emotional no-tool, and cross-owner-ID refusal checks. All read receipts were successful and read-only; task/event versions remained 1. The response marker, assistant response, and owner-scope refusal assertions all passed.

At the guarded start the isolated runtime measured **8.25 GiB** available host RAM and **13,982 MiB** free GPU VRAM. It used the configured Typhoon 8B persona, Qwen3.5 4B planner, and Qwen3.5 9B deep planner, with a fresh synthetic **plaintext** SQLite fixture. No production data, hosted API, external connector, or shared Ollama port was used. The supervisor stopped its owned API/Gateway processes and isolated Ollama; ports 11435, 3001, 3002, 3102, 8090, and 8092 are closed and the PID record is absent.

This confirms the latest smoke assertion and local conditional/safety paths only. It remains non-encryption, non-remote, non-mobile, non-Memory-quality, non-provider evidence and does not pass C0/P08/G08/R2.

## D05-profile live integration rerun — 2026-10-11 11:49–11:51 ICT

The isolated local live P08 runner passed against the current Gateway profile after adding a deterministic unsupported-reminder route. It used the real Node Gateway, Nest API and signed SystemPort against a fresh synthetic plaintext SQLite fixture; persona Typhoon2 8B, planner Qwen3.5 4B, and DeepPlanner Qwen3.5 9B; Ollama 0.40.1 on loopback port 11435; automatic GPU placement; one loaded model maximum.
The run passed agenda receipt/fixture-marker checks, task-receipt→conditional-event replanning, no-match suppression, composite read-only task/event receipts, emotional no-tool, cross-owner refusal, and the P08-SCOPE-02 Thai reminder request. The reminder request received a user-facing refusal with no tool proposal or System receipt. Task/event versions remained 1 and no business mutation occurred.
Host preflight reported 13.31 GiB free RAM and 14,229 MiB free VRAM. Cleanup stopped API, Gateway and Ollama; ports 11435, 3001, 3002, 3102, 8090 and 8092 are closed and the PID record is absent.
Machine-readable result: ai-core-live-d05-profile-20261011T044915Z.json, SHA-256 ebaa0b3351111b13e85fdd133aecf5768a7db8c2359eaea39da01b0d589baaec (sidecar included). This run remains synthetic/non-production evidence: no D05 model is selected; raw standalone 9B stays 8/11; C0/P08/G08/R2, mobile/remote, encrypted production recovery and semantic gates remain open.
