/**
 * Automated test for render.remotion provider and video.render@v1 contract.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const sampleAudio = path.resolve("artifacts/sample/voiceover.wav");
const sampleWords = path.resolve("artifacts/sample/words.json");
assert.ok(fs.existsSync(sampleAudio), "Sample voiceover.wav must exist");
assert.ok(fs.existsSync(sampleWords), "Sample words.json must exist");

const tmpInput = path.resolve("artifacts/tmp_render_input.json");
fs.writeFileSync(
  tmpInput,
  JSON.stringify({
    audio_path: sampleAudio,
    words_path: sampleWords,
    aspect_ratio: "16:9",
    template_id: "documentary-cinematic-v1",
    fps: 30
  })
);

try {
  const result = execSync(
    `node hub/cli.mjs run-provider render.remotion --input "${tmpInput}"`,
    { encoding: "utf-8" }
  );

  const jsonStart = result.indexOf("{");
  const jsonEnd = result.lastIndexOf("}");
  assert.ok(jsonStart !== -1 && jsonEnd !== -1, "Should output JSON payload");

  const parsed = JSON.parse(result.slice(jsonStart, jsonEnd + 1));
  assert.ok(parsed.video_path, "Must return video_path");
  assert.ok(fs.existsSync(parsed.video_path), "video_path file must exist on disk");
  assert.equal(parsed.width, 1920, "16:9 width must be 1920");
  assert.equal(parsed.height, 1080, "16:9 height must be 1080");
  assert.equal(typeof parsed.duration_sec, "number", "duration_sec must be a number");
  assert.ok(parsed.duration_sec > 0, "duration_sec must be greater than 0");

  const stat = fs.statSync(parsed.video_path);
  assert.ok(stat.size > 1000, "Rendered video must not be empty");

  console.log(`PASS: render.remotion rendered ${parsed.width}x${parsed.height} MP4 (${stat.size} bytes) -> ${parsed.video_path}`);
} finally {
  if (fs.existsSync(tmpInput)) {
    fs.unlinkSync(tmpInput);
  }
}
