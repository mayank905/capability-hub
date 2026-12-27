import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert";
import { fileURLToPath } from "node:url";
import { loadRegistry } from "../hub/engine/loader.mjs";
import { runTool } from "../hub/engine/runner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

console.log("=== Testing Clean Registry Loading ===");
const cleanReg = loadRegistry(ROOT);
console.log(`Initial active tools count: ${cleanReg.activeTools.length}`);
console.log(`Initial inactive tools count: ${cleanReg.inactiveTools.length}`);
assert.strictEqual(cleanReg.activeTools.length, 0, "Clean registry should have 0 active tools");
assert.strictEqual(cleanReg.inactiveTools.length, 0, "Clean registry should have 0 inactive tools");

console.log("\n=== Testing Dynamic Loading with Fixtures ===");
const toolsDir = path.join(ROOT, "registry", "tools");
const pluginsDir = path.join(ROOT, "registry", "plugins");
const fixturesDir = path.join(os.tmpdir(), `hub_test_fixtures_${Date.now()}`);

fs.mkdirSync(fixturesDir, { recursive: true });

// Create mock runner script in temp folder (never repo)
const mockScript = path.join(fixturesDir, "mock_runner.mjs");
fs.writeFileSync(
  mockScript,
  `
import fs from "node:fs";
const args = process.argv.slice(2);
let inputPath, outputPath;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--input") inputPath = args[++i];
  if (args[i] === "--output") outputPath = args[++i];
}
const payload = JSON.parse(fs.readFileSync(inputPath, "utf8"));
const res = { message: "ECHO: " + (payload.text || "").toUpperCase() };
fs.writeFileSync(outputPath, JSON.stringify(res, null, 2), "utf8");
`,
  "utf8"
);

const tempToolPath = path.join(toolsDir, "_test_mock_tool.json");
const tempPluginPath = path.join(pluginsDir, "_test_mock_plugin.json");
const tempInactivePath = path.join(toolsDir, "_test_inactive_tool.json");

try {
  // 1. Write standalone active tool
  fs.writeFileSync(
    tempToolPath,
    JSON.stringify({
      id: "mock_echo",
      name: "Mock Echo",
      description: "Mock tool for testing",
      source_path: fixturesDir,
      entrypoint: {
        cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
      },
      input_schema: {
        type: "object",
        properties: { text: { type: "string" } }
      }
    }),
    "utf8"
  );

  // 2. Write composite plugin
  fs.writeFileSync(
    tempPluginPath,
    JSON.stringify({
      id: "mock_suite",
      name: "Mock Suite",
      description: "Composite suite",
      source_path: fixturesDir,
      entrypoint: {
        cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
      },
      input_schema: { type: "object" },
      sub_tools: [
        {
          id: "sub_a",
          name: "Sub Tool A",
          description: "Sub-tool A",
          entrypoint: {
            cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
          },
          input_schema: { type: "object" }
        }
      ]
    }),
    "utf8"
  );

  // 3. Write inactive tool (missing external path and missing auth)
  fs.writeFileSync(
    tempInactivePath,
    JSON.stringify({
      id: "mock_inactive",
      name: "Mock Inactive",
      description: "Inactive tool",
      source_path: "C:/NonExistentPath/Tool",
      auth_env: ["NON_EXISTENT_KEY_12345"],
      entrypoint: { cli: ["node", "run.js"] },
      input_schema: { type: "object" }
    }),
    "utf8"
  );

  const reg = loadRegistry(ROOT);

  // Verify standalone tool loaded
  const echoTool = reg.allTools.find((t) => t.id === "mock_echo");
  assert(echoTool, "mock_echo should be loaded");
  assert.strictEqual(echoTool.readiness.isReady, true, "mock_echo should be ready");

  // Verify composite plugin flattening
  const suiteTool = reg.allTools.find((t) => t.id === "mock_suite");
  assert(suiteTool, "mock_suite composite parent should be loaded");
  const subTool = reg.allTools.find((t) => t.id === "mock_suite__sub_a");
  assert(subTool, "mock_suite__sub_a sub-tool should be flattened as first-class tool");
  assert(subTool.is_sub_tool, "sub-tool should have is_sub_tool flag");

  // Verify inactive tool
  const inactiveTool = reg.inactiveTools.find((t) => t.id === "mock_inactive");
  assert(inactiveTool, "mock_inactive should be in inactiveTools list");
  assert.strictEqual(inactiveTool.readiness.isReady, false);

  // Test output-decoupled runner
  const testOut = path.join(fixturesDir, "output_result.json");
  const runRes = runTool(echoTool, { text: "hello clean mcp" }, { outputPath: testOut, callerCwd: ROOT });
  assert(runRes.success, "Runner must succeed");
  assert(fs.existsSync(testOut), "Output file must be written to destination");

  const outData = JSON.parse(fs.readFileSync(testOut, "utf8"));
  assert.strictEqual(outData.message, "ECHO: HELLO CLEAN MCP");
  console.log("Runner verified:", outData);

  console.log("\nAll registry engine checks passed successfully!");
} finally {
  // Always clean up test fixtures so repository stays 100% clean
  if (fs.existsSync(tempToolPath)) fs.unlinkSync(tempToolPath);
  if (fs.existsSync(tempPluginPath)) fs.unlinkSync(tempPluginPath);
  if (fs.existsSync(tempInactivePath)) fs.unlinkSync(tempInactivePath);
  if (fs.existsSync(fixturesDir)) fs.rmSync(fixturesDir, { recursive: true, force: true });
}
