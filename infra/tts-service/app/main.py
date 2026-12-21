"""FastAPI Application Entry Point for TTS Service."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import os

from app.api.routes_health import router as health_router
from app.api.routes_tts import router as tts_router
from app.api.routes_stt import router as stt_router
from app.core.config import get_settings
from app.engines.manager import EngineManager

# Safe .env loader without requiring external python-dotenv
_env_path = Path(__file__).resolve().parents[1] / ".env"
if _env_path.exists():
    try:
        for _line in _env_path.read_text(encoding="utf-8").splitlines():
            _line = _line.strip()
            if not _line or _line.startswith("#") or "=" not in _line:
                continue
            _k, _v = _line.split("=", 1)
            _k = _k.strip()
            _v = _v.strip().strip("'\"")
            if _k and _k not in os.environ:
                os.environ[_k] = _v
    except Exception:
        pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("tts-service")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    logger.info("Initializing TTS Service on %s:%d", settings.tts_host, settings.tts_port)

    # Engine inspection
    manager = EngineManager(settings)
    statuses = manager.get_statuses()
    logger.info("Engine readiness statuses: %s", statuses)

    yield

    logger.info("Shutting down TTS Service.")


app = FastAPI(
    title="AI Personal Secretary TTS Service",
    description="Text-To-Speech pipeline with F5-TTS-THAI primary and Vachana CPU fallback.",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS middleware for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    """Format HTTP errors according to Blueprint Section 29 Error Contract."""
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail:
        code = detail.get("code", "TTS_ERROR")
        message = detail.get("message", str(detail))
    else:
        code = "TTS_ERROR"
        message = str(detail)

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "request_id": request.headers.get("x-request-id", "unknown"),
            "success": False,
            "error": {
                "code": code,
                "message": message,
            },
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch-all for unhandled exceptions."""
    logger.exception("Unhandled server exception: %s", exc)
    return JSONResponse(
        status_code=500,
        content={
            "request_id": request.headers.get("x-request-id", "unknown"),
            "success": False,
            "error": {
                "code": "TTS_SYNTHESIS_FAILED",
                "message": str(exc),
            },
        },
    )


app.include_router(health_router)
app.include_router(tts_router)
app.include_router(stt_router)


if __name__ == "__main__":
    import uvicorn
    cfg = get_settings()
    uvicorn.run("app.main:app", host=cfg.tts_host, port=cfg.tts_port, reload=False)
