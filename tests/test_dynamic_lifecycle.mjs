/**
 * Automated test suite for Capability Hub dynamic lifecycle:
 *   1. Decoupled code source & external path discovery (--add-path)
 *   2. Registration gate (enforcing lifecycle install commands & guidance)
 *   3. Readiness probe (reporting 'ready' vs 'needs_install' / 'broken')
 *   4. Just-In-Time (JIT) auto-installation upon provider invocation
 */

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert";
import { fileURLToPath } from "node:url";
import {
  loadHubState,
  buildCatalog,
  validateHub,
  checkProviderReadiness,
  runProvider,
  ROOT,
} from "../hub/cli.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DIR = path.join(ROOT, "artifacts", "test_lifecycle_" + Date.now());

function cleanup() {
  if (fs.existsSync(TEST_DIR)) {
    try {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    } catch (e) {
      // ignore
    }
  }
}

async function runTests() {
  console.log("=== Running Capability Hub Dynamic Lifecycle Test Suite ===");
  fs.mkdirSync(TEST_DIR, { recursive: true });

  try {
    // -------------------------------------------------------------
    // Test 1: Registration Gate
    // -------------------------------------------------------------
    console.log("\n[Test 1] Registration Gate validation...");
    {
      const invalidProvDir = path.join(TEST_DIR, "invalid_provider");
      fs.mkdirSync(invalidProvDir, { recursive: true });

      // Missing lifecycle configuration
      fs.writeFileSync(
        path.join(invalidProvDir, "module.json"),
        JSON.stringify(
          {
            id: "test.invalid_gate",
            domain: "_general",
            implements: "text.transform@v1",
            status: "experimental",
            execution_targets: ["local-cpu"],
            runtime: { type: "node", env_manager: "none" },
            stack: { provider: "test", model_or_engine: "test" },
            entrypoint: { cli: ["node", "run.js"] }
          },
          null,
          2
        )
      );
      fs.writeFileSync(path.join(invalidProvDir, "SKILL.md"), "# Test Skill\n");

      const stateWithInvalid = loadHubState({ extraDirs: [invalidProvDir] });
      assert(stateWithInvalid.providers["test.invalid_gate"], "Provider should be loaded into state");
      const { errors } = validateHub(stateWithInvalid);

      const gateError = errors.find((e) =>
        e.includes("[provider:test.invalid_gate] registration gate failed: missing \"lifecycle\" configuration")
      );
      assert(gateError, "Validation should reject provider missing lifecycle");
      console.log("  ✓ Correctly rejected provider missing lifecycle configuration");

      // Provider with missing guide section
      fs.writeFileSync(
        path.join(invalidProvDir, "module.json"),
        JSON.stringify(
          {
            id: "test.invalid_gate",
            domain: "_general",
            implements: "text.transform@v1",
            status: "experimental",
            execution_targets: ["local-cpu"],
            runtime: { type: "node", env_manager: "none" },
            stack: { provider: "test", model_or_engine: "test" },
            entrypoint: { cli: ["node", "run.js"] },
            lifecycle: {
              install: {
                command: ["node", "-v"],
                guide: "SKILL.md#non-existent-section"
              }
            }
          },
          null,
          2
        )
      );

      const stateWithInvalidGuide = loadHubState({ extraDirs: [invalidProvDir] });
      const { errors: guideErrors } = validateHub(stateWithInvalidGuide);
      const sectionError = guideErrors.find((e) =>
        e.includes('section "#non-existent-section" not found')
      );
      assert(sectionError, "Validation should reject provider with missing guide section");
      console.log("  ✓ Correctly rejected provider with invalid guide link");
    }

    // -------------------------------------------------------------
    // Test 2: External Path Discovery & Readiness Probe
    // -------------------------------------------------------------
    console.log("\n[Test 2] External Path Discovery & Readiness Probe...");
    const extProvDir = path.join(TEST_DIR, "external_sample_provider");
    const extCodeDir = path.join(TEST_DIR, "external_code");
    fs.mkdirSync(extProvDir, { recursive: true });
    fs.mkdirSync(extCodeDir, { recursive: true });

    {
      const manifest = {
        id: "custom.external_echo",
        domain: "_general",
        implements: "text.transform@v1",
        description: "External provider located outside providers/ folder",
        status: "active",
        execution_targets: ["local-cpu"],
        runtime: { type: "node", env_manager: "none" },
        stack: { provider: "custom", model_or_engine: "v1" },
        entrypoint: {
          cli: ["node", "worker.js", "--input", "{input}", "--output", "{output}"]
        },
        source: {
          type: "external-path",
          location: extCodeDir
        },
        lifecycle: {
          install: {
            command: ["node", "installer.js"],
            estimated_duration: "~1s",
            guide: "SKILL.md#installation--environment-setup"
          },
          readiness: {
            check_type: "files_exist",
            files: ["installed.flag", "worker.js"]
          }
        }
      };

      fs.writeFileSync(path.join(extProvDir, "module.json"), JSON.stringify(manifest, null, 2));
      fs.writeFileSync(
        path.join(extProvDir, "SKILL.md"),
        `# External Sample Provider\n## Installation & Environment Setup\nRun installer.js\n`
      );

      // Provider code in extCodeDir has NOT been installed yet
      fs.writeFileSync(
        path.join(extCodeDir, "installer.js"),
        `import fs from 'node:fs';
fs.writeFileSync('installed.flag', 'ready');
fs.writeFileSync('worker.js', \`
import fs from 'node:fs';
const args = process.argv.slice(2);
const inIdx = args.indexOf('--input');
const outIdx = args.indexOf('--output');
const input = JSON.parse(fs.readFileSync(args[inIdx + 1], 'utf8'));
const output = {
  text: "PROCESSED: " + input.text,
  char_count: input.text.length,
  provider_meta: { adapter: "custom.external_echo", status: "ok" }
};
fs.writeFileSync(args[outIdx + 1], JSON.stringify(output, null, 2));
\`);
console.log("Installer created installed.flag and worker.js successfully.");
`
      );

      const state = loadHubState({ extraDirs: [extProvDir] });
      const prov = state.providers["custom.external_echo"];
      assert(prov, "External provider must be discovered and registered");
      console.log("  ✓ External provider successfully discovered via --add-path");

      // Verify registration gate passes for valid external provider
      const { errors } = validateHub(state);
      assert.strictEqual(errors.length, 0, `Validation should have 0 errors, got: ${errors.join(", ")}`);
      console.log("  ✓ Registration gate passed for valid external provider");

      // Probe readiness: should be "needs_install" because installed.flag does not exist yet
      const probe1 = checkProviderReadiness(prov);
      assert.strictEqual(probe1.is_ready, false);
      assert.strictEqual(probe1.state, "needs_install");
      assert(probe1.reason.includes("installed.flag"), "Probe reason should note missing installed.flag");
      console.log("  ✓ Readiness probe accurately reported uninstalled state ('needs_install')");

      // Catalog upfront status check
      const catalog = buildCatalog(state);
      const catEntry = catalog.providers.find((p) => p.id === "custom.external_echo");
      assert(catEntry, "Provider must be in catalog");
      assert.strictEqual(catEntry.install_status.state, "needs_install");
      assert.strictEqual(catEntry.install_status.is_ready, false);
      console.log("  ✓ Catalog correctly surfaces install_status upfront");
    }

    // -------------------------------------------------------------
    // Test 3: Just-In-Time (JIT) Auto-Installation
    // -------------------------------------------------------------
    console.log("\n[Test 3] Just-In-Time (JIT) Auto-Installation...");
    {
      const state = loadHubState({ extraDirs: [extProvDir] });
      const testInput = { text: "Hello Capability Hub Dynamic Lifecycle!" };

      // Invoke the provider: runProvider must detect unready state, auto-run installer.js, and succeed
      const res = runProvider(state, "custom.external_echo", testInput);
      assert(res.output, "Provider execution must produce output");
      assert.strictEqual(res.output.text, "PROCESSED: Hello Capability Hub Dynamic Lifecycle!");
      assert.strictEqual(res.output.char_count, testInput.text.length);
      console.log("  ✓ JIT Auto-installation triggered, completed, and provider executed task successfully");

      // Verify post-execution readiness is now "ready"
      const prov = state.providers["custom.external_echo"];
      const probe2 = checkProviderReadiness(prov);
      assert.strictEqual(probe2.is_ready, true);
      assert.strictEqual(probe2.state, "ready");
      console.log("  ✓ Subsequent readiness probe returns 'ready: true'");
    }

    console.log("\n=== ALL DYNAMIC LIFECYCLE TESTS PASSED! ===");
  } finally {
    cleanup();
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  cleanup();
  process.exit(1);
});
