"""FastAPI Routes for Speech-to-Text (STT) Studio and Dataset Management."""

from __future__ import annotations

import csv
import logging
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

from app.stt.whisper_engine import WhisperSTTEngine, TranscriptionResult

logger = logging.getLogger("tts-service.stt-routes")
router = APIRouter(tags=["STT Studio"])

# Paths
SERVICE_ROOT = Path(__file__).resolve().parent.parent.parent
WAVS_DIR = SERVICE_ROOT / "voices" / "dataset" / "wavs"
PIPE_CSV_PATH = SERVICE_ROOT / "voices" / "dataset" / "metadata.csv"
STANDARD_CSV_PATH = SERVICE_ROOT / "voices" / "dataset" / "transcriptions.csv"
TEMPLATES_DIR = SERVICE_ROOT / "app" / "stt" / "templates"

WAVS_DIR.mkdir(parents=True, exist_ok=True)

# Engine Cache to avoid reloading model on every request
_engine_cache: Dict[str, WhisperSTTEngine] = {}
_engine_lock = threading.Lock()


def get_cached_engine(model_size: str = "large-v3-turbo", device: str = "auto") -> WhisperSTTEngine:
    cache_key = f"{model_size}:{device}"
    with _engine_lock:
        if cache_key not in _engine_cache:
            logger.info("Initializing Whisper engine '%s' (%s)...", model_size, device)
            _engine_cache[cache_key] = WhisperSTTEngine(model_size=model_size, device=device)
        return _engine_cache[cache_key]


# Global Batch State
_batch_lock = threading.Lock()
_batch_state = {
    "is_running": False,
    "current_index": 0,
    "total_files": 0,
    "current_filename": "",
    "message": "",
    "error": None,
    "completed": False,
    "cancel_requested": False,
}


def _read_transcripts(format_type: str = "pipe") -> Dict[str, str]:
    """Reads existing transcripts from CSV."""
    target_csv = PIPE_CSV_PATH if format_type == "pipe" else STANDARD_CSV_PATH
    transcripts: Dict[str, str] = {}
    if not target_csv.exists():
        return transcripts

    try:
        with open(target_csv, "r", encoding="utf-8-sig") as f:
            if format_type == "pipe":
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    parts = line.split("|", 1)
                    if parts:
                        fname = Path(parts[0]).name
                        text = parts[1].strip() if len(parts) > 1 else ""
                        transcripts[fname] = text
            else:
                reader = csv.reader(f)
                for row in reader:
                    if not row or row[0] == "audio_file":
                        continue
                    fname = Path(row[0]).name
                    text = row[1].strip() if len(row) > 1 else ""
                    transcripts[fname] = text
    except Exception as exc:
        logger.error("Failed to read CSV %s: %s", target_csv, exc)

    return transcripts


def _write_all_transcripts(transcripts: Dict[str, str], format_type: str = "pipe") -> None:
    """Overwrites or updates the CSV file with current dictionary of transcripts."""
    target_csv = PIPE_CSV_PATH if format_type == "pipe" else STANDARD_CSV_PATH
    target_csv.parent.mkdir(parents=True, exist_ok=True)

    sorted_keys = sorted(transcripts.keys())

    if format_type == "pipe":
        with open(target_csv, "w", encoding="utf-8", newline="\n") as f:
            f.write("# รูปแบบมาตรฐาน: ชื่อไฟล์|ข้อความที่พูด (ใช้เครื่องหมาย Pipe | คั่น)\n")
            for fname in sorted_keys:
                f.write(f"{fname}|{transcripts[fname]}\n")
    else:
        with open(target_csv, "w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["audio_file", "text"])
            for fname in sorted_keys:
                writer.writerow([fname, transcripts[fname]])


def _get_audio_duration(file_path: Path) -> float:
    """Quick audio duration extraction via wave or ffprobe."""
    try:
        import wave
        with wave.open(str(file_path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            return round(frames / float(rate), 2)
    except Exception:
        pass

    try:
        cmd = [
            "ffprobe", "-v", "error", "-show_entries",
            "format=duration", "-of", "default=noprint_wrappers=1:nokey=1",
            str(file_path)
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=True)
        return round(float(res.stdout.strip()), 2)
    except Exception:
        return 0.0


# Models
class UpdateTranscriptItem(BaseModel):
    filename: str
    text: str


class UpdateTranscriptsRequest(BaseModel):
    items: List[UpdateTranscriptItem]
    format: str = "pipe"


class TranscribeSingleRequest(BaseModel):
    filename: str
    model: str = "large-v3-turbo"
    device: str = "auto"
    language: str = "th"
    prompt: Optional[str] = "สวัสดีค่ะ สวัสดีครับ ระบบเลขา AI"
    format: str = "pipe"


class TranscribeBatchRequest(BaseModel):
    model: str = "large-v3-turbo"
    device: str = "auto"
    language: str = "th"
    prompt: Optional[str] = "สวัสดีค่ะ สวัสดีครับ ระบบเลขา AI"
    format: str = "pipe"
    only_new: bool = True


class CloneVoiceRequest(BaseModel):
    text: str
    ref_audio: Optional[str] = "voice_0004.wav"
    speed: float = 1.0
    step: int = 32
    cfg: float = 2.0


# -------------------------------------------------------------
# Endpoints
# -------------------------------------------------------------

@router.get("/stt", response_class=HTMLResponse)
async def get_stt_studio_ui() -> HTMLResponse:
    """Render the STT Studio Web Dashboard."""
    html_file = TEMPLATES_DIR / "stt_studio.html"
    if not html_file.exists():
        raise HTTPException(status_code=404, detail="STT Studio UI template not found")
    content = html_file.read_text(encoding="utf-8")
    return HTMLResponse(content=content)


@router.get("/api/stt/dataset")
def get_dataset(format: str = Query("pipe", pattern="^(pipe|csv)$")) -> Dict[str, Any]:
    """List audio files in dataset along with their transcriptions and metadata."""
    transcripts = _read_transcripts(format)

    audio_extensions = {".wav", ".mp3", ".flac", ".m4a", ".ogg"}
    files_list = []
    total_duration = 0.0
    transcribed_count = 0

    if WAVS_DIR.exists():
        raw_files = sorted([f for f in WAVS_DIR.iterdir() if f.is_file() and f.suffix.lower() in audio_extensions])
        for f in raw_files:
            duration = _get_audio_duration(f)
            total_duration += duration
            text = transcripts.get(f.name, "")
            is_transcribed = bool(text)
            if is_transcribed:
                transcribed_count += 1

            files_list.append({
                "filename": f.name,
                "duration": duration,
                "size_kb": round(f.stat().st_size / 1024, 1),
                "text": text,
                "is_transcribed": is_transcribed,
            })

    # Device & Model info
    cuda_detected = False
    gpu_name = "NVIDIA CUDA"
    try:
        import ctranslate2
        cuda_detected = ctranslate2.get_cuda_device_count() > 0
    except Exception:
        pass

    return {
        "files": files_list,
        "total_files": len(files_list),
        "transcribed_count": transcribed_count,
        "untranscribed_count": len(files_list) - transcribed_count,
        "total_duration_sec": round(total_duration, 2),
        "device_info": {
            "cuda_available": cuda_detected,
            "gpu_name": "NVIDIA GeForce RTX 5060 Ti" if cuda_detected else "CPU",
            "active_format": format,
        },
    }


@router.get("/api/stt/audio/{filename}")
def stream_audio(filename: str) -> FileResponse:
    """Stream an audio file from the dataset or voices folder."""
    safe_name = Path(filename).name
    file_path = WAVS_DIR / safe_name
    if not file_path.exists():
        # Fallback to voices root directory (for cloned voices or secretary_main.wav)
        file_path = SERVICE_ROOT / "voices" / safe_name
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found")
    return FileResponse(file_path, media_type="audio/wav")


@router.post("/api/stt/transcribe-single")
def transcribe_single(req: TranscribeSingleRequest) -> Dict[str, Any]:
    """Transcribe a single audio file and immediately update CSV."""
    safe_name = Path(req.filename).name
    file_path = WAVS_DIR / safe_name
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Audio file '{req.filename}' not found")

    try:
        engine = get_cached_engine(model_size=req.model, device=req.device)
        result = engine.transcribe_file(
            audio_path=file_path,
            language=req.language if req.language != "auto" else None,
            initial_prompt=req.prompt,
        )

        # Update CSV
        transcripts = _read_transcripts(req.format)
        transcripts[safe_name] = result.text
        _write_all_transcripts(transcripts, req.format)

        return {
            "success": True,
            "filename": safe_name,
            "text": result.text,
            "duration": result.duration,
            "language": result.language,
            "language_probability": result.language_probability,
            "device": engine.active_device,
        }
    except Exception as exc:
        logger.exception("Failed transcribing %s: %s", req.filename, exc)
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/api/stt/transcribe-batch")
def start_transcribe_batch(req: TranscribeBatchRequest) -> Dict[str, Any]:
    """Launch batch transcription in background thread."""
    global _batch_state

    with _batch_lock:
        if _batch_state["is_running"]:
            return {"success": False, "message": "A batch transcription is already in progress."}

        _batch_state["is_running"] = True
        _batch_state["current_index"] = 0
        _batch_state["total_files"] = 0
        _batch_state["current_filename"] = ""
        _batch_state["message"] = "Initializing..."
        _batch_state["error"] = None
        _batch_state["completed"] = False
        _batch_state["cancel_requested"] = False

    def _worker():
        global _batch_state
        try:
            engine = get_cached_engine(model_size=req.model, device=req.device)
            transcripts = _read_transcripts(req.format)

            raw_files = sorted([f for f in WAVS_DIR.iterdir() if f.is_file() and f.suffix.lower() == ".wav"])
            if req.only_new:
                files_to_do = [f for f in raw_files if not transcripts.get(f.name)]
            else:
                files_to_do = raw_files

            with _batch_lock:
                _batch_state["total_files"] = len(files_to_do)

            for idx, audio_file in enumerate(files_to_do, start=1):
                with _batch_lock:
                    if _batch_state["cancel_requested"]:
                        _batch_state["message"] = "Batch cancelled by user."
                        break
                    _batch_state["current_index"] = idx
                    _batch_state["current_filename"] = audio_file.name
                    _batch_state["message"] = f"Transcribing [{idx}/{len(files_to_do)}] {audio_file.name}..."

                res = engine.transcribe_file(
                    audio_path=audio_file,
                    language=req.language if req.language != "auto" else None,
                    initial_prompt=req.prompt,
                )

                transcripts[audio_file.name] = res.text
                _write_all_transcripts(transcripts, req.format)

            with _batch_lock:
                _batch_state["completed"] = True
                _batch_state["message"] = "Batch transcription finished successfully."
        except Exception as exc:
            logger.exception("Batch transcription error: %s", exc)
            with _batch_lock:
                _batch_state["error"] = str(exc)
                _batch_state["message"] = f"Error: {exc}"
        finally:
            with _batch_lock:
                _batch_state["is_running"] = False

    t = threading.Thread(target=_worker, daemon=True)
    t.start()

    return {"success": True, "message": "Batch transcription started."}


@router.get("/api/stt/batch-status")
def get_batch_status() -> Dict[str, Any]:
    """Check status and progress of ongoing batch transcription."""
    with _batch_lock:
        return dict(_batch_state)


@router.post("/api/stt/batch-cancel")
def cancel_batch() -> Dict[str, Any]:
    """Request cancellation of batch transcription."""
    with _batch_lock:
        if _batch_state["is_running"]:
            _batch_state["cancel_requested"] = True
            return {"success": True, "message": "Cancellation requested."}
        return {"success": False, "message": "No active batch."}


@router.post("/api/stt/upload")
async def upload_audio_files(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    """Upload one or more audio files into the dataset directory."""
    uploaded_names = []
    for f in files:
        if not f.filename:
            continue
        safe_name = Path(f.filename).name
        dest = WAVS_DIR / safe_name
        with open(dest, "wb") as buffer:
            shutil.copyfileobj(f.file, buffer)
        uploaded_names.append(safe_name)

    return {
        "success": True,
        "uploaded_count": len(uploaded_names),
        "files": uploaded_names,
    }


@router.post("/api/stt/record")
async def record_audio(
    audio: UploadFile = File(...),
    auto_transcribe: bool = Form(True),
    model: str = Form("large-v3-turbo"),
    device: str = Form("auto"),
    language: str = Form("th"),
    format: str = Form("pipe"),
) -> Dict[str, Any]:
    """Receive live audio recorded in browser, save as next voice_XXXX.wav, and optionally transcribe."""
    # Find next sequence number
    existing_wavs = list(WAVS_DIR.glob("voice_*.wav"))
    max_num = 0
    for w in existing_wavs:
        stem = w.stem.replace("voice_", "")
        if stem.isdigit():
            max_num = max(max_num, int(stem))

    next_num = max_num + 1
    target_name = f"voice_{next_num:04d}.wav"
    target_path = WAVS_DIR / target_name

    # Save temp input
    temp_in = WAVS_DIR / f"_temp_rec_{int(time.time()*1000)}"
    with open(temp_in, "wb") as f_out:
        shutil.copyfileobj(audio.file, f_out)

    # Convert to standard 44.1kHz mono PCM WAV via ffmpeg
    try:
        cmd = [
            "ffmpeg", "-y", "-i", str(temp_in),
            "-ar", "44100", "-ac", "1",
            str(target_path)
        ]
        subprocess.run(cmd, capture_output=True, check=True)
    except Exception as exc:
        logger.warning("ffmpeg conversion failed: %s. Using raw audio directly.", exc)
        temp_in.replace(target_path)
    finally:
        if temp_in.exists():
            temp_in.unlink()

    duration = _get_audio_duration(target_path)
    transcription_text = ""

    if auto_transcribe:
        try:
            engine = get_cached_engine(model_size=model, device=device)
            res = engine.transcribe_file(target_path, language=language if language != "auto" else None)
            transcription_text = res.text

            # Save to CSV
            transcripts = _read_transcripts(format)
            transcripts[target_name] = transcription_text
            _write_all_transcripts(transcripts, format)
        except Exception as exc:
            logger.error("Auto transcribe after recording failed: %s", exc)

    return {
        "success": True,
        "filename": target_name,
        "duration": duration,
        "text": transcription_text,
    }


@router.post("/api/stt/update-transcripts")
def update_transcripts(req: UpdateTranscriptsRequest) -> Dict[str, Any]:
    """Save user edits to the CSV file."""
    transcripts = _read_transcripts(req.format)
    for item in req.items:
        transcripts[Path(item.filename).name] = item.text.strip()

    _write_all_transcripts(transcripts, req.format)
    return {"success": True, "updated_count": len(req.items)}


@router.delete("/api/stt/audio/{filename}")
def delete_audio(filename: str, format: str = Query("pipe")) -> Dict[str, Any]:
    """Delete an audio file and remove its record from CSV."""
    safe_name = Path(filename).name
    file_path = WAVS_DIR / safe_name
    if file_path.exists():
        file_path.unlink()

    transcripts = _read_transcripts(format)
    if safe_name in transcripts:
        del transcripts[safe_name]
        _write_all_transcripts(transcripts, format)

    return {"success": True, "deleted": safe_name}


F5_WARM_URL = "http://127.0.0.1:8092"


def _is_f5_warm_service_alive() -> bool:
    import urllib.request
    try:
        req = urllib.request.Request(f"{F5_WARM_URL}/health")
        with urllib.request.urlopen(req, timeout=0.6) as resp:
            return resp.status == 200
    except Exception:
        return False


def _auto_start_f5_warm_service() -> bool:
    """Spawns the warm F5-TTS background microservice if not running and waits for it."""
    sm120_py = r"D:\AML\sm120-windows\Scripts\python.exe"
    service_script = SERVICE_ROOT / "scripts" / "f5_service.py"
    if Path(sm120_py).exists() and service_script.exists():
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        env["HF_HUB_OFFLINE"] = "1"
        env["TRANSFORMERS_OFFLINE"] = "1"
        try:
            subprocess.Popen(
                [sm120_py, str(service_script)],
                env=env,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform == "win32" else 0,
            )
            logger.info("Spawning F5-TTS warm background engine...")
            for _ in range(16):
                time.sleep(0.5)
                if _is_f5_warm_service_alive():
                    return True
        except Exception as exc:
            logger.error("Failed to spawn F5 warm service: %s", exc)
    return False


@router.post("/api/stt/synthesize-clone")
def synthesize_clone(req: CloneVoiceRequest) -> Dict[str, Any]:
    """Synthesize speech using F5-TTS Thai voice cloning."""
    out_filename = f"cloned_{int(time.time())}.wav"
    out_path = SERVICE_ROOT / "voices" / out_filename
    ref_audio = req.ref_audio or "voice_0004.wav"

    # 1. Fast-Path: Use Warm F5-TTS Microservice (Lightning fast ~1.5 - 2s)
    import json
    import urllib.request

    if not _is_f5_warm_service_alive():
        _auto_start_f5_warm_service()

    if _is_f5_warm_service_alive():
        try:
            payload = json.dumps({
                "gen_text": req.text,
                "ref_audio": ref_audio,
                "speed": req.speed,
                "step": req.step,
                "cfg": req.cfg,
            }).encode("utf-8")

            headers = {
                "Content-Type": "application/json",
                "Accept": "audio/wav",
            }
            warm_token = os.getenv("F5_WARM_TOKEN", "").strip()
            if warm_token:
                headers["Authorization"] = f"Bearer {warm_token}"

            f5_req = urllib.request.Request(
                f"{F5_WARM_URL}/synthesize",
                data=payload,
                headers=headers,
                method="POST",
            )
            with urllib.request.urlopen(f5_req, timeout=30.0) as f5_resp:
                audio_bytes = f5_resp.read()
                if audio_bytes.startswith(b"RIFF") and audio_bytes[8:12] == b"WAVE":
                    out_path.write_bytes(audio_bytes)
                    duration = _get_audio_duration(out_path)
                    return {
                        "success": True,
                        "filename": out_filename,
                        "audio_url": f"/api/stt/audio/{out_filename}",
                        "duration": duration,
                        "text": req.text,
                        "ref_audio": ref_audio,
                        "engine_mode": "warm_gpu",
                    }
        except Exception as warm_err:
            logger.warning("F5 warm engine call failed (%s). Falling back to offline CLI...", warm_err)

    # 2. Fallback Path: Offline CLI (Guaranteed never to hang on internet)
    sm120_py = r"D:\AML\sm120-windows\Scripts\python.exe"
    script = SERVICE_ROOT / "scripts" / "clone_voice.py"

    cmd = [
        sm120_py,
        str(script),
        "--ref-audio",
        ref_audio,
        "--text",
        req.text,
        "--output",
        str(out_path),
        "--speed",
        str(req.speed),
        "--step",
        str(req.step),
        "--cfg",
        str(req.cfg),
    ]

    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    env["HF_HUB_OFFLINE"] = "1"
    env["TRANSFORMERS_OFFLINE"] = "1"
    sm120_scripts = r"D:\AML\sm120-windows\Scripts"
    sm120_torch_lib = r"D:\AML\sm120-windows\Lib\site-packages\torch\lib"
    env["PATH"] = f"{sm120_scripts};{sm120_torch_lib};" + env.get("PATH", "")

    res = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    if res.returncode != 0:
        logger.error("Clone synthesis failed: %s", res.stderr)
        raise HTTPException(status_code=500, detail=f"Synthesis failed: {res.stderr}")

    duration = _get_audio_duration(out_path)
    return {
        "success": True,
        "filename": out_filename,
        "audio_url": f"/api/stt/audio/{out_filename}",
        "duration": duration,
        "text": req.text,
        "ref_audio": ref_audio,
        "engine_mode": "cli_fallback",
    }


@router.get("/api/stt/cloned-voices")
def get_cloned_voices() -> Dict[str, Any]:
    """List synthesized voice files from voices directory."""
    voices_dir = SERVICE_ROOT / "voices"
    items = []
    if voices_dir.exists():
        wav_files = sorted(
            [f for f in voices_dir.glob("*.wav") if f.is_file()],
            key=lambda x: x.stat().st_mtime,
            reverse=True,
        )
        for f in wav_files:
            duration = _get_audio_duration(f)
            items.append({
                "filename": f.name,
                "duration": duration,
                "size_kb": round(f.stat().st_size / 1024, 1),
                "created_at": f.stat().st_mtime,
                "audio_url": f"/api/stt/audio/{f.name}",
                "is_main_secretary": (f.name == "secretary_main.wav"),
            })
    return {"cloned_voices": items}


@router.post("/api/stt/set-secretary-voice/{filename}")
def set_secretary_voice(filename: str) -> Dict[str, Any]:
    """Set a specified cloned audio file as the primary secretary voice (secretary_main.wav)."""
    safe_name = Path(filename).name
    src_file = SERVICE_ROOT / "voices" / safe_name
    if not src_file.exists():
        src_file = WAVS_DIR / safe_name

    if not src_file.exists():
        raise HTTPException(status_code=404, detail="Audio file not found")

    target = SERVICE_ROOT / "voices" / "secretary_main.wav"
    shutil.copyfile(src_file, target)
    return {"success": True, "message": f"Set {safe_name} as primary secretary voice."}


@router.delete("/api/stt/cloned-voice/{filename}")
def delete_cloned_voice(filename: str) -> Dict[str, Any]:
    """Delete a cloned audio file."""
    safe_name = Path(filename).name
    file_path = SERVICE_ROOT / "voices" / safe_name
    if file_path.exists() and safe_name != "secretary_main.wav":
        file_path.unlink()
        return {"success": True, "deleted": safe_name}
    raise HTTPException(status_code=404, detail="File not found or cannot be deleted")


@router.get("/api/stt/download-csv")
def download_csv(format: str = Query("pipe")) -> FileResponse:
    """Download the current metadata.csv or transcriptions.csv."""
    target_csv = PIPE_CSV_PATH if format == "pipe" else STANDARD_CSV_PATH
    if not target_csv.exists():
        raise HTTPException(status_code=404, detail="CSV file not found")
    filename = "metadata.csv" if format == "pipe" else "transcriptions.csv"
    return FileResponse(target_csv, media_type="text/csv", filename=filename)

