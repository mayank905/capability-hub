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
- Normalize returned audio to 48kHz mono WAV (`ffmpeg -ar 48000 -ac 1`).

## Craft & tuning notes
- Save voice prompts, pacing guidance, and chunking boundaries here as you discover what works best.
