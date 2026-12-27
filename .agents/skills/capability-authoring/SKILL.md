---
name: capability-authoring
description: >-
  Use this skill when onboarding, linking, creating, or editing capabilities in capability-hub.
  Covers ingesting external capabilities by folder path or Git repo URL, registering standalone tools
  and composite multi-layer plugins in the Dynamic MCP Gateway, authoring agent-driven markdown recipes,
  setting up zero-token readiness probes, handling failsafe inactive tools, JIT installation, and
  verifying output path decoupling.
---

# Capability Authoring & Onboarding Guide

This skill guides the end-to-end process of adding, linking, creating, or editing capabilities, tools, and composite plugins in `capability-hub`.

---

## Architecture Overview: Dynamic Multi-Layer MCP Gateway

`capability-hub` serves as a **Dynamic Multi-Layer MCP Gateway and Capability Registry**:
1. **First-Class MCP Tools:** Every registered active tool and composite sub-tool is exposed as a distinct first-class tool in MCP `tools/list`.
2. **Multi-Layer / Composite Flattening:** Registering a composite plugin once under `registry/plugins/<id>.json` automatically exposes both the parent workflow (`<id>`) and its constituent sub-tools (`<id>__<sub_tool_id>`) in `tools/list`.
3. **Token-Safe Readiness:** Discovery, server startup, and tool listings perform **zero-cost offline checks only** (file existence, binary in PATH, environment variable key names in `process.env`). It NEVER calls cloud APIs unprompted.
4. **Composite Tool Activation Rule:** A composite parent tool is marked active **only if 100% of its sub-tools are ready**. If any sub-tool lacks prerequisites, the parent is listed under `hub_inactive_tools`.
5. **Failsafe Inactive Registry:** Missing or unconfigured tools do not crash the MCP server. They are grouped under `hub_inactive_tools` with prerequisite details and optional installation commands (`hub_install_tool`).
6. **Token-Protected Testing:** Full E2E smoke tests are strictly user-initiated via CLI (`node hub/cli.mjs test-tool <id>`) or MCP (`hub_test_tool`).
7. **Output Path Decoupling:** Tools write all outputs to the **caller's working directory (`process.cwd()`)** or caller-specified destination. Scratch files use OS temp/cache (`%TEMP%/capability-hub/cache`). The hub repository is never polluted with artifact files.

---

## Workflow 1: Gathering Information & Registering a New Tool

When a user wants to register a new external service, CLI utility, or custom script, use this questionnaire to gather metadata:

| Question | Purpose | Example |
| :--- | :--- | :--- |
| **Tool ID & Name** | Unique alphanumeric + underscore ID | `id: "pdf_extractor"`, `name: "PDF Text Extractor"` |
| **External Source Path** | Where the code/executable lives on host | `source_path: "C:/Utilities/PdfTools"` |
| **CLI Entrypoint** | Command argv template with placeholders | `["python", "{source_path}/extract.py", "--input", "{input}", "--output", "{output}"]` |
| **Input & Output Schema** | JSON Schema for arguments and return data | `input_schema: { "type": "object", "required": ["pdf_path"] }` |
| **Auth Environment Variables** | Required API keys or credentials | `auth_env: ["GEMINI_API_KEY"]` |
| **Optional Install Command** | Command to bootstrap dependencies | `install: { "command": ["uv", "sync"], "guide": "Run uv sync" }` |
| **Readiness Indicators** | Local files or binaries indicating readiness | `readiness: { "files": ["extract.py"], "binaries": ["python"] }` |
| **Smoke Test Payload** | Minimal test payload for explicit testing | `smoke_test: { "input": { "pdf_path": "fixtures/sample.pdf" } }` |

### Standalone Manifest Format (`registry/tools/<id>.json`):
```json
{
  "$schema": "https://capability-hub.local/meta/tool.schema.json",
  "id": "text_echo",
  "name": "Text Echo",
  "description": "Transforms, cleans, or echoes text through uppercase, lowercase, or trim operations.",
  "version": "1.0.0",
  "domain": "text",
  "tags": ["text", "utility"],
  "source_path": "providers/_general/text-echo",
  "entrypoint": {
    "cli": ["node", "index.mjs", "--input", "{input}", "--output", "{output}", "--artifact-dir", "{artifact_dir}"]
  },
  "input_schema": {
    "type": "object",
    "required": ["text"],
    "properties": {
      "text": { "type": "string" },
      "mode": { "type": "string", "enum": ["uppercase", "lowercase", "trim", "echo"], "default": "uppercase" }
    }
  },
  "output_schema": {
    "type": "object",
    "required": ["text"],
    "properties": { "text": { "type": "string" } }
  },
  "install": {
    "command": ["node", "--version"],
    "guide": "Ensure Node.js 20+ is installed"
  },
  "smoke_test": {
    "input": { "text": "hello world", "mode": "uppercase" },
    "cost_warning": "Zero cost (local CPU)."
  }
}
```

---

## Workflow 2: Registering a Composite Multi-Layer Plugin

Use this workflow when registering a suite or multi-step pipeline where agents need access to both the overall workflow and its underlying sub-services (e.g. Documentary Studio + TTS Engine + Caption Aligner + Video Renderer).

### Composite Manifest Format (`registry/plugins/<id>.json`):
```json
{
  "$schema": "https://capability-hub.local/meta/plugin.schema.json",
  "id": "documentary_studio",
  "name": "Documentary Studio",
  "description": "End-to-end documentary video production suite combining narration synthesis, subtitle alignment, and video rendering.",
  "version": "1.0.0",
  "domain": "media",
  "source_path": "providers/media",
  "entrypoint": {
    "cli": ["node", "hub/cli.mjs", "run-recipe", "recipe.media.documentary_studio.v1", "--input", "{input}"]
  },
  "input_schema": {
    "type": "object",
    "required": ["topic"],
    "properties": {
      "topic": { "type": "string" }
    }
  },
  "sub_tools": [
    {
      "id": "tts",
      "name": "Narration TTS Engine",
      "description": "Synthesizes narration speech from script text into an audio file.",
      "source_path": "providers/media/tts-gemini",
      "auth_env": ["GEMINI_API_KEY"],
      "entrypoint": {
        "cli": ["python", "{source_path}/run.py", "--input", "{input}", "--output", "{output}"]
      },
      "input_schema": {
        "type": "object",
        "required": ["text"],
        "properties": { "text": { "type": "string" } }
      },
      "install": { "command": ["uv", "sync"], "guide": "Run uv sync in providers/media/tts-gemini" },
      "smoke_test": {
        "input": { "text": "Testing voice synthesis." },
        "cost_warning": "Incurs Gemini API token usage."
      }
    },
    {
      "id": "captions",
      "name": "Word-Level Caption Aligner",
      "description": "Aligns spoken speech audio into word-level subtitle timestamps JSON.",
      "source_path": "providers/media/captions-whisper-local",
      "entrypoint": {
        "cli": ["python", "{source_path}/run.py", "--input", "{input}", "--output", "{output}"]
      },
      "input_schema": {
        "type": "object",
        "required": ["audio_file"],
        "properties": { "audio_file": { "type": "string" } }
      }
    },
    {
      "id": "render",
      "name": "Remotion Video Renderer",
      "description": "Renders composed video scenes with synchronized audio and subtitles.",
      "source_path": "providers/media/render-remotion",
      "entrypoint": {
        "cli": ["node", "{source_path}/render.mjs", "--input", "{input}", "--output", "{output}"]
      },
      "input_schema": {
        "type": "object",
        "required": ["audio_file", "captions_file"],
        "properties": { "audio_file": { "type": "string" }, "captions_file": { "type": "string" } }
      }
    }
  ]
}
```

### Resulting MCP Tools:
- Parent: `documentary_studio` (only active if `tts`, `captions`, and `render` are all ready)
- Child 1: `documentary_studio__tts`
- Child 2: `documentary_studio__captions`
- Child 3: `documentary_studio__render`

---

## Workflow 3: Verifying & Testing Registered Tools

### 1. Zero-Token Offline Catalog Scan:
```bash
node hub/cli.mjs catalog
```
Inspects manifests, evaluates local file/env readiness, and updates `catalog.json` without making network calls.

### 2. Manifest Validation:
```bash
node hub/cli.mjs validate
```
Validates all tools and plugins against their respective JSON schemas.

### 3. Run Tool via CLI (Outputs in CWD):
```bash
node hub/cli.mjs run-tool <tool-id> --input input.json [--output custom_output.json]
```

### 4. Explicit Token-Safe E2E Test:
```bash
node hub/cli.mjs test-tool <tool-id>
```
Displays cost warnings (if metered API) and executes smoke test.

### 5. Install an Unready Tool:
```bash
node hub/cli.mjs install-tool <tool-id>
```

---

## Workflow 4: Authoring Agent-Driven Recipes (Markdown Workflows)

When an end-to-end workflow is guided by an interactive LLM playbook:
1. Place the playbook in `recipes/<domain>/<name>.recipe.md`.
2. Include YAML frontmatter declaring `required_capabilities`:
   ```yaml
   ---
   id: recipe.media.documentary_studio.v1
   type: agent-driven
   domain: media
   description: Interactive documentary studio orchestrator.
   required_capabilities:
     - id: voice
       capability: tts.synthesize@v1
       preferred_provider: tts.gemini
     - id: captions
       capability: captions.align@v1
       preferred_provider: captions.whisper_local
     - id: render
       capability: video.render@v1
       preferred_provider: render.remotion
   ---
   ```
3. Inspect dynamic capability resolution:
   ```bash
   node hub/cli.mjs resolve-recipe recipe.media.documentary_studio.v1
   ```
4. Execute via CLI or MCP (`hub_resolve_recipe`, `hub_run_recipe`).
