"""Text Chunker for Thai and multilingual text streaming to TTS."""

from __future__ import annotations

import re


class TextChunker:
    """Chunks text stream into sentences suitable for TTS latency reduction.

    Blueprint specifications:
    - Punctuation markers: '.', '!', '?', '…', newline
    - soft_limit_chars: 80
    - hard_limit_chars: 140
    - Algorithm:
      1. Accumulate text.
      2. Sentence boundary punctuation encountered -> emit chunk.
      3. Exceeds soft limit -> split at last whitespace/punctuation/phrase boundary.
      4. Exceeds hard limit -> force split.
      5. Retain remainder for subsequent chunks or flush.
    """

    SENTENCE_END_PUNCTUATION = {".", "!", "?", "…", "\n", "\r"}
    PUNCTUATION_PATTERN = re.compile(r"([.!?…\n\r]+)")
    BOUNDARY_PATTERN = re.compile(r"[\s\t,;:\-–—|/]+")

    def __init__(self, soft_limit_chars: int = 80, hard_limit_chars: int = 140) -> None:
        self.soft_limit_chars = soft_limit_chars
        self.hard_limit_chars = hard_limit_chars
        self._buffer: str = ""

    def push(self, delta: str) -> list[str]:
        """Push a streaming text chunk and return zero or more completed sentence chunks."""
        if not delta:
            return []

        self._buffer += delta
        return self._extract_chunks()

    def flush(self) -> list[str]:
        """Flush the remaining buffer when LLM stream is finished."""
        chunks = []
        remainder = self._buffer.strip()
        if remainder:
            # If the remainder still exceeds hard limit, split it
            while len(remainder) > self.hard_limit_chars:
                split_idx = self._find_best_split(remainder[: self.hard_limit_chars])
                if split_idx <= 0:
                    split_idx = self.hard_limit_chars
                chunk = remainder[:split_idx].strip()
                if chunk:
                    chunks.append(chunk)
                remainder = remainder[split_idx:].strip()
            if remainder:
                chunks.append(remainder)
        self._buffer = ""
        return chunks

    def split_text(self, text: str) -> list[str]:
        """Convenience method to split full static text into chunks."""
        self._buffer = ""
        chunks = self.push(text)
        chunks.extend(self.flush())
        return chunks

    def _extract_chunks(self) -> list[str]:
        emitted: list[str] = []

        while len(self._buffer) >= self.soft_limit_chars or any(
            p in self._buffer for p in self.SENTENCE_END_PUNCTUATION
        ):
            # Check if there is an explicit sentence ending punctuation
            punct_match = None
            for idx, char in enumerate(self._buffer):
                if char in self.SENTENCE_END_PUNCTUATION:
                    # Capture consecutive punctuation (e.g. '...', '!!', '???')
                    end_idx = idx + 1
                    while end_idx < len(self._buffer) and self._buffer[end_idx] in self.SENTENCE_END_PUNCTUATION:
                        end_idx += 1
                    punct_match = (idx, end_idx)
                    break

            if punct_match:
                _, end_idx = punct_match
                # If the sentence boundary is within or close to soft limit, emit it
                if end_idx <= self.hard_limit_chars:
                    chunk = self._buffer[:end_idx].strip()
                    self._buffer = self._buffer[end_idx:].lstrip()
                    if chunk:
                        emitted.append(chunk)
                    continue

            # If no punctuation or punctuation occurs too late (> hard_limit_chars)
            if len(self._buffer) >= self.hard_limit_chars:
                split_idx = self._find_best_split(self._buffer[: self.hard_limit_chars])
                if split_idx <= 0:
                    split_idx = self.hard_limit_chars
                chunk = self._buffer[:split_idx].strip()
                self._buffer = self._buffer[split_idx:].lstrip()
                if chunk:
                    emitted.append(chunk)
                continue

            # If between soft and hard limit, see if a natural boundary exists
            if len(self._buffer) >= self.soft_limit_chars:
                split_idx = self._find_best_split(self._buffer)
                if split_idx > 0:
                    chunk = self._buffer[:split_idx].strip()
                    self._buffer = self._buffer[split_idx:].lstrip()
                    if chunk:
                        emitted.append(chunk)
                    continue
                else:
                    # No natural boundary yet, wait for more text unless hard limit is hit
                    break

            break

        return emitted

    def _find_best_split(self, segment: str) -> int:
        """Find the last natural boundary (whitespace, comma, punctuation) in segment."""
        matches = list(self.BOUNDARY_PATTERN.finditer(segment))
        if matches:
            last_match = matches[-1]
            # Split right after the boundary
            return last_match.end()
        return -1
