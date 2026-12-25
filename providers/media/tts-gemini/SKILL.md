---
name: tts-gemini
description: Cloud TTS via Gemini API implementing tts.synthesize@v1. Use for expressive narration when API credits are acceptable.
---

# Provider: `tts.gemini`

## When to use vs. alternatives
- Use `tts.gemini` for final-quality expressive voiceovers (documentaries, punchy Reels hooks).
- Swap to `tts.open_local` for zero-cost drafts, batch testing, or offline runs.

## Environment & secrets
- Requires `GEMINI_API_KEY` in environment (never committed).
- Supports offline / test verification via `MOCK_TTS=1` or `GEMINI_API_KEY=mock_*`.
- Normalizes returned audio automatically to 48kHz mono PCM WAV (`ffmpeg -ar 48000 -ac 1 -c:a pcm_s16le`).

## Installation & Environment Setup
- Python >= 3.12 managed via `uv`.
- Install isolated dependencies: `uv sync` or `uv lock`.
- System dependency: `ffmpeg` must be on PATH for 48kHz mono normalization.
- Set `GEMINI_API_KEY` in environment.

## Craft & tuning notes
- Model: `gemini-3.8-flash-tts` on Google Gemini Interactions API / REST endpoint (`v1beta`).
- Script Chunking: Text is automatically chunked at ~600 characters along paragraph and sentence boundaries, synthesized into discrete audio segments, and seamlessly stitched via `ffmpeg` concat demuxer before 48kHz normalization.
- Voice Prompts: Use `voice_id` for speaker identity and `voice_style` for emotional / pacing direction (e.g. `"calm documentary narrator"`, `"energetic fast-paced hook"`). In Gemini 3.8 TTS, these map cleanly to `speech_metadata` annotations.
