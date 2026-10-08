"""API Integration tests for FastAPI endpoints."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app


def test_api_health_endpoint() -> None:
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "engines" in data
    assert "f5_thai" in data["engines"]
    assert "vachana" in data["engines"]
    assert data["engines"]["f5_thai"]["device"] == "cuda"
    assert data["engines"]["vachana"]["device"] == "cpu"


def test_api_synthesize_and_retrieve_audio() -> None:
    client = TestClient(app)
    req_body = {
        "text": "สวัสดีครับ วันนี้มีนัดตอนบ่ายสองนะ",
        "voice_id": "secretary_main",
        "preferred_engine": "f5_thai",
        "speed": 1.0,
        "emotion": "happy",
        "request_id": "test-req-001",
    }
    response = client.post("/v1/tts", json=req_body)
    assert response.status_code == 200
    data = response.json()

    assert data["request_id"] == "test-req-001"
    assert data["engine"] == "f5_thai"
    assert data["format"] == "wav"
    assert data["sample_rate"] == 24000
    assert data["duration_ms"] > 0
    assert "audio_url" in data
    assert data["fallback_used"] is False

    # Retrieve the audio binary
    audio_res = client.get(data["audio_url"])
    assert audio_res.status_code == 200
    assert audio_res.headers["content-type"] == "audio/wav"
    assert len(audio_res.content) > 44  # Valid WAV length


def test_api_empty_text_rejected() -> None:
    client = TestClient(app)
    req_body = {
        "text": "   ",
        "voice_id": "secretary_main",
    }
    response = client.post("/v1/tts", json=req_body)
    assert response.status_code == 400
    data = response.json()
    assert data["success"] is False
    assert data["error"]["code"] == "TTS_INVALID_REQUEST"


def test_api_text_too_long_rejected() -> None:
    client = TestClient(app)
    req_body = {
        "text": "ข้อความ" * 200,  # > 500 chars
        "voice_id": "secretary_main",
    }
    response = client.post("/v1/tts", json=req_body)
    assert response.status_code == 400
    data = response.json()
    assert data["success"] is False
    assert data["error"]["code"] == "TTS_TEXT_TOO_LONG"


def test_api_interrupt_endpoint() -> None:
    client = TestClient(app)
    response = client.post(
        "/v1/tts/interrupt",
        json={"conversation_id": "conv-test", "request_id": "req-test"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    assert "cancelled_count" in data


def test_api_audio_not_found() -> None:
    client = TestClient(app)
    response = client.get("/v1/audio/non-existent-id.wav")
    assert response.status_code == 404
    data = response.json()
    assert data["success"] is False
    assert data["error"]["code"] == "TTS_AUDIO_NOT_FOUND"


def test_api_auth_token_enforcement(monkeypatch) -> None:
    # Set auth token in settings
    monkeypatch.setenv("TTS_AUTH_TOKEN", "secret-test-token")
    # Need to reload settings dependency or inject
    from app.core import config
    config.get_settings.cache_clear()

    client = TestClient(app)

    # Missing token -> 401
    resp_no_token = client.post("/v1/tts", json={"text": "ข้อความทดสอบ"})
    assert resp_no_token.status_code == 401

    # Valid token -> 200
    resp_with_token = client.post(
        "/v1/tts",
        json={"text": "ข้อความทดสอบ"},
        headers={"Authorization": "Bearer secret-test-token"},
    )
    assert resp_with_token.status_code == 200

    # Cleanup settings cache
    monkeypatch.delenv("TTS_AUTH_TOKEN", raising=False)
    config.get_settings.cache_clear()
