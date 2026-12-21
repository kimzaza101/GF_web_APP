from __future__ import annotations

import json

import httpx
import pytest

from app.core.audio_utils import generate_wav_bytes
from app.engines.f5_thai import F5ThaiEngine, _warm_service_base_url


def test_f5_adapter_uses_loopback_warm_service_and_auth(monkeypatch) -> None:
    expected_audio = generate_wav_bytes(duration_ms=100)
    observed: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        observed.append(request)
        if request.url.path == "/health":
            return httpx.Response(
                200,
                json={
                    "status": "ready",
                    "device": "cuda",
                    "gpu": "RTX Test",
                    "model_loaded": True,
                },
            )
        assert request.url.path == "/synthesize"
        assert request.headers["authorization"] == "Bearer test-warm-token"
        assert json.loads(request.content) == {
            "gen_text": "เสียงทดสอบ",
            "speed": 1.0,
            "step": 32,
            "cfg": 2.0,
            "ref_audio": "voice_0001.wav",
            "ref_text": "เสียงอ้างอิงทดสอบ",
        }
        return httpx.Response(
            200,
            content=expected_audio,
            headers={"content-type": "audio/wav"},
        )

    monkeypatch.setenv("F5_WARM_URL", "http://127.0.0.1:8092")
    monkeypatch.setenv("F5_WARM_TOKEN", "test-warm-token")
    engine = F5ThaiEngine(transport=httpx.MockTransport(handle))

    assert engine.health() is True
    assert (
        engine.synthesize(
            "เสียงทดสอบ",
            "ignored",
            reference_audio="voice_0001.wav",
            reference_text="เสียงอ้างอิงทดสอบ",
        )
        == expected_audio
    )
    assert [request.url.path for request in observed] == ["/health", "/synthesize"]


@pytest.mark.parametrize(
    "warm_url",
    [
        "https://127.0.0.1:8092",
        "http://localhost:8092",
        "http://127.0.0.2:8092",
        "http://127.0.0.1:8092/private",
        "http://user@127.0.0.1:8092",
        "http://127.0.0.1:8092?redirect=https://example.invalid",
    ],
)
def test_f5_warm_url_rejects_non_loopback_or_ambiguous_urls(monkeypatch, warm_url: str) -> None:
    monkeypatch.setenv("F5_WARM_URL", warm_url)
    assert _warm_service_base_url() is None
    assert F5ThaiEngine().health() is False


def test_f5_health_rejects_degraded_cuda_service(monkeypatch) -> None:
    monkeypatch.setenv("F5_WARM_URL", "http://127.0.0.1:8092")

    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200,
            json={
                "status": "degraded",
                "device": "cuda",
                "gpu": "RTX Test",
                "model_loaded": False,
            },
        )
    )
    assert F5ThaiEngine(transport=transport).health() is False


def test_f5_health_accepts_idle_cuda_service_before_lazy_model_load(monkeypatch) -> None:
    monkeypatch.setenv("F5_WARM_URL", "http://127.0.0.1:8092")
    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200,
            json={
                "status": "ready",
                "device": "cuda",
                "gpu": "RTX Test",
                "model_loaded": False,
            },
        )
    )

    assert F5ThaiEngine(transport=transport).health() is True


def test_f5_adapter_rejects_invalid_audio_response(monkeypatch) -> None:
    monkeypatch.setenv("F5_WARM_URL", "http://127.0.0.1:8092")
    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200,
            content=b"not audio",
            headers={"content-type": "audio/wav"},
        )
    )
    with pytest.raises(RuntimeError, match="invalid WAV"):
        F5ThaiEngine(transport=transport).synthesize("test", "ignored")


def test_vachana_does_not_claim_synthetic_tone_as_speech() -> None:
    from app.engines.vachana import VachanaEngine

    engine = VachanaEngine()
    assert engine.health() is False
    with pytest.raises(RuntimeError, match="not installed"):
        engine.synthesize("test", "ignored")
