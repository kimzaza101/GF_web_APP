"""Check the qualified offline model files without importing inference libraries."""

from __future__ import annotations

import os
from pathlib import Path


F5_REVISION = "af023c707f4208e5fc1fce59c1fd1501cfc3fc22"
VOCOS_REVISION = "0feb3fdd929bcd6649e0e7c5a688cf7dd012ef21"
F5_CHECKPOINT_BYTES = 1_348_642_003


def offline_f5_assets_ready(cache_root: Path | None = None) -> bool:
    """Only advertise readiness for the same revisions qualified for this app.

    Artifact digests are verified when restoring the cache. Health checks read
    small refs and file metadata, avoiding hashing a 1.3GB checkpoint each poll.
    """
    if cache_root is None:
        hf_home = Path(os.getenv("HF_HOME", r"D:\AML\model-cache\huggingface"))
        cache_root = Path(
            os.getenv(
                "HF_HUB_CACHE",
                os.getenv("HUGGINGFACE_HUB_CACHE", str(hf_home / "hub")),
            )
        )
    required = (
        (
            "models--VIZINTZOR--F5-TTS-THAI",
            F5_REVISION,
            (("model_1000000.pt", F5_CHECKPOINT_BYTES), ("vocab.txt", None)),
        ),
        (
            "models--charactr--vocos-mel-24khz",
            VOCOS_REVISION,
            (("config.yaml", None), ("pytorch_model.bin", None)),
        ),
    )
    try:
        for repository, revision, files in required:
            root = cache_root / repository
            if (root / "refs" / "main").read_text(encoding="utf-8").strip() != revision:
                return False
            for name, expected_size in files:
                artifact = root / "snapshots" / revision / name
                if not artifact.is_file():
                    return False
                size = artifact.stat().st_size
                if size <= 0 or (expected_size is not None and size != expected_size):
                    return False
    except (OSError, ValueError):
        return False
    return True
