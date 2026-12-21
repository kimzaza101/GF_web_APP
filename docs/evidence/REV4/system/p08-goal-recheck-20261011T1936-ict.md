# P08/System and AI Core recheck — 2026-10-11 19:36 ICT

## Verified in this continuation

- Root `npm run ci`: **339/339 tests** pass; format, lint, typechecks, production Client/API builds, and isolated `/health` + `/ready` smoke pass.
- AI Core Gateway run-concurrency endpoint tests: **2/2**. The latest isolated model-backed P08 route remains the 18:44 artifact recorded in [AI Core conformance](../../P08/ai-core-conformance-20261011.md); the later concurrency change has focused route/CI coverage but no additional inference run.
- R2 import/reconciliation tests: **8/8**. The importer accepts only four reviewed PostgreSQL `COPY` tables and rejects unrelated SQL statements.
- Supabase CLI **2.109.0** is authenticated to the linked `gf-web-app` project. Passwordless `db query --linked` and `db dump --linked --data-only --use-copy` succeeded through the CLI's temporary login role. The live source counts for `profiles`, `tasks`, `events`, and `notes` are **0** each.
- The current D:-resident protected export process **35568** is live at `waiting-for-encryption-passphrase`. It has passed source checks, four-table COPY validation and pre/post count checks. Its private D: temp directory contains one plaintext SQL dump with no business rows; the encrypted output directory contains no files yet. The export needs a user-chosen encryption passphrase, which must not be sent in chat. This does not pass R2.
- `npm run system:diagnostics` reports storage `ok`, **2 fresh backups**, about **10.4 GiB** free RAM, **13.4 GiB** free VRAM, and **16.8 GiB** free on D:.
- Vercel CLI remains authenticated and linked to `gf-web-app-secretary`; there are **no deployments** and **no environment variables**. Supabase has two pending migrations: `20261011111511_harden_p07_worker_rpc_exposure` and `20261011163000_ai_relay_encrypted_jobs`.
- Current host checks show no Tailscale Serve route, TTS port 8000 unreachable, and no ADB device attached.

## AI Core conformance and limits

The checked source implements the owner-selected Node Gateway as the single Core orchestrator, strict SystemPort grants/proposals/receipts, bounded multi-step planning with same-run successful-receipt replanning, and System-owned memory extraction/vector work behind opt-in consent and policy controls. The latest isolated synthetic run exercised signed agenda reads, conditional replanning, instruction-in-title no-match suppression, composite read receipts, scoped refusals, **10/10** active Thai no-tool cases, and opted-in Memory STORE/vector retrieval.

AI Core remains **IN PROGRESS**. C0 is not accepted; D05 remains in qualification with no production model selected (composite profile's bounded cases pass, standalone Qwen3.5:9B remains **9/11**); Memory flags remain off pending owner-reviewed privacy/retention/deletion/recovery evidence; physical audio, STT/barge-in, remote mobile, and production relay behavior are unverified. This report does not pass C0, P08, G08–G12, D05, D13/D19/D20, or R2.

## Required next actions

1. Owner enters and separately retains the backup encryption passphrase in the visible PowerShell window; then verify the encrypted artifact, manifest, ACL and hash.
2. Run the real import into a new SQLCipher target and verify encrypted backup/restore/rollback plus recovery-key custody before any canonical-data cutover or Supabase migration.
3. Configure Vercel's required Client runtime values and deploy/verify the relay only after the R2 gate sequence; do not describe the PC as reachable until a full external-client roundtrip passes.
4. Requalify/select a production Core model only after the intended composite profile and frozen owner-reviewed Thai safety corpus pass; keep production AI/Memory disabled until its release decisions are accepted.
5. Verify physical mobile audio/interrupt/STT and perform Calendar/Moodle/Gmail/Drive connectors in the owner's requested final segment.
