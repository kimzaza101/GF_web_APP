"""Unit tests for Whisper STT engine and dataset transcription."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from app.stt.whisper_engine import WhisperSTTEngine, TranscriptionResult


@pytest.fixture(scope="module")
def stt_engine() -> WhisperSTTEngine:
    """Fixture to load a lightweight Whisper model for tests."""
    return WhisperSTTEngine(model_size="base", device="auto")


@pytest.fixture
def sample_wav_path() -> Path:
    repo_root = Path(__file__).resolve().parent.parent.parent
    wav_path = repo_root / "voices" / "dataset" / "wavs" / "voice_0001.wav"
    assert wav_path.exists(), f"Sample wav not found at {wav_path}"
    return wav_path


def test_stt_transcribe_single_file(stt_engine: WhisperSTTEngine, sample_wav_path: Path) -> None:
    result = stt_engine.transcribe_file(sample_wav_path, language="th")
    assert isinstance(result, TranscriptionResult)
    assert result.filename == "voice_0001.wav"
    assert result.duration > 0
    assert len(result.text) > 0
    assert result.language == "th"


def test_stt_file_not_found(stt_engine: WhisperSTTEngine) -> None:
    with pytest.raises(FileNotFoundError):
        stt_engine.transcribe_file("non_existent_audio_12345.wav")


def test_stt_transcribe_directory_pipe(
    stt_engine: WhisperSTTEngine,
    sample_wav_path: Path,
    tmp_path: Path,
) -> None:
    # Set up temp dir with sample wav
    input_dir = tmp_path / "wavs"
    input_dir.mkdir()
    target_wav = input_dir / "test_0001.wav"
    target_wav.write_bytes(sample_wav_path.read_bytes())

    output_csv = tmp_path / "metadata.csv"

    results = stt_engine.transcribe_directory(
        input_dir=input_dir,
        output_csv=output_csv,
        format_type="pipe",
        language="th",
        resume=False,
    )

    assert len(results) == 1
    assert output_csv.exists()

    content = output_csv.read_text(encoding="utf-8").strip()
    assert content.startswith("test_0001.wav|")


def test_stt_transcribe_directory_csv_format(
    stt_engine: WhisperSTTEngine,
    sample_wav_path: Path,
    tmp_path: Path,
) -> None:
    input_dir = tmp_path / "wavs"
    input_dir.mkdir()
    target_wav = input_dir / "test_0002.wav"
    target_wav.write_bytes(sample_wav_path.read_bytes())

    output_csv = tmp_path / "dataset.csv"

    results = stt_engine.transcribe_directory(
        input_dir=input_dir,
        output_csv=output_csv,
        format_type="csv",
        language="th",
        resume=False,
    )

    assert len(results) == 1
    assert output_csv.exists()

    lines = [line.strip() for line in output_csv.read_text(encoding="utf-8").strip().splitlines()]
    assert len(lines) == 2
    assert lines[0].startswith("audio_file,text,duration_sec")
    assert lines[1].startswith("test_0002.wav,")


def test_stt_web_ui_endpoint() -> None:
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.get("/stt")
    assert response.status_code == 200
    assert "Whisper STT Studio" in response.text


def test_stt_api_dataset_endpoint() -> None:
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.get("/api/stt/dataset")
    assert response.status_code == 200
    data = response.json()
    assert "files" in data
    assert "total_files" in data
    assert data["total_files"] >= 1


def test_stt_api_audio_stream() -> None:
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.get("/api/stt/audio/voice_0001.wav")
    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/wav"


def test_stt_cloned_voices_list() -> None:
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.get("/api/stt/cloned-voices")
    assert response.status_code == 200
    data = response.json()
    assert "cloned_voices" in data
    assert isinstance(data["cloned_voices"], list)


def test_stt_web_ui_has_voice_cloning_studio() -> None:
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    response = client.get("/stt")
    assert response.status_code == 200
    assert "F5-TTS Voice Cloning Studio" in response.text
    assert "cloneTextInput" in response.text
    assert "cloneRefAudio" in response.text
    assert "synthesizeClonedVoice" in response.text

