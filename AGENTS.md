# AGENTS.md — Instructions for AI Agents Working in `capability-hub`

When asked to build a new workflow, add a service, or swap a tech stack inside this repository:

1. **Discover before building:** Read `catalog.json` first (regenerate with `node hub/cli.mjs catalog` if stale). Reuse existing contracts and providers whenever possible.
2. **Read `SKILL.md` before calling or modifying a provider:** Each provider folder contains craft notes, tuning parameters, limits, and OS/hardware requirements.
3. **Respect the 3 boundaries:**
   - Never hardcode vendor-specific details inside `contracts/`.
   - Never hardcode creative taste (aspect ratio, pacing, colors, prompts) inside low-level `providers/` — put those in `presets/`.
   - Express workflow composition in `recipes/` using `{{inputs.*}}`, `{{preset.*}}`, and `{{steps.<id>.*}}`.
4. **Adding a new module:** Always start from `templates/provider-python/` or `templates/provider-node/` and keep dependencies isolated per provider folder (`uv.lock` / `pnpm-lock.yaml`).
5. **Verify changes:** Run `node hub/cli.mjs validate` and `node hub/cli.mjs catalog` after adding or editing any contract, provider, preset, or recipe.
6. **Never commit secrets or large artifacts:** Secrets live in env vars listed in `module.json -> stack.auth_env`; outputs go into `artifacts/` (git-ignored).
7. **Authoring & Onboarding:** Refer to the `.agents/skills/capability-authoring/SKILL.md` skill whenever onboarding external capabilities (by local path or git URL), scaffolding new providers, or editing existing capabilities.

