"""Audio cache with in-memory metadata and file/bytes storage."""

from __future__ import annotations

import hashlib
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional


@dataclass
class CacheEntry:
    audio_bytes: bytes
    duration_ms: int
    expires_at: float
    created_at: float


class AudioCache:
    """Thread-safe audio cache with configurable TTL."""

    def __init__(self, cache_dir: Optional[Path] = None, ttl_seconds: int = 86400, enabled: bool = True) -> None:
        self.cache_dir = cache_dir
        self.ttl_seconds = ttl_seconds
        self.enabled = enabled
        self._entries: dict[str, CacheEntry] = {}
        self._lock = threading.Lock()

        if self.cache_dir:
            self.cache_dir.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def compute_key(
        engine: str,
        voice_id: str,
        text: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
    ) -> str:
        """Compute deterministic SHA-256 cache key from synthesis parameters."""
        raw = f"{engine}:{voice_id}:{text.strip()}:{speed:.2f}:{emotion or ''}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(self, key: str) -> Optional[tuple[bytes, int]]:
        """Retrieve cached audio bytes and duration_ms if entry exists and is not expired."""
        if not self.enabled:
            return None

        now = time.time()
        with self._lock:
            entry = self._entries.get(key)
            if not entry:
                # Check disk cache if cache_dir is specified
                if self.cache_dir:
                    audio_file = self.cache_dir / f"{key}.wav"
                    meta_file = self.cache_dir / f"{key}.meta"
                    if audio_file.exists() and meta_file.exists():
                        try:
                            meta_text = meta_file.read_text(encoding="utf-8")
                            duration_str, exp_str = meta_text.strip().split(",")
                            expires_at = float(exp_str)
                            if expires_at > now:
                                audio_bytes = audio_file.read_bytes()
                                duration_ms = int(duration_str)
                                self._entries[key] = CacheEntry(
                                    audio_bytes=audio_bytes,
                                    duration_ms=duration_ms,
                                    expires_at=expires_at,
                                    created_at=now,
                                )
                                return audio_bytes, duration_ms
                            else:
                                audio_file.unlink(missing_ok=True)
                                meta_file.unlink(missing_ok=True)
                        except Exception:
                            pass
                return None

            if entry.expires_at <= now:
                del self._entries[key]
                return None

            return entry.audio_bytes, entry.duration_ms

    def set(self, key: str, audio_bytes: bytes, duration_ms: int) -> None:
        """Save synthesized audio into cache."""
        if not self.enabled:
            return

        now = time.time()
        expires_at = now + self.ttl_seconds
        with self._lock:
            self._entries[key] = CacheEntry(
                audio_bytes=audio_bytes,
                duration_ms=duration_ms,
                expires_at=expires_at,
                created_at=now,
            )

        if self.cache_dir:
            try:
                audio_file = self.cache_dir / f"{key}.wav"
                meta_file = self.cache_dir / f"{key}.meta"
                audio_file.write_bytes(audio_bytes)
                meta_file.write_text(f"{duration_ms},{expires_at}", encoding="utf-8")
            except Exception:
                pass

    def clear(self) -> None:
        """Clear all in-memory entries."""
        with self._lock:
            self._entries.clear()
