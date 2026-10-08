"""Audio utility functions for WAV generation and inspection."""

from __future__ import annotations

import io
import math
import struct
import wave


def generate_wav_bytes(
    duration_ms: int = 1000,
    sample_rate: int = 24000,
    frequency: float = 440.0,
    silence: bool = False,
    volume: float = 0.5,
) -> bytes:
    """Generate valid 16-bit PCM mono WAV bytes.

    Useful for mock synthesis, tests, and audio duration verification.
    """
    num_samples = int((duration_ms / 1000.0) * sample_rate)
    buffer = io.BytesIO()

    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)  # Mono
        wav_file.setsampwidth(2)  # 16-bit PCM (2 bytes)
        wav_file.setframerate(sample_rate)

        samples = bytearray()
        for i in range(num_samples):
            if silence:
                sample_val = 0
            else:
                # Modulated waveform so amplitude analyser picks up variation
                t = i / sample_rate
                # Envelope decay and sine modulation
                env = 0.8 + 0.2 * math.sin(2 * math.pi * 5 * t)
                raw = math.sin(2 * math.pi * frequency * t) * volume * env
                sample_val = int(max(-32767, min(32767, raw * 32767)))
            samples.extend(struct.pack("<h", sample_val))

        wav_file.writeframes(samples)

    return buffer.getvalue()


def get_wav_duration_ms(wav_bytes: bytes) -> int:
    """Calculate the duration of WAV data in milliseconds."""
    try:
        with wave.open(io.BytesIO(wav_bytes), "rb") as wav_file:
            frames = wav_file.getnframes()
            rate = wav_file.getframerate()
            if rate <= 0:
                return 0
            return int((frames / rate) * 1000)
    except Exception:
        # Fallback approximation for 16-bit 24kHz mono (48,000 bytes/sec)
        data_len = max(0, len(wav_bytes) - 44)
        return int((data_len / 48000.0) * 1000)


def validate_wav_header(wav_bytes: bytes) -> bool:
    """Verify that bytes start with valid RIFF/WAVE header."""
    if len(wav_bytes) < 44:
        return False
    return wav_bytes[:4] == b"RIFF" and wav_bytes[8:12] == b"WAVE"
