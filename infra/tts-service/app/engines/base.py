"""Abstract Base Class for Text-To-Speech engines."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Optional


class TTSEngine(ABC):
    """Abstract interface for all TTS engines (F5-TTS-THAI, VachanaTTS2, etc.)."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Engine identifier (e.g. 'f5_thai', 'vachana')."""
        ...

    @property
    @abstractmethod
    def device(self) -> str:
        """Target device (e.g. 'cuda', 'cpu')."""
        ...

    @abstractmethod
    def health(self) -> bool:
        """Check whether the engine is ready and available for inference."""
        ...

    @abstractmethod
    def synthesize(
        self,
        text: str,
        voice_id: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
        reference_audio: Optional[str] = None,
        reference_text: Optional[str] = None,
    ) -> bytes:
        """Synthesize text into WAV audio bytes.

        Raises exceptions upon CUDA OOM, inference failure, or timeout.
        """
        ...
