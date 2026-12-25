---
name: text-echo
description: Built-in zero-dependency text transform provider for testing recipes and verifying Capability Hub wiring.
---

# Provider: `text.echo`

## When to use this provider
- Best for verifying new recipes, CLI/HTTP/MCP wiring, and smoke tests without spending API credits.
- Not for real semantic text processing — copy `templates/provider-python` or `templates/provider-node` to add an LLM or parser adapter implementing `text.transform@v1`.

## How to verify
```bash
node hub/cli.mjs run-provider text.echo --input providers/_general/text-echo/smoke_test/input.json
```

## Installation & Environment Setup
Zero external dependencies required. Runs natively on any system with Node.js 20+.
Verification command: `node --version`.
