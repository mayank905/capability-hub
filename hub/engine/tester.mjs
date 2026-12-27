/**
 * Token-Protected E2E Tool Tester
 *
 * CRITICAL TOKEN-SAFETY GUARANTEE:
 * - This tester is ONLY invoked on explicit user command (cli: test-tool, mcp: hub_test_tool).
 * - It is NEVER called automatically on startup, discovery, or tools/list.
 * - Displays cost warnings for cloud API / metered tools.
 */

import { loadRegistry } from "./loader.mjs";
import { runTool } from "./runner.mjs";

/**
 * Runs an explicit E2E verification test for a registered tool or sub-tool.
 *
 * @param {string} toolId - Target tool identifier
 * @param {string} rootDir - capability-hub root directory
 * @param {object} [options]
 * @param {object} [options.customInput] - Override sample input
 * @param {boolean} [options.acknowledgeCost] - Acknowledgment of metered API tokens
 * @returns {object} Test result report
 */
export function testToolE2E(toolId, rootDir, options = {}) {
  const registry = loadRegistry(rootDir);
  const tool = registry.allTools.find((t) => t.id === toolId);

  if (!tool) {
    throw new Error(`Tool not found in registry: '${toolId}'`);
  }

  // Pre-flight check: local prerequisites must be satisfied first
  if (!tool.readiness.isReady) {
    return {
      success: false,
      toolId,
      error: `Tool '${toolId}' is not locally ready: ${tool.readiness.missingPrereqs.join("; ")}`,
      readiness: tool.readiness
    };
  }

  // For composite parent plugins, verify each sub-tool
  if (tool.is_composite_parent && Array.isArray(tool.sub_tool_ids)) {
    const subResults = [];
    let allPassed = true;

    for (const subId of tool.sub_tool_ids) {
      const subRes = testToolE2E(subId, rootDir, options);
      subResults.push(subRes);
      if (!subRes.success) allPassed = false;
    }

    return {
      success: allPassed,
      toolId,
      is_composite: true,
      sub_results: subResults,
      summary: allPassed
        ? `All ${subResults.length} sub-tools of composite plugin '${toolId}' passed E2E tests.`
        : `One or more sub-tools of composite plugin '${toolId}' failed E2E test.`
    };
  }

  // Check smoke test input
  const sampleInput = options.customInput || tool.smoke_test?.input || null;
  if (!sampleInput) {
    return {
      success: false,
      toolId,
      error: `No smoke_test.input defined for tool '${toolId}'. Please provide explicit input JSON.`
    };
  }

  const costWarning = tool.smoke_test?.cost_warning || null;

  // Execute the tool with sample input
  const startTime = Date.now();
  const runResult = runTool(tool, sampleInput, { callerCwd: options.callerCwd || process.cwd() });
  const durationMs = Date.now() - startTime;

  return {
    success: runResult.success,
    toolId,
    durationMs,
    costWarning,
    outputPath: runResult.outputPath,
    outputData: runResult.data,
    error: runResult.error || null,
    stderr: runResult.stderr || null
  };
}
