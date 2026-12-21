from __future__ import annotations

import pytest

from app.core.f5_reference import load_reference_from_metadata


def _make_voice_library(root):
    voice_root = root / "voices"
    dataset_wavs = voice_root / "dataset" / "wavs"
    dataset_wavs.mkdir(parents=True)
    (voice_root / "secretary_main.wav").write_bytes(b"configured voice")
    (dataset_wavs / "voice_0001.wav").write_bytes(b"dataset voice")
    (voice_root / "dataset" / "metadata.csv").write_text(
        "voice_0001.wav|เสียงอ้างอิงจาก metadata\n", encoding="utf-8"
    )
    return voice_root, dataset_wavs


def test_explicit_reference_uses_configured_voice_library_file(tmp_path) -> None:
    voice_root, _ = _make_voice_library(tmp_path)

    audio_path, transcript = load_reference_from_metadata(
        "/voices/secretary_main.wav", service_root=tmp_path
    )

    assert audio_path == voice_root / "secretary_main.wav"
    assert transcript == ""


def test_explicit_dataset_reference_uses_its_transcript(tmp_path) -> None:
    _, dataset_wavs = _make_voice_library(tmp_path)

    audio_path, transcript = load_reference_from_metadata(
        "voice_0001.wav", service_root=tmp_path
    )

    assert audio_path == dataset_wavs / "voice_0001.wav"
    assert transcript == "เสียงอ้างอิงจาก metadata"


def test_explicit_missing_reference_does_not_fall_back_to_another_voice(
    tmp_path,
) -> None:
    _make_voice_library(tmp_path)

    with pytest.raises(FileNotFoundError, match="Configured F5 reference audio"):
        load_reference_from_metadata("missing.wav", service_root=tmp_path)


def test_reference_path_cannot_escape_the_voice_library(tmp_path) -> None:
    _make_voice_library(tmp_path)
    (tmp_path / "outside.wav").write_bytes(b"outside voice")

    with pytest.raises(FileNotFoundError, match="Configured F5 reference audio"):
        load_reference_from_metadata("../outside.wav", service_root=tmp_path)


def test_implicit_reference_uses_first_transcribed_dataset_voice(tmp_path) -> None:
    _, dataset_wavs = _make_voice_library(tmp_path)

    audio_path, transcript = load_reference_from_metadata(service_root=tmp_path)

    assert audio_path == dataset_wavs / "voice_0001.wav"
    assert transcript == "เสียงอ้างอิงจาก metadata"
