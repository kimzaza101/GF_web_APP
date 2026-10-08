"""Health check route."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.engines.manager import EngineManager

router = APIRouter(tags=["Health"])


@router.get("/health")
def get_health(settings: Settings = Depends(get_settings)) -> dict:
    """Return service health and hardware/engine readiness."""
    manager = EngineManager(settings)
    statuses = manager.get_statuses()
    return {
        "status": "ok",
        "engines": statuses,
    }
