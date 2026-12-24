/**
 * Automated test for hub/mcp_adapter.mjs Model Context Protocol (MCP) Stdio Server.
 */
import { spawn } from "node:child_process";
import readline from "node:readline";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const MCP_SERVER_PATH = path.join(ROOT_DIR, "hub", "mcp_adapter.mjs");

function createMcpClient() {
  const proc = spawn(process.execPath, [MCP_SERVER_PATH], {
    cwd: ROOT_DIR,
    stdio: ["pipe", "pipe", "pipe"]
  });

  const rl = readline.createInterface({
    input: proc.stdout,
    terminal: false,
    crlfDelay: Infinity
  });

  const pendingRequests = new Map();

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      if (msg.id !== undefined && pendingRequests.has(msg.id)) {
        const { resolve, reject } = pendingRequests.get(msg.id);
        pendingRequests.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          resolve(msg.result);
        }
      }
    } catch (e) {
      console.error("Client failed to parse response line:", e, line);
    }
  });

  proc.stderr.on("data", (chunk) => {
    // Print MCP server logs to stderr for clear debugging visibility
    process.stderr.write(`[server-stderr] ${chunk.toString()}`);
  });

  proc.on("error", (err) => {
    console.error("Failed to spawn MCP server:", err);
    for (const [, { reject }] of pendingRequests) {
      reject(err);
    }
    pendingRequests.clear();
  });

  proc.on("exit", (code, signal) => {
    if (code !== 0 && code !== null) {
      const err = new Error(`MCP server exited prematurely with code ${code} (signal: ${signal})`);
      for (const [, { reject }] of pendingRequests) {
        reject(err);
      }
      pendingRequests.clear();
    }
  });

  let nextId = 1;
  function sendRequest(method, params, timeoutMs = 8000) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error(`Timeout waiting for response to '${method}' (request id ${id}) after ${timeoutMs}ms`));
      }, timeoutMs);

      pendingRequests.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });

      const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
      proc.stdin.write(payload);
    });
  }

  function sendNotification(method, params) {
    const payload = JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n";
    proc.stdin.write(payload);
  }

  return { proc, sendRequest, sendNotification };
}

async function runTests() {
  console.log(`Starting MCP adapter test (server: ${MCP_SERVER_PATH})...`);
  const client = createMcpClient();

  try {
    // 1. Initialize
    console.log("Testing MCP initialize...");
    const initRes = await client.sendRequest("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" }
    });
    assert.equal(initRes.serverInfo?.name, "capability-hub");
    assert.ok(initRes.capabilities?.tools, "Server must support tools");
    console.log("  Handshake OK (capability-hub v1.0.0)");
    client.sendNotification("notifications/initialized");

    // 2. List Tools
    console.log("Testing MCP tools/list...");
    const toolsRes = await client.sendRequest("tools/list", {});
    assert.ok(Array.isArray(toolsRes.tools), "Must return array of tools");
    const toolNames = toolsRes.tools.map((t) => t.name);
    assert.ok(toolNames.includes("hub_list_catalog"), "Must have hub_list_catalog");
    assert.ok(toolNames.includes("hub_read_skill"), "Must have hub_read_skill");
    assert.ok(toolNames.includes("hub_run_provider"), "Must have hub_run_provider");
    assert.ok(toolNames.includes("hub_run_recipe"), "Must have hub_run_recipe");
    console.log(`  Tools listed OK: [${toolNames.join(", ")}]`);

    // 3. Call hub_list_catalog
    console.log("Testing hub_list_catalog...");
    const listRes = await client.sendRequest("tools/call", {
      name: "hub_list_catalog",
      arguments: { kind: "providers" }
    });
    assert.ok(listRes.content?.[0]?.text, "Must return text content");
    const catalogData = JSON.parse(listRes.content[0].text);
    assert.ok(Array.isArray(catalogData.providers), "Providers list must be returned");
    assert.ok(catalogData.providers.length >= 5, "At least 5 providers in catalog");
    console.log(`  hub_list_catalog OK (${catalogData.providers.length} providers found)`);

    // 4. Call hub_read_skill
    console.log("Testing hub_read_skill...");
    const skillRes = await client.sendRequest("tools/call", {
      name: "hub_read_skill",
      arguments: { provider_id: "tts.gemini" }
    });
    assert.ok(skillRes.content?.[0]?.text, "Must return skill text");
    assert.ok(skillRes.content[0].text.includes("tts-gemini"), "Skill must contain provider craft notes");
    console.log("  hub_read_skill OK");

    // 5. Call hub_run_provider (text.echo)
    console.log("Testing hub_run_provider with text.echo...");
    const runRes = await client.sendRequest("tools/call", {
      name: "hub_run_provider",
      arguments: {
        provider_id: "text.echo",
        input: { text: "  MCP Protocol Verification  ", mode: "trim" }
      }
    });
    assert.ok(runRes.content?.[0]?.text, "Must return execution output");
    const runOutput = JSON.parse(runRes.content[0].text);
    assert.equal(runOutput.text, "MCP Protocol Verification", "Should return trimmed text");
    assert.equal(runOutput.char_count, 25, "Character count should match");
    console.log("  hub_run_provider OK");

    console.log("ALL MCP ADAPTER INTEGRATION TESTS PASSED!");
  } finally {
    client.proc.kill();
  }
}

runTests().catch((err) => {
  console.error("MCP test failed:", err.message);
  process.exit(1);
});
