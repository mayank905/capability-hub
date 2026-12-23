"""Gemini TTS Provider Adapter -> tts.synthesize@v1 contract.

Features:
- Gemini 3.8 Flash TTS integration (gemini-3.8-flash-tts)
- Uses google-genai SDK when available, with automatic REST fallback via urllib
- Long script chunking for documentaries and long scripts
- Audio normalization to 48kHz mono PCM WAV via ffmpeg
- Fast mock simulation mode for offline/CI smoke testing
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path


def chunk_text(text: str, max_chars: int = 600) -> list[str]:
    """Split text into manageable chunks respecting sentence and paragraph boundaries."""
    text = text.strip()
    if len(text) <= max_chars:
        return [text]

    # First split by paragraphs
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    chunks = []
    current = []
    current_len = 0

    for para in paragraphs:
        if len(para) > max_chars:
            # Split paragraph into sentences
            sentences = re.split(r"(?<=[.!?])\s+", para)
            for s in sentences:
                s = s.strip()
                if not s:
                    continue
                if current_len + len(s) + 1 > max_chars and current:
                    chunks.append(" ".join(current))
                    current = [s]
                    current_len = len(s)
                else:
                    current.append(s)
                    current_len += len(s) + 1
        else:
            if current_len + len(para) + 2 > max_chars and current:
                chunks.append(" ".join(current))
                current = [para]
                current_len = len(para)
            else:
                current.append(para)
                current_len += len(para) + 2

    if current:
        chunks.append(" ".join(current))

    return chunks if chunks else [text]


def get_audio_duration(file_path: Path) -> float:
    """Extract audio duration in seconds using ffprobe."""
    try:
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(file_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=True)
        return float(res.stdout.strip())
    except Exception:
        # Fallback calculation for 48kHz mono 16-bit PCM WAV:
        # 48000 samples/sec * 2 bytes/sample = 96000 bytes/sec
        size = file_path.stat().st_size - 44
        return max(0.1, round(size / 96000.0, 3))


def normalize_to_wav48k(input_files: list[Path], output_wav: Path) -> None:
    """Concatenate and normalize audio files to 48kHz mono 16-bit PCM WAV."""
    output_wav.parent.mkdir(parents=True, exist_ok=True)
    if len(input_files) == 1:
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(input_files[0]),
            "-ar",
            "48000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            str(output_wav),
        ]
        subprocess.run(cmd, capture_output=True, check=True)
        return

    # Multi-chunk concatenation
    concat_list = output_wav.parent / "concat_list.txt"
    with open(concat_list, "w", encoding="utf-8") as f:
        for p in input_files:
            # Escape path for ffmpeg concat
            f.write(f"file '{p.resolve().as_posix()}'\n")

    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_list),
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        str(output_wav),
    ]
    try:
        subprocess.run(cmd, capture_output=True, check=True)
    finally:
        if concat_list.exists():
            concat_list.unlink()


def generate_mock_speech(text: str, out_wav: Path) -> None:
    """Generate synthetic voiceover tone when running offline or in mock/test mode."""
    # Estimate ~3 words per second, minimum 1 second
    word_count = len(text.split())
    duration = max(1.0, round(word_count / 3.0, 2))
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        f"sine=frequency=300:duration={duration}",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        str(out_wav),
    ]
    subprocess.run(cmd, capture_output=True, check=True)


def synthesize_chunk_rest(
    text: str,
    api_key: str,
    voice_id: str | None = None,
    voice_style: str | None = None,
) -> bytes:
    """Synthesize a single text chunk via Gemini Interactions REST API."""
    url = f"https://generativelanguage.googleapis.com/v1beta/interactions?key={api_key}"
    annotations = [{"type": "speech_metadata"}]
    if voice_id:
        annotations[0]["speaker"] = voice_id
    if voice_style:
        annotations[0]["style"] = voice_style

    body = {
        "model": "gemini-3.8-flash-tts",
        "input": [
            {
                "type": "text",
                "text": text,
                "annotations": annotations,
            }
        ],
        "response_modalities": ["audio"],
        "response_format": {"type": "audio", "mime_type": "audio/wav"},
    }

    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    # Extract audio bytes from steps
    audio_b64 = None
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for content in step.get("content", []):
                if content.get("type") == "audio" and content.get("data"):
                    audio_b64 = content["data"]
                    break

    if not audio_b64:
        raise RuntimeError(f"No audio returned from Gemini TTS API: {data}")

    return base64.b64decode(audio_b64)


def synthesize_chunk(
    text: str,
    api_key: str,
    voice_id: str | None = None,
    voice_style: str | None = None,
) -> bytes:
    """Synthesize chunk using google-genai SDK if installed, or fallback to REST."""
    try:
        from google import genai  # type: ignore

        client = genai.Client(
            api_key=api_key,
            http_options={"api_version": "v1beta", "timeout": 120_000},
        )
        annotations = [{"type": "speech_metadata"}]
        if voice_id:
            annotations[0]["speaker"] = voice_id
        if voice_style:
            annotations[0]["style"] = voice_style

        interaction = client.interactions.create(
            model="gemini-3.8-flash-tts",
            input=[
                {
                    "type": "text",
                    "text": text,
                    "annotations": annotations,
                }
            ],
            response_modalities=["audio"],
            response_format={"type": "audio", "mime_type": "audio/wav"},
        )
        if interaction.output_audio and interaction.output_audio.data:
            return base64.b64decode(interaction.output_audio.data)
    except ImportError:
        pass

    # Use pure stdlib REST fallback
    return synthesize_chunk_rest(text, api_key, voice_id, voice_style)


def main() -> None:
    parser = argparse.ArgumentParser(description="Gemini TTS Provider Adapter")
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--artifact-dir", required=True, type=Path)
    args = parser.parse_args()

    started = time.perf_counter()
    payload = json.loads(args.input.read_text(encoding="utf-8"))
    text = payload.get("text", "").strip()
    if not text:
        raise ValueError("Missing or empty 'text' in input payload.")

    voice_id = payload.get("voice_id")
    voice_style = payload.get("voice_style")
    speed = float(payload.get("speed", 1.0))
    language = payload.get("language", "en")

    api_key = os.getenv("GEMINI_API_KEY")
    mock_mode = (
        os.getenv("MOCK_TTS") == "1"
        or (api_key and (api_key.lower().startswith("mock") or api_key.lower().startswith("test")))
    )

    if not api_key and not mock_mode:
        raise RuntimeError("Missing GEMINI_API_KEY in environment.")

    args.artifact_dir.mkdir(parents=True, exist_ok=True)
    final_audio_path = args.artifact_dir / "voiceover.wav"

    chunks = chunk_text(text)
    chunk_files = []

    try:
        for idx, chunk in enumerate(chunks):
            chunk_file = args.artifact_dir / f"chunk_{idx}.wav"
            if mock_mode:
                generate_mock_speech(chunk, chunk_file)
            else:
                audio_bytes = synthesize_chunk(
                    text=chunk,
                    api_key=api_key or "",
                    voice_id=voice_id,
                    voice_style=voice_style,
                )
                chunk_file.write_bytes(audio_bytes)
            chunk_files.append(chunk_file)

        # Normalize and concatenate to 48kHz mono PCM WAV
        normalize_to_wav48k(chunk_files, final_audio_path)
    finally:
        # Clean intermediate chunk files
        for cf in chunk_files:
            if cf.exists() and cf != final_audio_path:
                cf.unlink(missing_ok=True)

    duration_sec = get_audio_duration(final_audio_path)
    latency_ms = round((time.perf_counter() - started) * 1000, 2)

    result = {
        "audio_path": str(final_audio_path.resolve()),
        "sample_rate": 48000,
        "duration_sec": duration_sec,
        "provider_meta": {
            "provider_id": "tts.gemini",
            "model_or_engine": "gemini-3.8-flash-tts",
            "voice_id": voice_id or "default",
            "voice_style": voice_style,
            "speed": speed,
            "language": language,
            "chunk_count": len(chunks),
            "mock_mode": bool(mock_mode),
            "latency_ms": latency_ms,
        },
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
