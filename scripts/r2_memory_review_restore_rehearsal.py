#!/usr/bin/env python3
"""Synthetic SQLCipher Memory V1 review, edit, rejection, and backup rehearsal."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import secrets
import tempfile

from sqlcipher3 import dbapi2 as sqlcipher
from r2_sqlcipher_rehearsal import _connect, _d_path


VERSION = "r2-memory-review-restore-0.1"
SCHEMA_VERSION = "memory-v1-synthetic-review-1"
OWNER = "00000000-0000-4000-8000-000000000001"
OTHER_OWNER = "00000000-0000-4000-8000-000000000002"
NOW = "2026-10-09T07:40:00+00:00"


def create_schema(connection) -> None:
    connection.execute("PRAGMA foreign_keys=ON")
    connection.executescript(
        """
        CREATE TABLE memory_items (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          item_key TEXT NOT NULL,
          value TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('pending','active','superseded','expired','deleted')),
          confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
          source_conversation_id TEXT,
          source_message_id TEXT,
          source_run_id TEXT,
          source_created_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          valid_from TEXT NOT NULL,
          valid_until TEXT,
          expires_at TEXT,
          supersedes_id TEXT REFERENCES memory_items(id),
          version INTEGER NOT NULL CHECK(version > 0)
        );
        CREATE INDEX memory_owner_key_status ON memory_items(owner_id,item_key,status);
        CREATE VIRTUAL TABLE memory_fts USING fts5(item_id UNINDEXED,item_key,value,tokenize='trigram');
        CREATE TABLE memory_review_audit (
          operation_id TEXT PRIMARY KEY,
          actor_owner_id TEXT NOT NULL,
          action TEXT NOT NULL CHECK(action IN ('approve','edit','reject')),
          acted_at TEXT NOT NULL
        );
        PRAGMA user_version=1;
        """
    )


def add_candidate(connection, item_id: str, owner: str, value: str) -> None:
    connection.execute(
        "INSERT INTO memory_items VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            item_id,
            owner,
            "preference",
            "synthetic_color",
            value,
            "pending",
            0.8,
            "synthetic-conversation-review",
            "synthetic-message-review",
            "synthetic-run-review",
            NOW,
            NOW,
            NOW,
            NOW,
            None,
            None,
            None,
            1,
        ),
    )


def ensure_owner(connection, item_id: str, actor_owner: str, expected_status: str) -> tuple:
    row = connection.execute(
        "SELECT id,owner_id,kind,item_key,value,status,confidence,source_conversation_id,source_message_id,source_run_id,source_created_at,created_at,updated_at,valid_from,valid_until,expires_at,supersedes_id,version "
        "FROM memory_items WHERE id=?",
        (item_id,),
    ).fetchone()
    if not row:
        raise LookupError("Memory candidate does not exist")
    if row[1] != actor_owner:
        raise PermissionError("Memory owner check failed")
    if row[5] != expected_status:
        raise ValueError("Memory candidate has an invalid review state")
    return row


def approve(connection, item_id: str, actor_owner: str, operation_id: str) -> None:
    row = ensure_owner(connection, item_id, actor_owner, "pending")
    with connection:
        connection.execute("UPDATE memory_items SET status='active',updated_at=? WHERE id=?", (NOW, item_id))
        connection.execute("INSERT INTO memory_fts VALUES (?,?,?)", (item_id, row[3], row[4]))
        connection.execute(
            "INSERT INTO memory_review_audit VALUES (?,?,?,?)",
            (operation_id, actor_owner, "approve", NOW),
        )


def edit_active(connection, item_id: str, actor_owner: str, operation_id: str, new_id: str, new_value: str) -> None:
    old = ensure_owner(connection, item_id, actor_owner, "active")
    with connection:
        connection.execute(
            "UPDATE memory_items SET status='superseded',valid_until=?,updated_at=? WHERE id=?",
            (NOW, NOW, item_id),
        )
        connection.execute("DELETE FROM memory_fts WHERE item_id=?", (item_id,))
        connection.execute(
            "INSERT INTO memory_items VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                new_id,
                actor_owner,
                old[2],
                old[3],
                new_value,
                "active",
                old[6],
                old[7],
                old[8],
                old[9],
                old[10],
                NOW,
                NOW,
                NOW,
                None,
                None,
                item_id,
                old[17] + 1,
            ),
        )
        connection.execute("INSERT INTO memory_fts VALUES (?,?,?)", (new_id, old[3], new_value))
        connection.execute(
            "INSERT INTO memory_review_audit VALUES (?,?,?,?)",
            (operation_id, actor_owner, "edit", NOW),
        )


def reject_pending(connection, item_id: str, actor_owner: str, operation_id: str) -> None:
    ensure_owner(connection, item_id, actor_owner, "pending")
    with connection:
        connection.execute("DELETE FROM memory_fts WHERE item_id=?", (item_id,))
        connection.execute("DELETE FROM memory_items WHERE id=?", (item_id,))
        connection.execute(
            "INSERT INTO memory_review_audit VALUES (?,?,?,?)",
            (operation_id, actor_owner, "reject", NOW),
        )


def key_matches(connection, owner: str, item_key: str, status: str = "active") -> list[str]:
    return [
        row[0]
        for row in connection.execute(
            "SELECT id FROM memory_items WHERE owner_id=? AND item_key=? AND status=? ORDER BY id",
            (owner, item_key, status),
        ).fetchall()
    ]


def copy_backup(source: Path, source_key: bytes, target: Path, target_key: bytes) -> None:
    src = _connect(source, source_key)
    dst = _connect(target, target_key)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()


def hash_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(work_root: Path) -> dict[str, object]:
    work_root = _d_path(str(work_root))
    work_root.mkdir(parents=True, exist_ok=True)
    markers = {
        "approved_original": f"GF_M01_APPROVED_ORIGINAL_{secrets.token_hex(8)}",
        "edited_value": f"GF_M01_EDITED_VALUE_{secrets.token_hex(8)}",
        "rejected_value": f"GF_M01_REJECTED_VALUE_{secrets.token_hex(8)}",
    }
    checks: dict[str, bool] = {}

    with tempfile.TemporaryDirectory(prefix="r2-memory-review-", dir=work_root) as raw_temp:
        root = Path(raw_temp)
        source = root / "memory.enc.sqlite"
        backup = root / "memory-backup.enc.sqlite"
        restored = root / "memory-restored.enc.sqlite"
        key = secrets.token_bytes(32)
        backup_key = secrets.token_bytes(32)
        restore_key = secrets.token_bytes(32)
        db = _connect(source, key)
        try:
            if db.execute("PRAGMA cipher_status").fetchone() != ("1",):
                raise AssertionError("SQLCipher did not report an encrypted Memory DB")
            create_schema(db)
            add_candidate(db, "candidate-approve-v1", OWNER, markers["approved_original"])
            add_candidate(db, "candidate-reject-v1", OWNER, markers["rejected_value"])
            add_candidate(db, "candidate-other-owner-v1", OTHER_OWNER, "synthetic other owner candidate")
            db.commit()

            checks["pending_candidate_is_not_searchable"] = (
                key_matches(db, OWNER, "synthetic_color") == []
                and db.execute("SELECT count(*) FROM memory_fts").fetchone()[0] == 0
            )
            assert checks["pending_candidate_is_not_searchable"]

            wrong_owner_rejected = False
            try:
                reject_pending(db, "candidate-other-owner-v1", OWNER, "synthetic-wrong-owner-reject")
            except PermissionError:
                wrong_owner_rejected = True
            checks["caller_cannot_review_other_owner_candidate"] = (
                wrong_owner_rejected
                and db.execute("SELECT count(*) FROM memory_items WHERE id='candidate-other-owner-v1'").fetchone()[0] == 1
            )
            assert checks["caller_cannot_review_other_owner_candidate"]

            approve(db, "candidate-approve-v1", OWNER, "synthetic-approve-op")
            checks["approval_activates_and_indexes_candidate"] = (
                key_matches(db, OWNER, "synthetic_color") == ["candidate-approve-v1"]
                and db.execute("SELECT count(*) FROM memory_fts WHERE item_id='candidate-approve-v1'").fetchone()[0] == 1
            )
            assert checks["approval_activates_and_indexes_candidate"]

            edit_active(
                db,
                "candidate-approve-v1",
                OWNER,
                "synthetic-edit-op",
                "candidate-approve-v2",
                markers["edited_value"],
            )
            old = db.execute(
                "SELECT status,valid_until,supersedes_id,version FROM memory_items WHERE id='candidate-approve-v1'"
            ).fetchone()
            new = db.execute(
                "SELECT status,supersedes_id,version FROM memory_items WHERE id='candidate-approve-v2'"
            ).fetchone()
            checks["edit_keeps_history_and_searches_only_current_value"] = (
                old == ("superseded", NOW, None, 1)
                and new == ("active", "candidate-approve-v1", 2)
                and key_matches(db, OWNER, "synthetic_color") == ["candidate-approve-v2"]
                and db.execute("SELECT count(*) FROM memory_fts WHERE item_id='candidate-approve-v1'").fetchone()[0] == 0
                and db.execute("SELECT count(*) FROM memory_fts WHERE item_id='candidate-approve-v2'").fetchone()[0] == 1
            )
            assert checks["edit_keeps_history_and_searches_only_current_value"]

            reject_pending(db, "candidate-reject-v1", OWNER, "synthetic-reject-op")
            checks["rejection_discards_text_and_search_entry"] = (
                db.execute("SELECT count(*) FROM memory_items WHERE id='candidate-reject-v1'").fetchone()[0] == 0
                and db.execute("SELECT count(*) FROM memory_fts WHERE item_id='candidate-reject-v1'").fetchone()[0] == 0
                and markers["rejected_value"] not in str(db.execute("SELECT * FROM memory_review_audit").fetchall())
                and db.execute("SELECT action FROM memory_review_audit WHERE operation_id='synthetic-reject-op'").fetchone() == ("reject",)
            )
            assert checks["rejection_discards_text_and_search_entry"]

            checks["review_audit_contains_metadata_only"] = (
                [row[1] for row in db.execute("PRAGMA table_info(memory_review_audit)").fetchall()]
                == ["operation_id", "actor_owner_id", "action", "acted_at"]
                and db.execute("SELECT count(*) FROM memory_review_audit").fetchone()[0] == 3
            )
            assert checks["review_audit_contains_metadata_only"]

            if db.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise AssertionError("Memory integrity check failed before backup")
            db.execute("PRAGMA wal_checkpoint(FULL)")
        finally:
            db.close()

        copy_backup(source, key, backup, backup_key)
        copy_backup(backup, backup_key, restored, restore_key)
        restored_db = _connect(restored, restore_key)
        try:
            if restored_db.execute("PRAGMA cipher_status").fetchone() != ("1",):
                raise AssertionError("restored Memory DB is not encrypted")
            if restored_db.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise AssertionError("restored Memory integrity check failed")
            if restored_db.execute("PRAGMA cipher_integrity_check").fetchall():
                raise AssertionError("restored Memory page integrity check failed")
            checks["encrypted_backup_restore_preserves_schema_state_and_fts"] = (
                restored_db.execute("PRAGMA user_version").fetchone()[0] == 1
                and restored_db.execute("SELECT count(*) FROM memory_items").fetchone()[0] == 3
                and restored_db.execute("SELECT count(*) FROM memory_fts").fetchone()[0] == 1
                and restored_db.execute("SELECT count(*) FROM memory_items WHERE owner_id=?", (OWNER,)).fetchone()[0] == 2
                and key_matches(restored_db, OWNER, "synthetic_color") == ["candidate-approve-v2"]
            )
            assert checks["encrypted_backup_restore_preserves_schema_state_and_fts"]
        finally:
            restored_db.close()

        all_bytes = [path.read_bytes() for path in (source, backup, restored)]
        checks["encrypted_db_backup_restore_have_no_plaintext_markers"] = all(
            not blob.startswith(b"SQLite format 3\x00")
            and all(marker.encode() not in blob for marker in markers.values())
            for blob in all_bytes
        )
        assert checks["encrypted_db_backup_restore_have_no_plaintext_markers"]

        return {
            "status": "measured-not-accepted",
            "scope": "synthetic-memory-review-edit-reject-and-sqlcipher-backup-restore-only",
            "evaluator_version": VERSION,
            "schema_version": SCHEMA_VERSION,
            "runtime": {"python": os.sys.version.split()[0], "sqlcipher": sqlcipher.sqlite_version},
            "checks_passed": sum(checks.values()),
            "checks_total": len(checks),
            "checks": checks,
            "memory_rows_after_review": 3,
            "active_search_rows_after_review": 1,
            "review_audit_content_free": True,
            "encrypted_backup_sha256": hash_file(backup),
            "restored_database_sha256": hash_file(restored),
            "plaintext_markers_in_artifact": False,
            "keys_persisted": False,
            "limitations": [
                "Synthetic schema only; the Memory V1 logical contract and production physical schema are not frozen.",
                "No user-approved Memory records/fixtures or application review UI/API were used.",
                "No LLM prompt-injection behavior was exercised; untrusted-data handling remains an app integration gate.",
                "Restore is same-run synthetic SQLCipher backup/restore; recovery-key separation and tombstone replay are not proven here.",
            ],
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-root", default=r"D:\GF_web_APP\.cache\r2-sqlcipher")
    parser.add_argument("--output", required=True, help="new JSON evidence file under D:")
    args = parser.parse_args()
    try:
        output = _d_path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        sidecar = Path(str(output) + ".sha256")
        if output.exists() or sidecar.exists():
            raise FileExistsError("refusing to overwrite evidence files")
        result = run(Path(args.work_root))
        encoded = (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        with output.open("xb") as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())
        digest = hashlib.sha256(encoded).hexdigest()
        with sidecar.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(f"{digest}  {output.name}\n")
            stream.flush()
            os.fsync(stream.fileno())
        print(json.dumps({**result, "artifact": str(output), "artifact_sha256": digest}, ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, sqlcipher.DatabaseError, AssertionError, PermissionError) as error:
        parser.exit(2, f"error: {type(error).__name__}: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
