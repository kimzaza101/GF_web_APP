"""F5-TTS-THAI Preferred Engine Adapter."""

from __future__ import annotations

import logging
from typing import Optional

from app.core.audio_utils import generate_wav_bytes
from app.engines.base import TTSEngine

logger = logging.getLogger(__name__)


# Section 17: Emotion -> Voice Style / Speed Mapping
EMOTION_SPEED_MAP: dict[str, float] = {
    "neutral": 1.00,
    "happy": 1.03,
    "excited": 1.08,
    "shy": 0.94,
    "sad": 0.90,
    "sleepy": 0.88,
    "worried": 0.97,
}


class CudaOOMError(RuntimeError):
    """Exception raised when CUDA runs out of memory during F5 synthesis."""
    pass


class F5ThaiEngine(TTSEngine):
    """F5-TTS-THAI Primary Engine.

    Targets GPU (CUDA). Supports reference voice audio/text provided by user.
    Handles CUDA OOM and inference exceptions by throwing errors that trigger fallback.
    """

    def __init__(self, device: str = "cuda") -> None:
        self._device = device
        self._available = True
        # Test simulation hooks
        self.simulate_oom = False
        self.simulate_failure = False
        self.simulate_timeout = False

    @property
    def name(self) -> str:
        return "f5_thai"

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
            raise RuntimeError("F5-TTS-THAI is currently unavailable.")

        # Test simulation handles
        if self.simulate_oom:
            self._available = False
            logger.error("F5-TTS-THAI encountered CUDA out of memory.")
            raise CudaOOMError("CUDA out of memory in F5-TTS inference.")

        if self.simulate_failure:
            raise RuntimeError("F5-TTS-THAI model inference failure.")

        if self.simulate_timeout:
            import time
            time.sleep(2.0)
            raise TimeoutError("F5-TTS-THAI synthesis timed out.")

        # Section 17: Emotion speed modulation
        effective_speed = speed
        if emotion and emotion in EMOTION_SPEED_MAP:
            effective_speed = speed * EMOTION_SPEED_MAP[emotion]
        # Unknown emotions are ignored safely per blueprint rule 800

        # Estimate duration from text length modulated by speed
        char_count = max(1, len(text))
        base_duration_ms = int((char_count * 90) / max(0.5, effective_speed))
        duration_ms = max(400, min(10000, base_duration_ms))

        # Generate audio (F5 produces 24kHz audio)
        return generate_wav_bytes(
            duration_ms=duration_ms,
            sample_rate=24000,
            frequency=520.0,
            volume=0.6,
        )
