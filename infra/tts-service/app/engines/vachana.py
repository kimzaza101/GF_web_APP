"""Vachana adapter placeholder, disabled until a real engine is installed."""

from __future__ import annotations

from typing import Optional

from app.core.audio_utils import generate_wav_bytes
from app.engines.base import TTSEngine


class VachanaEngine(TTSEngine):
    """Reports unavailable rather than presenting a test tone as speech."""

    def __init__(self, device: str = "cpu") -> None:
        self._device = device
        self.simulate_available = False
        self.simulate_failure = False

    @property
    def name(self) -> str:
        return "vachana"

    @property
    def device(self) -> str:
        return self._device

    def health(self) -> bool:
        return self.simulate_available

    def set_available(self, available: bool) -> None:
        self.simulate_available = available

    def synthesize(
        self,
        text: str,
        voice_id: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
        reference_audio: Optional[str] = None,
        reference_text: Optional[str] = None,
    ) -> bytes:
        del voice_id, emotion, reference_audio, reference_text
        if not self.simulate_available:
            raise RuntimeError("Vachana CPU synthesis is not installed.")
        if self.simulate_failure:
            raise RuntimeError("Vachana CPU synthesis failed.")
        duration_ms = max(400, min(10_000, int((max(1, len(text)) * 85) / max(0.5, speed))))
        return generate_wav_bytes(
            duration_ms=duration_ms,
            sample_rate=24000,
            frequency=440.0,
            volume=0.5,
        )
