"""VachanaTTS2 / CPU Fallback Engine Adapter."""

from __future__ import annotations

import logging
from typing import Optional

from app.core.audio_utils import generate_wav_bytes
from app.engines.base import TTSEngine

logger = logging.getLogger(__name__)


class VachanaEngine(TTSEngine):
    """VachanaTTS2 Fallback Engine.

    Targets CPU for maximum resilience when GPU is busy or OOM with LLM/Ollama.
    """

    def __init__(self, device: str = "cpu") -> None:
        self._device = device
        self._available = True
        self.simulate_failure = False

    @property
    def name(self) -> str:
        return "vachana"

    @property
    def device(self) -> str:
        return self._device

    def health(self) -> bool:
        return self._available

    def set_available(self, available: bool) -> None:
        self._available = available

    def synthesize(
        self,
        text: str,
        voice_id: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
        reference_audio: Optional[str] = None,
        reference_text: Optional[str] = None,
    ) -> bytes:
        if not self._available:
            raise RuntimeError("Vachana fallback engine is currently unavailable.")

        if self.simulate_failure:
            raise RuntimeError("Vachana fallback engine failed synthesis.")

        char_count = max(1, len(text))
        base_duration_ms = int((char_count * 85) / max(0.5, speed))
        duration_ms = max(400, min(10000, base_duration_ms))

        # Generate audio (CPU fallback produces 24kHz audio)
        return generate_wav_bytes(
            duration_ms=duration_ms,
            sample_rate=24000,
            frequency=440.0,
            volume=0.5,
        )
