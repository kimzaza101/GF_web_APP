"""TTS Job Queue and Ordering Manager."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class JobStatus(str, Enum):
    PENDING = "pending"
    SYNTHESIZING = "synthesizing"
    READY = "ready"
    CANCELLED = "cancelled"
    ERROR = "error"


@dataclass
class TTSJob:
    request_id: str
    text: str
    voice_id: str = "secretary_main"
    preferred_engine: str = "f5_thai"
    speed: float = 1.0
    emotion: Optional[str] = None
    energy: Optional[float] = 0.6
    conversation_id: Optional[str] = None
    message_id: Optional[str] = None
    chunk_index: int = 0
    status: JobStatus = JobStatus.PENDING
    audio_url: Optional[str] = None
    duration_ms: Optional[int] = None
    error_message: Optional[str] = None
    created_at: float = field(default_factory=time.time)


class TTSQueueManager:
    """Manages FIFO ordering, request tracking, and cancellation for TTS jobs."""

    def __init__(self) -> None:
        self._jobs: dict[str, TTSJob] = {}
        # Map conversation_id -> list of request_ids
        self._conversations: dict[str, list[str]] = {}
        self._lock = threading.Lock()

    def submit_job(self, job: TTSJob) -> TTSJob:
        """Register a new TTS job maintaining FIFO order."""
        with self._lock:
            self._jobs[job.request_id] = job
            conv_id = job.conversation_id or "default"
            if conv_id not in self._conversations:
                self._conversations[conv_id] = []
            self._conversations[conv_id].append(job.request_id)
        return job

    def get_job(self, request_id: str) -> Optional[TTSJob]:
        with self._lock:
            return self._jobs.get(request_id)

    def update_status(
        self,
        request_id: str,
        status: JobStatus,
        audio_url: Optional[str] = None,
        duration_ms: Optional[int] = None,
        error_message: Optional[str] = None,
    ) -> Optional[TTSJob]:
        with self._lock:
            job = self._jobs.get(request_id)
            if not job:
                return None
            # If job was already cancelled, keep it cancelled
            if job.status == JobStatus.CANCELLED and status != JobStatus.CANCELLED:
                return job
            job.status = status
            if audio_url is not None:
                job.audio_url = audio_url
            if duration_ms is not None:
                job.duration_ms = duration_ms
            if error_message is not None:
                job.error_message = error_message
            return job

    def cancel_request(self, request_id: str) -> bool:
        """Cancel a specific request job."""
        with self._lock:
            job = self._jobs.get(request_id)
            if not job:
                return False
            job.status = JobStatus.CANCELLED
            return True

    def interrupt_conversation(self, conversation_id: str) -> int:
        """Cancel all pending or synthesizing jobs for a given conversation.

        Returns the number of cancelled jobs.
        """
        cancelled_count = 0
        with self._lock:
            req_ids = self._conversations.get(conversation_id, [])
            for rid in req_ids:
                job = self._jobs.get(rid)
                if job and job.status in (JobStatus.PENDING, JobStatus.SYNTHESIZING):
                    job.status = JobStatus.CANCELLED
                    cancelled_count += 1
        return cancelled_count

    def get_conversation_jobs(self, conversation_id: str) -> list[TTSJob]:
        """Retrieve all jobs in order for a conversation."""
        with self._lock:
            req_ids = self._conversations.get(conversation_id, [])
            return [self._jobs[rid] for rid in req_ids if rid in self._jobs]
