"""CLI Tool to transcribe audio files in a dataset folder and export to CSV / Pipe format."""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

# Force UTF-8 encoding for Windows standard output
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Ensure repository app is on Python path
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.stt.whisper_engine import WhisperSTTEngine, TranscriptionResult


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Transcribe audio files into CSV using Whisper STT (RTX GPU / CPU).",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument(
        "--input-dir",
        "-i",
        type=str,
        default=str(REPO_ROOT / "voices" / "dataset" / "wavs"),
        help="Directory containing audio files (.wav, .mp3, etc.)",
    )
    parser.add_argument(
        "--output-csv",
        "-o",
        type=str,
        default=str(REPO_ROOT / "voices" / "dataset" / "metadata.csv"),
        help="Target output CSV file path",
    )
    parser.add_argument(
        "--model",
        "-m",
        type=str,
        default="large-v3-turbo",
        choices=["tiny", "base", "small", "medium", "large-v3", "large-v3-turbo"],
        help="Whisper model name",
    )
    parser.add_argument(
        "--device",
        "-d",
        type=str,
        default="auto",
        choices=["auto", "cuda", "cpu"],
        help="Device to run inference on",
    )
    parser.add_argument(
        "--language",
        "-l",
        type=str,
        default="th",
        help="Audio language ('th', 'en', or None for auto-detect)",
    )
    parser.add_argument(
        "--format",
        "-f",
        type=str,
        default="pipe",
        choices=["pipe", "csv"],
        help="Output format: 'pipe' (filename|text) or 'csv' (audio_file,text,duration_sec,language)",
    )
    parser.add_argument(
        "--prompt",
        "-p",
        type=str,
        default="สวัสดีค่ะ สวัสดีครับ ระบบเลขา AI",
        help="Initial prompt to guide Whisper terminology and context",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Overwrite existing CSV rather than appending / resuming un-transcribed files",
    )
    parser.add_argument(
        "--threads",
        type=int,
        default=4,
        help="CPU threads if running on CPU",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    input_dir = Path(args.input_dir)
    output_csv = Path(args.output_csv)

    print("=" * 70)
    print(" 🎙️ Whisper Speech-to-Text Dataset Transcriber")
    print("=" * 70)
    print(f"📁 Input Directory : {input_dir}")
    print(f"📄 Output CSV       : {output_csv}")
    print(f"🧠 Model           : {args.model}")
    print(f"⚙️ Target Device   : {args.device}")
    print(f"🇹🇭 Language        : {args.language}")
    print(f"📑 Format          : {args.format} ({'filename|text' if args.format == 'pipe' else 'header CSV'})")
    print(f"🔄 Mode            : {'Overwrite' if args.overwrite else 'Resume / Incremental'}")
    if args.prompt:
        print(f"💬 Prompt Context  : {args.prompt}")
    print("-" * 70)

    if not input_dir.exists():
        print(f"❌ Error: Input directory '{input_dir}' does not exist.")
        sys.exit(1)

    start_time = time.time()
    print("⏳ Loading Whisper model...")
    engine = WhisperSTTEngine(
        model_size=args.model,
        device=args.device,
        cpu_threads=args.threads,
    )
    print(f"✅ Model loaded successfully on [{engine.active_device.upper()}] with [{engine.active_compute_type}].\n")

    total_duration = 0.0

    def on_progress(current: int, total: int, res: TranscriptionResult) -> None:
        nonlocal total_duration
        total_duration += res.duration
        print(f"[{current}/{total}] {res.filename} ({res.duration:.2f}s, prob: {res.language_probability:.2f})")
        print(f"   -> \"{res.text}\"")

    try:
        results = engine.transcribe_directory(
            input_dir=input_dir,
            output_csv=output_csv,
            format_type=args.format,
            language=args.language,
            resume=not args.overwrite,
            initial_prompt=args.prompt,
            progress_callback=on_progress,
        )
    except KeyboardInterrupt:
        print("\n⚠️ Process interrupted by user.")
        sys.exit(130)

    elapsed = time.time() - start_time
    print("-" * 70)
    print("🎉 Transcription Completed!")
    print(f"📊 Transcribed Files   : {len(results)}")
    print(f"⏱️ Audio Transcribed   : {total_duration:.2f} seconds")
    print(f"⚡ Total Elapsed Time   : {elapsed:.2f} seconds")
    if total_duration > 0 and elapsed > 0:
        speed_factor = total_duration / elapsed
        print(f"🚀 Speed Multiplier     : {speed_factor:.2f}x Realtime")
    print(f"💾 Result saved to      : {output_csv}")
    print("=" * 70)


if __name__ == "__main__":
    main()
