from __future__ import annotations

from pathlib import Path
import pytest

from app.core.f5_assets import F5_REVISION, VOCOS_REVISION, offline_f5_assets_ready


@pytest.fixture(autouse=True)
def small_checkpoint_fixture(monkeypatch):
    monkeypatch.setattr(
        "app.core.f5_assets.F5_CHECKPOINT_BYTES", len(b"test fixture")
    )


def make_cache(root: Path) -> Path:
    checkpoint = None
    for repository, revision, names in (
        (
            "models--VIZINTZOR--F5-TTS-THAI",
            F5_REVISION,
            ["model_1000000.pt", "vocab.txt"],
        ),
        (
            "models--charactr--vocos-mel-24khz",
            VOCOS_REVISION,
            ["config.yaml", "pytorch_model.bin"],
        ),
    ):
        base = root / repository
        (base / "refs").mkdir(parents=True)
        (base / "refs" / "main").write_text(revision)
        snapshot = base / "snapshots" / revision
        snapshot.mkdir(parents=True)
        for name in names:
            artifact = snapshot / name
            artifact.write_bytes(b"test fixture")
            if name == "model_1000000.pt":
                checkpoint = artifact
    assert checkpoint is not None
    return checkpoint


def test_complete_qualified_cache_is_ready(tmp_path):
    make_cache(tmp_path)
    assert offline_f5_assets_ready(tmp_path)


def test_missing_cache_never_advertises_ready(tmp_path):
    assert not offline_f5_assets_ready(tmp_path)


def test_partial_or_empty_checkpoint_is_not_ready(tmp_path):
    checkpoint = make_cache(tmp_path)
    checkpoint.write_bytes(b"partial")
    assert not offline_f5_assets_ready(tmp_path)


def test_missing_vocoder_is_not_ready(tmp_path):
    make_cache(tmp_path)
    (
        tmp_path / "models--charactr--vocos-mel-24khz"
        / "snapshots" / VOCOS_REVISION / "pytorch_model.bin"
    ).unlink()
    assert not offline_f5_assets_ready(tmp_path)


def test_other_revision_is_not_silently_used(tmp_path):
    make_cache(tmp_path)
    (tmp_path / "models--VIZINTZOR--F5-TTS-THAI" / "refs" / "main").write_text(
        "different-revision"
    )
    assert not offline_f5_assets_ready(tmp_path)


def test_configured_hub_cache_is_checked(monkeypatch, tmp_path):
    make_cache(tmp_path)
    monkeypatch.setenv("HF_HUB_CACHE", str(tmp_path))
    assert offline_f5_assets_ready()
