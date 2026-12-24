/**
 * Automated test for hub/mcp_adapter.mjs Model Context Protocol (MCP) Stdio Server.
 */
import { spawn } from "node:child_process";
import readline from "node:readline";
import path from "node:path";
import assert from "node:assert/strict";

const mcpServerPath = path.resolve("hub/mcp_adapter.mjs");

function createMcpClient() {
  const proc = spawn(process.execPath, [mcpServerPath], {
    stdio: ["pipe", "pipe", "pipe"]
  });

  const rl = readline.createInterface({ input: proc.stdout, terminal: false });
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
      console.error("Client failed to parse message:", e, line);
    }
  });

  let nextId = 1;
  function sendRequest(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pendingRequests.set(id, { resolve, reject });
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

    // 4. Call hub_read_skill
    console.log("Testing hub_read_skill...");
    const skillRes = await client.sendRequest("tools/call", {
      name: "hub_read_skill",
      arguments: { provider_id: "tts.gemini" }
    });
    assert.ok(skillRes.content?.[0]?.text, "Must return skill text");
    assert.ok(skillRes.content[0].text.includes("tts-gemini"), "Skill must contain provider craft notes");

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

    console.log("ALL MCP ADAPTER INTEGRATION TESTS PASSED!");
  } finally {
    client.proc.kill();
  }
}

runTests().catch((err) => {
  console.error("MCP test failed:", err);
  process.exit(1);
});
