"""Local-only voice studio. Run with the existing sm120 Python environment."""
from __future__ import annotations

import io
import json
import os
import sys
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

ROOT = Path(__file__).resolve().parents[2]
TTS_ROOT = ROOT / "infra" / "tts-service"
sys.path.insert(0, str(TTS_ROOT))
from app.core.voice_selection import selection_path, selected_voice

DATA = selection_path().parent
REFERENCES = TTS_ROOT / "voices"
STATIC = Path(__file__).resolve().parent / "static"
MAX_UPLOAD = 10 * 1024 * 1024
LOCK = threading.Lock()
MODEL_LOCK = threading.Lock()
app = FastAPI(title="ARIA Voice Studio", docs_url=None, redoc_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        temp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def object_path(kind: str, identifier: str, suffix: str = ".json") -> Path:
    try:
        if uuid.UUID(identifier).hex != identifier:
            raise ValueError()
    except ValueError:
        raise HTTPException(404, "ไม่พบรายการนี้")
    return DATA / kind / f"{identifier}{suffix}"


def read_object(kind: str, identifier: str) -> dict:
    try:
        return json.loads(object_path(kind, identifier).read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise HTTPException(404, "ไม่พบรายการนี้")


def warm_token() -> str:
    token = os.getenv("F5_WARM_TOKEN", "").strip()
    if token:
        return token
    env_path = TTS_ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8-sig").splitlines():
            if line.strip().startswith("F5_WARM_TOKEN="):
                return line.split("=", 1)[1].strip().strip("\"'")
    return ""


@app.middleware("http")
async def local_boundary(request: Request, call_next):
    # No CORS. Browsers must be on this exact origin to mutate local files.
    if request.method not in {"GET", "HEAD"}:
        origin = request.headers.get("origin")
        if request.headers.get("x-voice-studio") != "1" or (origin and origin != str(request.base_url).rstrip("/")):
            return JSONResponse({"detail": "เปิด Voice Studio จากแท็บบนเครื่องนี้แล้วลองใหม่"}, status_code=403)
        length = request.headers.get("content-length", "")
        if not length.isdigit() or int(length) > MAX_UPLOAD + 64 * 1024:
            return JSONResponse({"detail": "ไฟล์ต้องมีขนาดไม่เกิน 10 MB"}, status_code=413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    return response


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@app.get("/api/status")
def status():
    try:
        with httpx.Client(timeout=2, trust_env=False) as client:
            response = client.get("http://127.0.0.1:8094/health")
            health = response.json()
        ready = response.status_code == 200 and health.get("inference_ready") is True and bool(warm_token())
        engine = {"ready": ready, "loaded": health.get("model_loaded", False), "device": health.get("device", "unknown"), "reason": ""}
        engine.update({key: health.get(key) for key in ("available_ram_bytes", "required_ram_bytes", "available_vram_bytes", "required_vram_bytes")})
        if not ready:
            if not warm_token():
                engine["reason"] = "ยังไม่ได้ตั้งค่า credential ของเครื่องสร้างเสียง"
            elif not health.get("assets_ready"):
                engine["reason"] = "ไฟล์โมเดล F5 ยังไม่พร้อม ตรวจ model cache ก่อน"
            elif health.get("available_ram_bytes") is not None and health["available_ram_bytes"] < health["required_ram_bytes"]:
                engine["reason"] = f"RAM ว่าง {health['available_ram_bytes'] / 1024**3:.2f} GB ต้องมีอย่างน้อย {health['required_ram_bytes'] / 1024**3:.0f} GB — บันทึกงานแล้วปิดโปรแกรมที่ยังไม่ใช้"
            elif health.get("available_vram_bytes") is not None and health["available_vram_bytes"] < health["required_vram_bytes"]:
                engine["reason"] = f"หน่วยความจำการ์ดจอว่าง {health['available_vram_bytes'] / 1024**3:.2f} GB ต้องมีอย่างน้อย {health['required_vram_bytes'] / 1024**3:.0f} GB"
            else:
                engine["reason"] = "เครื่อง F5 ยังไม่ผ่านการตรวจความพร้อม ลองเปิดด้วย start.ps1 ใหม่"
    except (httpx.HTTPError, ValueError):
        engine = {"ready": False, "loaded": False, "device": "offline", "reason": "เชื่อมต่อ F5 ไม่ได้ เปิดด้วย start.ps1 แล้วลองใหม่"}
    try:
        active = selected_voice()
        active_error = None
    except (ValueError, OSError):
        active = None
        active_error = "โปรไฟล์เสียงที่เลือกไม่สมบูรณ์ กรุณาเลือกใหม่หรือคืนเสียงเดิม"
    return {"service": "aria-voice-studio", "engine": engine, "active_id": active["id"] if active else None, "active_name": active["name"] if active else "เสียงเดิมของ ARIA", "active_error": active_error}


@app.get("/api/voices")
def voices():
    profiles = []
    for path in sorted((DATA / "profiles").glob("*.json"), reverse=True):
        value = json.loads(path.read_text(encoding="utf-8"))
        profiles.append(value)
    return sorted(profiles, key=lambda item: item["created_at"], reverse=True)


@app.post("/api/voices", status_code=201)
async def create_voice(name: str = Form(..., min_length=1, max_length=80), reference_text: str = Form(..., min_length=1, max_length=1000), consent: str = Form(...), audio: UploadFile = File(...)):
    if consent != "yes" or not name.strip() or not reference_text.strip():
        raise HTTPException(400, "กรอกชื่อ คำถอดเสียง และยืนยันสิทธิ์ใช้เสียงให้ครบ")
    if len(list((DATA / "profiles").glob("*.json"))) >= 50:
        raise HTTPException(409, "คลังเสียงครบ 50 โปรไฟล์แล้ว")
    raw = await audio.read(MAX_UPLOAD + 1)
    await audio.close()
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(413, "ไฟล์ต้องไม่เกิน 10 MB")
    try:
        with sf.SoundFile(io.BytesIO(raw)) as source:
            if source.format != "WAV" or not 8000 <= source.samplerate <= 96000 or source.channels not in {1, 2}:
                raise ValueError()
            duration = len(source) / source.samplerate
            if not 3 <= duration <= 20:
                raise HTTPException(400, "ใช้เสียงพูดต่อเนื่องความยาว 3–20 วินาที")
            samples = source.read(dtype="float32", always_2d=True).mean(axis=1)
            rate = source.samplerate
        if not np.isfinite(samples).all() or float(np.max(np.abs(samples))) > 1.05:
            raise ValueError()
        rms = float(np.sqrt(np.mean(samples ** 2)))
        if rms < 0.002:
            raise HTTPException(400, "เสียงเบาหรือเงียบเกินไป ลองอัดใกล้ไมโครโฟนขึ้น")
    except HTTPException:
        raise
    except (RuntimeError, ValueError, sf.LibsndfileError):
        raise HTTPException(400, "อ่านไฟล์ไม่ได้ กรุณาใช้ WAV แบบเสียงพูด mono หรือ stereo")
    identifier = uuid.uuid4().hex
    audio_name = f"studio_{identifier}.wav"
    REFERENCES.mkdir(parents=True, exist_ok=True)
    wav_path = REFERENCES / audio_name
    value = {"id": identifier, "name": name.strip(), "reference_text": reference_text.strip(), "reference_audio": audio_name, "duration": round(duration, 2), "sample_rate": rate, "created_at": now(), "consent": "owner_or_authorized"}
    try:
        sf.write(wav_path, samples, rate, subtype="PCM_16", format="WAV")
        atomic_json(object_path("profiles", identifier), value)
    except Exception:
        wav_path.unlink(missing_ok=True)
        raise
    return value


@app.get("/api/voices/{identifier}/reference.wav")
def reference(identifier: str):
    value = read_object("profiles", identifier)
    return FileResponse(REFERENCES / value["reference_audio"], media_type="audio/wav")


class GenerateRequest(BaseModel):
    voice_id: str
    text: str = Field(min_length=1, max_length=500)
    speed: float = Field(default=1.0, ge=0.7, le=1.3)
    step: int = Field(default=32, ge=4, le=64)
    cfg: float = Field(default=2.0, ge=0.0, le=5.0)


class StudioSynthesisError(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def synthesis_error(response: httpx.Response) -> StudioSynthesisError:
    # Decode bounded error metadata only, never copy arbitrary upstream text.
    raw = b""
    for chunk in response.iter_bytes():
        raw += chunk
        if len(raw) > 8192:
            break
    try:
        detail = json.loads(raw).get("detail", {})
        code = detail.get("code", "") if isinstance(detail, dict) else ""
    except (ValueError, AttributeError):
        code = ""
    messages = {
        "TTS_RESOURCE_LIMIT": "RAM หรือหน่วยความจำการ์ดจอไม่พอ กดตรวจสถานะเพื่อดูจำนวนที่ต้องการ ไม่จำเป็นต้องลดข้อความเมื่อ RAM ไม่พอ",
        "TTS_MODEL_UNAVAILABLE": "ไฟล์โมเดล F5 ไม่ครบ กรุณาตรวจ model cache ก่อนลองใหม่",
        "TTS_AUTH_NOT_CONFIGURED": "เครื่อง F5 ยังไม่ได้ตั้งค่าการเชื่อมต่อ เปิดด้วย start.ps1 ใหม่",
        "TTS_CUDA_OOM": "หน่วยความจำการ์ดจอเต็ม ปิดงาน GPU ที่ยังไม่ใช้แล้วลองใหม่",
    }
    if response.status_code == 401:
        return StudioSynthesisError("TTS_AUTH_FAILED", "credential ของ Studio กับ F5 ไม่ตรงกัน เปิดด้วย start.ps1 ใหม่")
    return StudioSynthesisError(code or "TTS_SYNTHESIS_FAILED", messages.get(code, "F5 สร้างเสียงไม่สำเร็จ กรุณาตรวจเสียงต้นแบบและสถานะเครื่อง"))


def synthesize_job(job: dict, voice: dict) -> None:
    path = object_path("jobs", job["id"])
    try:
        job["status"] = "generating"
        atomic_json(path, job)
        with httpx.Client(timeout=300, trust_env=False) as client:
            with client.stream("POST", "http://127.0.0.1:8094/synthesize", headers={"Authorization": f"Bearer {warm_token()}"}, json={"gen_text": job["text"], "ref_audio": voice["reference_audio"], "ref_text": voice["reference_text"], "speed": job["speed"], "step": job.get("step", 32), "cfg": job.get("cfg", 2.0)}) as response:
                if response.status_code != 200:
                    raise synthesis_error(response)
                chunks, total = [], 0
                for chunk in response.iter_bytes():
                    total += len(chunk)
                    if total > 16 * 1024 * 1024:
                        raise RuntimeError("เสียงที่ได้ยาวเกินขนาดที่รองรับ ลองข้อความสั้นลง")
                    chunks.append(chunk)
        raw = b"".join(chunks)
        with sf.SoundFile(io.BytesIO(raw)) as output:
            if output.format != "WAV" or len(output) == 0:
                raise RuntimeError("เครื่องสร้างเสียงคืนไฟล์เสียงไม่สมบูรณ์")
            job["duration"] = round(len(output) / output.samplerate, 2)
        object_path("jobs", job["id"], ".wav").write_bytes(raw)
        job["status"] = "complete"
    except StudioSynthesisError as error:
        job["status"] = "failed"
        job["error_code"] = error.code
        job["error"] = str(error)
    except httpx.TimeoutException:
        job["status"] = "failed"
        job["error_code"] = "TTS_TIMEOUT"
        job["error"] = "F5 ใช้เวลานานเกิน 5 นาที ตรวจสถานะโมเดลแล้วลองอีกครั้ง"
    except (httpx.HTTPError, RuntimeError, ValueError, sf.LibsndfileError):
        job["status"] = "failed"
        job["error"] = "สร้างเสียงไม่สำเร็จ ตรวจสถานะ F5/หน่วยความจำ แล้วลองข้อความสั้นลง"
    finally:
        try:
            atomic_json(path, job)
        finally:
            MODEL_LOCK.release()


@app.post("/api/generate", status_code=202)
def generate(payload: GenerateRequest, background: BackgroundTasks):
    voice = read_object("profiles", payload.voice_id)
    if not payload.text.strip():
        raise HTTPException(400, "พิมพ์ข้อความที่จะให้พูดก่อน")
    engine = status()["engine"]
    if not engine["ready"]:
        raise HTTPException(503, engine.get("reason") or "F5 ยังไม่พร้อม เปิดเครื่องสร้างเสียงแล้วลองใหม่")
    if not MODEL_LOCK.acquire(blocking=False):
        raise HTTPException(409, "กำลังสร้างเสียงอีกชิ้นอยู่ รอให้เสร็จก่อน")
    job = {"id": uuid.uuid4().hex, "voice_id": voice["id"], "voice_name": voice["name"], "text": payload.text.strip(), "speed": payload.speed, "step": payload.step, "cfg": payload.cfg, "status": "queued", "created_at": now()}
    try:
        atomic_json(object_path("jobs", job["id"]), job)
        background.add_task(synthesize_job, job, voice)
    except Exception:
        MODEL_LOCK.release()
        raise
    return job


@app.get("/api/jobs")
def jobs():
    records = [json.loads(p.read_text(encoding="utf-8")) for p in (DATA / "jobs").glob("*.json")]
    # A restart cannot resume an inference. Surface interrupted work accurately.
    if not MODEL_LOCK.locked():
        for record in records:
            if record["status"] in {"queued", "generating"}:
                record["status"] = "failed"
                record["error"] = "งานถูกหยุดเมื่อปิดโปรแกรม กรุณาสร้างใหม่"
    return sorted(records, key=lambda item: item["created_at"], reverse=True)[:30]


@app.get("/api/jobs/{identifier}")
def job_status(identifier: str):
    job = read_object("jobs", identifier)
    if job["status"] in {"queued", "generating"} and not MODEL_LOCK.locked():
        job["status"] = "failed"
        job["error"] = "งานถูกหยุด กรุณาสร้างใหม่"
    return job


@app.get("/api/jobs/{identifier}/audio.wav")
def generated_audio(identifier: str):
    job = read_object("jobs", identifier)
    if job["status"] != "complete":
        raise HTTPException(409, "ยังไม่มีไฟล์เสียงที่สร้างเสร็จ")
    return FileResponse(object_path("jobs", identifier, ".wav"), media_type="audio/wav", filename=f"aria-voice-{identifier[:8]}.wav")


class ActivateRequest(BaseModel):
    voice_id: str | None = None
    preview_id: str | None = None


@app.post("/api/active")
def activate(payload: ActivateRequest):
    with LOCK:
        if payload.voice_id is None:
            selection_path().unlink(missing_ok=True)
            return {"active_id": None, "name": "เสียงเดิมของ ARIA"}
        voice = read_object("profiles", payload.voice_id)
        if not payload.preview_id:
            raise HTTPException(400, "สร้างตัวอย่างให้สำเร็จก่อนเลือกใช้เสียงนี้")
        preview = read_object("jobs", payload.preview_id)
        if preview["voice_id"] != voice["id"] or preview["status"] != "complete" or not object_path("jobs", preview["id"], ".wav").is_file():
            raise HTTPException(409, "เลือกตัวอย่างที่สร้างสำเร็จด้วยเสียงนี้")
        if not (REFERENCES / voice["reference_audio"]).is_file():
            raise HTTPException(409, "ไม่พบเสียงต้นแบบ กรุณาอัปโหลดใหม่")
        atomic_json(selection_path(), {**voice, "activated_at": now(), "preview_id": preview["id"], "synthesis": {"speed": preview["speed"], "step": preview.get("step", 32), "cfg": preview.get("cfg", 2.0)}})
        return {"active_id": voice["id"], "name": voice["name"]}


app.mount("/static", StaticFiles(directory=STATIC), name="static")
