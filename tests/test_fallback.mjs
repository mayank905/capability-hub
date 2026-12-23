import assert from "node:assert";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// Run CLI with recipe having fallback
const testRecipePath = path.resolve("tests/fixture_recipe_fallback.json");
const testRecipe = {
  $schema: "../hub/contracts_meta/recipe.schema.json",
  id: "test.fallback.recipe.v1",
  domain: "test",
  description: "Test fallback retry mechanism",
  inputs: {
    message: "fallback works",
  },
  steps: [
    {
      id: "fallback_step",
      capability: "text.transform@v1",
      // Non-existent or failing command will fail if invoked, but text.echo will succeed
      provider: "text.failing_stub",
      fallback_providers: ["text.echo"],
      in: {
        text: "{{inputs.message}}",
        mode: "uppercase",
      },
    },
  ],
  outputs: {
    result: "{{steps.fallback_step.text}}",
  },
};

// Create a failing stub provider in providers/_general/text-failing-stub/
const failingDir = path.resolve("providers/_general/text-failing-stub");
fs.mkdirSync(failingDir, { recursive: true });
fs.writeFileSync(
  path.join(failingDir, "module.json"),
  JSON.stringify(
    {
      id: "text.failing_stub",
      domain: "text",
      implements: "text.transform@v1",
      status: "experimental",
      execution_targets: ["local-cpu"],
      runtime: { language: "node", engine: "node>=20" },
      stack: { cost_profile: "zero-cost", latency_class: "fast" },
      entrypoint: { cli: ["node", "fail.mjs"] },
      smoke_test: { input: "smoke.json" },
    },
    null,
    2
  )
);
fs.writeFileSync(path.join(failingDir, "fail.mjs"), "process.exit(1);\n");
fs.writeFileSync(path.join(failingDir, "smoke.json"), "{}\n");
fs.writeFileSync(path.join(failingDir, "SKILL.md"), "# Failing Stub\n");

fs.writeFileSync(testRecipePath, JSON.stringify(testRecipe, null, 2));

try {
  // Regenerate catalog
  const cat = spawnSync("node", ["hub/cli.mjs", "catalog"], { encoding: "utf8" });
  assert.strictEqual(cat.status, 0, `Catalog failed: ${cat.stderr}`);

  // Run recipe
  const run = spawnSync("node", ["hub/cli.mjs", "run-recipe", testRecipePath], {
    encoding: "utf8",
  });
  assert.strictEqual(run.status, 0, `Recipe run failed: ${run.stderr}`);

  const manifest = JSON.parse(run.stdout);
  assert.strictEqual(manifest.outputs.result, "FALLBACK WORKS");
  assert.strictEqual(manifest.trace[0].fallback_used, true);
  assert.strictEqual(manifest.trace[0].provider, "text.echo");
  assert.strictEqual(manifest.trace[0].attempts.length, 1);
  assert.strictEqual(manifest.trace[0].attempts[0].provider, "text.failing_stub");

  console.log("FALLBACK RETRY TEST PASSED!");
} finally {
  // Clean up fixture files
  if (fs.existsSync(testRecipePath)) fs.unlinkSync(testRecipePath);
  if (fs.existsSync(failingDir)) fs.rmSync(failingDir, { recursive: true, force: true });
  // Restore catalog
  spawnSync("node", ["hub/cli.mjs", "catalog"], { encoding: "utf8" });
}
