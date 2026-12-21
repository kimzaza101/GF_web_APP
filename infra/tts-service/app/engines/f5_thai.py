"""F5-TTS-THAI adapter for the loopback warm GPU service."""

from __future__ import annotations

import os
import time
from typing import Optional
from urllib.parse import urlsplit

import httpx

from app.core.audio_utils import generate_wav_bytes
from app.engines.base import TTSEngine


class CudaOOMError(RuntimeError):
    """Raised when the warm F5 service reports a GPU allocation failure."""


def _warm_service_base_url() -> str | None:
    raw = os.getenv("F5_WARM_URL", "http://127.0.0.1:8092").strip()
    try:
        parsed = urlsplit(raw)
        port = parsed.port
    except ValueError:
        return None
    if (
        parsed.scheme != "http"
        or parsed.hostname != "127.0.0.1"
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        return None
    return f"http://127.0.0.1:{port or 8092}"


class F5ThaiEngine(TTSEngine):
    """Calls the local GPU service and accepts only bounded WAV responses.

    The simulation flags are test hooks; production never falls back to a tone.
    """

    MAX_AUDIO_BYTES = 8 * 1024 * 1024

    def __init__(
        self,
        device: str = "cuda",
        transport: Optional[httpx.BaseTransport] = None,
    ) -> None:
        self._device = device
        self._transport = transport
        self._available = True
        self._model_loaded = False
        self.simulate_oom = False
        self.simulate_failure = False
        self.simulate_timeout = False
        self.simulate_success = False

    @property
    def name(self) -> str:
        return "f5_thai"

    @property
    def device(self) -> str:
        return self._device

    def health(self) -> bool:
        if any(
            (
                self.simulate_oom,
                self.simulate_failure,
                self.simulate_timeout,
                self.simulate_success,
            )
        ):
            return self._available

        base_url = _warm_service_base_url()
        if not base_url:
            return False
        try:
            with httpx.Client(
                timeout=1.0,
                follow_redirects=False,
                transport=self._transport,
            ) as client:
                response = client.get(f"{base_url}/health")
            if response.status_code != 200:
                return False
            payload = response.json()
            healthy = (
                isinstance(payload, dict)
                and payload.get("status") == "ready"
                and payload.get("device") == "cuda"
                and isinstance(payload.get("model_loaded"), bool)
                and isinstance(payload.get("gpu"), str)
                and payload["gpu"].lower() != "cpu"
            )
            if healthy:
                self._model_loaded = payload["model_loaded"]
            return healthy
        except (httpx.HTTPError, ValueError, TypeError):
            return False

    def set_available(self, available: bool) -> None:
        self._available = available

    def synthesize(
        self,
        text: str,
        voice_id: str,
        speed: float = 1.0,
        emotion: Optional[str] = None,
        reference_audio: Optional[str] = None,
        reference_text: Optional[str] = None,
        sampling_steps: int = 32,
        cfg_strength: float = 2.0,
    ) -> bytes:
        del voice_id, emotion
        if self.simulate_oom:
            self._available = False
            raise CudaOOMError("F5 warm service reported GPU memory exhaustion.")
        if self.simulate_failure:
            raise RuntimeError("F5 warm service synthesis failed.")
        if self.simulate_timeout:
            time.sleep(2.0)
            raise TimeoutError("F5 warm service synthesis timed out.")
        if self.simulate_success:
            duration_ms = max(400, min(10_000, int((max(1, len(text)) * 90) / max(0.5, speed))))
            return generate_wav_bytes(
                duration_ms=duration_ms,
                sample_rate=24000,
                frequency=520.0,
                volume=0.6,
            )

        base_url = _warm_service_base_url()
        if not base_url:
            raise RuntimeError("F5 warm service must use the local loopback URL.")
        headers = {"Accept": "audio/wav"}
        warm_token = os.getenv("F5_WARM_TOKEN", "").strip()
        if warm_token:
            headers["Authorization"] = f"Bearer {warm_token}"
        payload = {
            "gen_text": text,
            "speed": speed,
            "step": sampling_steps,
            "cfg": cfg_strength,
            "ref_audio": reference_audio,
            "ref_text": reference_text,
        }
        try:
            timeout_seconds = 30.0 if self._model_loaded else 240.0
            with httpx.Client(
                timeout=timeout_seconds,
                follow_redirects=False,
                transport=self._transport,
            ) as client:
                with client.stream(
                    "POST",
                    f"{base_url}/synthesize",
                    json=payload,
                    headers=headers,
                ) as response:
                    if response.status_code >= 500:
                        error_body = next(response.iter_bytes(chunk_size=4096), b"")
                        if b"out of memory" in error_body.lower():
                            raise CudaOOMError(
                                "F5 warm service reported GPU memory exhaustion."
                            )
                        raise RuntimeError("F5 warm service synthesis failed.")
                    if response.status_code != 200:
                        raise RuntimeError(
                            "F5 warm service rejected the synthesis request."
                        )
                    content_type = (
                        response.headers.get("content-type", "")
                        .split(";", 1)[0]
                        .strip()
                        .lower()
                    )
                    if content_type not in ("audio/wav", "audio/x-wav"):
                        raise RuntimeError(
                            "F5 warm service returned an unsupported audio type."
                        )
                    declared_size = response.headers.get("content-length")
                    if declared_size and int(declared_size) > self.MAX_AUDIO_BYTES:
                        raise RuntimeError(
                            "F5 warm service audio exceeded the size limit."
                        )
                    audio_chunks: list[bytes] = []
                    total_bytes = 0
                    for chunk in response.iter_bytes(chunk_size=64 * 1024):
                        total_bytes += len(chunk)
                        if total_bytes > self.MAX_AUDIO_BYTES:
                            raise RuntimeError(
                                "F5 warm service audio exceeded the size limit."
                            )
                        audio_chunks.append(chunk)
                    audio_bytes = b"".join(audio_chunks)
        except httpx.TimeoutException as error:
            raise TimeoutError("F5 warm service request timed out.") from error
        except httpx.HTTPError as error:
            raise RuntimeError("F5 warm service is unavailable.") from error
        if len(audio_bytes) > self.MAX_AUDIO_BYTES:
            raise RuntimeError("F5 warm service audio exceeded the size limit.")
        if (
            len(audio_bytes) < 44
            or audio_bytes[:4] != b"RIFF"
            or audio_bytes[8:12] != b"WAVE"
        ):
            raise RuntimeError("F5 warm service returned an invalid WAV file.")
        self._model_loaded = True
        return audio_bytes
