---
name: capability-authoring
description: >-
  Use this skill when onboarding, linking, creating, or editing capabilities in capability-hub.
  Covers ingesting external capabilities by folder path or Git repo URL, scaffolding new providers
  from scratch, creating contracts, setting up lifecycle readiness probes and JIT installation,
  and validating registration gates.
---

# Capability Authoring & Onboarding Guide

This skill guides the end-to-end process of adding, linking, creating, or editing capabilities in `capability-hub`.

---

## Workflow 1: Ingesting an Existing Capability (Local Path or Git URL)

Use this workflow when the user provides an external folder path or a Git repository link containing an existing capability.

### 1.1 Ingesting by External Local Path
1. **Inspect Code Structure:**
   - Examine the external directory to determine runtime (`node` vs `python`), dependencies (`package.json`, `pyproject.toml`, `requirements.txt`), and entrypoint scripts.
2. **Create / Validate `module.json`:**
   - If `module.json` exists, verify it matches `hub/contracts_meta/module.schema.json`.
   - If `module.json` does not exist, author one referencing the contract it satisfies:
     ```json
     {
       "$schema": "../hub/contracts_meta/module.schema.json",
       "id": "domain.provider_name",
       "domain": "domain_or_general",
       "implements": "capability.contract@v1",
       "description": "Short summary of this capability adapter",
       "status": "active",
       "execution_targets": ["local-cpu"],
       "runtime": { "type": "node", "env_manager": "pnpm" },
       "stack": { "provider": "vendor-or-library", "model_or_engine": "v1" },
       "entrypoint": {
         "cli": ["node", "index.mjs", "--input", "{input}", "--output", "{output}"]
       },
       "source": {
         "type": "external-path",
         "location": "/absolute/path/or/relative/to/manifest"
       },
       "lifecycle": {
         "install": {
           "command": ["pnpm", "install"],
           "estimated_duration": "~30s",
           "guide": "SKILL.md#installation--environment-setup"
         },
         "readiness": {
           "check_type": "files_exist",
           "files": ["node_modules"]
         }
       }
     }
     ```
3. **Satisfy Registration Gate (`SKILL.md`):**
   - Create or update `SKILL.md` inside the manifest directory.
   - You MUST include a heading matching the `lifecycle.install.guide` anchor:
     ```markdown
     ## Installation & Environment Setup
     Describe prerequisite system packages, install commands, and env vars.
     ```
4. **Register and Verify:**
   - Test discovery: `node hub/cli.mjs validate --add-path <path-to-folder>`
   - Rebuild catalog: `node hub/cli.mjs catalog --add-path <path-to-folder>`
   - Test provider execution: `node hub/cli.mjs run-provider <id> --input <input.json> --add-path <path-to-folder>`

---

### 1.2 Ingesting by Git Repository Link
1. Set `"source.type": "git"` and provide `"source.repository": "<git-url>"`.
2. Configure `"lifecycle.install"` with the dependency install command (e.g. `["uv", "sync"]` or `["pnpm", "install"]`).
3. Set `"lifecycle.readiness"` to check for entrypoint files or run a probe command.
4. On invocation (`run-provider`), the hub will automatically clone the repository into `artifacts/cache/sources/<id>` and trigger JIT installation.

---

## Workflow 2: Scaffolding a Capability from Scratch

1. **Pick the Right Contract:**
   - Inspect `catalog.json` or `contracts/` to see if a contract already defines the interface.
   - If a new contract is needed, copy `templates/capability.schema.template.json` to `contracts/<domain>/<name>.v1.json` and declare `input` and `output` JSON schemas.
2. **Scaffold Provider:**
   - Python: copy `templates/provider-python/` to `providers/<domain>/<name>/`.
   - Node.js: copy `templates/provider-node/` to `providers/<domain>/<name>/`.
3. **Implement Adapter:**
   - Keep provider code minimal: accept `--input <file>`, `--output <file>`, and `--artifact-dir <dir>`.
   - Adhere to the **3 Architectural Boundaries**:
     - No vendor specifics in `contracts/`.
     - No creative styling/taste in `providers/` (use `presets/`).
     - Use `recipes/` for workflow composition.
4. **Configure Lifecycle & Craft Notes:**
   - Complete `module.json` with `lifecycle.install` and `lifecycle.readiness`.
   - Complete `SKILL.md` with craft notes, known limits, and `## Installation & Environment Setup`.
5. **Verify and Register:**
   - Run smoke test: `node hub/cli.mjs run-provider <id> --input providers/<domain>/<name>/smoke_test/input.json`
   - Validate hub: `node hub/cli.mjs validate`
   - Update catalog: `node hub/cli.mjs catalog`

---

## Workflow 3: Editing or Upgrading an Existing Capability

1. **Read `SKILL.md` First:**
   - Review operational limits, system dependencies (e.g. `ffmpeg`), and hardware targets (`cuda`, `cpu`, `cloud-api`).
2. **Preserve Isolation:**
   - Never install packages into global environments. Keep dependencies locked inside the provider folder using `uv` or `pnpm`.
3. **Verify Contract Conformance:**
   - Ensure changes do not break the contract's schema expectations for downstream recipes.
4. **Validate & Rebuild:**
   - Run `node hub/cli.mjs validate`
   - Run `node hub/cli.mjs catalog`
   - Run automated test suites: `node tests/test_*.mjs`
