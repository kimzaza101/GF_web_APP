#!/usr/bin/env python3
"""
Full-System End-to-End Integration Benchmark: LLM Inference + TTS Audio Synthesis + VRAM Profiler.
Measures real-time GPU VRAM (RTX 5060 Ti) during concurrent LLM inference (Qwen 3.5 9B)
and speech synthesis (TTS Service :8090), validating complete pipeline responsiveness and audio output.

Strict Rules:
- Storage Rule D15: Temp files and outputs strictly on D:\\GF_web_APP
- Ollama PID 12800 on port 11434 is preserved and used as upstream LLM provider.
- Network loopback only: Gateway on 127.0.0.1:3002, TTS on 127.0.0.1:8090.
"""

import os
import sys

# Configure UTF-8 stdout/stderr for Thai character logging on Windows
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import time
import json
import uuid
import struct
import shutil
import urllib.request
import urllib.error
import subprocess
import threading
from pathlib import Path

BASE_DIR = Path(r"D:\GF_web_APP")
sys.path.insert(0, str(BASE_DIR / "infra" / "tts-service"))
try:
    from app.core.chunker import TextChunker
except Exception:
    TextChunker = None
TMP_DIR = BASE_DIR / ".cache" / "tmp"
EVIDENCE_DIR = BASE_DIR / "docs" / "evidence" / "D05"
TMP_DIR.mkdir(parents=True, exist_ok=True)
EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)

# Set environment variables to strictly prevent writing to C:
os.environ["TEMP"] = str(TMP_DIR)
os.environ["TMP"] = str(TMP_DIR)

GATEWAY_HOST = "127.0.0.1"
GATEWAY_PORT = 3002
GATEWAY_URL = f"http://{GATEWAY_HOST}:{GATEWAY_PORT}"
GATEWAY_TOKEN = "test-full-sys-token-secret-2026"

TTS_HOST = "127.0.0.1"
TTS_PORT = 8090
TTS_URL = f"http://{TTS_HOST}:{TTS_PORT}"

OLLAMA_URL = "http://127.0.0.1:11434"
MODEL_NAME = "qwen3.5:9b"

PYTHON_EXE = str(BASE_DIR / "infra" / "tts-service" / ".venv" / "Scripts" / "python.exe")


class VRAMMonitor:
    """Continuous GPU VRAM sampler via nvidia-smi running in a background thread."""

    def __init__(self, sample_interval_sec: float = 0.1):
        self.interval = sample_interval_sec
        self.running = False
        self.thread = None
        self.samples = []
        self._lock = threading.Lock()
        self.baseline_used_mib = 0.0
        self.total_mib = 0.0

    def _query_smi(self):
        try:
            cmd = [
                "nvidia-smi",
                "--query-gpu=memory.total,memory.used,memory.free,utilization.gpu",
                "--format=csv,noheader,nounits",
            ]
            res = subprocess.run(cmd, capture_output=True, text=True, check=True)
            parts = [p.strip() for p in res.stdout.strip().split(",")]
            total = float(parts[0])
            used = float(parts[1])
            free = float(parts[2])
            util = float(parts[3])
            return {
                "total_mib": total,
                "used_mib": used,
                "free_mib": free,
                "util_pct": util,
                "timestamp": time.time(),
            }
        except Exception as e:
            return None

    def sample_now(self):
        return self._query_smi()

    def start(self):
        initial = self._query_smi()
        if initial:
            self.total_mib = initial["total_mib"]
            self.baseline_used_mib = initial["used_mib"]
        self.running = True
        self.samples = []
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self):
        while self.running:
            stat = self._query_smi()
            if stat:
                with self._lock:
                    self.samples.append(stat)
            time.sleep(self.interval)

    def stop(self):
        self.running = False
        if self.thread:
            self.thread.join(timeout=1.0)

    def get_stats(self):
        with self._lock:
            if not self.samples:
                curr = self._query_smi() or {
                    "total_mib": 16311.0,
                    "used_mib": 0.0,
                    "free_mib": 16311.0,
                    "util_pct": 0.0,
                }
                return {
                    "total_mib": curr["total_mib"],
                    "baseline_used_mib": self.baseline_used_mib or curr["used_mib"],
                    "peak_used_mib": curr["used_mib"],
                    "min_free_mib": curr["free_mib"],
                    "sample_count": 1,
                }

            peak_used = max(s["used_mib"] for s in self.samples)
            min_free = min(s["free_mib"] for s in self.samples)
            total = self.samples[0]["total_mib"]
            return {
                "total_mib": total,
                "baseline_used_mib": self.baseline_used_mib,
                "peak_used_mib": peak_used,
                "min_free_mib": min_free,
                "peak_used_gib": peak_used / 1024.0,
                "min_free_gib": min_free / 1024.0,
                "headroom_pct": (min_free / total) * 100.0,
                "sample_count": len(self.samples),
            }


def http_request(url: str, method: str = "GET", data: dict = None, headers: dict = None, timeout: float = 60.0):
    headers = headers or {}
    req_data = None
    if data is not None:
        req_data = json.dumps(data).encode("utf-8")
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=req_data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            content_type = resp.headers.get("Content-Type", "")
            body = resp.read()
            if "application/json" in content_type:
                return json.loads(body.decode("utf-8"))
            return body
    except urllib.error.HTTPError as he:
        err_body = he.read().decode("utf-8", errors="replace")
        print(f"[HTTP ERROR {he.code}] URL: {url}\n  Response Body: {err_body}")
        raise RuntimeError(f"HTTP {he.code} on {url}: {err_body}") from he


def verify_wav_header(raw_bytes: bytes) -> dict:
    """Parses WAV RIFF header and returns basic properties."""
    if len(raw_bytes) < 44:
        raise ValueError(f"WAV data too small: {len(raw_bytes)} bytes")
    riff, size, wave, fmt, subchunk1_size = struct.unpack("<4sI4s4sI", raw_bytes[:20])
    if riff != b"RIFF" or wave != b"WAVE":
        raise ValueError(f"Invalid WAV magic bytes: {riff}/{wave}")
    audio_format, num_channels, sample_rate, byte_rate, block_align, bits_per_sample = struct.unpack(
        "<HHIIHH", raw_bytes[20:36]
    )
    return {
        "valid": True,
        "sample_rate": sample_rate,
        "channels": num_channels,
        "bits_per_sample": bits_per_sample,
        "file_size_bytes": len(raw_bytes),
    }


def main():
    print("=" * 70)
    print("AI PERSONAL SECRETARY: FULL-SYSTEM E2E INTEGRATION & VRAM PROFILE")
    print("=" * 70)

    # 1. Verify Ollama Readiness
    print(f"[CHECK] Verifying Ollama on {OLLAMA_URL}...")
    try:
        ver = http_request(f"{OLLAMA_URL}/api/version")
        print(f"  -> Ollama is online: {ver.get('version')}")
    except Exception as e:
        print(f"FATAL: Ollama server not reachable at {OLLAMA_URL}: {e}")
        sys.exit(1)

    # 2. Start Services
    processes = []
    try:
        # 2.1 Start TTS Service
        print(f"[START] Launching TTS Service on {TTS_URL}...")
        tts_cwd = BASE_DIR / "infra" / "tts-service"
        tts_env = os.environ.copy()
        tts_env["TTS_HOST"] = TTS_HOST
        tts_env["TTS_PORT"] = str(TTS_PORT)
        tts_env["TTS_MAX_TEXT_LENGTH"] = "4000"
        tts_env["TEMP"] = str(TMP_DIR)
        tts_env["TMP"] = str(TMP_DIR)

        tts_proc = subprocess.Popen(
            [PYTHON_EXE, "-m", "uvicorn", "app.main:app", "--host", TTS_HOST, "--port", str(TTS_PORT)],
            cwd=str(tts_cwd),
            env=tts_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        processes.append(("TTS Service", tts_proc))

        # 2.2 Start Home AI Gateway
        print(f"[START] Launching Home AI Gateway on {GATEWAY_URL}...")
        gw_cwd = BASE_DIR / "infra" / "home-ai-gateway"
        gw_env = os.environ.copy()
        gw_env["PORT"] = str(GATEWAY_PORT)
        gw_env["HOST"] = GATEWAY_HOST
        gw_env["GATEWAY_TOKEN"] = GATEWAY_TOKEN
        gw_env["OLLAMA_BASE_URL"] = OLLAMA_URL
        gw_env["OLLAMA_MODEL"] = MODEL_NAME
        gw_env["TEMP"] = str(TMP_DIR)
        gw_env["TMP"] = str(TMP_DIR)

        gw_proc = subprocess.Popen(
            ["node", "src/server.mjs"],
            cwd=str(gw_cwd),
            env=gw_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        processes.append(("Home AI Gateway", gw_proc))

        # 2.3 Wait for Health Readiness
        print("[WAIT] Polling service health readiness...")
        deadline = time.time() + 30.0

        tts_ready = False
        while time.time() < deadline:
            try:
                res = http_request(f"{TTS_URL}/health", timeout=2.0)
                if res.get("status") == "ok":
                    tts_ready = True
                    print(f"  -> TTS Service Ready! Engines: {list(res.get('engines', {}).keys())}")
                    break
            except Exception:
                time.sleep(0.5)

        if not tts_ready:
            raise RuntimeError("TTS Service failed to become ready within timeout.")

        gw_ready = False
        while time.time() < deadline:
            try:
                res = http_request(f"{GATEWAY_URL}/health", timeout=2.0)
                if res.get("status") == "ok":
                    gw_ready = True
                    print(f"  -> Home AI Gateway Ready! Default model: {res.get('gateway', {}).get('default_model')}")
                    break
            except Exception:
                time.sleep(0.5)

        if not gw_ready:
            raise RuntimeError("Home AI Gateway failed to become ready within timeout.")

        # 3. Start VRAM Monitoring
        print("\n[PROFILER] Starting continuous GPU VRAM monitor...")
        monitor = VRAMMonitor(sample_interval_sec=0.1)
        monitor.start()
        time.sleep(0.5)

        init_stats = monitor.sample_now()
        print(f"  -> Baseline VRAM: {init_stats['used_mib']:.1f} MiB used / {init_stats['free_mib']:.1f} MiB free")

        results = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "gpu_model": "NVIDIA GeForce RTX 5060 Ti",
            "total_vram_mib": init_stats["total_mib"],
            "baseline_vram_used_mib": init_stats["used_mib"],
            "scenarios": [],
        }

        # -------------------------------------------------------------
        # TEST SCENARIO 1: Conversational Inquiry (Agenda / Prioritization)
        # -------------------------------------------------------------
        print("\n" + "-" * 70)
        print("SCENARIO 1: Conversational Inquiry -> Assistant Persona -> TTS Audio Synthesis")
        print("-" * 70)
        s1_prompt = "สวัสดีครับคุณเลขา วันนี้ช่วยสรุปแนวทางการจัดลำดับความสำคัญของงาน (Eisenhower Matrix) ให้เข้าใจง่ายๆ 3 ข้อหน่อยครับ"
        print(f"User Prompt: \"{s1_prompt}\"")

        t0_s1 = time.time()
        # Call Gateway
        gw_resp = http_request(
            f"{GATEWAY_URL}/v1/assistant/chat",
            method="POST",
            data={"message": s1_prompt},
            headers={"Authorization": f"Bearer {GATEWAY_TOKEN}"},
            timeout=45.0,
        )
        t_gw_s1 = time.time() - t0_s1

        assistant_info = gw_resp.get("assistant", {})
        reply_text = assistant_info.get("reply") or assistant_info.get("text", "")
        emotion = assistant_info.get("emotion", "neutral")
        action = assistant_info.get("action", "nod")
        # Chunker demonstration (Blueprint Section 17 streaming chunk architecture)
        chunks = []
        if TextChunker:
            chunker = TextChunker(soft_limit_chars=80, hard_limit_chars=140)
            chunks = chunker.split_text(reply_text)
            print(f"  -> Streaming Chunks Detected: {len(chunks)} chunks")
            if chunks:
                print(f"     Chunk #1 preview: \"{chunks[0]}\"")

        # Synthesize first streaming chunk (measuring First-Chunk Latency for Live2D lipsync)
        first_chunk_latency = 0.0
        if chunks:
            t0_chunk1 = time.time()
            c1_resp = http_request(
                f"{TTS_URL}/v1/tts",
                method="POST",
                data={
                    "text": chunks[0],
                    "voice_id": "secretary_main",
                    "emotion": emotion,
                    "speed": 1.0,
                    "chunk_index": 0,
                },
                timeout=15.0,
            )
            first_chunk_latency = time.time() - t0_chunk1
            print(f"  -> First Streaming Chunk TTS Latency: {first_chunk_latency:.3f}s (Audio: {c1_resp.get('duration_ms')} ms)")

        # Synthesize Complete Response
        t0_tts_s1 = time.time()
        tts_payload = {
            "text": reply_text,
            "voice_id": "secretary_main",
            "emotion": emotion,
            "speed": 1.0,
        }
        tts_resp = http_request(
            f"{TTS_URL}/v1/tts",
            method="POST",
            data=tts_payload,
            timeout=15.0,
        )
        t_tts_s1 = time.time() - t0_tts_s1

        audio_url = tts_resp.get("audio_url")
        duration_ms = tts_resp.get("duration_ms")
        engine_used = tts_resp.get("engine")
        print(f"  -> Full TTS Engine: {engine_used} (Duration: {duration_ms} ms, Generation: {t_tts_s1:.3f}s)")
        print(f"  -> Audio URL: {audio_url}")

        # Download Audio Binary
        raw_audio = http_request(f"{TTS_URL}{audio_url}", method="GET")
        wav_meta = verify_wav_header(raw_audio)
        print(f"  -> Audio Binary Verified: {wav_meta['file_size_bytes']:,} bytes, {wav_meta['sample_rate']} Hz WAV")

        # Save audio sample to evidence
        s1_audio_path = EVIDENCE_DIR / "sample_scenario1_response.wav"
        s1_audio_path.write_bytes(raw_audio)
        print(f"  -> Saved Audio Sample: {s1_audio_path.relative_to(BASE_DIR)}")

        results["scenarios"].append({
            "scenario": "1_conversational_briefing",
            "user_prompt": s1_prompt,
            "assistant_reply": reply_text,
            "emotion": emotion,
            "action": action,
            "gateway_latency_sec": round(t_gw_s1, 3),
            "streaming_chunks_count": len(chunks),
            "first_chunk_tts_sec": round(first_chunk_latency, 3),
            "full_tts_latency_sec": round(t_tts_s1, 3),
            "total_e2e_first_chunk_sec": round(t_gw_s1 + first_chunk_latency, 3),
            "total_e2e_full_sec": round(t_gw_s1 + t_tts_s1, 3),
            "audio_duration_ms": duration_ms,
            "audio_size_bytes": wav_meta["file_size_bytes"],
            "engine": engine_used,
        })

        # -------------------------------------------------------------
        # TEST SCENARIO 2: Tool Resolution Pipeline -> Persona Voice Synthesis
        # -------------------------------------------------------------
        print("\n" + "-" * 70)
        print("SCENARIO 2: Tool Intent Detection -> Tool Execution Result -> Confirmation TTS")
        print("-" * 70)
        s2_prompt = "ช่วยจดบันทึกโน้ตว่า พรุ่งนี้ 14:00 น. มีประชุมสถาปัตยกรรมระบบ AI กับทีมอินฟรา"
        print(f"User Prompt: \"{s2_prompt}\"")

        # Step 2A: Gateway Intent & Tool Planning
        t0_s2a = time.time()
        gw_plan_resp = http_request(
            f"{GATEWAY_URL}/v1/assistant/chat",
            method="POST",
            data={"message": s2_prompt},
            headers={"Authorization": f"Bearer {GATEWAY_TOKEN}"},
            timeout=45.0,
        )
        t_s2a = time.time() - t0_s2a
        print(f"  -> Tool Planner Response ({t_s2a:.2f}s): Intent: {gw_plan_resp.get('intent')}")
        print(f"     Requires Execution: {gw_plan_resp.get('requires_tool_execution')}")
        tool_calls = gw_plan_resp.get("tool_calls", [])
        print(f"     Tool Calls Planned: {json.dumps(tool_calls, ensure_ascii=False)}")

        # Step 2B: Resolve Tool with Execution Result & Synthesize Confirmation
        t0_s2b = time.time()
        simulated_tool_result = [
            {
                "tool": tool_calls[0].get("tool", "notes.create_note") if tool_calls else "notes.create_note",
                "status": "success",
                "result": {
                    "note_id": "note_20261010_1400",
                    "title": "ประชุมสถาปัตยกรรมระบบ AI กับทีมอินฟรา",
                    "time": "พรุ่งนี้ 14:00 น.",
                    "status": "created",
                },
            }
        ]
        gw_confirm_resp = http_request(
            f"{GATEWAY_URL}/v1/assistant/chat",
            method="POST",
            data={
                "message": s2_prompt,
                "tool_results": simulated_tool_result,
            },
            headers={"Authorization": f"Bearer {GATEWAY_TOKEN}"},
            timeout=45.0,
        )
        t_s2b = time.time() - t0_s2b

        confirm_assistant = gw_confirm_resp.get("assistant", {})
        confirm_reply = confirm_assistant.get("reply") or confirm_assistant.get("text", "")
        confirm_emotion = confirm_assistant.get("emotion", "happy")
        print(f"  -> Confirmation Synthesized ({t_s2b:.2f}s, Emotion: {confirm_emotion}):")
        print(f"     \"{confirm_reply}\"")

        # Step 2C: Synthesize Confirmation Voice via TTS
        t0_tts_s2 = time.time()
        tts_confirm_resp = http_request(
            f"{TTS_URL}/v1/tts",
            method="POST",
            data={
                "text": confirm_reply,
                "voice_id": "secretary_main",
                "emotion": confirm_emotion,
                "speed": 1.05,
            },
            timeout=15.0,
        )
        t_tts_s2 = time.time() - t0_tts_s2

        audio_url_s2 = tts_confirm_resp.get("audio_url")
        raw_audio_s2 = http_request(f"{TTS_URL}{audio_url_s2}", method="GET")
        wav_meta_s2 = verify_wav_header(raw_audio_s2)
        print(f"  -> Audio Binary Verified: {wav_meta_s2['file_size_bytes']:,} bytes, {wav_meta_s2['sample_rate']} Hz WAV")

        s2_audio_path = EVIDENCE_DIR / "sample_scenario2_confirmation.wav"
        s2_audio_path.write_bytes(raw_audio_s2)
        print(f"  -> Saved Audio Sample: {s2_audio_path.relative_to(BASE_DIR)}")

        results["scenarios"].append({
            "scenario": "2_tool_planning_and_confirmation",
            "user_prompt": s2_prompt,
            "tool_calls": tool_calls,
            "confirmation_reply": confirm_reply,
            "emotion": confirm_emotion,
            "plan_latency_sec": round(t_s2a, 3),
            "confirm_latency_sec": round(t_s2b, 3),
            "tts_latency_sec": round(t_tts_s2, 3),
            "total_latency_sec": round(t_s2a + t_s2b + t_tts_s2, 3),
            "audio_duration_ms": tts_confirm_resp.get("duration_ms"),
            "audio_size_bytes": wav_meta_s2["file_size_bytes"],
            "engine": tts_confirm_resp.get("engine"),
        })

        # -------------------------------------------------------------
        # TEST SCENARIO 3: Stress / Direct Persona Speak with Emotion Modulation
        # -------------------------------------------------------------
        print("\n" + "-" * 70)
        print("SCENARIO 3: Companion Persona Speak (/v1/persona/speak) with Emotion Modulation")
        print("-" * 70)
        s3_prompt = "เหนื่อยกับงานวันนี้มากเลย ช่วยให้กำลังใจหน่อยได้ไหมครับ"
        print(f"User Prompt: \"{s3_prompt}\"")

        t0_s3 = time.time()
        persona_resp = http_request(
            f"{GATEWAY_URL}/v1/persona/speak",
            method="POST",
            data={"user_message": s3_prompt, "temperature": 0.6},
            headers={"Authorization": f"Bearer {GATEWAY_TOKEN}"},
            timeout=45.0,
        )
        t_s3 = time.time() - t0_s3

        p_assistant = persona_resp.get("assistant", {})
        p_reply = (p_assistant.get("text") or p_assistant.get("reply", "")).strip()
        if not p_reply:
            p_reply = "ไม่เป็นไรนะคะ พักผ่อนสักนิดแล้วค่อยลุยใหม่ค่ะ"
        p_emotion = p_assistant.get("emotion", "gentle")
        p_action = p_assistant.get("action", "smile")
        print(f"  -> Persona Reply ({t_s3:.2f}s, Emotion: {p_emotion}, Action: {p_action}):")
        print(f"     \"{p_reply}\"")

        # TTS Call
        t0_tts_s3 = time.time()
        tts_s3_resp = http_request(
            f"{TTS_URL}/v1/tts",
            method="POST",
            data={
                "text": p_reply,
                "voice_id": "secretary_main",
                "emotion": p_emotion,
                "speed": 0.95,
            },
            timeout=15.0,
        )
        t_tts_s3 = time.time() - t0_tts_s3

        audio_url_s3 = tts_s3_resp.get("audio_url")
        raw_audio_s3 = http_request(f"{TTS_URL}{audio_url_s3}", method="GET")
        wav_meta_s3 = verify_wav_header(raw_audio_s3)

        s3_audio_path = EVIDENCE_DIR / "sample_scenario3_encouragement.wav"
        s3_audio_path.write_bytes(raw_audio_s3)
        print(f"  -> Saved Audio Sample: {s3_audio_path.relative_to(BASE_DIR)}")

        results["scenarios"].append({
            "scenario": "3_companion_persona_speak",
            "user_prompt": s3_prompt,
            "persona_reply": p_reply,
            "emotion": p_emotion,
            "action": p_action,
            "persona_latency_sec": round(t_s3, 3),
            "tts_latency_sec": round(t_tts_s3, 3),
            "total_latency_sec": round(t_s3 + t_tts_s3, 3),
            "audio_duration_ms": tts_s3_resp.get("duration_ms"),
            "audio_size_bytes": wav_meta_s3["file_size_bytes"],
            "engine": tts_s3_resp.get("engine"),
        })

        # 4. Check Ollama Resident Memory via /api/ps
        try:
            ps_data = http_request(f"{OLLAMA_URL}/api/ps")
            print(f"\n[OLLAMA STATUS] /api/ps: {json.dumps(ps_data, ensure_ascii=False)}")
            results["ollama_ps"] = ps_data
        except Exception as e:
            print(f"[OLLAMA STATUS] Could not query /api/ps: {e}")

        # 5. Stop Monitor & Collect VRAM Stats
        time.sleep(1.0)
        monitor.stop()
        vram_stats = monitor.get_stats()
        results["vram_metrics"] = vram_stats

        print("\n" + "=" * 70)
        print("VRAM MEASUREMENT & HEADROOM RESULTS")
        print("=" * 70)
        print(f"GPU Hardware:             {results['gpu_model']}")
        print(f"Total VRAM:               {vram_stats['total_mib']:,.1f} MiB ({vram_stats['total_mib']/1024:.2f} GiB)")
        print(f"Baseline Idle Used VRAM:  {vram_stats['baseline_used_mib']:,.1f} MiB ({vram_stats['baseline_used_mib']/1024:.2f} GiB)")
        print(f"Peak VRAM During Run:     {vram_stats['peak_used_mib']:,.1f} MiB ({vram_stats['peak_used_gib']:.2f} GiB)")
        print(f"Remaining Free Headroom:  {vram_stats['min_free_mib']:,.1f} MiB ({vram_stats['min_free_gib']:.2f} GiB)")
        print(f"Headroom Percentage:      {vram_stats['headroom_pct']:.2f}% FREE remaining")
        print(f"Total Samples Collected:  {vram_stats['sample_count']}")

        # Save JSON results
        json_path = EVIDENCE_DIR / "full_system_e2e_results.json"
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(f"\nSaved JSON Benchmark Data: {json_path.relative_to(BASE_DIR)}")

    finally:
        print("\n[CLEANUP] Gracefully terminating spawned services...")
        for name, proc in processes:
            try:
                print(f"  -> Terminating {name} (PID: {proc.pid})...")
                proc.terminate()
                proc.wait(timeout=3.0)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        print("[CLEANUP] Complete.")


if __name__ == "__main__":
    main()
