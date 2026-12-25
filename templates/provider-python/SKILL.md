---
name: namespace-provider-name
description: Short trigger description for AI agents — what capability this implements and when to pick it.
---

# Provider: `namespace.provider_name`

## When to use this provider
- Best for: ...
- Avoid when: ... (point to alternative provider IDs implementing the same contract)

## Execution modes & requirements
- **Target:** `cloud-api` | `local-cpu` | `local-gpu-cuda` | `local-gpu-mps`
- **Env vars:** `EXAMPLE_API_KEY` (never commit secrets)
- **OS caveats:** Note any Windows/macOS/Linux differences or system deps (e.g. `ffmpeg`).

## Installation & Environment Setup
Run `uv sync` to install dependencies into an isolated virtual environment.
```bash
uv sync
```

## Craft & tuning notes (save what you learned!)
- Key parameters that actually change quality: ...
- Golden settings for common scenarios: ...

## Known failure modes & recovery
- Rate limit / timeout behavior: ...
- Output quirks downstream modules must know about: ...

## How to verify
```bash
node hub/cli.mjs run-provider namespace.provider_name --input providers/<domain>/<folder>/smoke_test/input.json
```
