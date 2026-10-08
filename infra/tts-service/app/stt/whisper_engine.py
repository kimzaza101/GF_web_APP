"""Whisper STT Engine using faster-whisper with CUDA acceleration and CPU fallback."""

from __future__ import annotations

import csv
import logging
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Generator, List, Optional, Tuple

logger = logging.getLogger("tts-service.stt")

# 1. Configure Windows NVIDIA DLL search paths before importing faster_whisper
def _configure_windows_cuda_paths() -> None:
    if sys.platform != "win32":
        return
    site_packages = os.path.join(sys.prefix, "Lib", "site-packages")
    cuda_dirs = [
        os.path.join(site_packages, "nvidia", "cublas", "bin"),
        os.path.join(site_packages, "nvidia", "cudnn", "bin"),
        os.path.join(site_packages, "nvidia", "cuda_nvrtc", "bin"),
    ]
    for directory in cuda_dirs:
        if os.path.isdir(directory):
            try:
                os.add_dll_directory(directory)
            except Exception:
                pass
            if directory not in os.environ.get("PATH", ""):
                os.environ["PATH"] = directory + os.pathsep + os.environ.get("PATH", "")

_configure_windows_cuda_paths()

# 2. Patch PyAV for compatibility with newer av >= 19.0.0
try:
    import av
    _orig_av_open = av.open

    def _safe_av_open(*args, **kwargs):
        try:
            return _orig_av_open(*args, **kwargs)
        except TypeError as err:
            if "metadata_errors" in str(err) or "metadata_errors" in kwargs:
                kwargs.pop("metadata_errors", None)
                return _orig_av_open(*args, **kwargs)
            raise

    av.open = _safe_av_open
except ImportError:
    pass

from faster_whisper import WhisperModel


@dataclass
class TranscriptionSegment:
    start: float
    end: float
    text: str


@dataclass
class TranscriptionResult:
    audio_path: str
    filename: str
    text: str
    duration: float
    language: str
    language_probability: float
    segments: List[TranscriptionSegment] = field(default_factory=list)


class WhisperSTTEngine:
    """Whisper Speech-to-Text Engine with GPU acceleration and CPU fallback."""

    def __init__(
        self,
        model_size: str = "large-v3-turbo",
        device: str = "auto",
        compute_type: Optional[str] = None,
        cpu_threads: int = 4,
    ) -> None:
        """Initialize Whisper model.

        Args:
            model_size: Whisper model name (e.g. 'tiny', 'base', 'small', 'medium', 'large-v3', 'large-v3-turbo')
            device: 'cuda', 'cpu', or 'auto'
            compute_type: Precision (e.g. 'float16', 'int8', 'float32'). If None, selected based on device.
            cpu_threads: Number of CPU threads to use for inference.
        """
        self.model_size = model_size
        self.device = device
        self.compute_type = compute_type
        self.cpu_threads = cpu_threads
        self.model: Optional[WhisperModel] = None

        self._load_model()

    def _load_model(self) -> None:
        """Loads WhisperModel with fallback from GPU to CPU if necessary."""
        target_device = self.device.lower()

        if target_device in ("auto", "cuda"):
            try:
                ct_type = self.compute_type or "float16"
                logger.info("Attempting to load Whisper model '%s' on CUDA (%s)...", self.model_size, ct_type)
                self.model = WhisperModel(
                    self.model_size,
                    device="cuda",
                    compute_type=ct_type,
                    cpu_threads=self.cpu_threads,
                )
                self.active_device = "cuda"
                self.active_compute_type = ct_type
                logger.info("Loaded Whisper model '%s' successfully on CUDA.", self.model_size)
                return
            except Exception as exc:
                if target_device == "cuda":
                    logger.warning("Failed to initialize Whisper on CUDA: %s. Falling back to CPU.", exc)
                target_device = "cpu"

        # Fallback to CPU
        ct_type = self.compute_type or "int8"
        logger.info("Loading Whisper model '%s' on CPU (%s)...", self.model_size, ct_type)
        self.model = WhisperModel(
            self.model_size,
            device="cpu",
            compute_type=ct_type,
            cpu_threads=self.cpu_threads,
        )
        self.active_device = "cpu"
        self.active_compute_type = ct_type
        logger.info("Loaded Whisper model '%s' successfully on CPU.", self.model_size)

    def transcribe_file(
        self,
        audio_path: str | Path,
        language: Optional[str] = "th",
        beam_size: int = 5,
        initial_prompt: Optional[str] = None,
        temperature: float = 0.0,
    ) -> TranscriptionResult:
        """Transcribe a single audio file.

        Args:
            audio_path: Path to the audio file.
            language: Language code (e.g., 'th' for Thai, 'en', or None for auto-detect).
            beam_size: Beam search width (default 5).
            initial_prompt: Optional prompt to guide vocabulary or context.
            temperature: Sampling temperature (default 0.0).

        Returns:
            TranscriptionResult object.
        """
        if not self.model:
            raise RuntimeError("Whisper model is not loaded.")

        audio_path_obj = Path(audio_path)
        if not audio_path_obj.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        segments_gen, info = self.model.transcribe(
            str(audio_path_obj),
            language=language,
            beam_size=beam_size,
            initial_prompt=initial_prompt,
            temperature=temperature,
            vad_filter=True,
            vad_parameters=dict(min_silence_duration_ms=500),
        )

        segments_list: List[TranscriptionSegment] = []
        text_chunks: List[str] = []

        for seg in segments_gen:
            clean_seg_text = seg.text.strip()
            if clean_seg_text:
                segments_list.append(
                    TranscriptionSegment(start=seg.start, end=seg.end, text=clean_seg_text)
                )
                text_chunks.append(clean_seg_text)

        full_text = " ".join(text_chunks).strip()

        return TranscriptionResult(
            audio_path=str(audio_path_obj.resolve()),
            filename=audio_path_obj.name,
            text=full_text,
            duration=round(info.duration, 3),
            language=info.language,
            language_probability=round(info.language_probability, 4),
            segments=segments_list,
        )

    def transcribe_directory(
        self,
        input_dir: str | Path,
        output_csv: str | Path,
        format_type: str = "pipe",
        language: Optional[str] = "th",
        resume: bool = True,
        initial_prompt: Optional[str] = None,
        extensions: Tuple[str, ...] = (".wav", ".mp3", ".flac", ".m4a", ".ogg"),
        progress_callback: Optional[Callable[[int, int, TranscriptionResult], None]] = None,
    ) -> List[TranscriptionResult]:
        """Transcribe all audio files in a directory and write to CSV.

        Args:
            input_dir: Directory containing audio files.
            output_csv: Path to output CSV file.
            format_type: 'pipe' (filename|text) or 'csv' (audio_file,text,duration,language).
            language: Language code ('th', 'en', etc.).
            resume: If True, skip files that already exist in output_csv.
            initial_prompt: Optional context prompt for Whisper.
            extensions: Audio file extensions to include.
            progress_callback: Optional callback func(current, total, result).

        Returns:
            List of all new TranscriptionResults.
        """
        input_path = Path(input_dir)
        output_path = Path(output_csv)
        output_path.parent.mkdir(parents=True, exist_ok=True)

        if not input_path.exists():
            raise FileNotFoundError(f"Input directory does not exist: {input_dir}")

        # Gather audio files sorted by filename
        audio_files = sorted(
            [f for f in input_path.iterdir() if f.is_file() and f.suffix.lower() in extensions],
            key=lambda p: p.name,
        )

        if not audio_files:
            logger.warning("No audio files found in %s", input_dir)
            return []

        # Read existing transcribed filenames if resuming
        existing_filenames = set()
        if resume and output_path.exists():
            try:
                with open(output_path, "r", encoding="utf-8-sig") as f:
                    for line in f:
                        line = line.strip()
                        if not line or line.startswith("#"):
                            continue
                        if format_type == "pipe":
                            parts = line.split("|", 1)
                            if parts:
                                existing_filenames.add(Path(parts[0]).name)
                        else:
                            # CSV format
                            reader = csv.reader([line])
                            row = next(reader, [])
                            if row and row[0] != "audio_file":
                                existing_filenames.add(Path(row[0]).name)
            except Exception as e:
                logger.warning("Could not parse existing output CSV for resuming: %s", e)

        files_to_process = [f for f in audio_files if f.name not in existing_filenames]
        total = len(files_to_process)
        logger.info(
            "Found %d files total (%d already in CSV, %d to process).",
            len(audio_files),
            len(existing_filenames),
            total,
        )

        results: List[TranscriptionResult] = []

        # Open file in append or write mode
        write_header = not output_path.exists() or not resume
        mode = "a" if resume and output_path.exists() else "w"

        with open(output_path, mode, encoding="utf-8", newline="") as out_file:
            csv_writer = None
            if format_type == "csv":
                csv_writer = csv.writer(out_file)
                if write_header:
                    csv_writer.writerow(["audio_file", "text", "duration_sec", "language", "language_probability"])

            for idx, audio_file in enumerate(files_to_process, start=1):
                res = self.transcribe_file(
                    audio_path=audio_file,
                    language=language,
                    initial_prompt=initial_prompt,
                )
                results.append(res)

                if format_type == "pipe":
                    out_file.write(f"{res.filename}|{res.text}\n")
                else:
                    assert csv_writer is not None
                    csv_writer.writerow([res.filename, res.text, res.duration, res.language, res.language_probability])

                out_file.flush()

                if progress_callback:
                    progress_callback(idx, total, res)

        return results
