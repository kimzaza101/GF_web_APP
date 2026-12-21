"""Persistent F5-TTS Thai Warm Engine Microservice on RTX 5060 Ti GPU.

Loads the model lazily after the resource check, then reuses it in GPU VRAM.
Weights and reference audio are resolved from the approved offline cache.
"""

from __future__ import annotations

import os
import sys
import time
import io
import tempfile
import threading
import ctypes
from contextlib import redirect_stdout
from pathlib import Path
from typing import Optional, TYPE_CHECKING

# Ensure UTF-8 output on Windows
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Force 100% OFFLINE mode (never connect to Hugging Face internet)
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ.setdefault("TORCH_HOME", r"D:\AML\model-cache\torch")
os.environ.setdefault("HF_HOME", r"D:\AML\model-cache\huggingface")

SERVICE_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = Path(__file__).resolve().parents[3]
F5_TEMP_ROOT = Path(
    os.getenv("F5_TEMP_ROOT", str(PROJECT_ROOT / ".cache" / "f5-tts-tmp"))
).resolve()
F5_TEMP_ROOT.mkdir(parents=True, exist_ok=True)
os.environ["TEMP"] = str(F5_TEMP_ROOT)
os.environ["TMP"] = str(F5_TEMP_ROOT)
tempfile.tempdir = str(F5_TEMP_ROOT)

if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.core.f5_reference import load_reference_from_metadata
from app.core.f5_assets import offline_f5_assets_ready

# Safe .env loader without external dependencies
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

_torch_lib = Path(r"D:\AML\sm120-windows\Lib\site-packages\torch\lib")
if _torch_lib.exists():
    os.environ["PATH"] = str(_torch_lib) + os.pathsep + os.environ.get("PATH", "")
    if hasattr(os, "add_dll_directory"):
        try:
            os.add_dll_directory(str(_torch_lib))
        except Exception:
            pass

import soundfile as sf
import torch
import torchaudio

# Disable cudnn convolution backend to prevent Windows DLL mismatch
torch.backends.cudnn.enabled = False

def _safe_torchaudio_load(filepath: str | Path, *args, **kwargs):
    data, sr = sf.read(str(filepath))
    t = torch.from_numpy(data).float()
    if t.ndim == 1:
        t = t.unsqueeze(0)
    else:
        t = t.t()
    return t, sr

torchaudio.load = _safe_torchaudio_load

if TYPE_CHECKING:
    from f5_tts_th.tts import TTS
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
import uvicorn

app = FastAPI(title="F5-TTS Thai Warm Engine", version="1.0.0")

_GLOBAL_TTS_MODEL: Optional[TTS] = None
_SYNTHESIS_LOCK = threading.Lock()
_DEPENDENCY_LOCK = threading.Lock()
_TTS_CLASS = None
WARM_PORT = int(os.getenv("F5_WARM_PORT", "8092"))


def prepare_tts_dependencies():
    """Import the offline inference library without allocating model weights.

    Transformers scans installed package metadata on Windows. Do that while
    the other services start, instead of charging the first speech request.
    """
    global _TTS_CLASS
    with _DEPENDENCY_LOCK:
        if _TTS_CLASS is None:
            from f5_tts_th.tts import TTS

            _TTS_CLASS = TTS
    return _TTS_CLASS


def warm_tts_dependencies() -> None:
    try:
        prepare_tts_dependencies()
        print("F5 inference dependencies ready; model weights remain lazy.", flush=True)
    except Exception as error:
        # A later guarded request reports the failure through the existing API.
        print(f"F5 dependency preparation failed: {type(error).__name__}", flush=True)


def get_tts() -> TTS:
    global _GLOBAL_TTS_MODEL
    if _GLOBAL_TTS_MODEL is None:
        tts_class = prepare_tts_dependencies()

        print("⏳ Pre-loading F5-TTS Thai model into GPU VRAM (RTX 5060 Ti)...")
        t0 = time.time()
        _GLOBAL_TTS_MODEL = tts_class(model="v1")
        print(f"✅ Model pre-loaded and resident in VRAM in {time.time() - t0:.2f}s!")
    return _GLOBAL_TTS_MODEL


def _available_physical_memory_bytes() -> int | None:
    """Read Windows available RAM without adding a runtime dependency."""
    if os.name != "nt":
        return None

    class _MemoryStatusEx(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    status = _MemoryStatusEx()
    status.dwLength = ctypes.sizeof(_MemoryStatusEx)
    kernel32 = ctypes.windll.kernel32
    kernel32.GlobalMemoryStatusEx.argtypes = [ctypes.POINTER(_MemoryStatusEx)]
    kernel32.GlobalMemoryStatusEx.restype = ctypes.c_int
    if not kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    return int(status.ullAvailPhys)


def _inference_memory_state(model_loaded: bool) -> dict:
    """Expose the same memory limits used by synthesis, without loading weights."""
    minimum_vram = (2 if model_loaded else 8) * 1024**3
    minimum_ram = (3 if model_loaded else 5) * 1024**3
    free_ram_bytes = _available_physical_memory_bytes()
    try:
        free_vram_bytes, _ = torch.cuda.mem_get_info()
    except Exception:
        free_vram_bytes = None
    return {
        "available_ram_bytes": free_ram_bytes,
        "required_ram_bytes": minimum_ram,
        "available_vram_bytes": free_vram_bytes,
        "required_vram_bytes": minimum_vram,
        "memory_ready": free_ram_bytes is not None
        and free_ram_bytes >= minimum_ram
        and free_vram_bytes is not None
        and free_vram_bytes >= minimum_vram,
    }


def _require_inference_headroom(model_loaded: bool) -> None:
    """Fail closed before a cold model load or synthesis can pressure the PC."""
    memory = _inference_memory_state(model_loaded)
    if memory["available_ram_bytes"] is None or memory["available_ram_bytes"] < memory["required_ram_bytes"]:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "TTS_RESOURCE_LIMIT",
                "message": "Speech synthesis is waiting for more available system memory.",
            },
        )
    if memory["available_vram_bytes"] is None or memory["available_vram_bytes"] < memory["required_vram_bytes"]:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "TTS_RESOURCE_LIMIT",
                "message": "Speech synthesis is waiting for more available GPU memory.",
            },
        )


class SynthesizeRequest(BaseModel):
    gen_text: str = Field(..., min_length=1, max_length=1000)
    ref_audio: Optional[str] = None
    ref_text: Optional[str] = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    step: int = Field(default=16, ge=4, le=64)
    cfg: float = Field(default=2.0, ge=0.0, le=5.0)


@app.get("/health")
def health():
    cuda_available = torch.cuda.is_available()
    assets_ready = offline_f5_assets_ready()
    memory = _inference_memory_state(model_loaded=_GLOBAL_TTS_MODEL is not None)
    return {
        "status": "ready" if cuda_available and assets_ready else "degraded",
        "device": "cuda" if cuda_available else "cpu",
        "gpu": torch.cuda.get_device_name(0) if cuda_available else "cpu",
        "model_loaded": _GLOBAL_TTS_MODEL is not None,
        "assets_ready": assets_ready,
        "inference_ready": cuda_available and assets_ready and memory["memory_ready"],
        **memory,
    }


@app.post("/synthesize")
def synthesize(
    req: SynthesizeRequest,
    authorization: str | None = Header(default=None),
) -> Response:
    expected_token = os.getenv("F5_WARM_TOKEN", "").strip()
    if not expected_token:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "TTS_AUTH_NOT_CONFIGURED",
                "message": "Speech service credentials are not configured.",
            },
        )
    if authorization != f"Bearer {expected_token}":
        raise HTTPException(status_code=401, detail="Invalid service credential.")
    if not torch.cuda.is_available():
        raise HTTPException(status_code=503, detail="CUDA TTS is unavailable.")
    if not offline_f5_assets_ready():
        raise HTTPException(
            status_code=503,
            detail={
                "code": "TTS_MODEL_UNAVAILABLE",
                "message": "The qualified offline speech model files are unavailable.",
            },
        )

    try:
        ref_audio_path, ref_text = load_reference_from_metadata(req.ref_audio)
        if req.ref_text:
            ref_text = req.ref_text
        with _SYNTHESIS_LOCK:
            _require_inference_headroom(model_loaded=_GLOBAL_TTS_MODEL is not None)
            tts = get_tts()
            with tempfile.TemporaryDirectory(
                prefix="request-", dir=F5_TEMP_ROOT
            ) as request_temp_dir:
                previous_tempdir = tempfile.tempdir
                tempfile.tempdir = request_temp_dir
                try:
                    with redirect_stdout(io.StringIO()):
                        wav = tts.infer(
                            ref_audio=str(ref_audio_path),
                            ref_text=ref_text,
                            gen_text=req.gen_text,
                            step=req.step,
                            speed=req.speed,
                            cfg=req.cfg,
                        )
                finally:
                    tempfile.tempdir = previous_tempdir
        output = io.BytesIO()
        sf.write(output, wav, 24000, format="WAV")
        audio_bytes = output.getvalue()
        if not audio_bytes.startswith(b"RIFF") or audio_bytes[8:12] != b"WAVE":
            raise RuntimeError("F5 returned an invalid WAV payload.")
    except HTTPException:
        raise
    except torch.cuda.OutOfMemoryError as error:
        try:
            torch.cuda.empty_cache()
        except Exception:
            pass
        print("F5 warm synthesis reached the CUDA memory limit.")
        raise HTTPException(
            status_code=503,
            detail={
                "code": "TTS_CUDA_OOM",
                "message": "CUDA out of memory during F5 synthesis.",
            },
        ) from error
    except Exception:
        print("F5 warm synthesis failed.")
        raise HTTPException(status_code=503, detail="F5 synthesis failed.")

    return Response(
        content=audio_bytes,
        media_type="audio/wav",
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


if __name__ == "__main__":
    # Keep the model out of VRAM until a guarded synthesis request arrives.
    threading.Thread(target=warm_tts_dependencies, daemon=True).start()
    print(f"F5-TTS Thai lazy engine listening on http://127.0.0.1:{WARM_PORT}")
    uvicorn.run(app, host="127.0.0.1", port=WARM_PORT, log_level="warning")
