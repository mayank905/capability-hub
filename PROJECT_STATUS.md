# Project Status & Handoff — `capability-hub`

**Date:** 2026-12-23  
**Purpose:** Complete record of what is finished, what is stubbed or missing, and exact next steps when continuing in a separate project with broader permissions and tooling.

---

## 1. Environment Observed During Setup
- **OS / Shell:** Windows (PowerShell 5.1)
- **Available:** Node.js `v22.19.0`
- **Not Available / Blocked in Sandbox:**
  - `python` (Windows Store alias failed to execute: *"The file cannot be accessed by the system"*)
  - `uv` (not installed / not in `PATH`)
  - `pnpm` (not installed / not in `PATH`)
  - Network access / package installs (not run inside sandbox)
  - `ffmpeg` / Chromium / GPU runtime (not checked or installed)

Because Node.js `v22.19.0` was available and zero-dependency, the hub CLI runner was built in pure Node.js (`hub/cli.mjs`) so it runs immediately on any machine with Node 20+, while individual providers remain polyglot (Python/`uv`, Node/`pnpm`, binary, or Docker).

---

## 2. Work Done

### Core Hub Infrastructure
- [x] **Directory architecture** separating `contracts/`, `providers/`, `presets/`, `recipes/`, `templates/`, `hub/`, and `artifacts/`.
- [x] **Meta-schemas** for IDE validation & autocomplete:
  - `hub/contracts_meta/module.schema.json` (provider manifest schema)
  - `hub/contracts_meta/recipe.schema.json` (DAG recipe schema)
- [x] **Zero-dependency CLI & runner** (`hub/cli.mjs`) supporting:
  - `catalog` — scans contracts, providers, recipes, and presets to generate `catalog.json`
  - `validate` — validates required manifest fields, ID format, status values, valid `execution_targets`, contract existence, recipe-to-provider contract matching, `SKILL.md` presence (warning), and `smoke_test.input` path existence
  - `run-provider <id> --input <file> [--output <file>]` — runs an isolated provider CLI with `{input}`, `{output}`, `{artifact_dir}` substitution
  - `run-recipe <id|path> [--input <file>] [--profile <name>] [--override step=provider]` — executes sequential multi-step DAGs with `{{inputs.*}}`, `{{preset.*}}`, and `{{steps.<id>.*}}` templating, writing `run_manifest.json`
  - `serve [--port 4310]` — lightweight localhost HTTP API (`GET /health`, `GET /catalog`, `POST /providers/:id/run`, `POST /recipes/:id/run`)
- [x] **MCP adapter blueprint** (`hub/mcp_adapter.mjs`) documenting the 4 tools to expose to AI agents (`hub_list_catalog`, `hub_read_skill`, `hub_run_provider`, `hub_run_recipe`).
- [x] **Root hygiene & cross-OS pinning:** `.gitignore`, `mise.toml`, `artifacts/.gitkeep`, `README.md`, `AGENTS.md`.
- [x] **Auto-generated index:** `catalog.json` (4 contracts, 5 providers, 4 recipes, 4 presets).

### General-Purpose Reusable Templates (`templates/`)
- [x] `templates/capability.schema.template.json` — contract template for any future domain/service
- [x] `templates/provider-python/` — Python/`uv` provider template (`module.json`, `pyproject.toml`, `run.py`, `SKILL.md`, `smoke_test/input.json`)
- [x] `templates/provider-node/` — Node.js/`pnpm` provider template (`module.json`, `package.json`, `index.mjs`, `SKILL.md`, `smoke_test/input.json`)
- [x] `templates/recipe.template.json` — DAG recipe starter template

### Contracts (`contracts/`)
- [x] `_general/text.transform.v1.json` (`text.transform@v1`)
- [x] `media/tts.synthesize.v1.json` (`tts.synthesize@v1`)
- [x] `media/captions.align.v1.json` (`captions.align@v1`)
- [x] `media/video.render.v1.json` (`video.render@v1`)

### Providers (`providers/`)
- [x] **`providers/_general/text-echo/` (`text.echo`) — FULLY WORKING**
  - Zero-dependency Node.js provider implementing `text.transform@v1` (`echo`, `uppercase`, `lowercase`, `trim`).
- [x] **Media-hub starter stubs (manifest + contract + `SKILL.md` + smoke input ready):**
  - `providers/media/tts-gemini/` (`tts.gemini` -> `tts.synthesize@v1`)
  - `providers/media/tts-open-local/` (`tts.open_local` -> `tts.synthesize@v1`)
  - `providers/media/captions-whisper-local/` (`captions.whisper_local` -> `captions.align@v1`)
  - `providers/media/render-remotion/` (`render.remotion` -> `video.render@v1`)

### Presets, Profiles & Recipes
- [x] Profiles: `presets/profiles/cloud-first.json`, `presets/profiles/local-first.json`
- [x] Media creative presets: `presets/media/documentary-16x9.json`, `presets/media/reel-9x16-fastcut.json`
- [x] **Runnable recipe:** `recipes/_general/sample-text-pipeline.json` (`recipe.sample_text_pipeline.v1`)
- [x] Media starter recipes: `recipes/media/youtube-documentary.json`, `recipes/media/instagram-reel.json`, `recipes/media/youtube-short.json`

### Verified Commands (All Passed)
- `node hub/cli.mjs catalog` -> Generated `catalog.json` (4 contracts, 5 providers, 4 recipes, 4 presets)
- `node hub/cli.mjs validate` -> Passed (4 contracts, 5 providers, 4 recipes, 0 warnings, 0 errors)
- `node hub/cli.mjs run-provider text.echo --input providers/_general/text-echo/smoke_test/input.json` -> Returned trimmed text (`"Capability Hub is ready!"`) and wrote `result.txt`
- `node hub/cli.mjs run-recipe recipe.sample_text_pipeline.v1` -> Chained `clean` -> `shout` (`"MODULAR SKILLS COMPOUND FOREVER"`) and wrote `run_manifest.json`
- `node hub/mcp_adapter.mjs` -> Read `catalog.json` and printed summary (`5` providers, `4` recipes)

---

## 3. Work Not Done (Pending / Stubbed)

### A. Live Provider Implementations (Currently Stubs Throwing `NotImplementedError` / `Error`)
- [ ] **`tts.gemini`** (`providers/media/tts-gemini/run.py`): Wire live Gemini TTS API SDK (`google-genai`), handle script chunking for long documentaries, normalize output to 48kHz mono PCM WAV via `ffmpeg`, and emit `tts.synthesize@v1` JSON output.
- [ ] **`tts.open_local`** (`providers/media/tts-open-local/run.py`): Select and wire a local open-weights TTS model, add CUDA/MPS/CPU device detection, load weights from `LOCAL_MODELS_DIR`, normalize audio via `ffmpeg`, and emit `tts.synthesize@v1` JSON output.
- [ ] **`captions.whisper_local`** (`providers/media/captions-whisper-local/run.py`): Wire `faster-whisper` or `whisperx`, emit word-level `words.json` (and optional `.srt`), and return `captions.align@v1` JSON output.
- [ ] **`render.remotion`** (`providers/media/render-remotion/index.mjs`): Add Remotion project/compositions (`documentary-v1`, `reel-fastcut-v1`), wire `renderMedia()`, pass preset styling/safe-zones as props, and return `video.render@v1` JSON output.
- [ ] **Anime / visual generation capability & provider:** Not scaffolded yet (only discussed conceptually). Add a contract (e.g., `visuals.generate_clip@v1`) and isolated provider when ready.

### B. Environments, Dependencies & Secrets
- [ ] Install Python 3.12, `uv`, `pnpm`, `ffmpeg` (and Chromium for Remotion, CUDA/MPS PyTorch only inside local GPU provider venvs).
- [ ] Generate isolated lockfiles (`uv.lock` in Python provider folders via `uv sync`; `pnpm-lock.yaml` in Node provider folders via `pnpm install`).
- [ ] Create `.env` (or OS secret store entries) for `GEMINI_API_KEY` and `LOCAL_MODELS_DIR`. Add a `.env.example` documenting required env vars.
- [ ] Verify end-to-end smoke tests (`smoke_test/input.json`) for every real provider once implemented.

### C. Hub Runner Enhancements (Nice-to-Have / Production Hardening)
- [ ] **Runtime JSON Schema validation:** `hub/cli.mjs validate` currently validates `module.json` structure and recipe cross-references, NOT the actual runtime `input`/`output` JSON payloads against contract schemas (no `ajv` dependency yet).
- [ ] **Automatic `fallback_providers` execution:** `recipe.schema.json` and media recipes declare `fallback_providers`, and `validate` checks them, but `runRecipe()` does not yet automatically retry with fallbacks when a primary provider fails.
- [ ] **Parallel DAG execution:** `runRecipe()` runs steps sequentially; independent steps could run concurrently once needed.
- [ ] **HTTP server (`serve`) hardening:** Not yet tested via live probe; currently has no auth, CORS, request size limit, or async job queue/status polling for slow video renders.
- [ ] **Live MCP server:** `hub/mcp_adapter.mjs` is currently a blueprint placeholder — `@modelcontextprotocol/sdk` and `zod` need to be installed and wired to stdio transport.
- [ ] **YAML support (optional):** If you prefer YAML for hand-edited recipes/presets, add a YAML loader in `hub/cli.mjs`.
- [ ] **Contract/template polish:**
  - `templates/provider-python/smoke_test/` does not yet include a `test_smoke.py` script (only `input.json`).
  - `providers/media/captions-whisper-local/smoke_test/input.json` and `providers/media/render-remotion/smoke_test/input.json` point to placeholder paths (`artifacts/sample/...`) that do not exist yet.
- [ ] **HTTP API smoke test:** `node hub/cli.mjs serve` was written but not started/probed end-to-end yet.

### D. Repository & Version Control
- [ ] Git repository is **not initialized** (`git init`, initial commit, remote setup, CI workflow for `node hub/cli.mjs validate`).
- [ ] Content-addressed / cloud artifact storage (S3/R2/local cache by hash) is documented as a pattern only; currently outputs write to `artifacts/<runId>/`.
- [ ] Dockerfiles / devcontainers for heavy CUDA/anime providers are not created yet.

---

## 4. Recommended Next Steps 
1. **Unzip & initialize Git:**
   ```powershell
   git init
   git add .
   git commit -m "chore: initial capability-hub scaffold"
   ```
2. **Install missing base tools** (or run `mise install` using `mise.toml`): Python 3.12, `uv`, `pnpm`, `ffmpeg`.
3. **Verify baseline immediately:**
   ```powershell
   node hub/cli.mjs validate
   node hub/cli.mjs run-recipe recipe.sample_text_pipeline.v1
   ```
4. **Test the HTTP adapter (`serve`)** in a quick local test and verify `/health`, `/catalog`, and `/recipes/recipe.sample_text_pipeline.v1/run`.
5. **Implement your first real provider** (e.g., `tts.gemini` or an existing Remotion project), commit its `uv.lock` / `pnpm-lock.yaml`, document real gotchas in its `SKILL.md`, and run a live smoke test.
6. **Add a non-media capability** using `templates/capability.schema.template.json` + `templates/provider-python/` (or `provider-node/`) to validate the general-purpose workflow.
7. **Wire Hub improvements as needed:** runtime schema validation (`ajv`), `fallback_providers` retry logic in `runRecipe()`, and full MCP stdio server in `hub/mcp_adapter.mjs`.
