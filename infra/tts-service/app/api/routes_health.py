"""Health check route."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.core.engine_provider import get_engine_manager
from app.engines.manager import EngineManager

router = APIRouter(tags=["Health"])


@router.get("/health/live")
async def get_liveness() -> dict:
    """Keep process liveness independent from slow GPU/dependency probes."""
    return {"status": "ok", "service": "tts"}


@router.get("/health")
def get_health(manager: EngineManager = Depends(get_engine_manager)) -> dict:
    """Return service health and hardware/engine readiness."""
    statuses = manager.get_statuses()
    return {
        "status": "ok" if any(item["available"] for item in statuses.values()) else "degraded",
        "engines": statuses,
    }
