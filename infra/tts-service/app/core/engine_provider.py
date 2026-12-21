"""FastAPI dependency for the TTS engine manager."""

from __future__ import annotations

from fastapi import Depends

from app.core.config import Settings, get_settings
from app.engines.manager import EngineManager


def get_engine_manager(settings: Settings = Depends(get_settings)) -> EngineManager:
    return EngineManager(settings)
