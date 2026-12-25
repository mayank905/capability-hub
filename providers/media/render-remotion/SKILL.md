---
name: render-remotion
description: Programmatic video composer using Remotion implementing video.render@v1. Supports both 16:9 documentaries and 9:16 Reels/Shorts via presets.
---

# Provider: `render.remotion`

## Separation of concerns
- Keep Remotion **compositions** parameterized (`aspect_ratio`, `fps`, `template_id`, `words_path`, `audio_path`).
- Store creative taste (fonts, hook timing, safe zones for Reels/Shorts UI overlays, color palettes) in `presets/media/*.json` — not hardcoded here.

## Installation & Environment Setup
- Node.js >= 20 with `pnpm` (optional for Remotion React compositions).
- System dependency: `ffmpeg` must be on PATH for H.264/AAC MP4 video rendering.

## Craft & tuning notes
- Document frame-rate gotchas, Chromium memory limits, font loading waits, and `delayRender` tips here.
- Save safe-zone margins for Instagram Reels vs. YouTube Shorts so text never sits behind platform buttons.
