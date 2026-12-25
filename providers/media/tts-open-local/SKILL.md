---
name: tts-open-local
description: Local open-weights TTS implementing tts.synthesize@v1. Drop-in zero-cost swap for tts.gemini when hardware supports it.
---

# Provider: `tts.open_local`

## When to use vs. alternatives
- Use for offline runs, privacy-sensitive scripts, high-volume batching, or free draft previews.
- Swap to `tts.gemini` via `--profile presets/profiles/cloud-first.json` when local GPU isn't available or higher expressiveness is needed.

## Installation & Environment Setup
- Python >= 3.12 managed via `uv`.
- Install isolated dependencies: `uv sync` or `uv lock`.
- System dependency: `ffmpeg` must be on PATH for audio synthesis and 48kHz mono normalization.
- Optional: configure `$LOCAL_MODELS_DIR` with downloaded TTS weights.

## Craft & tuning notes
- Store downloaded weights outside Git under `$LOCAL_MODELS_DIR`.
- Detect runtime device cleanly (`cuda` on Windows/Linux NVIDIA, `mps` on Apple Silicon, `cpu` fallback).
