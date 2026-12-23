/**
 * Automated test for tts.open_local provider and tts.synthesize@v1 contract.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const tmpInput = path.resolve("artifacts/tmp_open_tts_input.json");
fs.writeFileSync(
  tmpInput,
  JSON.stringify({
    text: "Offline local speech synthesis verification.",
    voice_style: "neutral",
    speed: 1.0,
    language: "en"
  })
);

try {
  const result = execSync(
    `node hub/cli.mjs run-provider tts.open_local --input "${tmpInput}"`,
    { encoding: "utf-8" }
  );

  const jsonStart = result.indexOf("{");
  const jsonEnd = result.lastIndexOf("}");
  assert.ok(jsonStart !== -1 && jsonEnd !== -1, "Should output JSON payload");

  const parsed = JSON.parse(result.slice(jsonStart, jsonEnd + 1));
  assert.ok(parsed.audio_path, "Must return audio_path");
  assert.ok(fs.existsSync(parsed.audio_path), "audio_path file must exist on disk");
  assert.equal(parsed.sample_rate, 48000, "sample_rate must be exactly 48000");
  assert.equal(typeof parsed.duration_sec, "number", "duration_sec must be numeric");
  assert.ok(parsed.duration_sec > 0, "duration_sec must be positive");
  assert.ok(parsed.provider_meta, "provider_meta must be an object");
  assert.ok(parsed.provider_meta.device, "device must be specified in provider_meta");

  const stat = fs.statSync(parsed.audio_path);
  assert.ok(stat.size > 1000, "WAV audio file must not be empty");

  console.log(`PASS: tts.open_local generated 48kHz WAV (${stat.size} bytes, ${parsed.duration_sec}s) -> ${parsed.audio_path}`);
} finally {
  if (fs.existsSync(tmpInput)) {
    fs.unlinkSync(tmpInput);
  }
}
