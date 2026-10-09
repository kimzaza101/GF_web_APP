#!/usr/bin/env python3
"""Synthetic SQLCipher rehearsal for deletion, offline acknowledgement, and restore replay."""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import secrets
import tempfile

from sqlcipher3 import dbapi2 as sqlcipher


VERSION = "r2-deletion-restore-rehearsal-0.1"
OWNER = "00000000-0000-4000-8000-000000000001"
OTHER_OWNER = "00000000-0000-4000-8000-000000000002"
CONVERSATION_DELETE = "synthetic-conversation-delete-01"
CONVERSATION_KEEP = "synthetic-conversation-keep-01"
OPERATION_ID = "synthetic-delete-operation-01"


def d_path(raw: str) -> Path:
    path = Path(raw).expanduser().resolve()
    drive, _ = os.path.splitdrive(str(path))
    if drive.upper() != "D:":
        raise ValueError("all rehearsal files must resolve under D:\\\\")
    return path


def connect(path: Path, key: bytes):
    connection = sqlcipher.connect(str(path), timeout=30)
    connection.execute(f'PRAGMA key = "x\'{key.hex()}\'"')
    return connection


def copy_encrypted(source_path: Path, source_key: bytes, target_path: Path, target_key: bytes):
    source = connect(source_path, source_key)
    target = connect(target_path, target_key)
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()


def apply_deletion(connection, deletion: dict[str, str]) -> dict[str, int | bool]:
    if not deletion["owner_id"] or not deletion["conversation_id"]:
        raise ValueError("deletion event must carry owner and conversation identity")
    connection.execute("BEGIN IMMEDIATE")
    existing = connection.execute(
        "SELECT 1 FROM deletion_receipts WHERE operation_id = ?",
        (deletion["operation_id"],),
    ).fetchone()
    if existing:
        connection.rollback()
        return {"already_applied": True, "messages": 0, "memories": 0, "relay_objects": 0}

    try:
        messages = connection.execute(
            "DELETE FROM transcript_messages WHERE owner_id = ? AND conversation_id = ?",
            (deletion["owner_id"], deletion["conversation_id"]),
        ).rowcount
        memories = connection.execute(
            "DELETE FROM memory_records WHERE owner_id = ? AND source_conversation_id = ?",
            (deletion["owner_id"], deletion["conversation_id"]),
        ).rowcount
        relay_objects = connection.execute(
            "DELETE FROM relay_objects WHERE owner_id = ? AND conversation_id = ?",
            (deletion["owner_id"], deletion["conversation_id"]),
        ).rowcount
        connection.execute(
            "INSERT INTO deletion_receipts(operation_id, owner_id, applied_at, deleted_messages, deleted_memories, purged_relay_objects) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                deletion["operation_id"],
                deletion["owner_id"],
                deletion["requested_at"],
                messages,
                memories,
                relay_objects,
            ),
        )
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    return {
        "already_applied": False,
        "messages": messages,
        "memories": memories,
        "relay_objects": relay_objects,
    }


def table_count(connection, table: str, owner: str, conversation: str) -> int:
    if table == "transcript_messages":
        query = "SELECT count(*) FROM transcript_messages WHERE owner_id = ? AND conversation_id = ?"
    elif table == "memory_records":
        query = "SELECT count(*) FROM memory_records WHERE owner_id = ? AND source_conversation_id = ?"
    else:
        query = "SELECT count(*) FROM relay_objects WHERE owner_id = ? AND conversation_id = ?"
    return int(connection.execute(query, (owner, conversation)).fetchone()[0])


def file_bytes(path: Path) -> bytes:
    data = bytearray()
    for candidate in (path, Path(str(path) + "-wal"), Path(str(path) + "-shm")):
        if candidate.is_file():
            data.extend(candidate.read_bytes())
    return bytes(data)


def run(work_root: Path, output_path: Path | None) -> dict[str, object]:
    work_root = d_path(str(work_root))
    work_root.mkdir(parents=True, exist_ok=True)
    now = datetime(2026, 10, 9, 7, 30, tzinfo=timezone.utc)
    now_iso = now.isoformat(timespec="seconds")
    key = secrets.token_bytes(32)
    restore_key = secrets.token_bytes(32)
    markers = {
        "delete_message": f"GF_D13_DELETE_MESSAGE_{secrets.token_hex(8)}",
        "delete_memory": f"GF_D13_DELETE_MEMORY_{secrets.token_hex(8)}",
        "keep_message": f"GF_D13_KEEP_MESSAGE_{secrets.token_hex(8)}",
        "other_owner": f"GF_D13_OTHER_OWNER_{secrets.token_hex(8)}",
    }
    checks: dict[str, bool] = {}

    with tempfile.TemporaryDirectory(prefix="r2-delete-restore-", dir=work_root) as raw_temp:
        root = Path(raw_temp)
        source = root / "source.enc.sqlite"
        stale_backup = root / "pre-delete.enc.sqlite"
        restored = root / "restored.enc.sqlite"

        db = connect(source, key)
        try:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(
                """
                CREATE TABLE transcript_messages (
                    owner_id TEXT NOT NULL,
                    conversation_id TEXT NOT NULL,
                    message_id TEXT NOT NULL PRIMARY KEY,
                    body TEXT NOT NULL
                );
                CREATE TABLE memory_records (
                    owner_id TEXT NOT NULL,
                    memory_id TEXT NOT NULL PRIMARY KEY,
                    source_conversation_id TEXT NOT NULL,
                    body TEXT NOT NULL
                );
                CREATE TABLE relay_objects (
                    owner_id TEXT NOT NULL,
                    conversation_id TEXT NOT NULL,
                    run_id TEXT NOT NULL,
                    object_ref TEXT NOT NULL PRIMARY KEY,
                    ciphertext BLOB NOT NULL,
                    expires_at TEXT NOT NULL
                );
                CREATE TABLE deletion_receipts (
                    operation_id TEXT NOT NULL PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    applied_at TEXT NOT NULL,
                    deleted_messages INTEGER NOT NULL,
                    deleted_memories INTEGER NOT NULL,
                    purged_relay_objects INTEGER NOT NULL
                );
                CREATE TABLE content_free_receipts (
                    receipt_id TEXT NOT NULL PRIMARY KEY,
                    category TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );
                """
            )
            db.executemany(
                "INSERT INTO transcript_messages VALUES (?, ?, ?, ?)",
                [
                    (OWNER, CONVERSATION_DELETE, "message-delete-01", markers["delete_message"]),
                    (OWNER, CONVERSATION_DELETE, "message-delete-02", "second synthetic message"),
                    (OWNER, CONVERSATION_KEEP, "message-keep-01", markers["keep_message"]),
                    (OTHER_OWNER, CONVERSATION_DELETE, "message-other-01", markers["other_owner"]),
                ],
            )
            db.executemany(
                "INSERT INTO memory_records VALUES (?, ?, ?, ?)",
                [
                    (OWNER, "memory-delete-01", CONVERSATION_DELETE, markers["delete_memory"]),
                    (OWNER, "memory-keep-01", CONVERSATION_KEEP, "keep synthetic memory"),
                    (OTHER_OWNER, "memory-other-01", CONVERSATION_DELETE, "other owner memory"),
                ],
            )
            db.executemany(
                "INSERT INTO relay_objects VALUES (?, ?, ?, ?, ?, ?)",
                [
                    (
                        OWNER,
                        CONVERSATION_DELETE,
                        "synthetic-run-delete-01",
                        "relay-delete-01",
                        secrets.token_bytes(96),
                        (now + timedelta(minutes=10)).isoformat(timespec="seconds"),
                    ),
                    (
                        OWNER,
                        CONVERSATION_KEEP,
                        "synthetic-run-keep-01",
                        "relay-keep-01",
                        secrets.token_bytes(96),
                        (now + timedelta(minutes=10)).isoformat(timespec="seconds"),
                    ),
                    (
                        OTHER_OWNER,
                        CONVERSATION_DELETE,
                        "synthetic-run-other-01",
                        "relay-other-01",
                        secrets.token_bytes(96),
                        (now + timedelta(minutes=10)).isoformat(timespec="seconds"),
                    ),
                ],
            )
            for category, ttl in (("run_status", 1), ("terminal_receipt", 7), ("audit", 30)):
                db.execute(
                    "INSERT INTO content_free_receipts VALUES (?, ?, ?)",
                    (
                        f"synthetic-{category}-01",
                        category,
                        (now + timedelta(days=ttl)).isoformat(timespec="seconds"),
                    ),
                )
            db.commit()
            db.execute("PRAGMA wal_checkpoint(FULL)")
        finally:
            db.close()

        # A pre-deletion encrypted backup models a backup retained before the request.
        stale_key = secrets.token_bytes(32)
        copy_encrypted(source, key, stale_backup, stale_key)

        deletion = {
            "operation_id": OPERATION_ID,
            "owner_id": OWNER,
            "conversation_id": CONVERSATION_DELETE,
            "requested_at": now_iso,
            "expires_at": (now + timedelta(days=31)).isoformat(timespec="seconds"),
        }
        # Content-free hosted control metadata survives while the Home PC is offline.
        control_ledger: list[dict[str, str | None]] = [
            {**deletion, "status": "pending", "acknowledged_at": None}
        ]
        hosted_relays = {
            "relay-delete-request": {"run_id": "synthetic-run-delete-01", "ciphertext": secrets.token_bytes(96)},
            "relay-delete-result": {"run_id": "synthetic-run-delete-01", "ciphertext": secrets.token_bytes(96)},
            "relay-keep-result": {"run_id": "synthetic-run-keep-01", "ciphertext": secrets.token_bytes(96)},
        }
        deleted_run_ids = {"synthetic-run-delete-01"}
        hosted_relays = {
            ref: value for ref, value in hosted_relays.items() if value["run_id"] not in deleted_run_ids
        }
        checks["offline_delete_remains_pending_until_pc_ack"] = (
            control_ledger[0]["acknowledged_at"] is None
            and set(hosted_relays) == {"relay-keep-result"}
        )
        assert checks["offline_delete_remains_pending_until_pc_ack"]

        db = connect(source, key)
        try:
            checks["offline_pc_still_has_content_before_delivery"] = (
                table_count(db, "transcript_messages", OWNER, CONVERSATION_DELETE) == 2
            )
            assert checks["offline_pc_still_has_content_before_delivery"]
            applied = apply_deletion(db, deletion)
            checks["local_transaction_deleted_message_memory_and_relay"] = (
                applied == {"already_applied": False, "messages": 2, "memories": 1, "relay_objects": 1}
                and table_count(db, "transcript_messages", OWNER, CONVERSATION_DELETE) == 0
                and table_count(db, "memory_records", OWNER, CONVERSATION_DELETE) == 0
                and table_count(db, "relay_objects", OWNER, CONVERSATION_DELETE) == 0
            )
            assert checks["local_transaction_deleted_message_memory_and_relay"]
            # The worker acknowledges only after the local deletion transaction committed.
            control_ledger[0]["status"] = "acknowledged"
            control_ledger[0]["acknowledged_at"] = (now + timedelta(minutes=1)).isoformat(timespec="seconds")
            checks["pc_acknowledged_after_commit"] = control_ledger[0]["acknowledged_at"] is not None
            assert checks["pc_acknowledged_after_commit"]

            repeated = apply_deletion(db, deletion)
            checks["local_delete_is_idempotent"] = repeated["already_applied"] is True
            assert checks["local_delete_is_idempotent"]
            checks["other_conversation_and_owner_are_untouched"] = (
                table_count(db, "transcript_messages", OWNER, CONVERSATION_KEEP) == 1
                and table_count(db, "transcript_messages", OTHER_OWNER, CONVERSATION_DELETE) == 1
                and table_count(db, "memory_records", OWNER, CONVERSATION_KEEP) == 1
                and table_count(db, "memory_records", OTHER_OWNER, CONVERSATION_DELETE) == 1
            )
            assert checks["other_conversation_and_owner_are_untouched"]
            # Run-status, terminal-receipt, and audit records obey 1/7/30-day bounds.
            db.execute(
                "DELETE FROM content_free_receipts WHERE expires_at <= ?",
                ((now + timedelta(days=31)).isoformat(timespec="seconds"),),
            )
            checks["content_free_receipts_expire_by_policy"] = (
                db.execute("SELECT count(*) FROM content_free_receipts").fetchone()[0] == 0
            )
            assert checks["content_free_receipts_expire_by_policy"]
            db.commit()
            db.execute("PRAGMA wal_checkpoint(FULL)")
            source_deletion_receipt = db.execute(
                "SELECT operation_id, owner_id, deleted_messages, deleted_memories, purged_relay_objects FROM deletion_receipts"
            ).fetchall()
            checks["deletion_receipt_has_no_content_body"] = (
                source_deletion_receipt == [(OPERATION_ID, OWNER, 2, 1, 1)]
            )
            assert checks["deletion_receipt_has_no_content_body"]
        finally:
            db.close()

        # Restore a pre-delete backup inside its retention period, replay the durable tombstone, then serve.
        copy_encrypted(stale_backup, stale_key, restored, restore_key)
        restored_db = connect(restored, restore_key)
        try:
            pre_replay = table_count(restored_db, "transcript_messages", OWNER, CONVERSATION_DELETE)
            replay_result = apply_deletion(restored_db, deletion)
            post_replay = table_count(restored_db, "transcript_messages", OWNER, CONVERSATION_DELETE)
            checks["restore_replays_pending_deletion_before_serving"] = (
                pre_replay == 2
                and post_replay == 0
                and replay_result["messages"] == 2
                and table_count(restored_db, "memory_records", OWNER, CONVERSATION_DELETE) == 0
                and table_count(restored_db, "relay_objects", OWNER, CONVERSATION_DELETE) == 0
            )
            assert checks["restore_replays_pending_deletion_before_serving"]
            checks["restore_preserves_unrelated_owner_data"] = (
                table_count(restored_db, "transcript_messages", OWNER, CONVERSATION_KEEP) == 1
                and table_count(restored_db, "transcript_messages", OTHER_OWNER, CONVERSATION_DELETE) == 1
            )
            assert checks["restore_preserves_unrelated_owner_data"]
            restored_db.execute("PRAGMA wal_checkpoint(FULL)")
        finally:
            restored_db.close()

        # Ensure the tombstone outlives the proposed 30-day backup window.
        replay_window = datetime.fromisoformat(deletion["expires_at"])
        backup_window_end = now + timedelta(days=30)
        checks["deletion_tombstone_outlives_backup_retention"] = replay_window > backup_window_end
        assert checks["deletion_tombstone_outlives_backup_retention"]

        encrypted_blobs = [file_bytes(path) for path in (source, stale_backup, restored)]
        checks["encrypted_files_and_wal_contain_no_plaintext_markers"] = all(
            marker.encode("utf-8") not in blob
            for blob in encrypted_blobs
            for marker in markers.values()
        )
        checks["encrypted_files_do_not_have_plaintext_sqlite_header"] = all(
            not blob.startswith(b"SQLite format 3\x00") for blob in encrypted_blobs
        )
        assert checks["encrypted_files_and_wal_contain_no_plaintext_markers"]
        assert checks["encrypted_files_do_not_have_plaintext_sqlite_header"]

        return {
            "status": "measured-not-accepted",
            "scope": "synthetic-sqlcipher-deletion-offline-ack-and-restore-replay-only",
            "evaluator_version": VERSION,
            "runtime": {"python": os.sys.version.split()[0], "platform": os.name},
            "checks_passed": sum(checks.values()),
            "checks_total": len(checks),
            "checks": checks,
            "deletion_counts": applied,
            "offline_ack_state": control_ledger[0]["status"],
            "tombstone_retention_days": 31,
            "content_free_receipt_ttls_days": {"run_status": 1, "terminal_receipt": 7, "audit": 30},
            "plaintext_markers_in_output": False,
            "keys_persisted": False,
            "limitations": [
                "Synthetic SQLCipher tables and in-process control ledger; no production app schema or user data.",
                "Offline signaling and hosted relay purge are policy simulations, not a Supabase/Vercel integration.",
                "No Android client, real network, production backup key management, or separately protected recovery copy was tested.",
                "D13 still needs user review and implementation against the accepted production schema before acceptance.",
            ],
            "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-root", default=r"D:\GF_web_APP\.cache\r2-sqlcipher")
    parser.add_argument("--output", required=True, help="new JSON evidence file on D:")
    args = parser.parse_args()
    try:
        output = d_path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        if output.exists() or Path(str(output) + ".sha256").exists():
            raise FileExistsError("refusing to overwrite an existing evidence artifact")
        result = run(Path(args.work_root), output)
        encoded = (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        with output.open("xb") as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())
        digest = hashlib.sha256(encoded).hexdigest()
        sidecar = output.with_name(output.name + ".sha256")
        with sidecar.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(f"{digest}  {output.name}\n")
            stream.flush()
            os.fsync(stream.fileno())
        print(json.dumps({**result, "artifact": str(output), "artifact_sha256": digest}, ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, sqlcipher.DatabaseError, AssertionError) as error:
        parser.exit(2, f"error: {type(error).__name__}: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
