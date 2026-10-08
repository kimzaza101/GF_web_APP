"""Persistent F5-TTS Thai Warm Engine Microservice on RTX 5060 Ti GPU.

Keeps model resident in GPU VRAM so inference takes only 2 seconds instead
of reloading weights from disk and checking Hugging Face online on every call.
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Optional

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
os.environ.setdefault("TEMP", r"D:\AML\pip-tmp")
os.environ.setdefault("TMP", r"D:\AML\pip-tmp")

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

from f5_tts_th.tts import TTS
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uvicorn

SERVICE_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATASET_WAVS = SERVICE_ROOT / "voices" / "dataset" / "wavs"
DEFAULT_METADATA_CSV = SERVICE_ROOT / "voices" / "dataset" / "metadata.csv"
OUTPUT_DIR = SERVICE_ROOT / "voices"

app = FastAPI(title="F5-TTS Thai Warm Engine", version="1.0.0")

_GLOBAL_TTS_MODEL: Optional[TTS] = None


def get_tts() -> TTS:
    global _GLOBAL_TTS_MODEL
    if _GLOBAL_TTS_MODEL is None:
        print("⏳ Pre-loading F5-TTS Thai model into GPU VRAM (RTX 5060 Ti)...")
        t0 = time.time()
        _GLOBAL_TTS_MODEL = TTS(model="v1")
        print(f"✅ Model pre-loaded and resident in VRAM in {time.time() - t0:.2f}s!")
    return _GLOBAL_TTS_MODEL


def load_reference_from_metadata(audio_name: str | None = None) -> tuple[Path, str]:
    if not DEFAULT_METADATA_CSV.exists():
        raise FileNotFoundError(f"metadata.csv not found at {DEFAULT_METADATA_CSV}")

    transcripts = {}
    with open(DEFAULT_METADATA_CSV, "r", encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split("|", 1)
            if parts:
                transcripts[Path(parts[0]).name] = parts[1].strip() if len(parts) > 1 else ""

    if audio_name and audio_name in transcripts:
        target_wav = DEFAULT_DATASET_WAVS / audio_name
        return target_wav, transcripts[audio_name]

    for wav_file in sorted(DEFAULT_DATASET_WAVS.glob("*.wav")):
        if wav_file.name in transcripts and transcripts[wav_file.name]:
            return wav_file, transcripts[wav_file.name]

    raise RuntimeError("No valid transcribed audio files found in dataset.")


class SynthesizeRequest(BaseModel):
    gen_text: str
    ref_audio: Optional[str] = None
    ref_text: Optional[str] = None
    output_path: Optional[str] = None
    speed: float = 1.0
    step: int = 32
    cfg: float = 2.0


@app.get("/health")
def health():
    return {
        "status": "ready",
        "device": "cuda",
        "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
        "model_loaded": _GLOBAL_TTS_MODEL is not None,
    }


@app.post("/synthesize")
def synthesize(req: SynthesizeRequest):
    t_start = time.time()

    # Resolve reference audio and text
    ref_audio = req.ref_audio
    ref_text = req.ref_text

    if not ref_audio or not ref_text:
        ref_wav_path, ref_transcription = load_reference_from_metadata(
            Path(ref_audio).name if ref_audio else None
        )
        ref_audio_path = ref_wav_path
        ref_text = ref_transcription
    else:
        ref_audio_path = Path(ref_audio)
        if not ref_audio_path.is_absolute():
            ref_audio_path = DEFAULT_DATASET_WAVS / ref_audio_path.name

    if not ref_audio_path.exists():
        raise HTTPException(status_code=404, detail=f"Reference audio not found: {ref_audio_path}")

    # Resolve output path
    if req.output_path:
        out_path = Path(req.output_path)
    else:
        out_filename = f"cloned_{int(time.time())}.wav"
        out_path = OUTPUT_DIR / out_filename

    out_path.parent.mkdir(parents=True, exist_ok=True)

    tts = get_tts()

    print(f"🎙️ Synthesizing (Warm GPU): \"{req.gen_text}\" using {ref_audio_path.name}...")
    try:
        wav = tts.infer(
            ref_audio=str(ref_audio_path),
            ref_text=ref_text,
            gen_text=req.gen_text,
            step=req.step,
            speed=req.speed,
            cfg=req.cfg,
        )
        sf.write(str(out_path), wav, 24000)
    except Exception as exc:
        print(f"❌ Synthesis error: {exc}")
        raise HTTPException(status_code=500, detail=str(exc))

    elapsed = round(time.time() - t_start, 2)
    duration = round(len(wav) / 24000.0, 2)
    print(f"⚡ Synthesis finished in {elapsed}s (Audio duration: {duration}s) -> {out_path.name}")

    return {
        "success": True,
        "filename": out_path.name,
        "output_path": str(out_path),
        "duration": duration,
        "elapsed_seconds": elapsed,
        "ref_audio": ref_audio_path.name,
    }


if __name__ == "__main__":
    # Preload model on startup
    get_tts()
    print("🚀 F5-TTS Thai Engine listening on http://127.0.0.1:8092")
    uvicorn.run(app, host="127.0.0.1", port=8092, log_level="warning")
