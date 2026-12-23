/**
 * Automated test for captions.whisper_local provider and captions.align@v1 contract.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const sampleAudio = path.resolve("artifacts/sample/voiceover.wav");
assert.ok(fs.existsSync(sampleAudio), "Sample voiceover.wav must exist");

const tmpInput = path.resolve("artifacts/tmp_captions_input.json");
fs.writeFileSync(
  tmpInput,
  JSON.stringify({
    audio_path: sampleAudio,
    language: "en",
    script_hint: "The universe is full of mysteries waiting to be solved."
  })
);

try {
  const result = execSync(
    `node hub/cli.mjs run-provider captions.whisper_local --input "${tmpInput}"`,
    { encoding: "utf-8" }
  );

  const jsonStart = result.indexOf("{");
  const jsonEnd = result.lastIndexOf("}");
  assert.ok(jsonStart !== -1 && jsonEnd !== -1, "Should output JSON payload");

  const parsed = JSON.parse(result.slice(jsonStart, jsonEnd + 1));
  assert.ok(parsed.words_path, "Must return words_path");
  assert.ok(fs.existsSync(parsed.words_path), "words_path file must exist on disk");
  assert.ok(parsed.srt_path, "Must return srt_path");
  assert.ok(fs.existsSync(parsed.srt_path), "srt_path file must exist on disk");
  assert.equal(typeof parsed.segment_count, "number", "segment_count must be a number");
  assert.ok(parsed.segment_count > 0, "segment_count must be greater than 0");

  const words = JSON.parse(fs.readFileSync(parsed.words_path, "utf-8"));
  assert.ok(Array.isArray(words), "words.json must be an array");
  assert.equal(words.length, parsed.segment_count, "Segment count must match words array length");
  assert.ok(words[0].word, "First segment must have word");
  assert.equal(typeof words[0].start_sec, "number", "start_sec must be numeric");
  assert.equal(typeof words[0].end_sec, "number", "end_sec must be numeric");

  console.log(`PASS: captions.whisper_local aligned ${words.length} words to ${parsed.words_path}`);
} finally {
  if (fs.existsSync(tmpInput)) {
    fs.unlinkSync(tmpInput);
  }
}
