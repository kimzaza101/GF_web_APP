"""Bounded in-memory caches for private synthesized audio."""

from __future__ import annotations

import hashlib
import threading
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Optional


@dataclass
class CacheEntry:
    audio_bytes: bytes
    duration_ms: int
    expires_at: float


class AudioCache:
    """In-memory synthesis cache; audio is never persisted to disk."""

    def __init__(
        self,
        cache_dir: Optional[Path] = None,
        ttl_seconds: int = 900,
        enabled: bool = False,
        max_items: int = 128,
        max_bytes: int = 64 * 1024 * 1024,
        clock=time.time,
    ) -> None:
        # Keep the argument for configuration compatibility, but never create or use it.
        del cache_dir
        self.ttl_seconds = max(1, ttl_seconds)
        self.enabled = enabled
        self.max_items = max(1, max_items)
        self.max_bytes = max(1, max_bytes)
        self._clock = clock
        self._entries: OrderedDict[str, CacheEntry] = OrderedDict()
        self._total_bytes = 0
        self._lock = threading.Lock()

    @staticmethod
    def compute_key(
        engine: str,
        voice_id: str,
        text: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
    ) -> str:
        """Compute a content key without retaining source text in cache metadata."""
        raw = f"{engine}:{voice_id}:{text.strip()}:{speed:.2f}:{emotion or ''}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def _remove(self, key: str) -> None:
        entry = self._entries.pop(key, None)
        if entry:
            self._total_bytes -= len(entry.audio_bytes)

    def _evict_expired(self, now: float) -> None:
        for key, entry in list(self._entries.items()):
            if entry.expires_at <= now:
                self._remove(key)

    def get(self, key: str) -> Optional[tuple[bytes, int]]:
        if not self.enabled:
            return None
        now = self._clock()
        with self._lock:
            self._evict_expired(now)
            entry = self._entries.get(key)
            if not entry:
                return None
            self._entries.move_to_end(key)
            return entry.audio_bytes, entry.duration_ms

    def set(self, key: str, audio_bytes: bytes, duration_ms: int) -> None:
        if not self.enabled or len(audio_bytes) > self.max_bytes:
            return
        now = self._clock()
        with self._lock:
            self._evict_expired(now)
            self._remove(key)
            while self._entries and (
                len(self._entries) >= self.max_items
                or self._total_bytes + len(audio_bytes) > self.max_bytes
            ):
                self._remove(next(iter(self._entries)))
            self._entries[key] = CacheEntry(
                audio_bytes=bytes(audio_bytes),
                duration_ms=duration_ms,
                expires_at=now + self.ttl_seconds,
            )
            self._total_bytes += len(audio_bytes)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()
            self._total_bytes = 0


@dataclass
class AudioObject:
    audio_bytes: bytes
    expires_at: float


class AudioObjectStore:
    """Short-lived bounded in-memory store backing protected audio URLs."""

    def __init__(
        self,
        ttl_seconds: int = 900,
        max_items: int = 128,
        max_bytes: int = 64 * 1024 * 1024,
        clock=time.time,
    ) -> None:
        self.ttl_seconds = max(1, ttl_seconds)
        self.max_items = max(1, max_items)
        self.max_bytes = max(1, max_bytes)
        self._clock = clock
        self._objects: OrderedDict[str, AudioObject] = OrderedDict()
        self._total_bytes = 0
        self._lock = threading.Lock()

    def _remove(self, key: str) -> None:
        item = self._objects.pop(key, None)
        if item:
            self._total_bytes -= len(item.audio_bytes)

    def _evict_expired(self, now: float) -> None:
        for key, item in list(self._objects.items()):
            if item.expires_at <= now:
                self._remove(key)

    def put(self, audio_bytes: bytes) -> str:
        if len(audio_bytes) > self.max_bytes:
            raise ValueError("Audio object exceeds the in-memory size limit.")
        now = self._clock()
        with self._lock:
            self._evict_expired(now)
            while self._objects and (
                len(self._objects) >= self.max_items
                or self._total_bytes + len(audio_bytes) > self.max_bytes
            ):
                self._remove(next(iter(self._objects)))
            audio_id = str(uuid.uuid4())
            self._objects[audio_id] = AudioObject(
                audio_bytes=bytes(audio_bytes),
                expires_at=now + self.ttl_seconds,
            )
            self._total_bytes += len(audio_bytes)
            return audio_id

    def get(self, audio_id: str) -> Optional[bytes]:
        now = self._clock()
        with self._lock:
            self._evict_expired(now)
            item = self._objects.get(audio_id)
            if not item:
                return None
            self._objects.move_to_end(audio_id)
            return item.audio_bytes

    def delete(self, audio_id: str) -> bool:
        with self._lock:
            self._evict_expired(self._clock())
            if audio_id not in self._objects:
                return False
            self._remove(audio_id)
            return True

    def clear(self) -> None:
        with self._lock:
            self._objects.clear()
            self._total_bytes = 0
