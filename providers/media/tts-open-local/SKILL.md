---
name: tts-open-local
description: Local open-weights TTS implementing tts.synthesize@v1. Drop-in zero-cost swap for tts.gemini when hardware supports it.
---

# Provider: `tts.open_local`

## When to use vs. alternatives
- Use for offline runs, privacy-sensitive scripts, high-volume batching, or free draft previews.
- Swap to `tts.gemini` via `--profile presets/profiles/cloud-first.json` when local GPU isn't available or higher expressiveness is needed.

## Hardware & storage rules
- Store downloaded weights outside Git under `$LOCAL_MODELS_DIR`.
- Detect runtime device cleanly (`cuda` on Windows/Linux NVIDIA, `mps` on Apple Silicon, `cpu` fallback).
