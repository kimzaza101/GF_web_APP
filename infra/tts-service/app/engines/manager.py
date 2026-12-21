"""Engine Manager coordinating primary engine and CPU fallback."""

from __future__ import annotations

import logging
from typing import Optional

from app.core.config import Settings
from app.engines.base import TTSEngine
from app.engines.f5_thai import CudaOOMError, F5ThaiEngine
from app.engines.vachana import VachanaEngine

logger = logging.getLogger(__name__)


class TTSSynthesisError(Exception):
    """Raised when both primary and fallback engines fail."""
    def __init__(self, message: str, code: str = "TTS_SYNTHESIS_FAILED") -> None:
        super().__init__(message)
        self.code = code


class EngineManager:
    """Coordinates engine execution, health checks, and fallback."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.f5_engine = F5ThaiEngine(device=settings.f5_device)
        self.vachana_engine = VachanaEngine(device=settings.vachana_device)
        self.engines: dict[str, TTSEngine] = {
            "f5_thai": self.f5_engine,
            "vachana": self.vachana_engine,
        }

    def get_statuses(self) -> dict[str, dict]:
        """Return availability and device for all registered engines."""
        return {
            name: {
                "available": engine.health(),
                "device": engine.device,
            }
            for name, engine in self.engines.items()
        }

    def synthesize(
        self,
        text: str,
        voice_id: str = "secretary_main",
        preferred_engine: Optional[str] = None,
        speed: float = 1.0,
        emotion: Optional[str] = None,
        reference_audio: Optional[str] = None,
        reference_text: Optional[str] = None,
        sampling_steps: int = 32,
        cfg_strength: float = 2.0,
    ) -> tuple[bytes, str, bool, Optional[str]]:
        """Synthesize speech with automatic fallback.

        Returns: (audio_bytes, engine_used, fallback_used, fallback_reason)
        """
        engine_choice = preferred_engine or self.settings.tts_default_engine
        primary_engine = self.engines.get(engine_choice) or self.f5_engine
        fallback_engine = self.vachana_engine

        # Case 1: Primary engine is F5 and is requested
        if primary_engine.name == "f5_thai":
            if primary_engine.health():
                try:
                    audio_bytes = primary_engine.synthesize(
                        text=text,
                        voice_id=voice_id,
                        speed=speed,
                        emotion=emotion,
                        reference_audio=reference_audio or self.settings.tts_reference_audio,
                        reference_text=reference_text or self.settings.tts_reference_text,
                        sampling_steps=sampling_steps,
                        cfg_strength=cfg_strength,
                    )
                    return audio_bytes, "f5_thai", False, None
                except CudaOOMError as oom_err:
                    fallback_reason = "f5_cuda_oom"
                    logger.warning(
                        "F5-TTS CUDA OOM encountered. Falling back to Vachana: %s",
                        oom_err,
                    )
                except TimeoutError as to_err:
                    fallback_reason = "f5_timeout"
                    logger.warning(
                        "F5-TTS timed out. Falling back to Vachana: %s",
                        to_err,
                    )
                except Exception as ex:
                    fallback_reason = "f5_inference_failed"
                    logger.warning(
                        "F5-TTS synthesis failed. Falling back to Vachana: %s",
                        ex,
                    )
            else:
                fallback_reason = "f5_unavailable"
                logger.info("F5-TTS is unavailable. Directing to fallback engine.")

            # Attempt Vachana fallback
            if fallback_engine.health():
                try:
                    audio_bytes = fallback_engine.synthesize(
                        text=text,
                        voice_id=voice_id,
                        speed=speed,
                        emotion=emotion,
                        reference_audio=reference_audio,
                        reference_text=reference_text,
                    )
                    return audio_bytes, "vachana", True, fallback_reason
                except Exception as fb_ex:
                    logger.error("Vachana fallback also failed: %s", fb_ex)
                    raise TTSSynthesisError(
                        f"Primary engine ({fallback_reason}) and fallback engine both failed: {fb_ex}",
                        code="TTS_SYNTHESIS_FAILED",
                    )
            else:
                raise TTSSynthesisError(
                    f"F5 engine failed ({fallback_reason}) and fallback engine is unavailable.",
                    code="TTS_ENGINE_UNAVAILABLE",
                )

        # Case 2: Direct request for Vachana
        if fallback_engine.health():
            try:
                audio_bytes = fallback_engine.synthesize(
                    text=text,
                    voice_id=voice_id,
                    speed=speed,
                    emotion=emotion,
                    reference_audio=reference_audio,
                    reference_text=reference_text,
                )
                return audio_bytes, "vachana", False, None
            except Exception as fb_ex:
                raise TTSSynthesisError(
                    f"Vachana synthesis failed: {fb_ex}",
                    code="TTS_SYNTHESIS_FAILED",
                )

        raise TTSSynthesisError(
            "No TTS engine is currently available.",
            code="TTS_ENGINE_UNAVAILABLE",
        )
