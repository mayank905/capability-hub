#!/usr/bin/env node
/**
 * Dynamic Multi-Layer Model Context Protocol (MCP) Stdio Server for Capability Hub.
 *
 * Implements standard JSON-RPC 2.0 stdio transport (protocol version 2024-11-05).
 * Zero external dependencies — runs directly on native Node.js (v20+).
 *
 * Dynamic Features:
 *   1. Dynamic First-Class MCP Tools: Registered active tools and composite sub-tools
 *      appear directly as individual first-class tools in `tools/list`.
 *   2. Multi-Layer Flattening: Composite plugins expose both the parent workflow
 *      and its constituent sub-tools (<plugin_id> and <plugin_id>__<sub_tool_id>).
 *   3. Zero-Token Readiness: Offline startup and listing (zero API / network calls).
 *   4. Failsafe Inactive Tool Registry: Tools missing on this machine are safely
 *      grouped under `hub_inactive_tools` with installation guides.
 *   5. Safe E2E Testing: Live testing is strictly user-initiated via `hub_test_tool`.
 *   6. Output-Decoupled Runner: Output files are written to caller CWD, never repo artifacts.
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { loadRegistry } from "./engine/loader.mjs";
import { runTool } from "./engine/runner.mjs";
import { installTool } from "./engine/installer.mjs";
import { testToolE2E } from "./engine/tester.mjs";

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

const BUILTIN_TOOLS = [
  {
    name: "hub_inactive_tools",
    description: "Lists all registered tools and composite plugins that are currently inactive or missing dependencies on this machine, including their missing prerequisites and optional installation commands.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Optional filter by domain (e.g. 'media', 'text')"
        }
      }
    }
  },
  {
    name: "hub_install_tool",
    description: "Installs a tool, composite plugin, or sub-tool using its registered automated installation command, and checks whether it is promoted to ready.",
    inputSchema: {
      type: "object",
      required: ["tool_id"],
      properties: {
        tool_id: {
          type: "string",
          description: "The ID of the tool or plugin to install (e.g. 'cloud_transcriber' or 'documentary_studio')"
        }
      }
    }
  },
  {
    name: "hub_test_tool",
    description: "Performs an explicit end-to-end verification smoke test for a tool or composite plugin. WARNING: Incurs token or API costs if the tool uses metered cloud APIs.",
    inputSchema: {
      type: "object",
      required: ["tool_id"],
      properties: {
        tool_id: {
          type: "string",
          description: "The tool ID to test (e.g. 'text_echo' or 'documentary_studio__tts')"
        },
        custom_input: {
          type: "object",
          description: "Optional custom input payload to override smoke test defaults"
        },
        acknowledge_cost: {
          type: "boolean",
          default: true,
          description: "Acknowledge potential metered API costs"
        }
      }
    }
  },
  {
    name: "hub_list_catalog",
    description: "Lists registered capabilities, contracts, providers, recipes, and presets in capability-hub.",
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
    description: "Reads the SKILL.md craft notes, tuning parameters, limits, and operational rules for a chosen provider or tool.",
    inputSchema: {
      type: "object",
      required: ["provider_id"],
      properties: {
        provider_id: {
          type: "string",
          description: "The provider or tool ID as registered in catalog.json"
        }
      }
    }
  },
  {
    name: "hub_run_provider",
    description: "Executes a capability provider by ID with an input JSON payload (legacy provider interface).",
    inputSchema: {
      type: "object",
      required: ["provider_id", "input"],
      properties: {
        provider_id: {
          type: "string",
          description: "The provider ID to execute (e.g. 'text.echo', 'tts.open_local')"
        },
        input: {
          type: "object",
          description: "Input JSON payload"
        }
      }
    }
  },
  {
    name: "hub_run_recipe",
    description: "Executes a workflow recipe or resolves dynamic capability bindings for an agent-driven recipe.",
    inputSchema: {
      type: "object",
      required: ["recipe_id"],
      properties: {
        recipe_id: {
          type: "string",
          description: "The recipe ID or path"
        },
        inputs: {
          type: "object",
          description: "Optional dictionary of input variables"
        },
        profile: {
          type: "string",
          description: "Optional profile to select cloud-first vs local-first providers"
        },
        overrides: {
          type: "object",
          description: "Optional step-level or capability provider overrides"
        }
      }
    }
  },
  {
    name: "hub_resolve_recipe",
    description: "Inspects dynamic capability resolution for an agent-driven recipe without executing it.",
    inputSchema: {
      type: "object",
      required: ["recipe_id"],
      properties: {
        recipe_id: {
          type: "string",
          description: "The recipe ID or path (e.g. 'recipe.media.documentary_studio.v1')"
        },
        profile: {
          type: "string",
          description: "Optional profile to select cloud-first vs local-first providers"
        },
        overrides: {
          type: "object",
          description: "Optional capability provider overrides"
        }
      }
    }
  }
];

/**
 * Returns all active first-class MCP tools plus management/failsafe tools.
 */
function getMcpTools() {
  const registry = loadRegistry(ROOT_DIR);
  const dynamicTools = [];

  for (const tool of registry.activeTools) {
    let suffix = "";
    if (tool.is_sub_tool) {
      suffix = ` [Sub-tool of ${tool.parent_plugin_id}]`;
    } else if (tool.is_composite_parent) {
      suffix = ` [Composite Multi-Layer Plugin: includes ${tool.sub_tool_ids.join(", ")}]`;
    }

    dynamicTools.push({
      name: tool.id,
      description: (tool.description || `Tool ${tool.name}`) + suffix,
      inputSchema: tool.input_schema || { type: "object" }
    });
  }

  return [...dynamicTools, ...BUILTIN_TOOLS];
}

function handleInactiveTools(args = {}) {
  const registry = loadRegistry(ROOT_DIR);
  let inactive = registry.inactiveTools;

  if (args.domain) {
    inactive = inactive.filter((t) => t.domain === args.domain || t.id.startsWith(args.domain));
  }

  const report = inactive.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    state: t.readiness.state,
    missing_prerequisites: t.readiness.missingPrereqs,
    install_command: t.install?.command || null,
    install_guide: t.install?.guide || null,
    is_sub_tool: Boolean(t.is_sub_tool),
    parent_plugin_id: t.parent_plugin_id || null
  }));

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            inactive_tools_count: report.length,
            message: report.length === 0
              ? "All registered tools and plugins are active and ready on this machine!"
              : "The following registered tools/plugins require installation or environment configuration before they can be activated:",
            inactive_tools: report
          },
          null,
          2
        )
      }
    ]
  };
}

function handleInstallTool(args) {
  if (!args || !args.tool_id) {
    throw new Error("Missing required argument: 'tool_id'");
  }

  const result = installTool(args.tool_id, ROOT_DIR);
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2)
      }
    ]
  };
}

function handleTestTool(args) {
  if (!args || !args.tool_id) {
    throw new Error("Missing required argument: 'tool_id'");
  }

  const result = testToolE2E(args.tool_id, ROOT_DIR, {
    customInput: args.custom_input,
    acknowledgeCost: args.acknowledge_cost ?? true
  });

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result, null, 2)
      }
    ]
  };
}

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
  const provider = catalog.providers?.find((p) => p.id === args.provider_id);
  if (provider) {
    const skillPath = path.join(ROOT_DIR, provider.path, "SKILL.md");
    if (fs.existsSync(skillPath)) {
      return {
        content: [{ type: "text", text: fs.readFileSync(skillPath, "utf8") }]
      };
    }
  }

  return {
    content: [
      {
        type: "text",
        text: `No SKILL.md found for '${args.provider_id}'`
      }
    ]
  };
}

function handleRunRecipe(args) {
  if (!args || !args.recipe_id) {
    throw new Error("Missing required argument: 'recipe_id'");
  }

  const cliArgs = [CLI_PATH, "run-recipe", args.recipe_id];
  let tmpInputPath = null;

  if (args.inputs && typeof args.inputs === "object") {
    const cacheDir = path.join(process.env.TEMP || process.env.TMP || "/tmp", "capability-hub", "cache");
    fs.mkdirSync(cacheDir, { recursive: true });
    tmpInputPath = path.join(cacheDir, `mcp_recipe_input_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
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
      content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }]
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

function handleRunProvider(args) {
  if (!args || !args.provider_id) {
    throw new Error("Missing required argument: 'provider_id'");
  }
  if (!args.input || typeof args.input !== "object") {
    throw new Error("Missing or invalid argument: 'input' must be an object");
  }

  const cacheDir = path.join(process.env.TEMP || process.env.TMP || "/tmp", "capability-hub", "cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpInputPath = path.join(cacheDir, `mcp_input_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`);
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

function handleResolveRecipe(args) {
  if (!args || !args.recipe_id) {
    throw new Error("Missing required argument: 'recipe_id'");
  }

  const cliArgs = [CLI_PATH, "resolve-recipe", args.recipe_id];

  if (args.profile) {
    cliArgs.push("--profile", args.profile);
  }

  if (args.overrides && typeof args.overrides === "object") {
    for (const [step, provider] of Object.entries(args.overrides)) {
      cliArgs.push("--override", `${step}=${provider}`);
    }
  }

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
    content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }]
  };
}

function handleToolCall(name, args = {}) {
  // 1. Built-in management & failsafe tools
  switch (name) {
    case "hub_inactive_tools":
      return handleInactiveTools(args);
    case "hub_install_tool":
      return handleInstallTool(args);
    case "hub_test_tool":
      return handleTestTool(args);
    case "hub_list_catalog":
      return handleListCatalog(args);
    case "hub_read_skill":
      return handleReadSkill(args);
    case "hub_run_recipe":
      return handleRunRecipe(args);
    case "hub_resolve_recipe":
      return handleResolveRecipe(args);
    case "hub_run_provider":
      return handleRunProvider(args);
  }

  // 2. Dynamic First-Class Tools
  const registry = loadRegistry(ROOT_DIR);
  const activeTool = registry.activeTools.find((t) => t.id === name);

  if (activeTool) {
    const runResult = runTool(activeTool, args, { callerCwd: process.cwd() });
    if (!runResult.success) {
      throw new Error(`Tool '${name}' execution failed: ${runResult.error}\nStderr: ${runResult.stderr}`);
    }
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(runResult.data, null, 2)
        }
      ]
    };
  }

  // 3. Check if tool is registered but inactive
  const inactiveTool = registry.inactiveTools.find((t) => t.id === name);
  if (inactiveTool) {
    throw new Error(
      `Tool '${name}' is currently INACTIVE on this machine.\n` +
      `Missing prerequisites: ${inactiveTool.readiness.missingPrereqs.join("; ")}\n` +
      `To install, invoke tool 'hub_install_tool' with tool_id='${name}' or see guide: ${inactiveTool.install?.guide || "SKILL.md"}`
    );
  }

  throw new Error(`Unknown tool: '${name}'`);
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
            listChanged: true
          }
        },
        serverInfo: {
          name: "capability-hub",
          version: "2.0.0"
        }
      });
      break;

    case "ping":
      sendResponse(id, {});
      break;

    case "tools/list":
      sendResponse(id, { tools: getMcpTools() });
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
    console.error("Capability Hub Dynamic Multi-Layer MCP Server started in interactive terminal (TTY mode).");
    console.error("This server communicates via JSON-RPC 2.0 over stdin/stdout for AI agents (Antigravity, Claude, Cursor).");
    console.error("To test it automatically, run: node tests/test_gateway_mcp.mjs\n");
  } else {
    logDebug("Starting Capability Hub Dynamic MCP stdio server...");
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
