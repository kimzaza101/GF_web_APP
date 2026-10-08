# TTS Service (AI Personal Secretary)

TTS pipeline implementing **F5-TTS-THAI** as the primary voice engine with automatic fallback to **VachanaTTS2** on CPU.

## Key Architecture

- **Primary Engine**: `F5-TTS-THAI` (targeted for GPU / CUDA)
- **Fallback Engine**: `VachanaTTS2` (CPU-capable for resilience when GPU is busy / OOM)
- **Automatic Fallback**: Triggers on CUDA OOM, inference exception, engine failure, or timeout
- **Text Chunker**: Thai and multilingual sentence-boundary stream chunker (soft limit 80, hard limit 140 chars)
- **Audio Queue Model**: FIFO per conversation, preserving chunk ordering (`conversationId-messageId-chunkIndex`)
- **Web Audio Lip Sync**: Amplitude / RMS audio analyzer emitting normalized logical `mouthOpen (0..1)`
- **Cache**: Thread-safe audio cache with 24-hour default TTL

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

