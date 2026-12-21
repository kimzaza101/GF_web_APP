"""TTS synthesis, audio retrieval, and interrupt routes."""

from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from pydantic import BaseModel, Field

from app.core.audio_utils import get_wav_duration_ms
from app.core.cache import AudioCache, AudioObjectStore
from app.core.config import Settings, get_settings
from app.core.queue import JobStatus, TTSJob, TTSQueueManager
from app.core.engine_provider import get_engine_manager
from app.core.voice_selection import selected_voice
from app.engines.manager import EngineManager, TTSSynthesisError

router = APIRouter(tags=["TTS"])

# Shared in-process instances (or bound in application state)
_global_cache: Optional[AudioCache] = None
_global_queue: Optional[TTSQueueManager] = None
_global_audio_store = AudioObjectStore()


def get_cache(settings: Settings = Depends(get_settings)) -> AudioCache:
    global _global_cache
    if _global_cache is None:
        _global_cache = AudioCache(
            cache_dir=settings.base_dir / "cache",
            ttl_seconds=settings.tts_cache_ttl_seconds,
            enabled=settings.tts_cache_enabled,
        )
    return _global_cache


def get_queue() -> TTSQueueManager:
    global _global_queue
    if _global_queue is None:
        _global_queue = TTSQueueManager()
    return _global_queue


class TTSRequest(BaseModel):
    text: str = Field(..., description="Text to synthesize")
    voice_id: str = Field("secretary_main", description="Logical voice identifier")
    preferred_engine: Optional[str] = Field("f5_thai", description="Preferred TTS engine")
    speed: float = Field(1.0, ge=0.2, le=3.0, description="Speech rate multiplier")
    emotion: Optional[str] = Field(None, description="Emotional coloring")
    energy: Optional[float] = Field(0.6, description="Voice energy/volume")
    request_id: Optional[str] = Field(None, description="Unique request tracing ID")
    conversation_id: Optional[str] = Field(None, description="Conversation session ID")
    message_id: Optional[str] = Field(None, description="Message identifier")
    chunk_index: int = Field(0, description="Index of this chunk in sequence")


class TTSResponse(BaseModel):
    request_id: str
    engine: str
    format: str = "wav"
    sample_rate: int = 24000
    duration_ms: int
    audio_url: str
    fallback_used: bool = False
    fallback_reason: Optional[str] = None


class InterruptRequest(BaseModel):
    conversation_id: Optional[str] = None
    request_id: Optional[str] = None


def verify_auth(
    authorization: Optional[str] = Header(None),
    settings: Settings = Depends(get_settings),
) -> None:
    """Verify Bearer token if TTS_AUTH_TOKEN is configured."""
    if not settings.tts_auth_token:
        return
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "TTS_INVALID_REQUEST", "message": "Missing Authorization header."},
        )
    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or parts[1] != settings.tts_auth_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "TTS_INVALID_REQUEST", "message": "Invalid Authorization token."},
        )


@router.post("/v1/tts", response_model=TTSResponse)
def synthesize_text(
    payload: TTSRequest,
    settings: Settings = Depends(get_settings),
    cache: AudioCache = Depends(get_cache),
    queue: TTSQueueManager = Depends(get_queue),
    manager: EngineManager = Depends(get_engine_manager),
    _: None = Depends(verify_auth),
) -> TTSResponse:
    # 1. Validate Text
    trimmed_text = payload.text.strip()
    if not trimmed_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "TTS_INVALID_REQUEST", "message": "Text must not be empty."},
        )
    if len(trimmed_text) > settings.max_text_length:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "TTS_TEXT_TOO_LONG", "message": f"Text exceeds {settings.max_text_length} characters."},
        )

    # Snapshot once so activation during inference cannot mix a voice and cache key.
    try:
        voice = selected_voice() if payload.voice_id == "secretary_main" else None
    except (ValueError, OSError):
        raise HTTPException(status_code=503, detail={
            "code": "TTS_VOICE_UNAVAILABLE",
            "message": "Choose a valid voice in Voice Studio or restore the original voice.",
        })
    cache_voice_id = f"secretary_main@{voice['id']}" if voice else payload.voice_id
    if voice and voice.get("preview_id"):
        cache_voice_id += f"@{voice['preview_id']}"
    tuning = voice.get("synthesis", {}) if voice else {}
    effective_speed = max(0.5, min(2.0, payload.speed * tuning.get("speed", 1.0))) if voice else payload.speed
    req_id = payload.request_id or str(uuid.uuid4())

    # 2. Register job in FIFO queue
    job = TTSJob(
        request_id=req_id,
        # Keep status and ordering metadata, not user content.
        text="",
        voice_id=payload.voice_id,
        preferred_engine=payload.preferred_engine or settings.tts_default_engine,
        speed=effective_speed,
        emotion=payload.emotion,
        energy=payload.energy,
        conversation_id=payload.conversation_id,
        message_id=payload.message_id,
        chunk_index=payload.chunk_index,
        status=JobStatus.SYNTHESIZING,
    )
    queue.submit_job(job)

    # 3. Cache lookup
    cache_key = cache.compute_key(
        engine=payload.preferred_engine or settings.tts_default_engine,
        voice_id=cache_voice_id,
        text=trimmed_text,
        speed=effective_speed,
        emotion=payload.emotion,
    )
    cached = cache.get(cache_key)
    if cached:
        audio_bytes, duration_ms = cached
        audio_id = _global_audio_store.put(audio_bytes)
        audio_url = f"/v1/audio/{audio_id}.wav"
        queue.update_status(req_id, JobStatus.READY, audio_url=audio_url, duration_ms=duration_ms)
        return TTSResponse(
            request_id=req_id,
            engine=payload.preferred_engine or settings.tts_default_engine,
            format="wav",
            sample_rate=24000,
            duration_ms=duration_ms,
            audio_url=audio_url,
            fallback_used=False,
            fallback_reason=None,
        )

    # 4. Synthesize with fallback
    try:
        audio_bytes, engine_used, fallback_used, fallback_reason = manager.synthesize(
            text=trimmed_text,
            voice_id=payload.voice_id,
            preferred_engine=payload.preferred_engine,
            speed=effective_speed,
            emotion=payload.emotion,
            reference_audio=voice["reference_audio"] if voice else None,
            reference_text=voice["reference_text"] if voice else None,
            sampling_steps=tuning.get("step", 32),
            cfg_strength=tuning.get("cfg", 2.0),
        )
    except TTSSynthesisError as err:
        queue.update_status(req_id, JobStatus.ERROR, error_message=err.code)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": err.code, "message": str(err)},
        )
    except Exception:
        queue.update_status(req_id, JobStatus.ERROR, error_message="TTS_SYNTHESIS_FAILED")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "TTS_SYNTHESIS_FAILED", "message": "Speech synthesis failed."},
        )

    duration_ms = get_wav_duration_ms(audio_bytes)
    audio_id = _global_audio_store.put(audio_bytes)
    audio_url = f"/v1/audio/{audio_id}.wav"

    # Save into cache
    cache.set(cache_key, audio_bytes, duration_ms)

    # Update job state
    queue.update_status(req_id, JobStatus.READY, audio_url=audio_url, duration_ms=duration_ms)

    return TTSResponse(
        request_id=req_id,
        engine=engine_used,
        format="wav",
        sample_rate=24000,
        duration_ms=duration_ms,
        audio_url=audio_url,
        fallback_used=fallback_used,
        fallback_reason=fallback_reason,
    )


@router.get("/v1/audio/{audio_id}.wav")
def get_audio(audio_id: str, _: None = Depends(verify_auth)) -> Response:
    """Retrieve synthesized WAV audio binary."""
    audio_bytes = _global_audio_store.get(audio_id)
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TTS_AUDIO_NOT_FOUND", "message": f"Audio file {audio_id}.wav not found."},
        )
    return Response(
        content=audio_bytes,
        media_type="audio/wav",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/v1/audio/{audio_id}.wav", status_code=status.HTTP_204_NO_CONTENT)
def delete_audio(audio_id: str, _: None = Depends(verify_auth)) -> Response:
    """Remove a fetched audio object after the System API has copied it."""
    try:
        uuid.UUID(audio_id)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TTS_AUDIO_NOT_FOUND", "message": "Audio object not found."},
        ) from error
    if not _global_audio_store.delete(audio_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "TTS_AUDIO_NOT_FOUND", "message": "Audio object not found."},
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/v1/tts/interrupt")
def interrupt_tts(
    payload: InterruptRequest,
    queue: TTSQueueManager = Depends(get_queue),
    _: None = Depends(verify_auth),
) -> dict:
    """Cancel pending TTS generation on interruption."""
    cancelled = 0
    if payload.conversation_id:
        cancelled += queue.interrupt_conversation(payload.conversation_id)
    if payload.request_id:
        if queue.cancel_request(payload.request_id):
            cancelled += 1
    return {
        "success": True,
        "cancelled_count": cancelled,
    }
