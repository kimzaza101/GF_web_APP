"""F5-TTS Thai Voice Cloning & Synthesis Script using RTX 5060 Ti GPU."""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

# Ensure UTF-8 output on Windows
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Configure environment caches on D:
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ.setdefault("TORCH_HOME", r"D:\AML\model-cache\torch")
os.environ.setdefault("HF_HOME", r"D:\AML\model-cache\huggingface")
os.environ.setdefault("TEMP", r"D:\AML\pip-tmp")
os.environ.setdefault("TMP", r"D:\AML\pip-tmp")

# Prioritize sm120 torch DLLs to avoid cuDNN version conflicts with other Python venvs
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

# Disable cudnn convolution backend to prevent version mismatch across Windows DLLs
torch.backends.cudnn.enabled = False

# Patch torchaudio.load to use soundfile (bypassing torchcodec Windows DLL dependencies)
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

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATASET_WAVS = REPO_ROOT / "voices" / "dataset" / "wavs"
DEFAULT_METADATA_CSV = REPO_ROOT / "voices" / "dataset" / "metadata.csv"
OUTPUT_DIR = REPO_ROOT / "voices"

_GLOBAL_TTS_MODEL: TTS | None = None


def get_tts_model(model_type: str = "v1") -> TTS:
    global _GLOBAL_TTS_MODEL
    if _GLOBAL_TTS_MODEL is None:
        print(f"⏳ Loading F5-TTS Thai ({model_type}) model onto CUDA GPU...")
        start = time.time()
        _GLOBAL_TTS_MODEL = TTS(model=model_type)
        print(f"✅ Model loaded successfully in {time.time() - start:.2f}s!\n")
    return _GLOBAL_TTS_MODEL


def load_reference_from_metadata(audio_name: str | None = None) -> tuple[Path, str]:
    """Finds audio file and its matching transcript from metadata.csv."""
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

    # Pick the first or best available file in wavs
    for wav_file in sorted(DEFAULT_DATASET_WAVS.glob("*.wav")):
        if wav_file.name in transcripts and transcripts[wav_file.name]:
            return wav_file, transcripts[wav_file.name]

    raise RuntimeError("No valid transcribed audio files found in dataset.")


def synthesize_speech(
    gen_text: str,
    ref_audio: str | Path | None = None,
    ref_text: str | None = None,
    output_path: str | Path | None = None,
    speed: float = 1.0,
    step: int = 32,
    cfg: float = 2.0,
    model_type: str = "v1",
) -> Path:
    """Synthesizes speech using F5-TTS Thai voice cloning."""
    if not ref_audio or not ref_text:
        ref_wav_path, ref_transcription = load_reference_from_metadata(
            Path(ref_audio).name if ref_audio else None
        )
        ref_audio = ref_wav_path
        ref_text = ref_transcription

    ref_audio_path = Path(ref_audio)
    if not ref_audio_path.exists():
        raise FileNotFoundError(f"Reference audio not found: {ref_audio_path}")

    if not output_path:
        out_name = f"cloned_{int(time.time())}.wav"
        output_path = OUTPUT_DIR / out_name
    else:
        output_path = Path(output_path)

    output_path.parent.mkdir(parents=True, exist_ok=True)

    # Fast path: use warm engine microservice if running (~2 seconds)
    try:
        import json
        import urllib.request
        payload = json.dumps({
            "gen_text": gen_text,
            "ref_audio": str(ref_audio_path),
            "ref_text": ref_text,
            "output_path": str(output_path),
            "speed": speed,
            "step": step,
            "cfg": cfg,
        }).encode("utf-8")
        h_req = urllib.request.Request("http://127.0.0.1:8092/synthesize", data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(h_req, timeout=30.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("success"):
                elapsed = data.get("elapsed_seconds", 2.0)
                print("=" * 65)
                print(" 🎙️ F5-TTS Thai Voice Cloning & Synthesis (Warm GPU Engine)")
                print("=" * 65)
                print(f"🎵 Reference Audio : {ref_audio_path.name}")
                print(f"💬 Reference Text  : \"{ref_text}\"")
                print(f"🗣️ Text to Speak   : \"{gen_text}\"")
                print(f"⚡ Parameters      : speed={speed}, step={step}, cfg={cfg}")
                print("-" * 65)
                print(f"🎉 Synthesis Completed in {elapsed:.2f}s! (Lightning Fast)")
                print(f"💾 Cloned audio saved to: {output_path}")
                print("=" * 65)
                return output_path
    except Exception:
        pass

    tts = get_tts_model(model_type=model_type)

    print("=" * 65)
    print(" 🎙️ F5-TTS Thai Voice Cloning & Synthesis")
    print("=" * 65)
    print(f"🎵 Reference Audio : {ref_audio_path.name}")
    print(f"💬 Reference Text  : \"{ref_text}\"")
    print(f"🗣️ Text to Speak   : \"{gen_text}\"")
    print(f"⚡ Parameters      : speed={speed}, step={step}, cfg={cfg}")
    print("-" * 65)

    start_time = time.time()
    wav = tts.infer(
        ref_audio=str(ref_audio_path),
        ref_text=ref_text,
        gen_text=gen_text,
        step=step,
        speed=speed,
        cfg=cfg,
    )
    elapsed = time.time() - start_time

    sf.write(str(output_path), wav, 24000)
    print("-" * 65)
    print(f"🎉 Synthesis Completed in {elapsed:.2f}s!")
    print(f"💾 Cloned audio saved to: {output_path}")
    print("=" * 65)
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(description="F5-TTS Thai Voice Cloning Tool")
    parser.add_argument("--text", "-t", type=str, default=None, help="Thai text to speak")
    parser.add_argument("--ref-audio", "-a", type=str, default=None, help="Reference wav file")
    parser.add_argument("--ref-text", "-r", type=str, default=None, help="Transcript of reference audio")
    parser.add_argument("--output", "-o", type=str, default=None, help="Output wav file path")
    parser.add_argument("--speed", "-s", type=float, default=1.0, help="Speech speed (e.g. 0.9, 1.0, 1.1)")
    parser.add_argument("--step", type=int, default=32, help="Diffusion sampling steps (default 32)")
    parser.add_argument("--cfg", type=float, default=2.0, help="Classifier-Free Guidance strength")
    args = parser.parse_args()

    gen_text = args.text
    if not gen_text:
        print("=" * 65)
        print(" 🎙️ F5-TTS Thai Voice Cloning Studio (RTX 5060 Ti)")
        print("=" * 65)
        print("คำแนะนำ: พิมพ์ข้อความภาษาไทยที่ต้องการให้ AI พูด หรือกด Enter ทันทีเพื่อใช้ข้อความเริ่มต้น\n")
        try:
            val = input("💬 ข้อความที่ต้องการให้พูด: ").strip()
            gen_text = val if val else "สวัสดีค่ะ ยินดีต้อนรับสู่ระบบเลขานุการส่วนตัว AI วันนี้มีอะไรให้ฉันช่วยเหลือไหมคะ"
        except (EOFError, KeyboardInterrupt):
            print("\nยกเลิกการทำงาน")
            return

    synthesize_speech(
        gen_text=gen_text,
        ref_audio=args.ref_audio,
        ref_text=args.ref_text,
        output_path=args.output,
        speed=args.speed,
        step=args.step,
        cfg=args.cfg,
    )


if __name__ == "__main__":
    main()
