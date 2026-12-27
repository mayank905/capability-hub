#!/usr/bin/env node
/**
 * Capability Hub CLI & lightweight runner (zero external dependencies, Node 20+).
 *
 * Commands:
 *   node hub/cli.mjs catalog
 *   node hub/cli.mjs validate
 *   node hub/cli.mjs run-provider <provider-id> --input <file.json> [--output <file.json>]
 *   node hub/cli.mjs run-recipe <recipe-id-or-path> [--input <file.json>] [--profile <name-or-path>] [--override stepId=providerId]
 *   node hub/cli.mjs serve [--port 4310]
 */

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { loadRegistry } from "./engine/loader.mjs";
import { runTool } from "./engine/runner.mjs";
import { installTool } from "./engine/installer.mjs";
import { testToolE2E } from "./engine/tester.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const DIRS = {
  contracts: path.join(ROOT, "contracts"),
  providers: path.join(ROOT, "providers"),
  recipes: path.join(ROOT, "recipes"),
  presets: path.join(ROOT, "presets"),
  artifacts: path.join(ROOT, "artifacts"),
  catalog: path.join(ROOT, "catalog.json"),
};

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function rel(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join("/");
}

function walkFiles(dir, matcher, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".venv" || entry.name === "__pycache__") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, matcher, results);
    } else if (matcher(entry.name, full)) {
      results.push(full);
    }
  }
  return results.sort();
}

function parseSimpleYaml(yamlText) {
  const rawLines = yamlText.split("\n");
  const lines = [];
  for (const l of rawLines) {
    const trimmed = l.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = l.search(/\S/);
    lines.push({ indent, text: trimmed });
  }

  function parseVal(v) {
    v = v.trim();
    if (v === "true") return true;
    if (v === "false") return false;
    if (v === "null" || v === "~") return null;
    if (/^-?\d+$/.test(v)) return parseInt(v, 10);
    if (/^-?\d+\.\d+$/.test(v)) return parseFloat(v);
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      return v.slice(1, -1);
    }
    if (v.startsWith("[") && v.endsWith("]")) {
      const inner = v.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(",").map((s) => parseVal(s.trim()));
    }
    return v;
  }

  const root = {};
  let currentKey = null;
  let currentList = null;
  let currentListItem = null;
  let listIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const { indent, text } = lines[i];

    if (indent === 0) {
      currentList = null;
      currentListItem = null;
      listIndent = -1;
      const colonIdx = text.indexOf(":");
      if (colonIdx !== -1) {
        const k = text.slice(0, colonIdx).trim();
        const v = text.slice(colonIdx + 1).trim();
        if (v === "") {
          currentKey = k;
          root[k] = {};
        } else {
          currentKey = null;
          root[k] = parseVal(v);
        }
      }
      continue;
    }

    if (currentKey) {
      if (text.startsWith("- ")) {
        if (!Array.isArray(root[currentKey])) {
          root[currentKey] = [];
        }
        currentList = root[currentKey];
        listIndent = indent;
        const itemBody = text.slice(2).trim();
        const colonIdx = itemBody.indexOf(":");
        if (colonIdx !== -1) {
          const k = itemBody.slice(0, colonIdx).trim();
          const v = itemBody.slice(colonIdx + 1).trim();
          currentListItem = { [k]: parseVal(v) };
          currentList.push(currentListItem);
        } else {
          currentListItem = null;
          currentList.push(parseVal(itemBody));
        }
        continue;
      }

      if (currentListItem && indent > listIndent) {
        const colonIdx = text.indexOf(":");
        if (colonIdx !== -1) {
          const k = text.slice(0, colonIdx).trim();
          const v = text.slice(colonIdx + 1).trim();
          currentListItem[k] = parseVal(v);
          continue;
        }
      }

      const colonIdx = text.indexOf(":");
      if (colonIdx !== -1) {
        if (!root[currentKey] || typeof root[currentKey] !== "object" || Array.isArray(root[currentKey])) {
          root[currentKey] = {};
        }
        const k = text.slice(0, colonIdx).trim();
        const v = text.slice(colonIdx + 1).trim();
        root[currentKey][k] = parseVal(v);
        continue;
      }
    }
  }

  return root;
}

function parseMarkdownRecipe(rawText) {
  const normalized = rawText.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: {}, instructions: rawText };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return { frontmatter: {}, instructions: rawText };
  }
  const yamlText = normalized.slice(4, endIdx);
  const instructions = normalized.slice(endIdx + 5).trim();
  const frontmatter = parseSimpleYaml(yamlText);
  return { frontmatter, instructions };
}

function resolveCodeDir(prov) {
  const source = prov.manifest.source;
  if (!source || source.type === "local") {
    const loc = source?.location || ".";
    if (loc === "." || loc === "./") return prov.dir;
    if (fs.existsSync(path.resolve(prov.dir, loc))) {
      return path.resolve(prov.dir, loc);
    }
    if (fs.existsSync(path.resolve(ROOT, loc))) {
      return path.resolve(ROOT, loc);
    }
    return path.resolve(prov.dir, loc);
  }
  if (source.type === "external-path") {
    if (!source.location) {
      throw new Error(`Provider ${prov.id} specifies source.type="external-path" but is missing source.location`);
    }
    return path.isAbsolute(source.location)
      ? path.resolve(source.location)
      : path.resolve(prov.dir, source.location);
  }
  if (source.type === "git") {
    return path.join(DIRS.artifacts, "cache", "sources", prov.id.replace(/[^a-z0-9_-]/gi, "_"));
  }
  return prov.dir;
}

function checkProviderReadiness(prov) {
  let codeDir;
  try {
    codeDir = resolveCodeDir(prov);
  } catch (err) {
    return {
      state: "broken",
      is_ready: false,
      reason: err.message,
      guide: prov.manifest.lifecycle?.install?.guide,
    };
  }

  const source = prov.manifest.source;
  const lifecycle = prov.manifest.lifecycle;

  // 1. Check source availability
  if (source?.type === "git") {
    if (!fs.existsSync(codeDir) || !fs.existsSync(path.join(codeDir, ".git"))) {
      return {
        state: "needs_clone",
        is_ready: false,
        reason: "Git repository not yet cloned",
        estimated_duration: lifecycle?.install?.estimated_duration || "~1m",
        guide: lifecycle?.install?.guide,
      };
    }
  } else if (source?.type === "external-path") {
    if (!fs.existsSync(codeDir)) {
      return {
        state: "broken",
        is_ready: false,
        reason: `External code directory does not exist: ${codeDir}`,
        guide: lifecycle?.install?.guide,
      };
    }
  }

  // 2. Check lifecycle readiness
  const readiness = lifecycle?.readiness;
  if (!readiness) {
    if (!fs.existsSync(codeDir)) {
      return {
        state: "broken",
        is_ready: false,
        reason: `Directory does not exist: ${codeDir}`,
      };
    }
    return { state: "ready", is_ready: true };
  }

  if (readiness.check_type === "files_exist") {
    const requiredFiles = readiness.files || [];
    const missing = [];
    for (const f of requiredFiles) {
      if (!fs.existsSync(path.join(codeDir, f))) {
        missing.push(f);
      }
    }
    if (missing.length > 0) {
      return {
        state: "needs_install",
        is_ready: false,
        reason: `Missing required file(s): ${missing.join(", ")}`,
        estimated_duration: lifecycle?.install?.estimated_duration || "~30s",
        guide: lifecycle?.install?.guide,
      };
    }
    return { state: "ready", is_ready: true };
  }

  if (readiness.check_type === "command") {
    if (!Array.isArray(readiness.command) || readiness.command.length === 0) {
      return {
        state: "broken",
        is_ready: false,
        reason: "readiness.check_type is 'command' but readiness.command is empty",
        guide: lifecycle?.install?.guide,
      };
    }
    const cmd = readiness.command[0] === "node" ? process.execPath : readiness.command[0];
    const args = readiness.command.slice(1);
    try {
      const res = spawnSync(cmd, args, {
        cwd: codeDir,
        encoding: "utf8",
        timeout: 5000,
        env: process.env,
      });
      if (res.status === 0) {
        return { state: "ready", is_ready: true };
      }
      return {
        state: "needs_install",
        is_ready: false,
        reason: `Readiness check failed (exit code ${res.status}): ${(res.stderr || res.stdout || "").trim().slice(0, 160)}`,
        estimated_duration: lifecycle?.install?.estimated_duration || "~30s",
        guide: lifecycle?.install?.guide,
      };
    } catch (err) {
      return {
        state: "needs_install",
        is_ready: false,
        reason: `Readiness check execution error: ${err.message}`,
        estimated_duration: lifecycle?.install?.estimated_duration || "~30s",
        guide: lifecycle?.install?.guide,
      };
    }
  }

  return { state: "ready", is_ready: true };
}

function loadHubState(options = {}) {
  const contracts = {};
  for (const file of walkFiles(DIRS.contracts, (name) => name.endsWith(".json"))) {
    const doc = readJson(file);
    const id = doc["x-capability-id"] || doc.title;
    if (id) {
      contracts[id] = { id, path: rel(file), absPath: file, schema: doc };
    }
  }

  const providers = {};
  const registerProviderFile = (file, isExternal = false) => {
    try {
      const manifest = readJson(file);
      const dir = path.dirname(file);
      providers[manifest.id] = {
        id: manifest.id,
        dir,
        relDir: rel(dir),
        manifestPath: rel(file),
        hasSkill: fs.existsSync(path.join(dir, "SKILL.md")),
        manifest,
        isExternal,
      };
    } catch (err) {
      console.warn(`[hub] Failed to load provider manifest ${file}:`, err.message);
    }
  };

  for (const file of walkFiles(DIRS.providers, (name) => name === "module.json")) {
    registerProviderFile(file, false);
  }

  // Load from extra / external directories (--add-path)
  const extraDirs = Array.isArray(options.extraDirs) ? options.extraDirs : [];
  for (const rawDir of extraDirs) {
    const absDir = path.resolve(rawDir);
    if (!fs.existsSync(absDir)) {
      console.warn(`[hub] Specified external directory not found: ${rawDir}`);
      continue;
    }
    const directModule = path.join(absDir, "module.json");
    if (fs.existsSync(directModule)) {
      registerProviderFile(directModule, true);
    } else {
      for (const file of walkFiles(absDir, (name) => name === "module.json")) {
        registerProviderFile(file, true);
      }
    }
  }

  const recipes = {};
  const registerRecipeFile = (file) => {
    try {
      if (file.endsWith(".json")) {
        const doc = readJson(file);
        if (doc.id) {
          doc.type = doc.type || (Array.isArray(doc.steps) ? "dag" : "agent-driven");
          recipes[doc.id] = { id: doc.id, type: doc.type, path: rel(file), absPath: file, recipe: doc };
        }
      } else if (file.endsWith(".md")) {
        const raw = fs.readFileSync(file, "utf8");
        const { frontmatter, instructions } = parseMarkdownRecipe(raw);
        if (frontmatter.id) {
          frontmatter.type = frontmatter.type || "agent-driven";
          frontmatter.instructions = instructions;
          recipes[frontmatter.id] = {
            id: frontmatter.id,
            type: frontmatter.type,
            path: rel(file),
            absPath: file,
            recipe: frontmatter,
          };
        }
      }
    } catch (err) {
      console.warn(`[hub] Failed to load recipe ${file}:`, err.message);
    }
  };

  for (const file of walkFiles(DIRS.recipes, (name) => name.endsWith(".json") || name.endsWith(".md"))) {
    registerRecipeFile(file);
  }

  // Also check extraDirs for recipes (.recipe.json / .recipe.md)
  for (const rawDir of extraDirs) {
    const absDir = path.resolve(rawDir);
    if (!fs.existsSync(absDir)) continue;
    for (const file of walkFiles(absDir, (name) => name.endsWith(".recipe.json") || name.endsWith(".recipe.md") || (name.endsWith(".md") && name.includes("recipe")))) {
      registerRecipeFile(file);
    }
  }

  const presets = {};
  for (const file of walkFiles(DIRS.presets, (name) => name.endsWith(".json"))) {
    const doc = readJson(file);
    const id = doc.id || path.basename(file, ".json");
    presets[id] = { id, path: rel(file), absPath: file, preset: doc };
  }

  return { contracts, providers, recipes, presets };
}

function ensureProviderReady(state, providerId) {
  const prov = state.providers[providerId];
  if (!prov) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  const codeDir = resolveCodeDir(prov);
  let readiness = checkProviderReadiness(prov);

  if (readiness.is_ready) return readiness;

  if (readiness.state === "needs_clone") {
    console.error(
      `[hub] Provider "${providerId}" source not found. Cloning repository from ${prov.manifest.source.repository}...`
    );
    fs.mkdirSync(path.dirname(codeDir), { recursive: true });
    const cloneRes = spawnSync("git", ["clone", prov.manifest.source.repository, codeDir], {
      encoding: "utf8",
      env: process.env,
    });
    if (cloneRes.status !== 0) {
      throw new Error(
        `Failed to clone git source for provider ${providerId}:\n${cloneRes.stderr || cloneRes.stdout}`
      );
    }
    readiness = checkProviderReadiness(prov);
  }

  if (readiness.state === "needs_install") {
    const installCmd = prov.manifest.lifecycle?.install?.command;
    if (!installCmd || !Array.isArray(installCmd) || installCmd.length === 0) {
      throw new Error(`Provider ${providerId} is not installed and has no install command defined.`);
    }
    console.error(
      `[hub] Provider "${providerId}" is not ready (${readiness.reason}). Triggering JIT installation: "${installCmd.join(" ")}" (est: ${readiness.estimated_duration || "unknown"})...`
    );
    const execCmd = installCmd[0] === "node" ? process.execPath : installCmd[0];
    const execArgs = installCmd.slice(1);
    const installRes = spawnSync(execCmd, execArgs, {
      cwd: codeDir,
      encoding: "utf8",
      env: process.env,
    });
    if (installRes.status !== 0) {
      throw new Error(
        `JIT installation failed for provider "${providerId}" (exit code ${installRes.status}):\n${installRes.stderr || installRes.stdout}`
      );
    }
    console.error(`[hub] Provider "${providerId}" JIT installation completed successfully.`);
    readiness = checkProviderReadiness(prov);
    if (!readiness.is_ready) {
      throw new Error(
        `Provider "${providerId}" was installed but remains unready: ${readiness.reason}`
      );
    }
  } else if (readiness.state === "broken") {
    throw new Error(`Provider "${providerId}" cannot be run: ${readiness.reason}`);
  }

  return readiness;
}

function resolveProfile(state, ref) {
  if (!ref) return null;
  if (state.presets[ref]) return state.presets[ref].preset;
  const fromRoot = path.join(ROOT, ref);
  if (fs.existsSync(fromRoot)) return readJson(fromRoot);
  const abs = path.resolve(ref);
  if (fs.existsSync(abs)) return readJson(abs);
  throw new Error(`Unknown profile: ${ref}`);
}

function resolveRecipeCapabilities(recipe, state, opts = {}) {
  const profile = resolveProfile(state, opts.profile || recipe.profile);
  const overrides = opts.overrides || {};
  const autoInstall = opts.autoInstall !== false && recipe.allow_jit_install !== false;

  const resolved = {};
  const missing = [];
  const unready = [];

  const requiredList = recipe.required_capabilities || [];
  for (const req of requiredList) {
    const capId = req.id;
    const contractId = req.capability;

    let chosenProvId = null;
    let resolutionSource = null;

    // 1. User / CLI Override (by alias id or capability contract id)
    if (overrides[capId]) {
      chosenProvId = overrides[capId];
      resolutionSource = "user-override";
    } else if (overrides[contractId]) {
      chosenProvId = overrides[contractId];
      resolutionSource = "user-override";
    }

    // 2. Profile mapping
    if (!chosenProvId && profile?.providers_by_capability?.[contractId]) {
      chosenProvId = profile.providers_by_capability[contractId];
      resolutionSource = "profile";
    }

    // 3. Preferred provider in recipe
    if (!chosenProvId && req.preferred_provider) {
      if (state.providers[req.preferred_provider]) {
        chosenProvId = req.preferred_provider;
        resolutionSource = "recipe-preferred";
      }
    }

    // 4. Self-search in installed catalog providers
    if (!chosenProvId) {
      const matching = Object.values(state.providers).filter(
        (p) => p.manifest.implements === contractId
      );

      if (matching.length > 0) {
        const readyProv = matching.find((p) => checkProviderReadiness(p).is_ready);
        if (readyProv) {
          chosenProvId = readyProv.id;
          resolutionSource = "self-search";
        } else if (Array.isArray(req.fallback_providers)) {
          const fallbackMatch = req.fallback_providers.find((fb) => state.providers[fb]);
          if (fallbackMatch) {
            chosenProvId = fallbackMatch;
            resolutionSource = "recipe-fallback";
          }
        }
        if (!chosenProvId) {
          chosenProvId = matching[0].id;
          resolutionSource = "self-search";
        }
      }
    }

    // 5. Check resolution result
    if (!chosenProvId || !state.providers[chosenProvId]) {
      missing.push({
        id: capId,
        capability: contractId,
        description: req.description,
        status: "missing",
        reason: `No installed or linked provider implements capability contract "${contractId}"`,
        guidance: `Install or onboard a provider implementing "${contractId}" using templates/ or '--add-path'.`,
      });
      resolved[capId] = {
        id: capId,
        capability: contractId,
        provider: null,
        resolution_source: "unresolved",
        status: "missing",
        is_ready: false,
        description: req.description,
      };
      continue;
    }

    const prov = state.providers[chosenProvId];
    let readiness = checkProviderReadiness(prov);

    if (!readiness.is_ready && autoInstall && (readiness.state === "needs_install" || readiness.state === "needs_clone")) {
      try {
        readiness = ensureProviderReady(state, chosenProvId);
      } catch (err) {
        readiness = { state: "install_failed", is_ready: false, reason: err.message };
      }
    }

    if (!readiness.is_ready) {
      unready.push({
        id: capId,
        capability: contractId,
        provider: chosenProvId,
        status: readiness.state,
        reason: readiness.reason,
        guide: readiness.guide,
      });
    }

    resolved[capId] = {
      id: capId,
      capability: contractId,
      provider: chosenProvId,
      resolution_source: resolutionSource,
      status: readiness.is_ready ? "ready" : readiness.state,
      is_ready: readiness.is_ready,
      description: req.description,
      execution_targets: prov.manifest.execution_targets,
      skill_path: prov.hasSkill ? `${prov.relDir}/SKILL.md` : null,
      source_type: prov.manifest.source?.type || "local",
    };
  }

  const allReady = missing.length === 0 && unready.length === 0;
  return {
    capabilities: resolved,
    all_ready: allReady,
    missing_capabilities: missing,
    unready_capabilities: unready,
  };
}

function buildCatalog(state) {
  return {
    version: "1.0.0",
    generated_at: new Date().toISOString(),
    contracts: Object.values(state.contracts).map((c) => ({
      id: c.id,
      path: c.path,
      description: c.schema.description || "",
    })),
    providers: Object.values(state.providers).map((p) => {
      const readiness = checkProviderReadiness(p);
      return {
        id: p.id,
        domain: p.manifest.domain,
        implements: p.manifest.implements,
        status: p.manifest.status,
        execution_targets: p.manifest.execution_targets,
        cost_profile: p.manifest.stack?.cost_profile,
        latency_class: p.manifest.stack?.latency_class,
        path: p.relDir,
        has_skill: p.hasSkill,
        source_type: p.manifest.source?.type || "local",
        install_status: readiness,
      };
    }),
    recipes: Object.values(state.recipes).map((r) => {
      if (r.type === "agent-driven") {
        const res = resolveRecipeCapabilities(r.recipe, state, { autoInstall: false });
        return {
          id: r.id,
          type: "agent-driven",
          domain: r.recipe.domain,
          description: r.recipe.description || "",
          path: r.path,
          required_capabilities: r.recipe.required_capabilities,
          resolved_capabilities: res.capabilities,
          is_ready: res.all_ready,
          missing_capabilities: res.missing_capabilities,
        };
      }
      return {
        id: r.id,
        type: "dag",
        domain: r.recipe.domain,
        path: r.path,
        steps: r.recipe.steps ? r.recipe.steps.map((s) => s.id) : [],
      };
    }),
    presets: Object.values(state.presets).map((pr) => ({
      id: pr.id,
      kind: pr.preset.kind || "preset",
      path: pr.path,
    })),
    tools: (() => {
      try {
        const reg = loadRegistry(ROOT);
        return reg.allTools.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          is_ready: t.readiness.isReady,
          state: t.readiness.state,
          missing_prerequisites: t.readiness.missingPrereqs,
          is_sub_tool: Boolean(t.is_sub_tool),
          is_composite_parent: Boolean(t.is_composite_parent),
          parent_plugin_id: t.parent_plugin_id || null,
          source_path: t.source_path,
          manifest_path: t.manifest_path ? rel(t.manifest_path) : null,
        }));
      } catch {
        return [];
      }
    })(),
    plugins: (() => {
      try {
        const reg = loadRegistry(ROOT);
        return reg.rawPlugins.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          sub_tools: p.sub_tools.map((st) => `${p.id}__${st.id}`),
          source_path: p.source_path,
        }));
      } catch {
        return [];
      }
    })(),
  };
}

function validateSchema(schema, data, pointer = "") {
  const errors = [];
  if (!schema || typeof schema !== "object") return errors;

  if (schema.const !== undefined && data !== schema.const) {
    errors.push(`${pointer || "/"}: must be constant ${JSON.stringify(schema.const)}`);
  }

  if (schema.enum && !schema.enum.includes(data)) {
    errors.push(`${pointer || "/"}: must be one of [${schema.enum.map((v) => JSON.stringify(v)).join(", ")}]`);
  }

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actualType =
      data === null
        ? "null"
        : Array.isArray(data)
        ? "array"
        : typeof data === "number"
        ? Number.isInteger(data)
          ? "integer"
          : "number"
        : typeof data;

    const matches = types.some((t) => {
      if (t === "number" && actualType === "integer") return true;
      return t === actualType;
    });

    if (!matches) {
      errors.push(`${pointer || "/"}: expected type ${types.join("|")}, got ${actualType}`);
      return errors;
    }
  }

  if (schema.required && typeof data === "object" && data !== null && !Array.isArray(data)) {
    for (const req of schema.required) {
      if (data[req] === undefined) {
        errors.push(`${pointer || "/"}: missing required property "${req}"`);
      }
    }
  }

  if (schema.properties && typeof data === "object" && data !== null && !Array.isArray(data)) {
    for (const [prop, propSchema] of Object.entries(schema.properties)) {
      if (data[prop] !== undefined) {
        errors.push(...validateSchema(propSchema, data[prop], `${pointer}/${prop}`));
      }
    }
  }

  if (schema.items && Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      errors.push(...validateSchema(schema.items, data[i], `${pointer}[${i}]`));
    }
  }

  return errors;
}

function validateHub(state) {
  const errors = [];
  const warnings = [];
  const requiredModuleFields = [
    "id",
    "domain",
    "implements",
    "status",
    "execution_targets",
    "runtime",
    "stack",
    "entrypoint",
  ];
  const validTargets = new Set(["cloud-api", "local-cpu", "local-gpu-cuda", "local-gpu-mps", "container"]);
  const validStatuses = new Set(["active", "experimental", "deprecated"]);

  for (const p of Object.values(state.providers)) {
    const m = p.manifest;
    for (const field of requiredModuleFields) {
      if (m[field] === undefined || m[field] === null) {
        errors.push(`[provider:${p.id || p.manifestPath}] missing required field "${field}"`);
      }
    }
    if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(m.id || "")) {
      errors.push(`[provider:${p.manifestPath}] invalid id format "${m.id}" (expected namespace.name)`);
    }
    if (!validStatuses.has(m.status)) {
      errors.push(`[provider:${p.id}] invalid status "${m.status}"`);
    }
    if (!state.contracts[m.implements]) {
      errors.push(`[provider:${p.id}] implements unknown contract "${m.implements}"`);
    }
    if (Array.isArray(m.execution_targets)) {
      for (const t of m.execution_targets) {
        if (!validTargets.has(t)) {
          errors.push(`[provider:${p.id}] invalid execution_target "${t}"`);
        }
      }
    }
    if (!Array.isArray(m.entrypoint?.cli) || m.entrypoint.cli.length === 0) {
      errors.push(`[provider:${p.id}] entrypoint.cli must be a non-empty string array`);
    }
    if (!p.hasSkill) {
      warnings.push(`[provider:${p.id}] missing SKILL.md (recommended for agent & human reuse)`);
    }

    // Source specification check
    if (m.source) {
      const validSourceTypes = new Set(["local", "external-path", "git"]);
      if (!validSourceTypes.has(m.source.type)) {
        errors.push(`[provider:${p.id}] invalid source.type "${m.source.type}" (must be local, external-path, or git)`);
      }
      if (m.source.type === "external-path" && !m.source.location) {
        errors.push(`[provider:${p.id}] source.type is "external-path" but source.location is missing`);
      }
      if (m.source.type === "git" && !m.source.repository) {
        errors.push(`[provider:${p.id}] source.type is "git" but source.repository is missing`);
      }
    }

    // Strict Registration Gate: lifecycle installation instructions & guidance
    if (!m.lifecycle || typeof m.lifecycle !== "object") {
      errors.push(`[provider:${p.id}] registration gate failed: missing "lifecycle" configuration`);
    } else {
      if (!m.lifecycle.install || !Array.isArray(m.lifecycle.install.command) || m.lifecycle.install.command.length === 0) {
        errors.push(`[provider:${p.id}] registration gate failed: lifecycle.install.command must be a non-empty array`);
      }
      if (!m.lifecycle.install?.guide || typeof m.lifecycle.install.guide !== "string") {
        errors.push(`[provider:${p.id}] registration gate failed: lifecycle.install.guide must specify guidance document or section`);
      } else {
        const [guideFile, section] = m.lifecycle.install.guide.split("#");
        const guideAbsPath = path.resolve(p.dir, guideFile);
        if (!fs.existsSync(guideAbsPath)) {
          errors.push(`[provider:${p.id}] registration gate failed: installation guide file not found: ${guideFile}`);
        } else if (section) {
          const content = fs.readFileSync(guideAbsPath, "utf8");
          const normalizedSection = section.toLowerCase().replace(/[^a-z0-9]/g, "");
          const hasHeading = content.split("\n").some((line) => {
            if (!line.startsWith("#")) return false;
            const headingNorm = line.replace(/^#+/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
            return headingNorm === normalizedSection || headingNorm.includes(normalizedSection);
          });
          if (!hasHeading) {
            errors.push(`[provider:${p.id}] registration gate failed: section "#${section}" not found in ${guideFile}`);
          }
        }
      }
    }

    if (m.smoke_test?.input) {
      const smokePath = path.join(p.dir, m.smoke_test.input);
      if (!fs.existsSync(smokePath)) {
        errors.push(`[provider:${p.id}] smoke_test.input not found: ${m.smoke_test.input}`);
      } else {
        const contract = state.contracts[m.implements];
        if (contract?.schema?.properties?.input) {
          try {
            const smokeData = readJson(smokePath);
            const schemaErrors = validateSchema(contract.schema.properties.input, smokeData, "smoke_test.input");
            for (const se of schemaErrors) {
              errors.push(`[provider:${p.id}] smoke_test.input violates contract "${m.implements}": ${se}`);
            }
          } catch (e) {
            errors.push(`[provider:${p.id}] failed reading smoke_test.input: ${e.message}`);
          }
        }
      }
    }
  }

  for (const r of Object.values(state.recipes)) {
    const doc = r.recipe;
    if (doc.type === "agent-driven") {
      if (!Array.isArray(doc.required_capabilities) || doc.required_capabilities.length === 0) {
        errors.push(`[recipe:${r.id}] required_capabilities must be a non-empty array`);
        continue;
      }
      if (doc.preset && !fs.existsSync(path.join(ROOT, doc.preset))) {
        errors.push(`[recipe:${r.id}] preset file not found: ${doc.preset}`);
      }
      if (doc.profile && !fs.existsSync(path.join(ROOT, doc.profile))) {
        errors.push(`[recipe:${r.id}] profile file not found: ${doc.profile}`);
      }
      for (const req of doc.required_capabilities) {
        if (!req.id) {
          errors.push(`[recipe:${r.id}] required_capability is missing "id" property`);
        }
        if (!req.capability) {
          errors.push(`[recipe:${r.id}] required_capability is missing "capability" contract`);
        } else if (!state.contracts[req.capability]) {
          errors.push(`[recipe:${r.id} capability:${req.id || "?"}] unknown capability contract "${req.capability}"`);
        }
        if (req.preferred_provider) {
          const prov = state.providers[req.preferred_provider];
          if (prov && prov.manifest.implements !== req.capability) {
            errors.push(
              `[recipe:${r.id} capability:${req.id}] preferred_provider "${req.preferred_provider}" implements "${prov.manifest.implements}", expected "${req.capability}"`
            );
          } else if (!prov) {
            warnings.push(
              `[recipe:${r.id} capability:${req.id}] preferred_provider "${req.preferred_provider}" is not currently installed (will rely on self-search or JIT onboarding)`
            );
          }
        }
        for (const fb of req.fallback_providers || []) {
          const prov = state.providers[fb];
          if (prov && prov.manifest.implements !== req.capability) {
            errors.push(
              `[recipe:${r.id} capability:${req.id}] fallback_provider "${fb}" implements "${prov.manifest.implements}", expected "${req.capability}"`
            );
          }
        }
      }
      continue;
    }

    if (!Array.isArray(doc.steps) || doc.steps.length === 0) {
      errors.push(`[recipe:${r.id}] steps must be a non-empty array`);
      continue;
    }
    if (doc.preset && !fs.existsSync(path.join(ROOT, doc.preset))) {
      errors.push(`[recipe:${r.id}] preset file not found: ${doc.preset}`);
    }
    if (doc.profile && !fs.existsSync(path.join(ROOT, doc.profile))) {
      errors.push(`[recipe:${r.id}] profile file not found: ${doc.profile}`);
    }
    for (const step of doc.steps) {
      if (!state.contracts[step.capability]) {
        errors.push(`[recipe:${r.id} step:${step.id}] unknown capability "${step.capability}"`);
      }
      if (step.provider) {
        const prov = state.providers[step.provider];
        if (!prov) {
          errors.push(`[recipe:${r.id} step:${step.id}] unknown provider "${step.provider}"`);
        } else if (prov.manifest.implements !== step.capability) {
          errors.push(
            `[recipe:${r.id} step:${step.id}] provider "${step.provider}" implements "${prov.manifest.implements}", expected "${step.capability}"`
          );
        }
      }
      for (const fb of step.fallback_providers || []) {
        const prov = state.providers[fb];
        if (!prov) {
          errors.push(`[recipe:${r.id} step:${step.id}] unknown fallback provider "${fb}"`);
        } else if (prov.manifest.implements !== step.capability) {
          errors.push(
            `[recipe:${r.id} step:${step.id}] fallback "${fb}" implements "${prov.manifest.implements}", expected "${step.capability}"`
          );
        }
      }
    }
  }

  // Registry tools & plugins validation
  try {
    const reg = loadRegistry(ROOT);
    for (const tool of reg.rawTools) {
      if (!tool.id || !/^[a-z0-9_]+$/.test(tool.id)) {
        errors.push(`[registry:tool:${tool._filePath}] invalid or missing id "${tool.id}"`);
      }
      if (!tool.description) {
        errors.push(`[registry:tool:${tool.id}] missing description`);
      }
      if (!Array.isArray(tool.entrypoint?.cli) || tool.entrypoint.cli.length === 0) {
        errors.push(`[registry:tool:${tool.id}] entrypoint.cli must be a non-empty string array`);
      }
      if (!tool.input_schema || typeof tool.input_schema !== "object") {
        errors.push(`[registry:tool:${tool.id}] input_schema must be a valid schema object`);
      }
    }
    for (const plugin of reg.rawPlugins) {
      if (!plugin.id || !/^[a-z0-9_]+$/.test(plugin.id)) {
        errors.push(`[registry:plugin:${plugin._filePath}] invalid or missing id "${plugin.id}"`);
      }
      if (!plugin.description) {
        errors.push(`[registry:plugin:${plugin.id}] missing description`);
      }
      if (!Array.isArray(plugin.sub_tools) || plugin.sub_tools.length === 0) {
        errors.push(`[registry:plugin:${plugin.id}] sub_tools must be a non-empty array`);
      } else {
        for (const sub of plugin.sub_tools) {
          if (!sub.id || !/^[a-z0-9_]+$/.test(sub.id)) {
            errors.push(`[registry:plugin:${plugin.id}:sub_tool] invalid sub_tool id "${sub.id}"`);
          }
          if (!sub.description) {
            errors.push(`[registry:plugin:${plugin.id}:${sub.id}] missing sub_tool description`);
          }
          if (!Array.isArray(sub.entrypoint?.cli) || sub.entrypoint.cli.length === 0) {
            errors.push(`[registry:plugin:${plugin.id}:${sub.id}] sub_tool entrypoint.cli must be a non-empty array`);
          }
        }
      }
    }
  } catch (err) {
    errors.push(`[registry] Failed loading registry: ${err.message}`);
  }

  return { errors, warnings };
}

function getByPath(obj, dotted) {
  return dotted.split(".").reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function resolveTemplate(value, context) {
  if (typeof value === "string") {
    const exact = value.match(/^\{\{([^}]+)\}\}$/);
    if (exact) {
      return getByPath(context, exact[1].trim());
    }
    return value.replace(/\{\{([^}]+)\}\}/g, (_, expr) => {
      const resolved = getByPath(context, expr.trim());
      return resolved === undefined ? "" : String(resolved);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveTemplate(item, context));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveTemplate(v, context);
    }
    return out;
  }
  return value;
}

function runProvider(state, providerId, inputPayload, opts = {}) {
  const prov = state.providers[providerId];
  if (!prov) {
    throw new Error(`Unknown provider: ${providerId}`);
  }

  const contract = state.contracts[prov.manifest.implements];
  if (contract?.schema?.properties?.input) {
    const inputErrors = validateSchema(contract.schema.properties.input, inputPayload, "input");
    if (inputErrors.length > 0) {
      throw new Error(
        `Provider ${providerId} input failed contract "${prov.manifest.implements}" validation:\n` +
          inputErrors.map((e) => `  * ${e}`).join("\n")
      );
    }
  }

  const codeDir = resolveCodeDir(prov);
  ensureProviderReady(state, providerId);

  const runDir =
    opts.artifactDir || path.join(DIRS.artifacts, `provider-${providerId}-${Date.now()}`);
  fs.mkdirSync(runDir, { recursive: true });

  const inputFile = opts.inputFile || path.join(runDir, "input.json");
  const outputFile = opts.outputFile || path.join(runDir, "output.json");
  if (!opts.inputFile || !fs.existsSync(inputFile)) {
    writeJson(inputFile, inputPayload);
  }

  const rawArgv = prov.manifest.entrypoint.cli.map((token) =>
    token
      .replaceAll("{input}", inputFile)
      .replaceAll("{output}", outputFile)
      .replaceAll("{artifact_dir}", runDir)
  );
  const cmd = rawArgv[0] === "node" ? process.execPath : rawArgv[0];
  const args = rawArgv.slice(1);

  const result = spawnSync(cmd, args, {
    cwd: codeDir,
    encoding: "utf8",
    env: process.env,
  });

  if (result.error) {
    throw new Error(`Failed to execute provider ${providerId} (${cmd}): ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `Provider ${providerId} exited with code ${result.status}\nstderr: ${result.stderr}\nstdout: ${result.stdout}`
    );
  }
  if (!fs.existsSync(outputFile)) {
    throw new Error(`Provider ${providerId} succeeded but did not write output file: ${outputFile}`);
  }

  const output = readJson(outputFile);
  if (contract?.schema?.properties?.output) {
    const outputErrors = validateSchema(contract.schema.properties.output, output, "output");
    if (outputErrors.length > 0) {
      throw new Error(
        `Provider ${providerId} output failed contract "${prov.manifest.implements}" validation:\n` +
          outputErrors.map((e) => `  * ${e}`).join("\n")
      );
    }
  }

  return { output, inputFile, outputFile, artifactDir: runDir };
}

function resolveRecipe(state, ref) {
  if (state.recipes[ref]) return state.recipes[ref];
  const abs = path.resolve(ref);
  if (fs.existsSync(abs)) {
    if (abs.endsWith(".md")) {
      const raw = fs.readFileSync(abs, "utf8");
      const { frontmatter, instructions } = parseMarkdownRecipe(raw);
      return {
        id: frontmatter.id || path.basename(abs, ".md"),
        type: frontmatter.type || "agent-driven",
        path: rel(abs),
        absPath: abs,
        recipe: { ...frontmatter, type: frontmatter.type || "agent-driven", instructions },
      };
    }
    const doc = readJson(abs);
    return {
      id: doc.id || path.basename(abs, ".json"),
      type: doc.type || (Array.isArray(doc.steps) ? "dag" : "agent-driven"),
      path: rel(abs),
      absPath: abs,
      recipe: doc,
    };
  }
  throw new Error(`Unknown recipe: ${ref}`);
}

function runRecipe(state, recipeRef, opts = {}) {
  const entry = resolveRecipe(state, recipeRef);
  const recipe = entry.recipe;
  const profile = resolveProfile(state, opts.profile || recipe.profile);
  const preset = recipe.preset ? readJson(path.join(ROOT, recipe.preset)) : {};
  const inputs = opts.inputs || recipe.inputs || {};
  const overrides = opts.overrides || {};

  // Agent-driven recipe execution & capability resolution
  if (recipe.type === "agent-driven") {
    const resolution = resolveRecipeCapabilities(recipe, state, {
      profile: opts.profile || recipe.profile,
      overrides: opts.overrides,
      autoInstall: opts.autoInstall !== false,
    });

    const runId = `agent_${recipe.id.replace(/[^a-z0-9_-]/gi, "_")}-${Date.now()}`;
    const runDir = path.join(DIRS.artifacts, runId);
    fs.mkdirSync(runDir, { recursive: true });

    const context = {
      inputs,
      preset,
      profile: profile || {},
      capabilities: resolution.capabilities,
    };

    const resolvedInstructions = resolveTemplate(recipe.instructions || "", context);
    const playbookPath = path.join(runDir, "playbook.md");
    fs.writeFileSync(playbookPath, resolvedInstructions, "utf8");

    const manifest = {
      run_id: runId,
      recipe_id: recipe.id,
      type: "agent-driven",
      domain: recipe.domain,
      description: recipe.description,
      executed_at: new Date().toISOString(),
      ready_for_agent: resolution.all_ready,
      resolved_capabilities: resolution.capabilities,
      missing_capabilities: resolution.missing_capabilities,
      unready_capabilities: resolution.unready_capabilities,
      inputs,
      playbook_path: rel(playbookPath),
      instructions: resolvedInstructions,
    };

    writeJson(path.join(runDir, "agent_manifest.json"), manifest);
    return manifest;
  }

  const runId = `${recipe.id.replace(/[^a-z0-9_-]/gi, "_")}-${Date.now()}`;
  const runDir = path.join(DIRS.artifacts, runId);
  fs.mkdirSync(runDir, { recursive: true });

  const context = { inputs, preset, profile: profile || {}, steps: {} };
  const trace = [];

  for (const step of recipe.steps) {
    let candidateProviders = [];
    if (overrides[step.id]) {
      candidateProviders = [overrides[step.id]];
    } else {
      const primary =
        profile?.providers_by_capability?.[step.capability] ||
        step.provider;
      if (primary) candidateProviders.push(primary);
      if (Array.isArray(step.fallback_providers)) {
        for (const fb of step.fallback_providers) {
          if (!candidateProviders.includes(fb)) {
            candidateProviders.push(fb);
          }
        }
      }
    }

    if (candidateProviders.length === 0) {
      throw new Error(`Recipe ${recipe.id} step "${step.id}" has no provider resolved`);
    }

    const stepInput = resolveTemplate(step.in, context);
    const stepDir = path.join(runDir, step.id);

    let res = null;
    let chosenProvider = null;
    const attempts = [];

    for (const provId of candidateProviders) {
      try {
        res = runProvider(state, provId, stepInput, { artifactDir: stepDir });
        chosenProvider = provId;
        break;
      } catch (err) {
        attempts.push({ provider: provId, error: err.message });
      }
    }

    if (!res) {
      const detail = attempts.map((a) => `  * ${a.provider}: ${a.error}`).join("\n");
      throw new Error(
        `Recipe ${recipe.id} step "${step.id}" failed across all candidate providers (${candidateProviders.join(", ")}):\n${detail}`
      );
    }

    context.steps[step.id] = res.output;
    trace.push({
      step: step.id,
      capability: step.capability,
      provider: chosenProvider,
      fallback_used: chosenProvider !== candidateProviders[0],
      attempts: attempts.length > 0 ? attempts : undefined,
      output_file: rel(res.outputFile),
    });
  }

  const finalOutputs = recipe.outputs ? resolveTemplate(recipe.outputs, context) : context.steps;
  const manifest = {
    run_id: runId,
    recipe_id: recipe.id,
    executed_at: new Date().toISOString(),
    profile: opts.profile || recipe.profile || null,
    overrides,
    trace,
    outputs: finalOutputs,
  };
  writeJson(path.join(runDir, "run_manifest.json"), manifest);
  return manifest;
}

function parseFlags(argv) {
  const positionals = [];
  const flags = { override: {}, addPath: [] };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === "--override" && argv[i + 1]) {
      const [k, v] = argv[++i].split("=");
      flags.override[k] = v;
    } else if (tok === "--add-path" && argv[i + 1]) {
      flags.addPath.push(argv[++i]);
    } else if (tok.startsWith("--add-path=")) {
      flags.addPath.push(tok.split("=")[1]);
    } else if (tok.startsWith("--") && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      flags[tok.slice(2)] = argv[++i];
    } else if (tok.startsWith("--")) {
      flags[tok.slice(2)] = true;
    } else {
      positionals.push(tok);
    }
  }
  return { positionals, flags };
}

function startServer(state, port) {
  const server = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type, authorization",
      });
      res.end(JSON.stringify(body, null, 2));
    };

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type, authorization",
      });
      return res.end();
    }

    const url = new URL(req.url, `http://127.0.0.1:${port}`);

    if (req.method === "GET" && url.pathname === "/health") {
      return send(200, { ok: true, providers: Object.keys(state.providers).length });
    }
    if (req.method === "GET" && url.pathname === "/catalog") {
      return send(200, buildCatalog(state));
    }

    const readBody = (maxBytes = 10 * 1024 * 1024) =>
      new Promise((resolve, reject) => {
        let data = "";
        let bytes = 0;
        req.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > maxBytes) {
            reject(new Error(`Payload too large (exceeds ${maxBytes} bytes)`));
            req.destroy();
            return;
          }
          data += chunk;
        });
        req.on("end", () => {
          try {
            resolve(data ? JSON.parse(data) : {});
          } catch (err) {
            reject(new Error(`Invalid JSON body: ${err.message}`));
          }
        });
        req.on("error", (err) => reject(err));
      });

    const statusMatch = url.pathname.match(/^\/providers\/([^/]+)\/status$/);
    if (req.method === "GET" && statusMatch) {
      const provId = decodeURIComponent(statusMatch[1]);
      const prov = state.providers[provId];
      if (!prov) return send(404, { error: `Unknown provider: ${provId}` });
      return send(200, checkProviderReadiness(prov));
    }

    const provMatch = url.pathname.match(/^\/providers\/([^/]+)\/run$/);
    if (req.method === "POST" && provMatch) {
      return readBody()
        .then((body) => send(200, runProvider(state, decodeURIComponent(provMatch[1]), body).output))
        .catch((err) => send(400, { error: err.message }));
    }

    const recMatch = url.pathname.match(/^\/recipes\/([^/]+)\/run$/);
    if (req.method === "POST" && recMatch) {
      return readBody()
        .then((body) =>
          send(
            200,
            runRecipe(state, decodeURIComponent(recMatch[1]), {
              inputs: body.inputs,
              profile: body.profile,
              overrides: body.overrides,
            })
          )
        )
        .catch((err) => send(400, { error: err.message }));
    }

    send(404, { error: "Not found" });
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`Capability Hub HTTP adapter listening on http://127.0.0.1:${port}`);
  });
}

// --- main ---
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const [, , command, ...rest] = process.argv;
  const { positionals, flags } = parseFlags(rest);
  const extraDirs = [...flags.addPath];
  if (process.env.HUB_ADD_PATHS) {
    extraDirs.push(...process.env.HUB_ADD_PATHS.split(path.delimiter).map((s) => s.trim()).filter(Boolean));
  }
  const state = loadHubState({ extraDirs });

  try {
    if (command === "catalog") {
      const catalog = buildCatalog(state);
      writeJson(DIRS.catalog, catalog);
      console.log(
        `Generated ${rel(DIRS.catalog)}: ${catalog.contracts.length} contracts, ${catalog.providers.length} providers, ${catalog.recipes.length} recipes, ${catalog.presets.length} presets.`
      );
    } else if (command === "validate") {
      const { errors, warnings } = validateHub(state);
      for (const w of warnings) console.warn("WARN:", w);
      for (const e of errors) console.error("ERROR:", e);
      if (errors.length > 0) {
        console.error(`Validation failed with ${errors.length} error(s).`);
        process.exit(1);
      }
      console.log(
        `Validation passed (${Object.keys(state.contracts).length} contracts, ${Object.keys(state.providers).length} providers, ${Object.keys(state.recipes).length} recipes, ${warnings.length} warning(s)).`
      );
    } else if (command === "run-provider") {
      const providerId = positionals[0];
      if (!providerId || !flags.input) {
        throw new Error("Usage: node hub/cli.mjs run-provider <provider-id> --input <file.json> [--output <file.json>] [--add-path <dir>]");
      }
      const inputPayload = readJson(path.resolve(flags.input));
      const res = runProvider(state, providerId, inputPayload, {
        inputFile: path.resolve(flags.input),
        outputFile: flags.output ? path.resolve(flags.output) : undefined,
      });
      console.log(JSON.stringify(res.output, null, 2));
    } else if (command === "run-recipe") {
      const recipeRef = positionals[0];
      if (!recipeRef) {
        throw new Error(
          "Usage: node hub/cli.mjs run-recipe <recipe-id-or-path> [--input <file.json>] [--profile <name>] [--override step=provider] [--add-path <dir>]"
        );
      }
      const inputs = flags.input ? readJson(path.resolve(flags.input)) : undefined;
      const manifest = runRecipe(state, recipeRef, {
        inputs,
        profile: flags.profile,
        overrides: flags.override,
      });
      console.log(JSON.stringify(manifest, null, 2));
    } else if (command === "resolve-recipe") {
      const recipeRef = positionals[0];
      if (!recipeRef) {
        throw new Error(
          "Usage: node hub/cli.mjs resolve-recipe <recipe-id-or-path> [--profile <name>] [--override step=provider] [--add-path <dir>]"
        );
      }
      const entry = resolveRecipe(state, recipeRef);
      if (entry.recipe.type !== "agent-driven") {
        throw new Error(`Recipe ${entry.id} is not an agent-driven recipe (type: ${entry.recipe.type || "dag"})`);
      }
      const resolution = resolveRecipeCapabilities(entry.recipe, state, {
        profile: flags.profile,
        overrides: flags.override,
        autoInstall: false,
      });
      console.log(JSON.stringify(resolution, null, 2));
    } else if (command === "serve") {
      const port = Number(flags.port || 4310);
      startServer(state, port);
    } else if (command === "run-tool") {
      const toolId = positionals[0];
      if (!toolId || !flags.input) {
        throw new Error("Usage: node hub/cli.mjs run-tool <tool-id> --input <file.json> [--output <file.json>]");
      }
      const registry = loadRegistry(ROOT);
      const tool = registry.allTools.find((t) => t.id === toolId);
      if (!tool) {
        throw new Error(`Tool '${toolId}' not found in registry.`);
      }
      if (!tool.readiness.isReady) {
        throw new Error(`Tool '${toolId}' is inactive. Missing prereqs: ${tool.readiness.missingPrereqs.join("; ")}`);
      }
      const inputPayload = readJson(path.resolve(flags.input));
      const res = runTool(tool, inputPayload, {
        outputPath: flags.output ? path.resolve(flags.output) : undefined,
        callerCwd: process.cwd(),
      });
      if (!res.success) {
        console.error("Execution failed:", res.error);
        if (res.stderr) console.error("Stderr:", res.stderr);
        process.exit(1);
      }
      console.log(JSON.stringify(res.data, null, 2));
    } else if (command === "test-tool") {
      const toolId = positionals[0];
      if (!toolId) {
        throw new Error("Usage: node hub/cli.mjs test-tool <tool-id> [--input <file.json>]");
      }
      const customInput = flags.input ? readJson(path.resolve(flags.input)) : undefined;
      const res = testToolE2E(toolId, ROOT, { customInput, callerCwd: process.cwd() });
      console.log(JSON.stringify(res, null, 2));
      if (!res.success) process.exit(1);
    } else if (command === "install-tool") {
      const toolId = positionals[0];
      if (!toolId) {
        throw new Error("Usage: node hub/cli.mjs install-tool <tool-id>");
      }
      const res = installTool(toolId, ROOT);
      console.log(JSON.stringify(res, null, 2));
      if (!res.success) process.exit(1);
    } else {
      console.log(`Capability Hub CLI

Commands:
  catalog [--add-path <dir>]                      Regenerate catalog.json from manifests
  validate [--add-path <dir>]                     Validate providers, contracts, recipes, tools, and plugins
  run-tool <tool-id> --input <f> [--output <f>]   Run a registered tool or composite sub-tool (outputs to CWD)
  test-tool <tool-id> [--input <f>]               Run explicit E2E smoke test for a tool
  install-tool <tool-id>                          Execute automated install command for tool/plugin
  run-provider <id> --input <f> [--output <f>]    Run a single provider module (legacy)
  run-recipe <id|path> [--input <f>]              Execute a multi-step recipe workflow or resolve agent playbook
  resolve-recipe <id|path>                        Inspect dynamic capability resolution for an agent recipe
  serve [--port 4310]                             Start thin HTTP API wrapper for UIs
`);
    }
  } catch (err) {
    console.error("ERROR:", err.message);
    process.exit(1);
  }
}

export {
  loadHubState,
  buildCatalog,
  validateHub,
  checkProviderReadiness,
  resolveCodeDir,
  ensureProviderReady,
  resolveRecipeCapabilities,
  parseMarkdownRecipe,
  runProvider,
  runRecipe,
  parseFlags,
  startServer,
  DIRS,
  ROOT,
};
