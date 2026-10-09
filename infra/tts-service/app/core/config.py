"""Configuration management for TTS Service."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


def _parse_bool(val: str | None, default: bool) -> bool:
    if val is None:
        return default
    return val.strip().lower() in ("true", "1", "yes", "on")


def _parse_int(val: str | None, default: int) -> int:
    if val is None:
        return default
    try:
        return int(val.strip())
    except ValueError:
        return default


def _parse_float(val: str | None, default: float) -> float:
    if val is None:
        return default
    try:
        return float(val.strip())
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    # Server network bindings
    tts_host: str = "127.0.0.1"
    tts_port: int = 8090

    # Engine selection
    tts_default_engine: str = "f5_thai"
    tts_fallback_engine: str = "vachana"

    # Default voice config (actual voice provided by user/operator later)
    tts_voice_id: str = "secretary_main"
    tts_reference_audio: str = "/voices/secretary_main.wav"
    tts_reference_text: str = ""

    # Preload & Warmup
    tts_preload_f5: bool = True
    tts_preload_fallback: bool = True

    # Cache
    tts_cache_enabled: bool = True
    tts_cache_ttl_seconds: int = 86400

    # Timeouts & Auth
    tts_request_timeout_seconds: float = 15.0
    tts_auth_token: str = ""

    # Hardware devices
    f5_device: str = "cuda"
    vachana_device: str = "cpu"

    # Limits and Chunker
    max_text_length: int = 2000
    soft_limit_chars: int = 80
    hard_limit_chars: int = 140

    # Base directory
    base_dir: Path = Path(__file__).resolve().parent.parent.parent


def load_settings() -> Settings:
    """Load settings from environment variables with sensible defaults."""
    return Settings(
        tts_host=os.getenv("TTS_HOST", "127.0.0.1"),
        tts_port=_parse_int(os.getenv("TTS_PORT"), 8090),
        tts_default_engine=os.getenv("TTS_DEFAULT_ENGINE", "f5_thai"),
        tts_fallback_engine=os.getenv("TTS_FALLBACK_ENGINE", "vachana"),
        tts_voice_id=os.getenv("TTS_VOICE_ID", "secretary_main"),
        tts_reference_audio=os.getenv("TTS_REFERENCE_AUDIO", "/voices/secretary_main.wav"),
        tts_reference_text=os.getenv("TTS_REFERENCE_TEXT", ""),
        tts_preload_f5=_parse_bool(os.getenv("TTS_PRELOAD_F5"), True),
        tts_preload_fallback=_parse_bool(os.getenv("TTS_PRELOAD_FALLBACK"), True),
        tts_cache_enabled=_parse_bool(os.getenv("TTS_CACHE_ENABLED"), True),
        tts_cache_ttl_seconds=_parse_int(os.getenv("TTS_CACHE_TTL_SECONDS"), 86400),
        tts_request_timeout_seconds=_parse_float(os.getenv("TTS_REQUEST_TIMEOUT_SECONDS"), 15.0),
        tts_auth_token=os.getenv("TTS_AUTH_TOKEN", ""),
        f5_device=os.getenv("F5_DEVICE", "cuda"),
        vachana_device=os.getenv("VACHANA_DEVICE", "cpu"),
        max_text_length=_parse_int(os.getenv("TTS_MAX_TEXT_LENGTH"), 500),
        soft_limit_chars=_parse_int(os.getenv("TTS_SOFT_LIMIT_CHARS"), 80),
        hard_limit_chars=_parse_int(os.getenv("TTS_HARD_LIMIT_CHARS"), 140),
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()
