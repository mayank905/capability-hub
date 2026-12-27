/**
 * Tool Installer Engine
 *
 * Runs installation commands for tools or plugins if install commands are defined.
 * Returns updated readiness report after installation attempt.
 */

import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { checkReadiness } from "./readiness.mjs";
import { loadRegistry } from "./loader.mjs";

/**
 * Installs a tool or composite plugin by ID.
 *
 * @param {string} toolId - ID of tool, sub-tool, or plugin
 * @param {string} rootDir - capability-hub root directory
 * @returns {object} { success: boolean, toolId, message, readiness, stdout, stderr }
 */
export function installTool(toolId, rootDir) {
  const registry = loadRegistry(rootDir);
  const tool = registry.allTools.find((t) => t.id === toolId);

  if (!tool) {
    throw new Error(`Tool not found in registry: '${toolId}'`);
  }

  if (!tool.install || !tool.install.command || tool.install.command.length === 0) {
    const guideMsg = tool.install?.guide ? ` See guide: ${tool.install.guide}` : "";
    return {
      success: false,
      toolId,
      message: `Tool '${toolId}' does not declare an automated install command.${guideMsg}`,
      readiness: tool.readiness
    };
  }

  const installCwd = tool.install.cwd
    ? path.resolve(tool.install.cwd)
    : tool.source_path
    ? path.resolve(tool.source_path)
    : process.cwd();

  const [cmd, ...args] = tool.install.command;

  const result = spawnSync(cmd, args, {
    cwd: installCwd,
    env: process.env,
    encoding: "utf8"
  });

  // Re-check readiness after installation
  const updatedReadiness = checkReadiness(tool);

  const success = result.status === 0 && updatedReadiness.isReady;

  return {
    success,
    toolId,
    exitCode: result.status,
    message: success
      ? `Tool '${toolId}' installed and ready!`
      : `Installation process exited with code ${result.status}. Missing prereqs: ${updatedReadiness.missingPrereqs.join("; ")}`,
    readiness: updatedReadiness,
    stdout: result.stdout || "",
    stderr: result.stderr || ""
  };
}
