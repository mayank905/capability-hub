#!/usr/bin/env node
/**
 * Model Context Protocol (MCP) Stdio Server for Capability Hub.
 *
 * Implements standard JSON-RPC 2.0 stdio transport (protocol version 2024-11-05).
 * Zero external dependencies — runs directly on native Node.js (v20+).
 *
 * Tools exposed to AI agents:
 *   1. hub_list_catalog   -> inspect contracts, providers, recipes, and presets
 *   2. hub_read_skill     -> read provider's SKILL.md craft notes & operational limits
 *   3. hub_run_provider   -> execute an isolated capability provider with input JSON
 *   4. hub_run_recipe     -> execute an end-to-end multi-step DAG workflow recipe
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CATALOG_PATH = path.join(ROOT_DIR, "catalog.json");
const CLI_PATH = path.join(ROOT_DIR, "hub", "cli.mjs");

function logDebug(...args) {
  console.error("[mcp-server]", ...args);
}

function sendResponse(id, result) {
  const message = {
    jsonrpc: "2.0",
    id,
    result
  };
  process.stdout.write(JSON.stringify(message) + "\n");
}

function sendError(id, code, message, data) {
  const errorObj = { code, message };
  if (data !== undefined) errorObj.data = data;
  const response = {
    jsonrpc: "2.0",
    id,
    error: errorObj
  };
  process.stdout.write(JSON.stringify(response) + "\n");
}

function getCatalog() {
  if (!fs.existsSync(CATALOG_PATH)) {
    try {
      execFileSync(process.execPath, [CLI_PATH, "catalog"], { cwd: ROOT_DIR });
    } catch (err) {
      logDebug("Failed to regenerate catalog:", err.message);
    }
  }
  return JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
}

const TOOLS = [
  {
    name: "hub_list_catalog",
    description: "Lists registered capabilities, contracts, providers (with live install_status: ready vs needs_install), recipes, and presets in capability-hub. Filterable by domain (e.g. 'media', '_general') or entity kind.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Optional filter by domain, e.g. 'media' or '_general'"
        },
        kind: {
          type: "string",
          enum: ["all", "contracts", "providers", "recipes", "presets"],
          description: "Entity kind to return (default: 'all')"
        }
      }
    }
  },
  {
    name: "hub_read_skill",
    description: "Reads the SKILL.md craft notes, tuning parameters, limits, and operational rules for a chosen provider (e.g. 'tts.gemini', 'captions.whisper_local', 'render.remotion').",
    inputSchema: {
      type: "object",
      required: ["provider_id"],
      properties: {
        provider_id: {
          type: "string",
          description: "The provider ID as registered in catalog.json (e.g. 'tts.gemini', 'render.remotion')"
        }
      }
    }
  },
  {
    name: "hub_run_provider",
    description: "Executes a capability provider by ID with an input JSON payload. Enforces JSON schema validation against the capability contract and automatically runs Just-In-Time (JIT) installation if the provider is not yet ready.",
    inputSchema: {
      type: "object",
      required: ["provider_id", "input"],
      properties: {
        provider_id: {
          type: "string",
          description: "The provider ID to execute (e.g. 'text.echo', 'tts.open_local', 'captions.whisper_local', 'render.remotion')"
        },
        input: {
          type: "object",
          description: "Input JSON payload strictly conforming to the provider's capability contract schema"
        }
      }
    }
  },
  {
    name: "hub_run_recipe",
    description: "Executes a multi-step workflow recipe DAG (e.g. 'recipe.youtube_short.v1', 'recipe.instagram_reel.v1') with optional input overrides and provider profiles.",
    inputSchema: {
      type: "object",
      required: ["recipe_id"],
      properties: {
        recipe_id: {
          type: "string",
          description: "The recipe ID or path (e.g. 'recipe.youtube_short.v1', 'recipe.sample_text_pipeline.v1')"
        },
        inputs: {
          type: "object",
          description: "Optional dictionary of input variables to override recipe defaults (e.g. { 'script': 'My custom text' })"
        },
        profile: {
          type: "string",
          description: "Optional profile to select cloud-first vs local-first providers (e.g. 'presets/profiles/local-first.json')"
        },
        overrides: {
          type: "object",
          description: "Optional step-level provider overrides (e.g. { 'voice': 'tts.open_local' })"
        }
      }
    }
  }
];

function handleListCatalog(args = {}) {
  const catalog = getCatalog();
  const domain = args.domain;
  const kind = args.kind || "all";

  const filterByDomain = (list) => {
    if (!domain) return list;
    return list.filter((item) => item.domain === domain || item.id.startsWith(domain));
  };

  const result = {};
  if (kind === "all" || kind === "contracts") {
    result.contracts = domain ? catalog.contracts.filter(c => c.path.includes(`/${domain}/`)) : catalog.contracts;
  }
  if (kind === "all" || kind === "providers") {
    result.providers = filterByDomain(catalog.providers);
  }
  if (kind === "all" || kind === "recipes") {
    result.recipes = filterByDomain(catalog.recipes);
  }
  if (kind === "all" || kind === "presets") {
    result.presets = domain ? catalog.presets.filter(p => p.path.includes(`/${domain}/`)) : catalog.presets;
  }

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2)
      }
    ]
  };
}

function handleReadSkill(args) {
  if (!args || !args.provider_id) {
    throw new Error("Missing required argument: 'provider_id'");
  }
  const catalog = getCatalog();
  const provider = catalog.providers.find((p) => p.id === args.provider_id);
  if (!provider) {
    throw new Error(`Provider not found in catalog: '${args.provider_id}'`);
  }

  const skillPath = path.join(ROOT_DIR, provider.path, "SKILL.md");
  if (!fs.existsSync(skillPath)) {
    return {
      content: [
        {
          type: "text",
          text: `No SKILL.md found for provider '${args.provider_id}' at ${provider.path}/SKILL.md`
        }
      ]
    };
  }

  const content = fs.readFileSync(skillPath, "utf8");
  return {
    content: [
      {
        type: "text",
        text: content
      }
    ]
  };
}

function handleRunProvider(args) {
  if (!args || !args.provider_id) {
    throw new Error("Missing required argument: 'provider_id'");
  }
  if (!args.input || typeof args.input !== "object") {
    throw new Error("Missing or invalid argument: 'input' must be an object");
  }

  const artifactsDir = path.join(ROOT_DIR, "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });

  const tmpInputPath = path.join(artifactsDir, `mcp_input_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
  fs.writeFileSync(tmpInputPath, JSON.stringify(args.input, null, 2), "utf8");

  try {
    const rawOutput = execFileSync(
      process.execPath,
      [CLI_PATH, "run-provider", args.provider_id, "--input", tmpInputPath],
      { cwd: ROOT_DIR, encoding: "utf8" }
    );

    const jsonStart = rawOutput.indexOf("{");
    const jsonEnd = rawOutput.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) {
      return {
        content: [{ type: "text", text: rawOutput }]
      };
    }

    const parsed = JSON.parse(rawOutput.slice(jsonStart, jsonEnd + 1));
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(parsed, null, 2)
        }
      ]
    };
  } finally {
    if (fs.existsSync(tmpInputPath)) {
      try {
        fs.unlinkSync(tmpInputPath);
      } catch (e) {
        // ignore
      }
    }
  }
}

function handleRunRecipe(args) {
  if (!args || !args.recipe_id) {
    throw new Error("Missing required argument: 'recipe_id'");
  }

  const artifactsDir = path.join(ROOT_DIR, "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });

  const cliArgs = [CLI_PATH, "run-recipe", args.recipe_id];
  let tmpInputPath = null;

  if (args.inputs && typeof args.inputs === "object") {
    tmpInputPath = path.join(artifactsDir, `mcp_recipe_input_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
    fs.writeFileSync(tmpInputPath, JSON.stringify(args.inputs, null, 2), "utf8");
    cliArgs.push("--input", tmpInputPath);
  }

  if (args.profile) {
    cliArgs.push("--profile", args.profile);
  }

  if (args.overrides && typeof args.overrides === "object") {
    for (const [step, provider] of Object.entries(args.overrides)) {
      cliArgs.push("--override", `${step}=${provider}`);
    }
  }

  try {
    const rawOutput = execFileSync(process.execPath, cliArgs, {
      cwd: ROOT_DIR,
      encoding: "utf8"
    });

    const jsonStart = rawOutput.indexOf("{");
    const jsonEnd = rawOutput.lastIndexOf("}");
    if (jsonStart === -1 || jsonEnd === -1) {
      return {
        content: [{ type: "text", text: rawOutput }]
      };
    }

    const parsed = JSON.parse(rawOutput.slice(jsonStart, jsonEnd + 1));
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(parsed, null, 2)
        }
      ]
    };
  } finally {
    if (tmpInputPath && fs.existsSync(tmpInputPath)) {
      try {
        fs.unlinkSync(tmpInputPath);
      } catch (e) {
        // ignore
      }
    }
  }
}

function handleToolCall(name, args) {
  switch (name) {
    case "hub_list_catalog":
      return handleListCatalog(args);
    case "hub_read_skill":
      return handleReadSkill(args);
    case "hub_run_provider":
      return handleRunProvider(args);
    case "hub_run_recipe":
      return handleRunRecipe(args);
    default:
      throw new Error(`Unknown tool: '${name}'`);
  }
}

function processMessage(message) {
  if (!message || typeof message !== "object") return;
  const { id, method, params } = message;

  logDebug(`Received RPC method: ${method}, id: ${id}`);

  // Notifications (no response expected)
  if (id === undefined || id === null) {
    if (method === "notifications/initialized") {
      logDebug("Client initialized successfully.");
    }
    return;
  }

  switch (method) {
    case "initialize":
      sendResponse(id, {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: {
            listChanged: false
          }
        },
        serverInfo: {
          name: "capability-hub",
          version: "1.0.0"
        }
      });
      break;

    case "ping":
      sendResponse(id, {});
      break;

    case "tools/list":
      sendResponse(id, { tools: TOOLS });
      break;

    case "tools/call": {
      try {
        const { name, arguments: toolArgs } = params || {};
        const result = handleToolCall(name, toolArgs);
        sendResponse(id, result);
      } catch (err) {
        logDebug(`Error executing tool ${params?.name}:`, err.message);
        sendResponse(id, {
          content: [
            {
              type: "text",
              text: `Error executing tool: ${err.message}`
            }
          ],
          isError: true
        });
      }
      break;
    }

    default:
      sendError(id, -32601, `Method not found: ${method}`);
      break;
  }
}

function startServer() {
  if (process.stdin.isTTY) {
    console.error("Capability Hub MCP Server started in interactive terminal (TTY mode).");
    console.error("This server communicates via JSON-RPC 2.0 over stdin/stdout for AI agents (Antigravity, Claude, Cursor).");
    console.error("To test it automatically, run: node tests/test_mcp_adapter.mjs\n");
  } else {
    logDebug("Starting Capability Hub MCP stdio server...");
  }

  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false,
    crlfDelay: Infinity
  });

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const message = JSON.parse(trimmed);
      processMessage(message);
    } catch (err) {
      logDebug("Malformed JSON received on stdin:", err.message);
      sendError(null, -32700, "Parse error: invalid JSON");
    }
  });

  rl.on("close", () => {
    logDebug("Stdin closed, exiting.");
    process.exit(0);
  });
}

startServer();
