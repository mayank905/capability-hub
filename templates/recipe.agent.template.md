---
id: recipe.domain.workflow_name.v1
type: agent-driven
domain: _general
description: Agent-driven playbook that orchestrates capabilities via model reasoning, tool invocation, and human-in-the-loop checkpoints.
preset: presets/media/documentary-16x9.json
profile: presets/profiles/cloud-first.json
allow_jit_install: true
inputs:
  topic: "Default research topic or task description"
  target_format: "summary"
required_capabilities:
  - id: primary_tool
    capability: text.transform@v1
    description: Primary capability required by this workflow
    preferred_provider: text.echo
    fallback_providers: []
---

# Agent-Driven Playbook: {{inputs.topic}}

## Workflow Instructions for AI Agent

You are executing an agent-driven recipe within `capability-hub`.
Resolved capability bindings:
- **Primary Tool:** `{{capabilities.primary_tool.provider}}` (contract: `{{capabilities.primary_tool.capability}}`, status: `{{capabilities.primary_tool.status}}`)

### Phase 1: Planning & Setup
1. Review the input parameters:
   - Topic: `{{inputs.topic}}`
   - Target Format: `{{inputs.target_format}}`
2. Validate that all required capabilities are in `ready` status. If any capability requires installation, trigger JIT installation before proceeding.

### Phase 2: Execution
1. Call `hub_run_provider` with `provider_id: "{{capabilities.primary_tool.provider}}"`:
   ```json
   {
     "text": "{{inputs.topic}}",
     "mode": "uppercase"
   }
   ```
2. Inspect the output artifacts and summarize results for the user.

### Phase 3: Quality Check & Hand-off
1. Verify outputs meet the project requirements.
2. Present the final result to the user.
