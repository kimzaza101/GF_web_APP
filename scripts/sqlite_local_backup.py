#!/usr/bin/env python3
"""Create DPAPI-protected SQLite snapshots on D: with a no-overwrite restore.

This utility uses only Python's standard library. It is Windows-only because
backup containers are protected with CryptProtectData for the current user.
The legacy plaintext SQLite mode uses the online backup API and temporary
plaintext snapshots. The SQLCipher mode only wraps/unpacks a snapshot already
validated by the Node encryption-aware caller; the snapshot itself stays
encrypted throughout.
"""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import hmac
import json
import os
import sqlite3
import struct
import sys
import tempfile
from contextlib import closing
from ctypes import wintypes
from pathlib import Path
from typing import BinaryIO


MAGIC = b"GFSQLDP1"
HEADER = struct.Struct(">8sIQI32s")
LENGTH_PREFIX = struct.Struct(">I")
CHUNK_SIZE = 64 * 1024
MAX_PROTECTED_CHUNK_SIZE = CHUNK_SIZE + 64 * 1024
ENTROPY_PREFIX = b"GF_web_APP:sqlite-local-backup:v1:current-user"
CRYPTPROTECT_UI_FORBIDDEN = 0x1
COPY_BUFFER_SIZE = 1024 * 1024


class DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_byte)),
    ]


def _require_windows() -> None:
    if os.name != "nt":
        raise RuntimeError("DPAPI current-user backup is available only on Windows")


def _resolved_d_path(raw_path: str | os.PathLike[str], *, must_exist: bool) -> Path:
    path = Path(raw_path).expanduser()
    if not path.is_absolute():
        raise ValueError("all database, backup, restore, and temporary paths must be absolute")
    try:
        resolved = path.resolve(strict=must_exist)
    except FileNotFoundError:
        raise
    drive, _ = os.path.splitdrive(str(resolved))
    if drive.upper() != "D:":
        raise ValueError("refusing a path outside D:")
    if must_exist and not resolved.exists():
        raise FileNotFoundError(resolved)
    return resolved


def _destination_path(raw_path: str | os.PathLike[str]) -> Path:
    path = Path(raw_path).expanduser()
    if not path.is_absolute():
        raise ValueError("destination path must be absolute")
    parent = _resolved_d_path(path.parent, must_exist=True)
    resolved = parent / path.name
    drive, _ = os.path.splitdrive(str(resolved))
    if drive.upper() != "D:":
        raise ValueError("refusing a destination outside D:")
    if resolved.exists() or resolved.is_symlink():
        raise FileExistsError("destination already exists; overwrite is disabled")
    return resolved


def _require_distinct(*paths: Path) -> None:
    normalized = [os.path.normcase(str(path)) for path in paths]
    if len(normalized) != len(set(normalized)):
        raise ValueError("source, destination, and temporary paths must be distinct")


def _sqlite_uri_readonly(path: Path) -> str:
    return path.as_uri() + "?mode=ro"


def _open_readonly(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(_sqlite_uri_readonly(path), uri=True, timeout=30)


def _check_integrity(connection: sqlite3.Connection) -> None:
    rows = connection.execute("PRAGMA integrity_check").fetchall()
    if rows != [("ok",)]:
        raise sqlite3.DatabaseError("SQLite integrity_check did not return ok")
    foreign_key_errors = connection.execute("PRAGMA foreign_key_check").fetchall()
    if foreign_key_errors:
        raise sqlite3.DatabaseError("SQLite foreign_key_check reported violations")


def _sha256_file(path: Path) -> tuple[int, bytes]:
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as stream:
        while chunk := stream.read(COPY_BUFFER_SIZE):
            size += len(chunk)
            digest.update(chunk)
    return size, digest.digest()


def _dpapi(data: bytes, *, entropy: bytes, decrypt: bool) -> bytes:
    _require_windows()
    if not data:
        raise ValueError("DPAPI input chunks must not be empty")

    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(DataBlob),
        wintypes.LPCWSTR,
        ctypes.POINTER(DataBlob),
        wintypes.LPVOID,
        wintypes.LPVOID,
        wintypes.DWORD,
        ctypes.POINTER(DataBlob),
    ]
    crypt32.CryptProtectData.restype = wintypes.BOOL
    crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(DataBlob),
        ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(DataBlob),
        wintypes.LPVOID,
        wintypes.LPVOID,
        wintypes.DWORD,
        ctypes.POINTER(DataBlob),
    ]
    crypt32.CryptUnprotectData.restype = wintypes.BOOL
    kernel32.LocalFree.argtypes = [wintypes.LPVOID]
    kernel32.LocalFree.restype = wintypes.LPVOID

    input_buffer = ctypes.create_string_buffer(data, len(data))
    input_blob = DataBlob(
        len(data), ctypes.cast(input_buffer, ctypes.POINTER(ctypes.c_byte))
    )
    entropy_buffer = ctypes.create_string_buffer(entropy, len(entropy))
    entropy_blob = DataBlob(
        len(entropy), ctypes.cast(entropy_buffer, ctypes.POINTER(ctypes.c_byte))
    )
    output_blob = DataBlob()
    entropy_pointer = ctypes.byref(entropy_blob)

    if decrypt:
        succeeded = crypt32.CryptUnprotectData(
            ctypes.byref(input_blob),
            None,
            entropy_pointer,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(output_blob),
        )
    else:
        succeeded = crypt32.CryptProtectData(
            ctypes.byref(input_blob),
            None,
            entropy_pointer,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(output_blob),
        )

    if not succeeded:
        error_code = ctypes.get_last_error()
        raise OSError(error_code, "Windows DPAPI operation failed")
    try:
        return ctypes.string_at(output_blob.pbData, output_blob.cbData)
    finally:
        if output_blob.pbData:
            kernel32.LocalFree(ctypes.cast(output_blob.pbData, wintypes.LPVOID))


def _chunk_entropy(index: int, count: int, plain_size: int) -> bytes:
    return ENTROPY_PREFIX + struct.pack(">IIQ", index, count, plain_size)


def _publish_exclusive(staged: Path, destination: Path) -> None:
    """Atomically move a staged D: file to a new Windows destination."""
    try:
        # On Windows os.rename fails when destination exists; both paths are D:.
        os.rename(staged, destination)
    except FileExistsError:
        raise FileExistsError("destination already exists; overwrite is disabled") from None


def _check_temp_relationship(source: Path, destination: Path, temp_root: Path) -> None:
    if temp_root == source or temp_root in source.parents:
        raise ValueError("temporary directory must not contain the source database")
    if temp_root == destination or temp_root in destination.parents:
        raise ValueError("destination must not be inside its temporary directory")


def _protect_snapshot_file(snapshot: Path, staged_container: Path) -> dict[str, object]:
    plain_size, digest = _sha256_file(snapshot)
    if plain_size <= 0:
        raise sqlite3.DatabaseError("SQLite snapshot is empty")
    chunk_count = (plain_size + CHUNK_SIZE - 1) // CHUNK_SIZE
    if chunk_count > 0xFFFFFFFF:
        raise ValueError("SQLite snapshot is too large for this backup format")

    with snapshot.open("rb") as plain_stream, staged_container.open("xb") as container:
        container.write(HEADER.pack(MAGIC, CHUNK_SIZE, plain_size, chunk_count, digest))
        for index in range(chunk_count):
            plain_chunk = plain_stream.read(CHUNK_SIZE)
            if not plain_chunk:
                raise OSError("SQLite snapshot ended before its declared size")
            protected = _dpapi(
                plain_chunk,
                entropy=_chunk_entropy(index, chunk_count, plain_size),
                decrypt=False,
            )
            container.write(LENGTH_PREFIX.pack(len(protected)))
            container.write(protected)
        if plain_stream.read(1):
            raise OSError("SQLite snapshot changed while it was being encrypted")
        container.flush()
        os.fsync(container.fileno())

    container_size, container_digest = _sha256_file(staged_container)
    return {
        "sqlite_bytes": plain_size,
        "container_bytes": container_size,
        "chunk_count": chunk_count,
        "sqlite_sha256": digest.hex(),
        "container_sha256": container_digest.hex(),
        "dpapi_scope": "current-user",
    }


def backup_sqlite(source: Path, destination: Path, temp_root: Path) -> dict[str, object]:
    """Create a DPAPI-encrypted online SQLite snapshot at a new D: path."""
    _require_windows()
    source = _resolved_d_path(source, must_exist=True)
    destination = _destination_path(destination)
    temp_root = _resolved_d_path(temp_root, must_exist=True)
    _require_distinct(source, destination, temp_root)
    _check_temp_relationship(source, destination, temp_root)
    if not source.is_file() or not temp_root.is_dir():
        raise ValueError("source must be a SQLite file and temporary path a directory")

    with tempfile.TemporaryDirectory(prefix="sqlite-backup-", dir=temp_root) as temp_name:
        temp_dir = Path(temp_name)
        snapshot = temp_dir / "online-snapshot.sqlite"
        staged_container = temp_dir / "encrypted-container.partial"

        with closing(_open_readonly(source)) as source_connection:
            with closing(sqlite3.connect(snapshot)) as snapshot_connection:
                source_connection.backup(snapshot_connection, pages=128, sleep=0.01)
                snapshot_connection.commit()
                _check_integrity(snapshot_connection)

        metadata = _protect_snapshot_file(snapshot, staged_container)
        _publish_exclusive(staged_container, destination)
        return metadata


def protect_sqlcipher_snapshot(
    snapshot: Path, destination: Path, temp_root: Path
) -> dict[str, object]:
    """Wrap a prevalidated, encrypted SQLCipher snapshot in the DPAPI container."""
    _require_windows()
    snapshot = _resolved_d_path(snapshot, must_exist=True)
    destination = _destination_path(destination)
    temp_root = _resolved_d_path(temp_root, must_exist=True)
    _require_distinct(snapshot, destination, temp_root)
    _check_temp_relationship(snapshot, destination, temp_root)
    if not snapshot.is_file() or not temp_root.is_dir():
        raise ValueError("snapshot must be a file and temporary path a directory")
    with snapshot.open("rb") as stream:
        if stream.read(16) == b"SQLite format 3\0":
            raise ValueError("refusing an unencrypted SQLite snapshot")

    with tempfile.TemporaryDirectory(prefix="sqlcipher-protect-", dir=temp_root) as temp_name:
        staged_container = Path(temp_name) / "encrypted-container.partial"
        metadata = _protect_snapshot_file(snapshot, staged_container)
        _publish_exclusive(staged_container, destination)
    return metadata


def _read_exact(stream: BinaryIO, byte_count: int) -> bytes:
    data = stream.read(byte_count)
    if len(data) != byte_count:
        raise ValueError("backup container is truncated")
    return data


def _decrypt_container(container_path: Path, plaintext_snapshot: Path) -> dict[str, object]:
    with container_path.open("rb") as container:
        header_bytes = _read_exact(container, HEADER.size)
        magic, chunk_size, plain_size, chunk_count, expected_digest = HEADER.unpack(header_bytes)
        if magic != MAGIC or chunk_size != CHUNK_SIZE:
            raise ValueError("unsupported SQLite backup container")
        if plain_size <= 0 or chunk_count != (plain_size + CHUNK_SIZE - 1) // CHUNK_SIZE:
            raise ValueError("backup container size metadata is invalid")

        digest = hashlib.sha256()
        remaining = plain_size
        with plaintext_snapshot.open("xb") as plaintext:
            for index in range(chunk_count):
                protected_size = LENGTH_PREFIX.unpack(_read_exact(container, LENGTH_PREFIX.size))[0]
                if not 0 < protected_size <= MAX_PROTECTED_CHUNK_SIZE:
                    raise ValueError("protected chunk size is invalid")
                protected = _read_exact(container, protected_size)
                chunk = _dpapi(
                    protected,
                    entropy=_chunk_entropy(index, chunk_count, plain_size),
                    decrypt=True,
                )
                expected_chunk_size = min(CHUNK_SIZE, remaining)
                if len(chunk) != expected_chunk_size:
                    raise ValueError("decrypted chunk size does not match container metadata")
                plaintext.write(chunk)
                digest.update(chunk)
                remaining -= len(chunk)
            if remaining != 0 or container.read(1):
                raise ValueError("backup container length does not match its metadata")
            plaintext.flush()
            os.fsync(plaintext.fileno())

    actual_digest = digest.digest()
    if not hmac.compare_digest(actual_digest, expected_digest):
        raise ValueError("decrypted SQLite snapshot hash does not match")
    return {
        "sqlite_bytes": plain_size,
        "chunk_count": chunk_count,
        "sqlite_sha256": actual_digest.hex(),
    }


def restore_sqlite(backup: Path, destination: Path, temp_root: Path) -> dict[str, object]:
    """Decrypt and online-restore a backup into a new SQLite file on D:."""
    _require_windows()
    backup = _resolved_d_path(backup, must_exist=True)
    destination = _destination_path(destination)
    temp_root = _resolved_d_path(temp_root, must_exist=True)
    _require_distinct(backup, destination, temp_root)
    if not backup.is_file() or not temp_root.is_dir():
        raise ValueError("backup must be a file and temporary path a directory")

    with tempfile.TemporaryDirectory(prefix="sqlite-restore-", dir=temp_root) as temp_name:
        temp_dir = Path(temp_name)
        plaintext_snapshot = temp_dir / "decrypted-snapshot.sqlite"
        staged_restore = temp_dir / "restored-online.sqlite"
        decrypted_metadata = _decrypt_container(backup, plaintext_snapshot)

        with closing(_open_readonly(plaintext_snapshot)) as snapshot_connection:
            _check_integrity(snapshot_connection)
            with closing(sqlite3.connect(staged_restore)) as restored_connection:
                snapshot_connection.backup(restored_connection, pages=128, sleep=0.01)
                restored_connection.commit()
                _check_integrity(restored_connection)

        _publish_exclusive(staged_restore, destination)
        container_size, container_digest = _sha256_file(backup)
        return {
            **decrypted_metadata,
            "container_bytes": container_size,
            "container_sha256": container_digest.hex(),
            "dpapi_scope": "current-user",
        }


def restore_sqlcipher_snapshot(
    backup: Path, destination: Path, temp_root: Path
) -> dict[str, object]:
    """Unwrap a DPAPI container holding an encrypted SQLCipher snapshot."""
    _require_windows()
    backup = _resolved_d_path(backup, must_exist=True)
    destination = _destination_path(destination)
    temp_root = _resolved_d_path(temp_root, must_exist=True)
    _require_distinct(backup, destination, temp_root)
    if not backup.is_file() or not temp_root.is_dir():
        raise ValueError("backup must be a file and temporary path a directory")
    _check_temp_relationship(backup, destination, temp_root)
    with tempfile.TemporaryDirectory(prefix="sqlcipher-restore-", dir=temp_root) as temp_name:
        staged_snapshot = Path(temp_name) / "restored-snapshot.sqlcipher"
        metadata = _decrypt_container(backup, staged_snapshot)
        with staged_snapshot.open("rb") as stream:
            if stream.read(16) == b"SQLite format 3\0":
                raise ValueError("backup contains an unencrypted SQLite snapshot")
        _publish_exclusive(staged_snapshot, destination)
    container_size, container_digest = _sha256_file(backup)
    return {
        **metadata,
        "container_bytes": container_size,
        "container_sha256": container_digest.hex(),
        "dpapi_scope": "current-user",
    }


def _logical_rows(connection: sqlite3.Connection) -> list[tuple[int, str, str]]:
    return connection.execute(
        "SELECT id, label, payload FROM rehearsal_items ORDER BY id"
    ).fetchall()


def _logical_digest(rows: list[tuple[int, str, str]]) -> str:
    canonical = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def run_synthetic_rehearsal(work_root: Path) -> dict[str, object]:
    """Exercise backup/restore with synthetic rows in an ignored D: directory."""
    _require_windows()
    work_root = _resolved_d_path(work_root, must_exist=True)
    repository_root = Path(__file__).resolve().parents[1]
    allowed_roots = [
        (repository_root / ".cache").resolve(),
        (repository_root / ".local-user").resolve(),
    ]
    if not any(work_root == root or root in work_root.parents for root in allowed_roots):
        raise ValueError("synthetic rehearsal must run beneath the workspace .cache or .local-user")
    if not work_root.is_dir():
        raise ValueError("synthetic rehearsal work root must be a directory")

    with tempfile.TemporaryDirectory(prefix="sqlite-synthetic-rehearsal-", dir=work_root) as temp_name:
        sandbox = Path(temp_name)
        source = sandbox / "synthetic-source.sqlite"
        backup = sandbox / "synthetic-backup.dpapi"
        restored = sandbox / "synthetic-restored.sqlite"
        temp_root = sandbox / "temporary"
        temp_root.mkdir()
        marker = "SYNTHETIC_ONLY_MARKER_20261009"
        rows = [
            (1, marker + "_alpha", "a" * (90 * 1024)),
            (2, "ข้อมูลสังเคราะห์", "b" * (90 * 1024)),
            (3, marker + "_gamma", "c" * (90 * 1024)),
        ]

        writer = sqlite3.connect(source)
        try:
            journal_mode = writer.execute("PRAGMA journal_mode=WAL").fetchone()[0].lower()
            if journal_mode != "wal":
                raise AssertionError("synthetic fixture could not enable SQLite WAL mode")
            writer.execute(
                "CREATE TABLE rehearsal_items ("
                "id INTEGER PRIMARY KEY, label TEXT NOT NULL, payload TEXT NOT NULL)"
            )
            writer.executemany(
                "INSERT INTO rehearsal_items(id, label, payload) VALUES (?, ?, ?)", rows
            )
            writer.commit()
            _check_integrity(writer)
            source_has_wal = Path(str(source) + "-wal").is_file()
            if not source_has_wal:
                raise AssertionError("synthetic fixture did not retain a live WAL file")
            with closing(_open_readonly(source)) as connection:
                source_rows = _logical_rows(connection)
                source_digest = _logical_digest(source_rows)

            # Keep the committed WAL open while the SQLite online backup runs.
            backup_metadata = backup_sqlite(source, backup, temp_root)
        finally:
            writer.close()

        restore_metadata = restore_sqlite(backup, restored, temp_root)

        with closing(_open_readonly(restored)) as connection:
            _check_integrity(connection)
            restored_rows = _logical_rows(connection)
            restored_digest = _logical_digest(restored_rows)

        if source_rows != rows or restored_rows != rows or source_digest != restored_digest:
            raise AssertionError("synthetic restored rows or logical hash differ from the source")
        if backup_metadata["chunk_count"] < 2:
            raise AssertionError("synthetic fixture did not exercise multi-chunk DPAPI protection")

        container_bytes = backup.read_bytes()
        marker_absent = marker.encode("utf-8") not in container_bytes
        if not marker_absent:
            raise AssertionError("synthetic content marker appeared in the encrypted container")

        _, restored_file_hash_before = _sha256_file(restored)
        no_overwrite_rejected = False
        try:
            restore_sqlite(backup, restored, temp_root)
        except FileExistsError:
            no_overwrite_rejected = True
        if not no_overwrite_rejected:
            raise AssertionError("restore unexpectedly overwrote an existing destination")
        _, restored_file_hash_after = _sha256_file(restored)
        if restored_file_hash_before != restored_file_hash_after:
            raise AssertionError("existing destination changed after rejected overwrite")

        return {
            "status": "passed",
            "scope": "synthetic-local-rehearsal-only",
            "python_version": sys.version.split()[0],
            "sqlite_version": sqlite3.sqlite_version,
            "source_rows": len(source_rows),
            "restored_rows": len(restored_rows),
            "source_wal_present_during_backup": source_has_wal,
            "logical_rows_sha256": source_digest,
            "sqlite_snapshot_sha256": backup_metadata["sqlite_sha256"],
            "backup_container_sha256": backup_metadata["container_sha256"],
            "sqlite_snapshot_bytes": backup_metadata["sqlite_bytes"],
            "encrypted_container_bytes": backup_metadata["container_bytes"],
            "dpapi_scope": "current-user",
            "dpapi_ui_forbidden": True,
            "encrypted_chunks": backup_metadata["chunk_count"],
            "sqlite_integrity_check": "ok",
            "foreign_key_check": "ok",
            "plaintext_marker_in_container": False,
            "overwrite_existing_restore_rejected": True,
            "restored_snapshot_hash_matches_backup": (
                restore_metadata["sqlite_sha256"] == backup_metadata["sqlite_sha256"]
            ),
            "temporary_sandbox_removed": True,
        }


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "D:-only SQLite online backup/restore with Windows DPAPI current-user protection. "
            "Destinations must be new files; overwrite is disabled."
        )
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    backup_parser = subparsers.add_parser("backup", help="create an encrypted SQLite snapshot")
    backup_parser.add_argument("--source", required=True, help="absolute D: SQLite database path")
    backup_parser.add_argument("--destination", required=True, help="new absolute D: .dpapi path")
    backup_parser.add_argument("--temp-dir", required=True, help="existing D: temporary directory")

    restore_parser = subparsers.add_parser("restore", help="restore a snapshot to a new SQLite file")
    restore_parser.add_argument("--backup", required=True, help="absolute D: .dpapi backup path")
    restore_parser.add_argument("--destination", required=True, help="new absolute D: SQLite path")
    restore_parser.add_argument("--temp-dir", required=True, help="existing D: temporary directory")

    protect_parser = subparsers.add_parser(
        "protect-sqlcipher-snapshot",
        help="wrap a prevalidated encrypted SQLCipher snapshot in a DPAPI container",
    )
    protect_parser.add_argument("--source", required=True, help="absolute D: encrypted SQLite snapshot")
    protect_parser.add_argument("--destination", required=True, help="new absolute D: .dpapi path")
    protect_parser.add_argument("--temp-dir", required=True, help="existing D: temporary directory")

    unprotect_parser = subparsers.add_parser(
        "unprotect-sqlcipher-snapshot",
        help="unwrap a DPAPI container into a new encrypted SQLCipher snapshot file",
    )
    unprotect_parser.add_argument("--backup", required=True, help="absolute D: .dpapi backup path")
    unprotect_parser.add_argument("--destination", required=True, help="new absolute D: snapshot path")
    unprotect_parser.add_argument("--temp-dir", required=True, help="existing D: temporary directory")

    rehearsal_parser = subparsers.add_parser(
        "self-test", help="run a synthetic backup/restore test under ignored workspace storage"
    )
    rehearsal_parser.add_argument(
        "--work-root", required=True, help="existing D: workspace .cache or .local-user directory"
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "backup":
            result = backup_sqlite(Path(args.source), Path(args.destination), Path(args.temp_dir))
        elif args.command == "restore":
            result = restore_sqlite(Path(args.backup), Path(args.destination), Path(args.temp_dir))
        elif args.command == "protect-sqlcipher-snapshot":
            result = protect_sqlcipher_snapshot(
                Path(args.source), Path(args.destination), Path(args.temp_dir)
            )
        elif args.command == "unprotect-sqlcipher-snapshot":
            result = restore_sqlcipher_snapshot(
                Path(args.backup), Path(args.destination), Path(args.temp_dir)
            )
        else:
            result = run_synthetic_rehearsal(Path(args.work_root))
    except (OSError, sqlite3.Error, ValueError, RuntimeError, AssertionError) as error:
        parser.exit(2, f"error: {type(error).__name__}: {error}\n")

    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
