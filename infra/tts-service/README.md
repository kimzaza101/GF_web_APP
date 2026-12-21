# TTS Service (AI Personal Secretary)

Local TTS API for the Rev4 System. F5-TTS is used only through the authenticated loopback warm GPU service. Speech synthesis reports degraded/unavailable when that real engine is not running. The Vachana adapter remains disabled until an actual engine is installed; production never substitutes a generated test tone for speech.

When started by the PC System supervisor, the F5 process binds to loopback but
does not load model weights at startup. It loads on the first authenticated
synthesis request only after Windows reports at least 5 GiB free RAM and CUDA
reports at least 8 GiB free VRAM. Later requests require 3 GiB free RAM and
2 GiB free VRAM. If either check cannot be read or is below its floor, synthesis
returns HTTP 503 and leaves the model unloaded or idle. The cold-load floors
match the guarded local smoke preflight.

The warm engine also checks its qualified offline assets before reporting
`status=ready`: F5 revision `af023c707f4208e5fc1fce59c1fd1501cfc3fc22`
(checkpoint and vocabulary), and Vocos revision
`0feb3fdd929bcd6649e0e7c5a688cf7dd012ef21` (configuration and weights).
They live under `D:\AML\model-cache\huggingface\hub` by default, with the
standard `HF_HUB_CACHE` / `HF_HOME` overrides. Missing or partial assets report
`degraded` / `assets_ready=false`; synthesis refuses with
`TTS_MODEL_UNAVAILABLE`. This cache contains required model files, not
disposable generated speech. Verify publisher digests when restoring it;
health checks inspect refs and file metadata without downloading anything.

For supervisor-managed use, set `LOCAL_AUDIO_ENABLED=true` in the PC System
environment and restart `GFWebAppLocalSystem`. The supervisor derives a
separate internal TTS bearer token from the System internal secret when one is
not explicitly configured, then starts both services on loopback. Keep the
Client/Production Audio flag off until the full Core → System → playback path
has been accepted. A degraded warm-engine status is allowed at PC boot; the
first synthesis request is what loads the model.

## Key Architecture

- **Primary Engine**: `F5-TTS-THAI` (targeted for GPU / CUDA)
- **Fallback Engine**: not installed; the current adapter reports unavailable
- **Automatic Fallback**: disabled until a real CPU engine is configured
- **Text Chunker**: Thai and multilingual sentence-boundary stream chunker (soft limit 80, hard limit 140 chars)
- **Audio Queue Model**: FIFO per conversation, preserving chunk ordering (`conversationId-messageId-chunkIndex`)
- **Web Audio Lip Sync**: Amplitude / RMS audio analyzer emitting normalized logical `mouthOpen (0..1)`
- **Audio retention**: bounded in-memory audio/cache stores; generated audio and text cache are never persisted to disk

## Environment Configuration

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Key environment variables:
- `TTS_HOST`: `127.0.0.1` (default port `8090`)
- `TTS_DEFAULT_ENGINE`: `f5_thai`
- `TTS_FALLBACK_ENGINE`: `vachana`
- `TTS_VOICE_ID`: `secretary_main`
- `TTS_REFERENCE_AUDIO`: `/voices/secretary_main.wav`
- `F5_DEVICE`: `cuda`
- `VACHANA_DEVICE`: `cpu`

## Running Tests

From `infra/tts-service`:

```bash
# Run with pytest
pytest app/tests -v
```

## Running the Service

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8090
```

## API Endpoints

- `GET /health`: Health and engine status check
- `POST /v1/tts`: Synthesize speech from text
- `GET /v1/audio/{audio_id}.wav`: Retrieve synthesized audio
- `POST /v1/tts/interrupt`: Cancel/interrupt speech queue

## Speech-to-Text (STT) Studio (Web & CLI)

### 1. ใช้งานผ่าน Web Interface (ใช้ง่ายที่สุด)
ดับเบิลคลิกไฟล์ **`run_web.bat`** หรือเปิดเซิร์ฟเวอร์:
```bash
# เปิด Web UI (เปิดเบราว์เซอร์อัตโนมัติที่ http://127.0.0.1:8090/stt)
run_web.bat

# หรือรันผ่าน uvicorn
uvicorn app.main:app --host 127.0.0.1 --port 8090
```
- **เปิดฟังเสียง**: มี Audio Player ให้กดฟังเสียงแต่ละไฟล์ได้ทันที
- **แก้ไขข้อความ**: มีช่องให้คลิกพิมพ์แก้คำผิดหรือวรรคตอน แล้วกดบันทึก CSV
- **อัดเสียงจากไมค์**: มีระบบบันทึกเสียงสดจากไมโครโฟน บันทึกเป็น `voice_XXXX.wav` และถอดเสียงให้อัตโนมัติ
- **อัปโหลดไฟล์**: Drag & Drop ไฟล์เสียง `.wav`, `.mp3` เข้าสู่ชุดข้อมูลได้ง่ายๆ

### 2. รันผ่าน Command Line / Batch Script
```bash
# 1-Click รันถอดเสียงโฟลเดอร์ wavs อัตโนมัติ
run_stt.bat

# หรือรันผ่าน CLI พร้อมปรับแต่งตัวเลือก
python scripts/transcribe_dataset.py --model large-v3-turbo --format pipe --output-csv voices/dataset/metadata.csv
```

