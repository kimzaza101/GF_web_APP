# Rev4 P12 local storage diagnostics evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **read-only local storage and backup-freshness diagnostics implemented and fixture-tested; G12 remains NOT PASSED**.

## Implemented

- `npm run system:diagnostics` checks the configured local database file, SQLite main/WAL/SHM sizes, and free bytes on the database volume.
- Default low-space threshold is 5 GiB; local operators can override it with `LOCAL_MIN_FREE_BYTES`.
- Backup inventory is enabled only when both `LOCAL_BACKUP_DIR` and `LOCAL_BACKUP_MAX_AGE_HOURS` are configured. It counts direct-child `.dpapi` files, totals their byte sizes, and reports the age of the newest file. The directory must resolve to D:; names and paths are never emitted.
- The command exits nonzero when the backup policy is unconfigured, no backup exists, or the newest file exceeds the configured freshness threshold. It does not delete files.
- Database and backup paths must resolve to D:. Configuration and filesystem errors are path-free; the command emits an OS error code only when metadata access fails.
- Output is compact JSON and excludes database paths, row contents, owner IDs, and credentials. The command does not open or modify SQLite.
- Exit codes distinguish all configured checks healthy (`0`), low space/stale/missing/unconfigured backup or invalid configuration (`1`), and missing DB (`2`).

## Verification

- `node --test scripts/local-system-diagnostics.test.mjs`: **3/3 passed**. Temporary fixtures confirm exact main/WAL/SHM and backup byte counts, fresh/stale/missing/unconfigured backup states, invalid threshold handling, refusal of off-D paths before inspection, path-free errors/output, low-space and missing-DB status; fixtures are removed by the test.
- The Windows Node runtime successfully returned volume stats for the D: workspace using `fs.statfsSync`.

## Limits

- Backup freshness here is only a directory-metadata heuristic: a recent `.dpapi` filename is not decrypted or integrity-checked and does not prove recoverability. DPAPI current-user scope also does not prove independent disaster recovery. Retention age/purge, API memory/CPU, model/cache volume, or service supervision are not implemented.
- It does not read, encrypt, back up, restore, or migrate local/production data. R2 and G12 remain open.
