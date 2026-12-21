"""Fail-closed local resource and endpoint guard for the M01 embedding probe."""

from __future__ import annotations

import ctypes
import os
import re

ISOLATED_OLLAMA_ENDPOINT = "http://127.0.0.1:11435"
MIN_FREE_MEMORY_BYTES = 8 * 1024**3
MODEL_DIGEST_RE = re.compile(r"^[0-9a-f]{64}$", re.IGNORECASE)


class ResourcePreflightError(RuntimeError):
    pass


def validate_expected_model_digest(digest: str | None) -> str:
    """Require the exact SHA-256 digest before an embedding request is sent."""
    if not isinstance(digest, str) or not MODEL_DIGEST_RE.fullmatch(digest.strip()):
        raise ResourcePreflightError(
            "M01_EXPECTED_MODEL_DIGEST must be a pinned 64-character SHA-256 digest."
        )
    return digest.strip().lower()


def _unique_model_digest(model_name: str, models: list[dict], source: str) -> str:
    matches = [model for model in models if model.get("name") == model_name]
    if len(matches) != 1:
        raise ResourcePreflightError(
            f"M01 {source} must contain exactly one entry for the configured model."
        )
    digest = matches[0].get("digest")
    if not isinstance(digest, str) or not MODEL_DIGEST_RE.fullmatch(digest):
        raise ResourcePreflightError(f"M01 {source} model digest is missing or malformed.")
    return digest.lower()


def validate_model_tag_digest(
    model_name: str, models: list[dict], expected_digest: str
) -> str:
    """Check the local tag against the pinned digest before inference."""
    expected = validate_expected_model_digest(expected_digest)
    observed = _unique_model_digest(model_name, models, "tag list")
    if observed != expected:
        raise ResourcePreflightError(
            "M01 local model tag does not match the pinned profile digest."
        )
    return observed


def validate_loaded_model_digest(
    model_name: str, models: list[dict], expected_digest: str
) -> str:
    """Check the model that actually served requests against the pinned digest."""
    expected = validate_expected_model_digest(expected_digest)
    observed = _unique_model_digest(model_name, models, "loaded model list")
    if observed != expected:
        raise ResourcePreflightError(
            "M01 loaded model does not match the pinned profile digest."
        )
    return observed


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def validate_endpoint(endpoint: str) -> str:
    """Allow only the isolated M01 listener, never shared Ollama or LAN hosts."""
    if endpoint != ISOLATED_OLLAMA_ENDPOINT:
        raise ResourcePreflightError(
            "M01_OLLAMA_URL must be exactly http://127.0.0.1:11435; "
            "shared Ollama and other endpoints are not allowed."
        )
    return endpoint


def available_physical_memory_bytes() -> int:
    if os.name != "nt":
        raise ResourcePreflightError("M01 resource preflight requires Windows.")

    status = _MemoryStatusEx()
    status.dwLength = ctypes.sizeof(status)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    if not kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        raise OSError(ctypes.get_last_error(), "GlobalMemoryStatusEx failed")
    return int(status.ullAvailPhys)


def check_preflight(
    endpoint: str,
    *,
    available_bytes: int | None = None,
    minimum_bytes: int = MIN_FREE_MEMORY_BYTES,
) -> dict[str, int | str]:
    """Validate the isolated target and an 8 GiB free-RAM start reserve."""
    validate_endpoint(endpoint)
    available = (
        available_physical_memory_bytes()
        if available_bytes is None
        else available_bytes
    )
    if not isinstance(available, int) or isinstance(available, bool) or available < 0:
        raise ResourcePreflightError("Available physical memory value is invalid.")
    if not isinstance(minimum_bytes, int) or minimum_bytes <= 0:
        raise ResourcePreflightError("Minimum free-memory threshold is invalid.")
    if available < minimum_bytes:
        raise ResourcePreflightError(
            f"M01 embedding preflight stopped: {available} bytes available; "
            f"{minimum_bytes} bytes required. No Ollama request was sent."
        )
    return {
        "endpoint": ISOLATED_OLLAMA_ENDPOINT,
        "available_memory_bytes": available,
        "minimum_memory_bytes": minimum_bytes,
    }
