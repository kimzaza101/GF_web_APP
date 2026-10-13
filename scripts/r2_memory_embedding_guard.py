"""Fail-closed local resource and endpoint guard for the M01 embedding probe."""

from __future__ import annotations

import ctypes
import os

ISOLATED_OLLAMA_ENDPOINT = "http://127.0.0.1:11435"
MIN_FREE_MEMORY_BYTES = 8 * 1024**3


class ResourcePreflightError(RuntimeError):
    pass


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
