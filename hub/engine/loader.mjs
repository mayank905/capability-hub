/**
 * Registry Loader & Multi-Layer Flattener
 *
 * Scans registry/tools/ and registry/plugins/ (and providers/ for backward compatibility).
 * Flattens composite plugins into parent and child MCP tool definitions.
 * Partitions tools into active (ready for tools/list) and inactive (failsafe report).
 */

import fs from "node:fs";
import path from "node:path";
import { checkReadiness } from "./readiness.mjs";

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    console.error(`[loader] Warning: could not parse JSON at ${filePath}:`, err.message);
    return null;
  }
}

function scanDirForJson(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".json")) {
      results.push(path.join(dirPath, entry.name));
    }
  }
  return results;
}

/**
 * Loads all registered tools and plugins from the registry and providers directories.
 *
 * @param {string} rootDir - capability-hub project root directory
 * @returns {object} { activeTools, inactiveTools, allTools, rawPlugins, rawTools }
 */
export function loadRegistry(rootDir) {
  const toolsDir = path.join(rootDir, "registry", "tools");
  const pluginsDir = path.join(rootDir, "registry", "plugins");
  const providersDir = path.join(rootDir, "providers");

  const rawTools = [];
  const rawPlugins = [];
  const allTools = [];

  // 1. Load Standalone Tools from registry/tools/
  const toolFiles = scanDirForJson(toolsDir);
  for (const filePath of toolFiles) {
    const manifest = readJsonSafe(filePath);
    if (manifest && manifest.id && manifest.entrypoint && manifest.input_schema) {
      manifest._filePath = filePath;
      manifest._kind = "standalone_tool";
      rawTools.push(manifest);

      const readiness = checkReadiness(manifest);
      allTools.push({
        id: manifest.id,
        name: manifest.name || manifest.id,
        description: manifest.description,
        input_schema: manifest.input_schema,
        output_schema: manifest.output_schema || null,
        entrypoint: manifest.entrypoint,
        source_path: manifest.source_path || null,
        auth_env: manifest.auth_env || [],
        install: manifest.install || null,
        smoke_test: manifest.smoke_test || null,
        readiness,
        is_composite: false,
        manifest_path: filePath
      });
    }
  }

  // 2. Load Composite Plugins from registry/plugins/
  const pluginFiles = scanDirForJson(pluginsDir);
  for (const filePath of pluginFiles) {
    const plugin = readJsonSafe(filePath);
    if (plugin && plugin.id && plugin.entrypoint && plugin.sub_tools) {
      plugin._filePath = filePath;
      plugin._kind = "composite_plugin";
      rawPlugins.push(plugin);

      const subToolDescriptors = [];
      let allSubToolsReady = true;
      const subToolMissing = [];

      // Flatten each sub_tool into a first-class MCP tool
      for (const sub of plugin.sub_tools) {
        const subId = `${plugin.id}__${sub.id}`;
        const subReadiness = checkReadiness(sub, plugin.source_path);

        if (!subReadiness.isReady) {
          allSubToolsReady = false;
          subToolMissing.push(`${subId} (${subReadiness.missingPrereqs.join("; ")})`);
        }

        const subToolObj = {
          id: subId,
          name: `${plugin.name || plugin.id} - ${sub.name || sub.id}`,
          description: sub.description,
          input_schema: sub.input_schema,
          output_schema: sub.output_schema || null,
          entrypoint: sub.entrypoint,
          source_path: sub.source_path || plugin.source_path || null,
          auth_env: sub.auth_env || plugin.auth_env || [],
          install: sub.install || plugin.install || null,
          smoke_test: sub.smoke_test || null,
          readiness: subReadiness,
          is_sub_tool: true,
          parent_plugin_id: plugin.id,
          manifest_path: filePath
        };

        subToolDescriptors.push(subToolObj);
        allTools.push(subToolObj);
      }

      // Check parent plugin readiness
      const parentOwnReadiness = checkReadiness(plugin);
      const parentMissing = [...parentOwnReadiness.missingPrereqs];
      if (!allSubToolsReady) {
        parentMissing.push(`Sub-tools not ready: ${subToolMissing.join(", ")}`);
      }

      const parentIsReady = parentOwnReadiness.isReady && allSubToolsReady;
      const parentReadiness = {
        isReady: parentIsReady,
        state: parentIsReady ? "ready" : (parentOwnReadiness.state !== "ready" ? parentOwnReadiness.state : "needs_install"),
        missingPrereqs: parentMissing,
        installCommand: plugin.install?.command || null,
        installGuide: plugin.install?.guide || null,
        sourcePath: plugin.source_path ? path.resolve(plugin.source_path) : null
      };

      allTools.push({
        id: plugin.id,
        name: plugin.name || plugin.id,
        description: plugin.description,
        input_schema: plugin.input_schema,
        output_schema: plugin.output_schema || null,
        entrypoint: plugin.entrypoint,
        source_path: plugin.source_path || null,
        auth_env: plugin.auth_env || [],
        install: plugin.install || null,
        smoke_test: plugin.smoke_test || null,
        readiness: parentReadiness,
        is_composite_parent: true,
        sub_tool_ids: subToolDescriptors.map((st) => st.id),
        manifest_path: filePath
      });
    }
  }

  // 3. Backward Compatibility: Adapt existing providers/ if not already in registry
  if (fs.existsSync(providersDir)) {
    const existingToolIds = new Set(allTools.map((t) => t.id));

    function walkProviders(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const modulePath = path.join(full, "module.json");
          if (fs.existsSync(modulePath)) {
            const mod = readJsonSafe(modulePath);
            if (mod && mod.id && !existingToolIds.has(mod.id.replace(/\./g, "_"))) {
              const adaptedId = mod.id.replace(/\./g, "_");
              const relSource = path.relative(rootDir, full);

              // Find contract input schema
              let inputSchema = { type: "object", description: `Input payload for ${mod.id}` };
              if (mod.implements) {
                const contractFile = path.join(rootDir, "contracts", `${mod.implements.replace("@v", ".v")}.json`);
                if (fs.existsSync(contractFile)) {
                  const contractData = readJsonSafe(contractFile);
                  if (contractData?.input_schema) {
                    inputSchema = contractData.input_schema;
                  }
                }
              }

              // Check readiness
              const readiness = checkReadiness({
                source_path: full,
                auth_env: mod.stack?.auth_env || [],
                readiness: mod.lifecycle?.readiness
              });

              allTools.push({
                id: adaptedId,
                name: mod.id,
                description: mod.description || `Provider ${mod.id} implementing ${mod.implements}`,
                input_schema: inputSchema,
                entrypoint: mod.entrypoint,
                source_path: full,
                auth_env: mod.stack?.auth_env || [],
                install: mod.lifecycle?.install ? { command: mod.lifecycle.install.command, guide: mod.lifecycle.install.guide } : null,
                smoke_test: mod.smoke_test || null,
                readiness,
                is_composite: false,
                legacy_provider_id: mod.id,
                manifest_path: modulePath
              });
            }
          } else {
            walkProviders(full);
          }
        }
      }
    }

    walkProviders(providersDir);
  }

  // Partition into Active vs Inactive
  const activeTools = allTools.filter((t) => t.readiness.isReady);
  const inactiveTools = allTools.filter((t) => !t.readiness.isReady);

  return {
    activeTools,
    inactiveTools,
    allTools,
    rawPlugins,
    rawTools
  };
}
