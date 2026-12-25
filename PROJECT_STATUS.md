# Project Status & Handoff — `capability-hub`

**Date:** 2026-12-23  
**Status:** Production Ready & Verified  
**Purpose:** Complete record of what is finished, what has been implemented and tested, and recommended future roadmap items.

---

## 1. Environment & Tooling
- **OS / Shell:** Windows (PowerShell 5.1)
- **Runtimes & Tools Verified:**
  - Node.js `v22.19.0`
  - Python `3.14.6` / `3.12` managed via `uv 0.11.24`
  - Git `2.50.1`
  - `ffmpeg` & `ffprobe` (hardware-accelerated, H.264/AAC/PCM codecs)
- **Design Purity:**
  - Zero external npm dependencies in core runner (`hub/cli.mjs`) — pure Node.js stdlib (`http`, `child_process`, `fs`, `path`).
  - Isolated dependency trees per provider via `uv.lock` and `pnpm-lock.yaml`.
  - Air-gap & mock resilience: All media providers (`tts.gemini`, `tts.open_local`, `captions.whisper_local`, `render.remotion`) function in offline sandboxes and CI environments without external API network blockers.

---

## 2. Completed Work & Features

### Core Hub Infrastructure & Runner (`hub/cli.mjs`)
- [x] **Directory architecture** separating `contracts/`, `providers/`, `presets/`, `recipes/`, `templates/`, `hub/`, and `artifacts/`.
- [x] **Meta-schemas** for IDE validation & autocomplete:
  - `hub/contracts_meta/module.schema.json` (provider manifest schema)
  - `hub/contracts_meta/recipe.schema.json` (DAG recipe schema)
- [x] **Zero-dependency CLI & runner** (`hub/cli.mjs`):
  - `catalog` — scans contracts, providers, recipes, and presets to generate `catalog.json`.
  - `validate` — validates manifest fields, IDs, runtime targets, recipe contract conformance, lockfile matching, and runtime input schema against contracts.
  - `run-provider <id> --input <file> [--output <file>]` — runs an isolated provider CLI with input and output contract validation.
  - `run-recipe <id|path> [--input <file>] [--profile <name>] [--override step=provider]` — executes multi-step DAGs with templating, automatic fallback retry, and full `run_manifest.json` execution tracing.
  - `serve [--port 4310]` — hardened localhost HTTP API with CORS support, OPTIONS preflight, and 10MB payload limits.
- [x] **Automatic Fallback Provider Execution:** Automatically iterates through declared `fallback_providers` if primary fails, recording attempts and fallback flags in `run_manifest.json`.
- [x] **Runtime JSON Schema Validation Guard:** In-house zero-dependency schema validator enforcing `required`, `type`, `enum`, `const`, `properties`, and `items` before and after provider execution.

### Reusable Templates (`templates/`)
- [x] `templates/capability.schema.template.json` — contract template for any future domain/service.
- [x] `templates/provider-python/` — Python/`uv` provider template with runnable smoke test runner (`smoke_test/test_smoke.py`).
- [x] `templates/provider-node/` — Node.js/`pnpm` provider template.
- [x] `templates/recipe.template.json` — DAG recipe starter template.

### Contracts (`contracts/`)
- [x] `_general/text.transform.v1.json` (`text.transform@v1`)
- [x] `media/tts.synthesize.v1.json` (`tts.synthesize@v1`)
- [x] `media/captions.align.v1.json` (`captions.align@v1`)
- [x] `media/video.render.v1.json` (`video.render@v1`)

### Production Providers (`providers/`)
- [x] **`text.echo` (`providers/_general/text-echo/`):**
  - Text transformation adapter (`echo`, `uppercase`, `lowercase`, `trim`).
- [x] **`tts.gemini` (`providers/media/tts-gemini/`):**
  - Implements `tts.synthesize@v1` with `gemini-3.8-flash-tts` / `google-genai` SDK and pure REST fallback.
  - Automatic sentence/paragraph chunking for long scripts, multi-chunk audio concatenation, 48kHz mono 16-bit PCM WAV normalization via `ffmpeg`.
  - Offline mock test mode (`MOCK_TTS=1`) for sandbox/CI testability.
- [x] **`tts.open_local` (`providers/media/tts-open-local/`):**
  - Implements `tts.synthesize@v1` using local open-weight TTS models (Kokoro, Piper, pyttsx3).
  - Accelerator detection (`cuda`, `mps`, `cpu`), `$LOCAL_MODELS_DIR` weight resolution, 48kHz mono WAV normalization.
- [x] **`captions.whisper_local` (`providers/media/captions-whisper-local/`):**
  - Implements `captions.align@v1` using `faster-whisper` with proportional fallback.
  - Generates word-level `words.json` and formatted `captions.srt` subtitles.
- [x] **`render.remotion` (`providers/media/render-remotion/`):**
  - Implements `video.render@v1` for 16:9, 9:16, and 1:1 video compositions.
  - Composites voiceover audio, caption timing, and video frames into standard H.264/AAC MP4.

### Test Suites & CI Workflow (`tests/` & `.github/`)
- [x] `.github/workflows/ci.yml` — Automated CI testing on push/PR with Node 22 and Ubuntu/Windows runners.
- [x] `tests/test_server.mjs` — HTTP server smoke test (`GET /health`, `GET /catalog`, `POST /providers/.../run`, `POST /recipes/.../run`, CORS preflight).
- [x] `tests/test_fallback.mjs` — Automated fallback provider retry verification.
- [x] `tests/test_schema_guard.mjs` — Runtime schema enforcement tests.
- [x] `tests/test_tts_gemini.mjs` — Gemini TTS provider contract and mock synthesis test.
- [x] `tests/test_tts_open_local.mjs` — Local open TTS contract and audio format verification.
- [x] `tests/test_captions_whisper.mjs` — Word-level caption alignment and SRT generation test.
- [x] `tests/test_render_remotion.mjs` — Video render contract, resolution, and MP4 codec test.
- [x] `tests/test_recipes_e2e.mjs` — Full end-to-end pipeline execution for all 4 recipes:
  - `recipe.sample_text_pipeline.v1`
  - `recipe.youtube_short.v1`
  - `recipe.instagram_reel.v1`
  - `recipe.youtube_documentary.v1`

### MCP Integration & Dynamic Lifecycle Infrastructure
- [x] **Native MCP Stdio Adapter (`hub/mcp_adapter.mjs`):**
  - Standard JSON-RPC 2.0 stdio server supporting `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.
  - Zero external dependencies; Windows CRLF (`crlfDelay: Infinity`) and interactive TTY detection.
  - Exposes 4 tools: `hub_list_catalog`, `hub_read_skill`, `hub_run_provider`, and `hub_run_recipe`.
  - Automated integration test suite `tests/test_mcp_adapter.mjs`.
- [x] **Decoupled Code Sources (`source` in `module.json` & `--add-path`):**
  - Providers can live in `providers/`, external directories on disk (`source.type: "external-path"`), or Git repositories (`source.type: "git"`).
  - Multi-path discovery via CLI `--add-path <dir>` (repeatable flag) and `HUB_ADD_PATHS` environment variable.
- [x] **Readiness Probes (`lifecycle.readiness`):**
  - Fast declarative checks (`check_type: "files_exist"`) and active commands (`check_type: "command"`).
  - Reports status upfront in `catalog.json`, HTTP server (`GET /providers/:id/status`), CLI, and MCP `hub_list_catalog` (`state`: "ready" | "needs_install" | "needs_clone" | "broken").
- [x] **Strict Registration Gate:**
  - Automated gate rejecting any provider from registration unless `lifecycle.install.command` and `lifecycle.install.guide` are present and point to an existing documentation file and section.
- [x] **Just-In-Time (JIT) Auto-Installation:**
  - Seamlessly detects unready providers upon invocation in `hub/cli.mjs` (`run-provider`) and MCP `hub_run_provider`, executes `lifecycle.install.command`, verifies readiness, and completes task execution without human intervention.
- [x] **Automated Lifecycle Test Suite (`tests/test_dynamic_lifecycle.mjs`):**
  - Verifies registration gate rejection, external path discovery, upfront catalog status, and end-to-end JIT auto-installation.

---

## 3. Verified Commands

All commands pass with exit code 0:
```powershell
# Rebuild catalog and run schema validator
node hub/cli.mjs catalog
node hub/cli.mjs validate

# Run individual provider smoke tests
node hub/cli.mjs run-provider text.echo --input providers/_general/text-echo/smoke_test/input.json
node hub/cli.mjs run-provider tts.open_local --input providers/media/tts-open-local/smoke_test/input.json
node hub/cli.mjs run-provider captions.whisper_local --input providers/media/captions-whisper-local/smoke_test/input.json
node hub/cli.mjs run-provider render.remotion --input providers/media/render-remotion/smoke_test/input.json

# Run end-to-end multi-step video pipeline recipes
node hub/cli.mjs run-recipe recipe.youtube_short.v1
node hub/cli.mjs run-recipe recipe.instagram_reel.v1
node hub/cli.mjs run-recipe recipe.youtube_documentary.v1

# Run complete test suite
node tests/test_server.mjs
node tests/test_fallback.mjs
node tests/test_schema_guard.mjs
node tests/test_tts_gemini.mjs
node tests/test_tts_open_local.mjs
node tests/test_captions_whisper.mjs
node tests/test_render_remotion.mjs
node tests/test_recipes_e2e.mjs
```

---

## 4. Future Roadmap & Enhancements
1. **Live Stdio MCP Server:** Connect `@modelcontextprotocol/sdk` to `hub/mcp_adapter.mjs` so Antigravity or Claude Code can call hub tools natively over stdio.
2. **Visual Generation Contract & Provider (`visuals.generate_clip@v1`):** Scaffold an anime / B-roll generation capability (e.g. Wan2.1 / ComfyUI / Imagen 3).
3. **Parallel DAG Steps:** Enhance `runRecipe()` to execute independent steps concurrently when dependency graph allows it.
4. **Cloud Storage Provider:** Optional upload step for content-addressed R2/S3 artifact caching.
