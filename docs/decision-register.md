# Decision register

Status at P00/P01; unresolved decisions retain their planned entry phase.

| ID | Decision | Status | Rationale / next checkpoint |
|---|---|---|---|
| D01 | Workspace root is `D:\GF_web_APP`; no nested app root | Accepted | Existing documents/assets are already here; Git initialized locally |
| D02 | npm workspaces; Angular 22.2.1, Ionic 9.0.6, Capacitor 8.5.2, NestJS 12.1.2, TypeScript 6.0.3 | Accepted for bootstrap | Registry peers and official compatibility sources checked 2026-10-07; revisit only on dependency change |
| D03 | Static HTTPS client + cloud API + managed Supabase | Proposed | Cloud provider, region, pricing and hosted project remain unselected; decide before deployment |
| D04 | Home-pull Supabase Queue with a local Node-RED consumer; no inbound home route | Accepted by user 2026-10-08; runtime selected 2026-10-08; see ADR-0006 | **G07 PASSED** for hosted synthetic tool-free roundtrip and lifecycle fault checks; NestJS smoke API remains loopback-only. See `docs/evidence/P07/hosted-roundtrip.md`. |
| D05 | Local model selected based on current GPU and Thai tool-calling benchmark | Evaluated / Proposed | Ollama Vulkan GPU inference verified on RTX 5060 Ti (16 GB); candidate benchmark matrix on 14 P08 Thai cases (`qwen2.5-coder:1.5b`, `qwen3:4b`, `qwen2.5-coder:7b`, `qwen3.5:9b`) recorded in `docs/evidence/D05/report.md` and `docs/evidence/D05/benchmark-results.json`. Model profile freeze awaits P08 start. |
| D06 | User default timezone `Asia/Bangkok`, stored per profile | Accepted baseline | Matches workspace client timezone; implement/confirm in P02 |
| D07 | Task date-only uses `due_date`; exact datetime uses `due_at` | Accepted schema baseline | Prevents silent midnight assumptions; freeze before P03 migration |
| D08 | Live2D runtime/asset distribution rights | Local SDK installed; public-release rights open | User-supplied Cubism Web SDK 5-r.5 is used locally from D:; review SDK and model terms for intended distribution before public release |
| D09 | Require at least 3 distinct motions | Accepted / Met | Current model has 9 distinct motion files/groups; G05 passed with web and Android evidence in `docs/evidence/P05/report.md` |
| D10 | Web in-app reminders + Android local reminders; no closed-web push promise | Proposed baseline | Confirm before P10B |
| D11 | Email/password, confirmation and reset policy | Proposed baseline | Requires selected Supabase project/email redirect before P02 |
| D12 | Single API replica and queue consumer with bounded persisted conversation context for V1 | Proposed for user acceptance | P08 proposal: one configured owner, one active run per conversation, ten prior messages (five turns), 8,192-token input ceiling; multi-tenant/multi-replica use requires tenant-partitioned queue authorization and shared run/context design. See ADR-0007. |
| D13 | Owner can delete own chat; logs omit raw context; execution audit metadata retained 30 days | Proposed for user acceptance | P08 proposal: messages remain until owner/account deletion; run result bodies purge after 24 hours, terminal run receipts after seven days, content-free audit metadata after 30 days; backup expiry follows the selected provider policy. See ADR-0007. |
| D14 | User JWT for public CRUD; isolated privileged server operations only where necessary | Accepted security baseline | API must verify JWT; P02/P08 security review and tests still required |
| D15 | Keep all project files, caches, downloads, temporary files, logs and build outputs off C: | Accepted per latest user instruction | Put project outputs on D:, use existing Android SDK on E: read-only; no global install/config write on C: |
| D16 | P04 Calendar interaction | Accepted | Monday-first month grid with selected-day agenda; profile IANA timezone; no third-party calendar package. See ADR-0004. |
| D17 | P04 Notes content rendering | Accepted | Keep Markdown as source text and render via Angular interpolation; no HTML parser or `[innerHTML]`. See ADR-0004. |
| D18 | P08 AI tool rollout order | Accepted scope (2026-10-08) | P08 includes persisted chat/run/status and the first read-only `get_today_agenda` tool slice. Defer write tools until G09A and the write-safety contract pass (P09B); defer Reminders until the P10B schema gate; keep delete tools out of scope. ADR-0007 remains Proposed and P08 remains on hold until explicitly released. |

No cloud project, paid plan, hosting provider, model distribution right, or scope exception has been inferred.
