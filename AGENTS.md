# AGENTS.md — Instructions for AI Agents Working in `capability-hub`

When asked to build a new workflow, add a service, register tools, or swap a tech stack inside this repository:

1. **Discover before building:** Read `catalog.json` first (regenerate with `node hub/cli.mjs catalog` if stale). Reuse existing tools, contracts, and providers whenever possible.
2. **Dynamic Multi-Layer MCP Registration:**
   - Register standalone tools in `registry/tools/<id>.json`.
   - Register composite suites in `registry/plugins/<id>.json`. Single registration of a composite plugin automatically flattens both the parent workflow (`<id>`) and its constituent sub-tools (`<id>__<sub_tool_id>`) into first-class MCP tools.
3. **Token-Safe Readiness (Zero Token Waste):**
   - NEVER call cloud APIs or run live E2E tests on server startup or `tools/list`.
   - Readiness checks are strictly local and offline (file existence, binary in PATH, env var key presence).
   - Live E2E smoke tests must only run on explicit user invocation (`node hub/cli.mjs test-tool <id>` or `hub_test_tool`).
4. **Composite Tool Activation Rule:**
   - A composite parent plugin is active ONLY if 100% of its sub-tools are ready. If any sub-tool is missing prerequisites, the parent is listed under `hub_inactive_tools`.
5. **Output Decoupling (Zero Repo Bloat):**
   - Tool execution outputs MUST be written to the caller's working directory (`process.cwd()`) or explicit caller-specified output path, NEVER into `artifacts/` inside the repo root.
   - Scratch / temporary files use OS temp/cache (`%TEMP%/capability-hub/cache`).
6. **Respect the 3 Architectural Boundaries:**
   - Never hardcode vendor-specific details inside `contracts/`.
   - Never hardcode creative taste (aspect ratio, pacing, colors, prompts) inside low-level `providers/` — put those in `presets/`.
   - Express workflow composition in `recipes/` using `{{inputs.*}}`, `{{preset.*}}`, and `{{steps.<id>.*}}`.
7. **Agent-Driven Recipes:** Markdown files represent agent-driven recipes (`recipes/**/*.recipe.md`), NOT capability contracts. They declare `required_capabilities` with YAML frontmatter, dynamically orchestrating installed providers or triggering self-search / JIT installation when required tools are unassigned.
8. **Verify Changes:** Run `node hub/cli.mjs validate`, `node hub/cli.mjs catalog`, and the test suite (`node tests/test_gateway_mcp.mjs`, `node tests/test_registry_engine.mjs`) after making changes.
