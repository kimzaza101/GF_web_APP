# Restore drill — isolated Supabase local only

Keep age private identities on this trusted workstation, never on the VM. Stop and
resolve a failed step before proceeding. Record the backup name, ref/migration
version, date, exit codes, row/object counts, and application checks without secrets.

1. Create an isolated repository copy/worktree on the same migration ref. In that
   **copy only**, configure a different Supabase project_id and unused API/DB/shadow/
   studio/mail ports. Start it with `supabase --workdir infra start`. This setup is
   intentionally manual: M7/M8 does not edit `infra/supabase/**`. Never reset the
   shared `supabase_db_gf-web-app` container. Discover the isolated DB port with
   `docker port supabase_db_REPLACE_DRILL_PROJECT 5432/tcp`.
2. On the workstation download a verified backup and its sidecar:

   ```bash
   umask 077
   mkdir -p /tmp/secretary-restore-drill
   cd /tmp/secretary-restore-drill
   rclone copyto secretary-drive:secretary/backups/REPLACE_BACKUP.tar.age backup.tar.age
   rclone copyto secretary-drive:secretary/backups/REPLACE_BACKUP.tar.age.sha256 expected.sha256
   printf '%s  backup.tar.age\n' "$(cat expected.sha256)" | sha256sum --check
   age --decrypt -i /REPLACE_OFFLINE_KEY_LOCATION/secretary-age.key -o backup.tar backup.tar.age
   mkdir payload
   tar -xf backup.tar -C payload
   cd payload
   sha256sum --check SHA256SUMS
   pg_restore --list database.dump > /tmp/secretary-restore-drill/dump-toc.txt
   ```

3. Export `DATABASE_URL` for the **isolated** local DB (127.0.0.1 and its discovered
   port), `RESTORE_DRILL_REPO` for that copy, and `RESTORE_DRILL_CONTAINER` for that
   container. Set `RESTORE_DRILL_ALLOW_RESET=yes` only after checking all three.
   Set `BACKUP_STATE_DIR` to a dedicated private workstation directory, then run:

   ```bash
   bash /REPLACE_REPO/infra/backup/restore-drill.sh /tmp/secretary-restore-drill/payload/database.dump
   ```

   The script cross-checks container/project/port, executes
   `supabase --workdir "$RESTORE_DRILL_REPO/infra" db reset --local --no-seed --yes`,
   then PostgreSQL 17 `pg_restore --data-only` for public/app_private/auth/storage.
   It uses the validated local container's `supabase_admin` over its Unix socket
   to disable FK triggers during data loading (the ordinary postgres role cannot).
   It truncates freshly reset data and restores it in a single transaction with
   ON_ERROR_STOP. Managed schema definitions come from local Supabase and migrations;
   the target version/extensions must match. This covers data, not a managed schema
   upgrade or cluster roles. A failure returns non-zero. The previous isolated
   database has already been reset; never point it at anything valuable.
4. Supply the isolated stack's `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and
   `ALLOW_INSECURE_LOCAL=true`, then run:

   ```bash
   bash /REPLACE_REPO/infra/backup/restore-objects.sh /tmp/secretary-restore-drill/payload
   ```

   It checks the internal file hashes, uploads each object by original path, and
   downloads/compares bytes. DB-only restore does not recover Storage bytes.
5. Compare counts against the source/backup: profiles, tasks, events, notes, reminders,
   conversations/messages/runs/events/receipts, local_files, memory_* and Storage
   objects. Confirm pending reminders and notes/memory were preserved. Sign in on
   the isolated app; open a task, conversation and private file. Restore the same
   archive twice and verify row counts/content stay unchanged. Record the evidence.
6. Stop the isolated stack after the drill and securely remove the private scratch
   files under the directory you explicitly created. Keep age keys offline. Do not
   check in dumps, JSON exports, OAuth configs, plaintext tar files or private keys.

See [validation report](../../docs/runbooks/m7-m8-validation.md) for what actually ran
in this implementation session. A script existing is not evidence of a completed
reset/restore drill or Drive OAuth roundtrip.
