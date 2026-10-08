"""Speech-to-Text (STT) package powered by Whisper."""

from app.stt.whisper_engine import WhisperSTTEngine, TranscriptionResult

__all__ = ["WhisperSTTEngine", "TranscriptionResult"]
