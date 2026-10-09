#!/usr/bin/env python3
"""Rehearse encrypted SQLite storage and encrypted-to-encrypted backup on D:.

This probe uses only synthetic content. Database keys are generated per run,
wrapped with Windows current-user DPAPI, and never printed or persisted in
plaintext. All temporary files must remain under the caller-selected D: root.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
import secrets
import sys
import tempfile
from pathlib import Path

from sqlcipher3 import dbapi2 as sqlcipher
from sqlite_local_backup import _dpapi


KEY_ENTROPY = b"GF_web_APP:r2:sqlcipher-key:v1:current-user"
MARKER_PREFIX = "GF_R2_SQLCIPHER_SYNTHETIC_"


def _d_path(raw: str) -> Path:
    path = Path(raw).expanduser().resolve()
    drive, _ = os.path.splitdrive(str(path))
    if drive.upper() != "D:":
        raise ValueError("all rehearsal files must remain on D:")
    return path


def _connect(path: Path, key: bytes):
    if len(key) != 32:
        raise ValueError("SQLCipher key must be exactly 32 random bytes")
    connection = sqlcipher.connect(str(path), timeout=30)
    try:
        connection.execute("PRAGMA cipher_log_level = NONE")
        connection.execute(f'PRAGMA key = "x\'{key.hex()}\'"')
        return connection
    except Exception:
        connection.close()
        raise


def _wrap_key(path: Path, key: bytes) -> str:
    wrapped = _dpapi(key, entropy=KEY_ENTROPY, decrypt=False)
    with path.open("xb") as stream:
        stream.write(wrapped)
        stream.flush()
        os.fsync(stream.fileno())
    return hashlib.sha256(wrapped).hexdigest()


def _digest(path: Path) -> tuple[int, str, bytes]:
    data = path.read_bytes()
    return len(data), hashlib.sha256(data).hexdigest(), data


def _assert_wrong_key_rejected(path: Path) -> None:
    connection = _connect(path, secrets.token_bytes(32))
    try:
        try:
            connection.execute("SELECT count(*) FROM sqlite_master").fetchone()
        except sqlcipher.DatabaseError:
            return
        raise AssertionError("SQLCipher accepted an incorrect key")
    finally:
        connection.close()


def run(work_root: Path) -> dict[str, object]:
    if os.name != "nt":
        raise RuntimeError("this rehearsal requires Windows DPAPI")
    work_root = _d_path(str(work_root))
    work_root.mkdir(parents=True, exist_ok=True)
    marker = MARKER_PREFIX + secrets.token_hex(12)

    with tempfile.TemporaryDirectory(prefix="r2-sqlcipher-", dir=work_root) as temp_name:
        root = Path(temp_name)
        source = root / "source.enc.sqlite"
        backup = root / "backup.enc.sqlite"
        source_key_file = root / "source.key.dpapi"
        backup_key_file = root / "backup.key.dpapi"
        source_key = secrets.token_bytes(32)
        backup_key = secrets.token_bytes(32)
        source_key_hash = _wrap_key(source_key_file, source_key)
        backup_key_hash = _wrap_key(backup_key_file, backup_key)

        # Prove the saved key can be recovered under the same Windows user.
        unwrapped_source_key = _dpapi(
            source_key_file.read_bytes(), entropy=KEY_ENTROPY, decrypt=True
        )
        if not secrets.compare_digest(source_key, unwrapped_source_key):
            raise AssertionError("DPAPI key recovery did not match")

        source_db = _connect(source, unwrapped_source_key)
        try:
            cipher_version = source_db.execute("PRAGMA cipher_version").fetchone()[0]
            cipher_status = source_db.execute("PRAGMA cipher_status").fetchone()
            if cipher_status != ("1",):
                raise AssertionError(
                    f"SQLCipher did not report the source database as encrypted: {cipher_status!r}"
                )
            source_db.execute("PRAGMA journal_mode=WAL")
            source_db.execute(
                "CREATE TABLE rehearsal_items (id INTEGER PRIMARY KEY, body TEXT NOT NULL)"
            )
            source_db.execute(
                "INSERT INTO rehearsal_items(id, body) VALUES (?, ?)", (1, marker)
            )
            source_db.commit()

            wal = Path(str(source) + "-wal")
            if not wal.is_file() or wal.stat().st_size == 0:
                raise AssertionError("the rehearsal did not produce a live WAL")
            source_bytes = source.read_bytes() + wal.read_bytes()
            if source_bytes.startswith(b"SQLite format 3\x00") or marker.encode() in source_bytes:
                raise AssertionError("database or WAL exposes the SQLite header/plaintext marker")

            # Back up through SQLCipher into a destination protected by a new key.
            backup_db = _connect(backup, backup_key)
            try:
                source_db.backup(backup_db)
            finally:
                backup_db.close()
        finally:
            source_db.close()

        _assert_wrong_key_rejected(source)
        _assert_wrong_key_rejected(backup)

        results: list[dict[str, object]] = []
        for database, key in ((source, source_key), (backup, backup_key)):
            connection = _connect(database, key)
            try:
                rows = connection.execute(
                    "SELECT id, body FROM rehearsal_items ORDER BY id"
                ).fetchall()
                if rows != [(1, marker)]:
                    raise AssertionError("encrypted database contents did not reconcile")
                if connection.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise AssertionError("SQLite integrity_check failed")
                cipher_errors = connection.execute("PRAGMA cipher_integrity_check").fetchall()
                if cipher_errors:
                    raise AssertionError("SQLCipher page integrity check failed")
            finally:
                connection.close()

            size, digest, database_bytes = _digest(database)
            if database_bytes.startswith(b"SQLite format 3\x00") or marker.encode() in database_bytes:
                raise AssertionError("encrypted database exposes plaintext")
            results.append(
                {"bytes": size, "sha256": digest, "row_count": 1, "plaintext_marker_found": False}
            )

        for key_file, key in ((source_key_file, source_key), (backup_key_file, backup_key)):
            if key.hex().encode() in key_file.read_bytes():
                raise AssertionError("DPAPI key file contains plaintext key material")

        return {
            "status": "passed",
            "scope": "synthetic-local-SQLCipher-and-encrypted-backup-only",
            "python_version": sys.version.split()[0],
            "sqlcipher_version": cipher_version,
            "key_protection": "Windows DPAPI current-user",
            "source_key_container_sha256": source_key_hash,
            "backup_key_container_sha256": backup_key_hash,
            "source_database": results[0],
            "encrypted_backup": results[1],
            "wrong_key_rejected_for_both": True,
            "page_integrity_check": "ok",
            "encrypted_wal_plaintext_marker_found": False,
            "temporary_files_removed": True,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--work-root",
        default=r"D:\GF_web_APP\.cache\r2-sqlcipher",
        help="temporary work root; must resolve to D:",
    )
    parser.add_argument(
        "--output",
        help="optional new JSON evidence file; must resolve to D: and not already exist",
    )
    args = parser.parse_args()
    try:
        result = run(Path(args.work_root))
        result["generated_at_utc"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if args.output:
            output_path = _d_path(args.output)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            with output_path.open("x", encoding="utf-8", newline="\n") as stream:
                json.dump(result, stream, ensure_ascii=False, indent=2)
                stream.write("\n")
    except (OSError, ValueError, sqlcipher.Error, AssertionError, RuntimeError) as error:
        parser.exit(2, f"error: {type(error).__name__}: {error}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
