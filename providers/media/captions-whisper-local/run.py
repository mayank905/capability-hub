"""Adapter stub: Word-level caption alignment -> captions.align@v1 contract."""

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

    payload = json.loads(args.input.read_text(encoding="utf-8"))
    args.artifact_dir.mkdir(parents=True, exist_ok=True)
    words_path = args.artifact_dir / "words.json"

    # TODO: Align audio at payload["audio_path"], write [{word, start_sec, end_sec}] to words_path,
    # and write contract output JSON to args.output.
    raise NotImplementedError(
        f"Wire Whisper/WhisperX aligner for {payload.get('audio_path')} -> {words_path}"
    )


if __name__ == "__main__":
    main()
