import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Test 1: Invalid input payload (missing required 'text') fails validation before provider is called
const badInputPath = path.resolve("tests/fixture_bad_input.json");
fs.writeFileSync(badInputPath, JSON.stringify({ mode: "uppercase" }, null, 2));

try {
  const run = spawnSync(
    "node",
    ["hub/cli.mjs", "run-provider", "text.echo", "--input", badInputPath],
    { encoding: "utf8" }
  );

  assert.notStrictEqual(run.status, 0, "Expected schema validation error to exit with non-zero");
  assert.match(
    run.stderr,
    /input failed contract .* validation/,
    "Expected contract validation error message"
  );
  assert.match(
    run.stderr,
    /missing required property "text"/,
    "Expected missing required property text"
  );
  console.log("Input schema validation guard verified successfully!");
} finally {
  if (fs.existsSync(badInputPath)) fs.unlinkSync(badInputPath);
}
