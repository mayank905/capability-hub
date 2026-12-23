"""Adapter stub: Local open-model TTS -> tts.synthesize@v1 contract."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--artifact-dir", required=True, type=Path)
    args = parser.parse_args()

    _payload = json.loads(args.input.read_text(encoding="utf-8"))
    args.artifact_dir.mkdir(parents=True, exist_ok=True)
    audio_path = args.artifact_dir / "voiceover.wav"

    # TODO: Detect CUDA / MPS / CPU, load weights from os.getenv("LOCAL_MODELS_DIR"),
    # synthesize speech, normalize to 48kHz mono WAV, and write contract JSON to args.output.
    raise NotImplementedError(
        f"Wire local open TTS model here and write 48kHz WAV to {audio_path}"
    )


if __name__ == "__main__":
    main()
