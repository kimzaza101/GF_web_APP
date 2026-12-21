"""Atomic, local voice selection shared by Voice Studio and ARIA TTS."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[4]
VOICE_ROOT = Path(__file__).resolve().parents[2] / "voices"


def selection_path() -> Path:
    return Path(os.getenv("VOICE_STUDIO_DATA", str(PROJECT_ROOT / ".local-data" / "voice-studio"))) / "active.json"


def selected_voice() -> dict | None:
    path = selection_path()
    try:
        raw = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None
    if len(raw) > 16000:
        raise ValueError("Selected voice metadata is invalid.")
    value = json.loads(raw)
    voice_id = value.get("id", "")
    audio_name = value.get("reference_audio", "")
    if (
        not re.fullmatch(r"[a-f0-9]{32}", voice_id)
        or audio_name != f"studio_{voice_id}.wav"
        or not isinstance(value.get("reference_text"), str)
        or not value["reference_text"].strip()
        or not (VOICE_ROOT / audio_name).is_file()
    ):
        raise ValueError("Selected voice is missing or invalid. Choose a voice again in Voice Studio.")
    tuning = value.get("synthesis", {})
    if not isinstance(tuning, dict):
        raise ValueError("Selected voice parameters are invalid.")
    for key, low, high, default in (("speed", 0.7, 1.3, 1.0), ("step", 4, 64, 32), ("cfg", 0.0, 5.0, 2.0)):
        number = tuning.get(key, default)
        if isinstance(number, bool) or not isinstance(number, (int, float)) or not low <= number <= high:
            raise ValueError("Selected voice parameters are invalid.")
        if key == "step" and not isinstance(number, int):
            raise ValueError("Selected sampling steps must be an integer.")
    if value.get("preview_id") is not None and not re.fullmatch(r"[a-f0-9]{32}", value["preview_id"]):
        raise ValueError("Selected voice preview is invalid.")
    return value
