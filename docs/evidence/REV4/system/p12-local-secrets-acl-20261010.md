# P12 runtime secret file ACL hardening

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **two present runtime `.env` files restricted and verified; secret values were not read**.
- Scope: Windows file metadata and ACLs only.

## Finding and action

The present `apps/api/.env` and `apps/client/.env` files inherited access from the workspace root, including `Authenticated Users` and `Users`. Their contents were not displayed, parsed, or copied. No root `.env`, `.env.local`, Gateway `.env`, or local DPAPI database key file was present in the checked paths.

Their inherited ACLs were removed. Both files now grant Full Control only to the current Windows user, SYSTEM and Administrators. `scripts/local-secrets-acl.ps1` provides bounded `protect` and read-only `verify` modes over an explicit D: allowlist; it refuses directories, reparse points, and paths outside the workspace. It reports only a file count and SIDs, never secret values.

## Verification and boundary

- `scripts/local-secrets-acl.ps1 -Mode protect` and `npm run system:secrets-acl` passed; both files have exactly the three allowed principals.
- `node --test scripts/local-secrets-acl.test.mjs` passed **1/1** on this Windows host.
- `manage-bde -status D:` returned access denied because this process is not elevated. Volume encryption remains **unverified**.
- This protects these local files from other standard users on this machine. It does not encrypt their contents, establish secret rotation/vault custody, protect secrets from administrators, prove D: BitLocker, or authorize production use.
