# W04 standalone recovery kit

This operator procedure supports the Owner-approved D:/PC-loss recovery drill.
The kit is a tool artifact; kit preparation and import checks do not close W04.
The actual encrypted archive, hidden recovery secret, hosted tombstone read,
restored database reconciliation, session policy and rollback still need evidence.

## Prepare an immutable kit

Finalize the recovery CLI and build the affected API/contracts files first. Record
the exact CLI SHA-256, then run from the source checkout with existing Node 24:

```powershell
$finalCliHash = (Get-FileHash -Algorithm SHA256 -LiteralPath 'D:\GF_web_APP\scripts\local-portable-recovery.mjs').Hash.ToLowerInvariant()
node 'D:\GF_web_APP\scripts\recovery-kit-prepare.mjs' --destination 'D:\GF_Recovery_Kit\w04-20261014' --expected-cli-sha256 $finalCliHash
```

Preparation refuses an existing destination, copies only the recovery CLI's
compiled import graph and installed runtime dependency closure, preserves relative
module/DPAPI-helper paths, and includes the existing Windows x64 Node executable.
No installation or development toolchain is needed to use this built kit.
Its `recovery-kit-manifest.json` lists relative paths, sizes and SHA-256 hashes;
the `.sha256` sidecar covers the manifest. Archive, database, DPAPI keys, `.env`
files, original user profile and Owner content are excluded.

Run the copied verifier before entering credentials:

```powershell
& 'D:\GF_Recovery_Kit\w04-20261014\runtime\node.exe' 'D:\GF_Recovery_Kit\w04-20261014\scripts\recovery-kit-verify.mjs' 'D:\GF_Recovery_Kit\w04-20261014'
& 'D:\GF_Recovery_Kit\w04-20261014\runtime\node.exe' --import 'file:///D:/GF_Recovery_Kit/w04-20261014/scripts/recovery-kit-guard.mjs' 'D:\GF_Recovery_Kit\w04-20261014\scripts\recovery-kit-probe.mjs'
```

The probe imports the recovery utility without invoking its command and opens
only an in-memory native SQLite capability probe. The module guard rejects
imports outside the kit and any module absent from or differing from its manifest.
Node's synchronous module hooks cover later ESM imports and CommonJS `require`:
[Node 24 module hook documentation](https://nodejs.org/download/release/v24.15.0/docs/api/module.html).

The root `.cache` and `.local-data` directories are mutable recovery runtime
locations and are excluded from the immutable file inventory. Create/restrict
their ACLs before use. The operator must verify the kit source directories are
read-only for the recovery standard user and that runtime directories permit only
the approved recovery user and Windows administration principals. Do not put an
archive or secret into an immutable kit directory.

## Perform the recovery drill

Use a fresh Windows profile or clean Windows recovery environment with CurrentUser
DPAPI, the independently staged kit, and a fresh independently downloaded copy of
the Owner-only Google Drive archive. Compare its byte count and SHA-256 with the
approved archive record before decryption. Keep the recovery secret in the Owner
password manager and separately stored offline copy; enter it only at the hidden
local prompts. The approved hosted URL is
`https://urkhlsfhbxuwsdtshpfb.supabase.co`; supply the service-role key through the
temporary process environment. Actual restore must use real hosted tombstone
RPCs, not a fake service or `NODE_ENV=test` fallback.

For the authorized same-PC profile drill, the root's native PowerShell launcher
provides a one-use ACL-protected secret pipe and executes the copied
`scripts/run-portable-recovery-child.ps1` as `GFRecoveryW04`. That child verifies
the original canonical data directory cannot be enumerated, uses explicit kit,
archive and new target paths, and records only process/result metadata. It must
not read the original checkout `.env`, database, key or grant keyring.

Publish into verified-empty D: database/key paths. Use a new grant keyring inside
the kit's `.local-data`; existing archived sessions must be revoked before
publication and devices must re-pair. Reconcile archive counts with restored
counts and documented policy changes, schema v7, integrity, foreign keys and
Owner scope. Exercise rollback in the isolated restored target and record the
result without changing the canonical database or deleting retained tombstones.

## Evidence boundaries

A same-PC fresh-profile test with original data/key access denied proves a
simulated original-data/profile-loss scenario and actual DPAPI rewrap. It does
not claim physical PC destruction or physical second-machine testing. Offsite
availability is proven by independent provider retrieval/hash evidence, not by
the local Drive File Stream cache alone. Keep these facts distinct in the master
plan and keep physical relay/mobile, semantic model and release gates attached
to their own work packages.

Record kit manifest/CLI/compiled-file hashes, Windows/Node architecture, recovery
identity scope, canonical access-denial result, approved archive byte/hash record,
restore policy counters, reconciliation, rollback and omissions. Never record
credentials, database rows, Owner identifiers or the archive plaintext.
