# Chat page Live2D integration — 2026-10-13 11:20 ICT

The previously existing Live2D controller/debug route was not mounted in the normal Chat page. Chat now has an opt-in **แสดงตัวละคร Live2D** control. The model loads only after the user opens the stage and is unloaded when hidden or when Ionic leaves/destroys Chat. The stage consumes the schema-validated behavior intent emotion and follows the audio queue's actual `playing` state; the existing `AudioQueueService → LipSyncService → CharacterControllerService` path then drives the model mouth. Audio configuration was not changed.

Verification passed: Client Angular typecheck, Production Client build, focused ESLint/Prettier, Live2D structural asset preflight, focused Character/Audio/Behavior tests **55/55**, root regression **422/422**, and `git diff --check`.

This is source/build/regression evidence, not a live visual acceptance. An authenticated browser/Android Chat session was not exercised here, so actual Chat render and streamed audio-to-mouth sync still need an interactive check. The asset preflight does not prove license acceptance or hardware rendering. Full machine-readable details and the hash-checked artifact are in [JSON](system-chat-live2d-integration-20261013T1120-ict.json) and [SHA-256](system-chat-live2d-integration-20261013T1120-ict.json.sha256).
