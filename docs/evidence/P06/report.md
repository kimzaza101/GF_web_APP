# P06 / CharacterController completion report

- Date: 2026-10-08 (Asia/Bangkok)
- Implementation status: complete for P06.
- Gate status: **G06 PASSED** against the written acceptance criteria in `AI_Secretary_Execution_Plan_TH.md`.
- Branch: `codex/p05-live2d-loader`.
- Entry authorization: the user directly instructed me to proceed to P06 after checking G05. This was a phase-sequencing amendment only; G05 remains **BLOCKED**.

## Delivered

- Added the `CharacterController` contract with `Emotion` and `CharacterCommand` types.
- Added `CharacterControllerService` as the caller-facing SDK boundary. The service owns model loading, emotion/motion mapping, speaking/request state, fallback, lifecycle, and diagnostics.
- Restricted model loading to the shipped same-origin Sparks manifest. Manifest references reject absolute, scheme-based, and traversal paths before loading.
- Added six mapped emotion states using current model assets: neutral/Idle, happy and excited/HappyBounce, thinking/ThinkingChin, annoyed/`03_angry` plus Idle, and sleepy/Sleep. Unsupported emotions use neutral.
- Added a motion allow-list and aliases. Unknown motion names fall back to Idle when that group is available.
- Clamped motion priority to 1–3 and command intensity to 0–1. Reset returns to neutral and force-plays Idle.
- Added `runWithThinking()` so the request lifecycle enters thinking and restores the previous emotion after success, rejection, or timeout.
- At G06 completion, `setSpeaking()` selected the model's TalkSoft motion. Follow-up static review found `ParamMouthOpenY` in model metadata; the current working tree now contains candidate `LipSyncService.mouthOpen` wiring, but that work is outside the G06 evidence and visible synchronization remains unverified.
- Added emotion, speaking, and show/hide controls to the existing Live2D workbench.
- Route exit releases the delegate, model and renderer, textures, shaders, offscreen render targets, observers, pointer listeners, and animation frame while preserving Cubism Core for WebView re-entry.

## G06 acceptance and evidence

| Acceptance item                       | Result                   | Evidence and scope                                                                                                                                                                                                                                                                                                               |
| ------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Controller tests and workspace checks | PASS                     | `npm run ci` passed on 2026-10-08: format, lint, client/API typechecks, production builds, 79/79 tests, and API health smoke. The focused controller suite passed 6/6 tests.                                                                                                                                                     |
| Visual state matrix                   | PASS on Android emulator | Current-build screenshots show neutral, happy, excited, thinking, annoyed (`03_angry` marks), and sleepy (closed eyes). Happy and excited share the supplied HappyBounce assets. See `android-neutral.png`, `android-happy.png`, `android-excited.png`, `android-thinking.png`, `android-annoyed.png`, and `android-sleepy.png`. |
| Character off and app shell           | PASS on Android emulator | Hid the character, then navigated away from Live2D. The hidden canvas showed the “show character” control (`android-p06-off-crud-step2.png`); Chat and Tasks routes remained reachable.                                                                                                                                          |
| CRUD with the character absent        | PASS on Android emulator | In the same authenticated session, after leaving the hidden Live2D route, created `P06_off_hidden_crud_20261008`, confirmed it appeared, deleted that temporary task, and confirmed the list returned to empty. See `android-p06-off-crud-step8.png` and `android-p06-off-crud-step11.png`.                                      |
| Chat shell with the character absent  | PASS on Android emulator | Opened the Chat tab after the hide-and-CRUD sequence; the authenticated tab shell and existing P01 placeholder rendered (`android-p06-off-crud-chat.png`).                                                                                                                                                                       |
| Mobile route lifecycle                | PASS on Android emulator | Two Back → Settings → Live2D cycles returned to a ready model. One cold re-entry was still loading at 15 seconds and ready at the 30-second observation. Android Home → relaunch returned to the ready route. See `android-reentry.png` and `android-resume.png`.                                                                |

The plan's “chat shell” criterion is satisfied by the authenticated Chat tab/route remaining reachable after the character is hidden. P08 owns the AI conversation experience; it remains on hold and was not tested or implemented in this phase. An authenticated web matrix is not a G06 acceptance item in the plan, so its absence does not block G06.

## Separate gates and limits

- G05 remains **BLOCKED**. Its remaining evidence is documented in `docs/evidence/P05/report.md`: save the web route screenshot, verify the updated WebGL resource-release/re-entry path in a web runtime, and exercise Android asset-failure fallback.
- G06 does not prove AI chat behavior, lip synchronization, or public redistribution rights for the model/SDK.
- P07's local gateway and local inference checks are documented separately; G07's cloud route still awaits a user-selected tunnel and credentials.

## Status correction (2026-10-10)

The two network/G05 statements above are retained as the original P06 report text, but they became stale after later decisions/evidence. G05 is **PASSED** per `docs/evidence/P05/report.md`; the P06 completion did not include lip-sync integration. P05's static metadata/parameter-binding evidence establishes that the model exposes `ParamMouthOpenY`, not that streamed audio synchronizes visibly on web or Android. The G07 queue evidence remains limited to its hosted synthetic tool-free slice. The user amended D03/D04 on 2026-10-10 to permit private-overlay ingress to the NestJS System API on PC; see `../REV4/system/network-decision-amendment-20261010.md` and `../../adr/0009-private-overlay-ingress.md`. No overlay or remote route has been configured or verified.
- The user explicitly asked to hold P08; no P08 implementation or migration was started.
