"""Tests for Engine Selection and Resilience Fallback."""

import pytest
from app.core.config import Settings
from app.engines.manager import EngineManager, TTSSynthesisError


def test_primary_engine_success() -> None:
    settings = Settings()
    manager = EngineManager(settings)
    manager.f5_engine.simulate_success = True

    audio_bytes, engine_used, fallback_used, fallback_reason = manager.synthesize(
        text="สวัสดีครับ",
        voice_id="secretary_main",
        preferred_engine="f5_thai",
        speed=1.0,
        emotion="happy",
    )

    assert engine_used == "f5_thai"
    assert fallback_used is False
    assert fallback_reason is None
    assert len(audio_bytes) > 44  # Valid WAV bytes


def test_fallback_on_cuda_oom() -> None:
    settings = Settings()
    manager = EngineManager(settings)

    # Simulate CUDA OOM on F5
    manager.f5_engine.simulate_oom = True
    manager.vachana_engine.set_available(True)

    audio_bytes, engine_used, fallback_used, fallback_reason = manager.synthesize(
        text="ทดสอบระบบเมื่อเกิด GPU OOM",
        preferred_engine="f5_thai",
    )

    assert engine_used == "vachana"
    assert fallback_used is True
    assert fallback_reason == "f5_cuda_oom"
    assert len(audio_bytes) > 44
    assert manager.f5_engine.health() is False  # Marked unavailable


def test_fallback_on_inference_failure() -> None:
    settings = Settings()
    manager = EngineManager(settings)

    # Simulate inference failure on F5
    manager.f5_engine.simulate_failure = True
    manager.vachana_engine.set_available(True)

    audio_bytes, engine_used, fallback_used, fallback_reason = manager.synthesize(
        text="ทดสอบกรณี F5 ล้มเหลว",
        preferred_engine="f5_thai",
    )

    assert engine_used == "vachana"
    assert fallback_used is True
    assert fallback_reason == "f5_inference_failed"
    assert len(audio_bytes) > 44


def test_fallback_on_timeout() -> None:
    settings = Settings()
    manager = EngineManager(settings)

    manager.f5_engine.simulate_timeout = True
    manager.vachana_engine.set_available(True)

    audio_bytes, engine_used, fallback_used, fallback_reason = manager.synthesize(
        text="ทดสอบกรณี Timeout",
        preferred_engine="f5_thai",
    )

    assert engine_used == "vachana"
    assert fallback_used is True
    assert fallback_reason == "f5_timeout"


def test_both_engines_fail_raises_error() -> None:
    settings = Settings()
    manager = EngineManager(settings)

    manager.f5_engine.simulate_failure = True
    manager.vachana_engine.set_available(True)
    manager.vachana_engine.simulate_failure = True

    with pytest.raises(TTSSynthesisError) as exc_info:
        manager.synthesize(text="ทั้งสอง engine ล้มเหลว")

    assert "both failed" in str(exc_info.value)


def test_unknown_emotion_does_not_crash() -> None:
    settings = Settings()
    manager = EngineManager(settings)
    manager.f5_engine.simulate_success = True

    # Unknown emotion string
    audio_bytes, engine_used, fallback_used, _ = manager.synthesize(
        text="ทดสอบ unknown emotion",
        emotion="extremely_surprised_custom_state",
    )

    assert len(audio_bytes) > 44
    assert engine_used == "f5_thai"
