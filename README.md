# Capability Hub (`capability-hub`)

A domain-agnostic, AI-native monorepo starter for saving **reusable, swappable skills, services, and pipelines** — with `media` (TTS, captions, Remotion) included as one concrete domain alongside `_general` templates you can copy for **any** future service.

## Core Design
1. **`contracts/` (The Interface / "What")** — Versioned JSON Schemas defining inputs & outputs at meaningful artifact boundaries (`tts.synthesize@v1`, `video.render@v1`, `text.transform@v1`, ...). Never tied to a vendor or framework.
2. **`providers/` (The Stack / "How")** — Swappable implementations in **isolated environments** (`uv` for Python, `pnpm` for Node, or Docker when system/CUDA deps matter). Each provider ships with:
   - `module.json` — machine-readable stack, OS/hardware targets, auth env vars, cost/latency, swap notes
   - `run.py` or `index.mjs` — thin JSON-in / JSON-out CLI entrypoint
   - `SKILL.md` — hard-won craft, tuning tips, failure modes, and when to pick this provider over alternatives
   - `smoke_test/input.json` — fast check to verify the module still works months later
3. **`presets/` (Taste & Routing Profiles)** — Separate creative rules (`documentary-16x9`, `reel-9x16-fastcut`) and runtime routing profiles (`cloud-first`, `local-first`) from adapter code.
4. **`recipes/` (Thin DAGs / "Which order")** — Declarative pipelines connecting capabilities together. Swap any underlying stack with a 1-line profile change or `--override`.

> **Why JSON manifests instead of YAML?** Zero parser dependencies across Python/Node/browsers/OSes, plus built-in editor autocomplete & validation via `$schema`. If you prefer YAML for hand-edited files, add a YAML loader in `hub/cli.mjs` later.

## 3 Invocation Modes (One Core, Zero Duplication)
- **CLI / Scripts:**
  ```bash
  node hub/cli.mjs catalog
  node hub/cli.mjs validate
  node hub/cli.mjs run-provider text.echo --input providers/_general/text-echo/smoke_test/input.json
  node hub/cli.mjs run-recipe recipe.sample_text_pipeline.v1
  # Swap a provider on the fly without editing the recipe:
  node hub/cli.mjs run-recipe recipe.instagram_reel.v1 --profile presets/profiles/local-first.json
  node hub/cli.mjs run-recipe recipe.instagram_reel.v1 --override voice=tts.open_local
  ```
- **Web App / UI (HTTP API):**
  ```bash
  node hub/cli.mjs serve --port 4310
  # GET  /health
  # GET  /catalog
  # POST /providers/:id/run
  # POST /recipes/:id/run   (body: { inputs, profile, overrides })
  ```
- **AI Agents:**
  - Read `AGENTS.md`, `catalog.json`, and the relevant provider's `SKILL.md` to compose or run modules accurately.
  - Wire `hub/mcp_adapter.mjs` with `@modelcontextprotocol/sdk` when you want live MCP tool calls.

## Cloud + Local + Cross-OS Strategy
- Every `module.json` declares `execution_targets` (`cloud-api`, `local-cpu`, `local-gpu-cuda`, `local-gpu-mps`, `container`) and `supported_os`.
- Switch environments globally using `presets/profiles/cloud-first.json` or `presets/profiles/local-first.json`, or per step with `--override stepId=providerId`.
- Pin base machine tools in `mise.toml` (optional), and keep each provider's heavy deps isolated in its own folder (`uv.lock` / `pnpm-lock.yaml`).
- Never commit generated videos, audio renders, `.env` secrets, or model weights — `artifacts/` and model folders stay outside Git.

## How to Add Any New Service / Skill (General Template)
1. **Define or reuse a contract:** Copy `templates/capability.schema.template.json` into `contracts/<domain>/<capability>.v1.json`.
2. **Create a provider:** Copy `templates/provider-python/` or `templates/provider-node/` into `providers/<domain>/<provider-name>/`.
3. **Fill in 4 files:** `module.json`, entrypoint (`run.py` / `index.mjs`), `SKILL.md`, and `smoke_test/input.json`.
4. **Add a recipe (optional):** Copy `templates/recipe.template.json` into `recipes/<domain>/<name>.json`.
5. **Validate & index:** Run `node hub/cli.mjs validate` and `node hub/cli.mjs catalog`.

## What's Runnable Right Now
- `text.echo` and `recipe.sample_text_pipeline.v1` run out of the box with zero installs (Node 20+).
- The `media` providers (`tts.gemini`, `tts.open_local`, `captions.whisper_local`, `render.remotion`) are validated **contract-ready stubs** — drop in your real SDK/model calls and lockfiles when ready.
