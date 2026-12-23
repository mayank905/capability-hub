import assert from "node:assert";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const inputPath = path.resolve("providers/media/tts-gemini/smoke_test/input.json");

// Test 1: Missing GEMINI_API_KEY throws error
const failRun = spawnSync("node", ["hub/cli.mjs", "run-provider", "tts.gemini", "--input", inputPath], {
  encoding: "utf8",
  env: { ...process.env, GEMINI_API_KEY: "", MOCK_TTS: "" },
});
assert.notStrictEqual(failRun.status, 0, "Expected missing API key to fail");
assert.match(failRun.stderr, /Missing GEMINI_API_KEY/, "Expected Missing GEMINI_API_KEY error message");
console.log("Missing API key check OK");

// Test 2: Mock mode generates valid 48kHz WAV matching tts.synthesize@v1 contract
const successRun = spawnSync("node", ["hub/cli.mjs", "run-provider", "tts.gemini", "--input", inputPath], {
  encoding: "utf8",
  env: { ...process.env, MOCK_TTS: "1" },
});
assert.strictEqual(successRun.status, 0, `Mock TTS run failed: ${successRun.stderr}`);
const output = JSON.parse(successRun.stdout);

assert.strictEqual(output.sample_rate, 48000);
assert(output.duration_sec > 0, "Duration must be greater than 0");
assert.strictEqual(output.provider_meta.provider_id, "tts.gemini");
assert.strictEqual(output.provider_meta.model_or_engine, "gemini-3.8-flash-tts");
assert(fs.existsSync(output.audio_path), `Generated audio file does not exist: ${output.audio_path}`);

console.log("TTS Gemini provider contract test passed successfully!");
