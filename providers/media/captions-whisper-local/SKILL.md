---
name: captions-whisper-local
description: Word-level timestamp alignment implementing captions.align@v1. Shared across documentaries, Reels, and Shorts.
---

# Provider: `captions.whisper_local`

## Why this is its own module
Every long-form and short-form video format needs reliable word timestamps — isolating alignment lets you swap TTS engines freely without changing how captions are rendered.

## Installation & Environment Setup
- Python >= 3.12 managed via `uv`.
- Install dependencies: `uv sync` (optional: `faster-whisper` for full neural alignment).
- System dependency: `ffmpeg` and `ffprobe` on PATH for audio inspection.

## Craft & tuning notes
- Pass `script_hint` when available so proper nouns and technical terms align cleanly.
