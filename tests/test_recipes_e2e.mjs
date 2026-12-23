/**
 * Automated End-to-End Test for all capability-hub recipes.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert/strict";

const recipes = [
  "recipe.sample_text_pipeline.v1",
  "recipe.youtube_short.v1",
  "recipe.instagram_reel.v1",
  "recipe.youtube_documentary.v1"
];

for (const recipeId of recipes) {
  console.log(`Running E2E recipe: ${recipeId}...`);
  const result = execSync(`node hub/cli.mjs run-recipe ${recipeId}`, {
    encoding: "utf-8"
  });

  const jsonStart = result.indexOf("{");
  const jsonEnd = result.lastIndexOf("}");
  assert.ok(jsonStart !== -1 && jsonEnd !== -1, `${recipeId} should output JSON payload`);

  const manifest = JSON.parse(result.slice(jsonStart, jsonEnd + 1));
  assert.equal(manifest.recipe_id, recipeId, "manifest recipe_id must match");
  assert.ok(manifest.run_id, "manifest must contain run_id");
  assert.ok(manifest.trace && manifest.trace.length > 0, "trace must contain steps");
  assert.ok(manifest.outputs, "manifest must contain outputs");

  for (const step of manifest.trace) {
    assert.ok(fs.existsSync(step.output_file), `Step output file must exist: ${step.output_file}`);
  }

  if (manifest.outputs.video_path) {
    assert.ok(fs.existsSync(manifest.outputs.video_path), `Video artifact must exist: ${manifest.outputs.video_path}`);
    const stat = fs.statSync(manifest.outputs.video_path);
    assert.ok(stat.size > 1000, `Video must not be empty (was ${stat.size} bytes)`);
  }

  console.log(`PASS: ${recipeId} completed successfully with ${manifest.trace.length} steps.`);
}

console.log("All recipes executed cleanly end-to-end!");
