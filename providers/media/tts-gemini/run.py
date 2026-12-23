"""Adapter stub: Gemini API TTS -> tts.synthesize@v1 contract."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--artifact-dir", required=True, type=Path)
    args = parser.parse_args()

    payload = json.loads(args.input.read_text(encoding="utf-8"))
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError("Missing GEMINI_API_KEY in environment.")

    args.artifact_dir.mkdir(parents=True, exist_ok=True)
    audio_path = args.artifact_dir / "voiceover.wav"

    # TODO: Call Gemini TTS API using payload["text"], payload.get("voice_style"), etc.
    # Normalize audio via ffmpeg to 48kHz mono PCM WAV at `audio_path`.
    raise NotImplementedError(
        f"Wire Gemini TTS SDK call here and write 48kHz WAV to {audio_path}"
    )


if __name__ == "__main__":
    main()
