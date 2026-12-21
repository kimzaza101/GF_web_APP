"""Resolve F5 reference audio inside the application's voice library."""

from __future__ import annotations

from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[2]
VOICE_ROOT = SERVICE_ROOT / "voices"
DATASET_WAVS = VOICE_ROOT / "dataset" / "wavs"
METADATA_CSV = VOICE_ROOT / "dataset" / "metadata.csv"


def load_reference_from_metadata(
    audio_name: str | None = None,
    *,
    service_root: Path = SERVICE_ROOT,
) -> tuple[Path, str]:
    """Resolve a configured voice file by basename and its optional transcript.

    Explicit references never fall through to another speaker's recording. Paths
    are reduced to a basename and searched only in the app's voice directories.
    """
    voice_root = service_root / "voices"
    dataset_wavs = voice_root / "dataset" / "wavs"
    metadata_path = voice_root / "dataset" / "metadata.csv"
    transcripts: dict[str, str] = {}

    if metadata_path.exists():
        with metadata_path.open("r", encoding="utf-8-sig") as metadata:
            for line in metadata:
                line = line.strip()
                if not line or line.startswith("#") or "|" not in line:
                    continue
                filename, transcript = line.split("|", 1)
                transcripts[Path(filename.replace("\\", "/")).name] = transcript.strip()

    if audio_name is not None and audio_name.strip():
        safe_name = audio_name.strip().replace("\\", "/").rsplit("/", 1)[-1]
        if not safe_name or safe_name in {".", ".."} or Path(safe_name).suffix.lower() != ".wav":
            raise ValueError("F5 reference audio must be a WAV file in the voice library.")

        for candidate in (dataset_wavs / safe_name, voice_root / safe_name):
            if candidate.is_file():
                return candidate, transcripts.get(safe_name, "")

        raise FileNotFoundError("Configured F5 reference audio was not found in the voice library.")

    for wav_file in sorted(dataset_wavs.glob("*.wav")):
        transcript = transcripts.get(wav_file.name)
        if transcript and wav_file.is_file():
            return wav_file, transcript

    raise RuntimeError("No valid transcribed F5 reference audio was found in the voice library.")
