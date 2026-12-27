import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MCP_SERVER_PATH = path.join(ROOT, "hub", "mcp_adapter.mjs");

console.log("=== Testing Dynamic Multi-Layer MCP Gateway ===");

const toolsDir = path.join(ROOT, "registry", "tools");
const pluginsDir = path.join(ROOT, "registry", "plugins");
const fixturesDir = path.join(os.tmpdir(), `hub_gateway_fixtures_${Date.now()}`);

fs.mkdirSync(fixturesDir, { recursive: true });

// Create mock runner script in temp directory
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
const res = { message: "GATEWAY: " + (payload.text || "").toUpperCase() };
fs.writeFileSync(outputPath, JSON.stringify(res, null, 2), "utf8");
`,
  "utf8"
);

const tempToolPath = path.join(toolsDir, "_test_gateway_tool.json");
const tempPluginPath = path.join(pluginsDir, "_test_gateway_plugin.json");
const tempInactivePath = path.join(toolsDir, "_test_gateway_inactive.json");

function runMcpTest() {
  return new Promise((resolve, reject) => {
    // Write temporary fixtures
    fs.writeFileSync(
      tempToolPath,
      JSON.stringify({
        id: "fixture_echo",
        name: "Fixture Echo",
        description: "Dynamic first-class echo tool",
        source_path: fixturesDir,
        entrypoint: {
          cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
        },
        input_schema: {
          type: "object",
          properties: { text: { type: "string" } }
        },
        smoke_test: {
          input: { text: "smoke test ping" },
          cost_warning: "Zero cost."
        }
      }),
      "utf8"
    );

    fs.writeFileSync(
      tempPluginPath,
      JSON.stringify({
        id: "fixture_suite",
        name: "Fixture Suite",
        description: "Composite suite",
        source_path: fixturesDir,
        entrypoint: {
          cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
        },
        input_schema: { type: "object" },
        sub_tools: [
          {
            id: "step_one",
            name: "Step One",
            description: "Sub-tool step one",
            entrypoint: {
              cli: ["node", "{source_path}/mock_runner.mjs", "--input", "{input}", "--output", "{output}"]
            },
            input_schema: { type: "object" }
          }
        ]
      }),
      "utf8"
    );

    fs.writeFileSync(
      tempInactivePath,
      JSON.stringify({
        id: "fixture_inactive",
        name: "Fixture Inactive",
        description: "Inactive service",
        source_path: "C:/NonExistentPath/Service",
        auth_env: ["MISSING_TEST_API_KEY"],
        entrypoint: { cli: ["node", "run.js"] },
        input_schema: { type: "object" },
        install: {
          command: ["echo", "install"],
          guide: "See documentation"
        }
      }),
      "utf8"
    );

    const server = spawn(process.execPath, [MCP_SERVER_PATH], {
      cwd: ROOT,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"]
    });

    let buffer = "";
    const responses = new Map();

    server.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop();

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const json = JSON.parse(trimmed);
          if (json.id !== undefined) {
            responses.set(json.id, json);
          }
        } catch {
          // ignore
        }
      }
    });

    server.on("error", (err) => reject(err));

    function send(msg) {
      server.stdin.write(JSON.stringify(msg) + "\n");
    }

    function waitForResponse(id, timeoutMs = 8000) {
      const start = Date.now();
      return new Promise((res, rej) => {
        const check = () => {
          if (responses.has(id)) {
            return res(responses.get(id));
          }
          if (Date.now() - start > timeoutMs) {
            return rej(new Error(`Timeout waiting for response ID ${id}`));
          }
          setTimeout(check, 50);
        };
        check();
      });
    }

    async function executeFlow() {
      try {
        // 1. Initialize
        console.log("1. Sending 'initialize' RPC...");
        send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2024-11-05",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" }
          }
        });
        const initRes = await waitForResponse(1);
        assert(initRes.result, "Init response must have result");
        console.log("   Initialized successfully.");

        // 2. tools/list
        console.log("2. Sending 'tools/list' RPC...");
        send({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {}
        });
        const listRes = await waitForResponse(2);
        assert(listRes.result?.tools, "tools/list must return tools array");
        const toolNames = listRes.result.tools.map((t) => t.name);
        console.log("   Available MCP tools:", toolNames);

        // Core management tools
        assert(toolNames.includes("hub_inactive_tools"), "hub_inactive_tools must be present");
        assert(toolNames.includes("hub_install_tool"), "hub_install_tool must be present");
        assert(toolNames.includes("hub_test_tool"), "hub_test_tool must be present");

        // Dynamic first-class tools
        assert(toolNames.includes("fixture_echo"), "fixture_echo should be registered");
        assert(toolNames.includes("fixture_suite"), "fixture_suite composite parent should be registered");
        assert(toolNames.includes("fixture_suite__step_one"), "fixture_suite__step_one should be flattened as first-class tool");

        // 3. Call hub_inactive_tools
        console.log("3. Calling 'hub_inactive_tools'...");
        send({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "hub_inactive_tools", arguments: {} }
        });
        const inactRes = await waitForResponse(3);
        const inactData = JSON.parse(inactRes.result.content[0].text);
        assert(inactData.inactive_tools.some((t) => t.id === "fixture_inactive"), "fixture_inactive must be listed");
        console.log("   hub_inactive_tools verified.");

        // 4. Call dynamic active tool
        console.log("4. Calling dynamic tool 'fixture_echo' directly...");
        send({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "fixture_echo",
            arguments: { text: "clean mcp setup" }
          }
        });
        const echoRes = await waitForResponse(4);
        const echoData = JSON.parse(echoRes.result.content[0].text);
        assert.strictEqual(echoData.message, "GATEWAY: CLEAN MCP SETUP");
        console.log("   fixture_echo call succeeded:", echoData.message);

        // 5. Call inactive tool -> verify failsafe message
        console.log("5. Calling inactive tool 'fixture_inactive' (failsafe test)...");
        send({
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "fixture_inactive",
            arguments: {}
          }
        });
        const failedCall = await waitForResponse(5);
        assert(failedCall.result?.isError, "Calling inactive tool must return isError: true");
        console.log("   Failsafe message verified for inactive tool.");

        // 6. Explicit test tool call via hub_test_tool
        console.log("6. Calling 'hub_test_tool' on 'fixture_echo'...");
        send({
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: {
            name: "hub_test_tool",
            arguments: { tool_id: "fixture_echo" }
          }
        });
        const testRes = await waitForResponse(6);
        const testData = JSON.parse(testRes.result.content[0].text);
        assert.strictEqual(testData.success, true, "Smoke test must pass");
        console.log("   hub_test_tool succeeded.");

        server.kill();
        resolve();
      } catch (err) {
        server.kill();
        reject(err);
      }
    }

    executeFlow();
  });
}

runMcpTest()
  .then(() => {
    console.log("\nAll Dynamic MCP Gateway tests passed successfully!");
    cleanup();
    process.exit(0);
  })
  .catch((err) => {
    console.error("Test failed:", err);
    cleanup();
    process.exit(1);
  });

function cleanup() {
  if (fs.existsSync(tempToolPath)) fs.unlinkSync(tempToolPath);
  if (fs.existsSync(tempPluginPath)) fs.unlinkSync(tempPluginPath);
  if (fs.existsSync(tempInactivePath)) fs.unlinkSync(tempInactivePath);
  if (fs.existsSync(fixturesDir)) fs.rmSync(fixturesDir, { recursive: true, force: true });
}
