/**
 * Minimal MCP adapter blueprint for exposing Capability Hub to AI agents.
 *
 * Why separate?
 * - Providers stay plain CLI/JSON modules (testable, portable, zero MCP coupling).
 * - This thin wrapper lets any MCP-capable agent (Antigravity, Claude Code, Cursor, etc.)
 *   list capabilities/providers and invoke `run-provider` / `run-recipe` directly.
 *
 * Setup (in its own isolated folder/package when you're ready to enable MCP):
 *   pnpm add @modelcontextprotocol/sdk zod
 *
 * Tools to expose:
 *   1. hub_list_catalog   -> reads catalog.json
 *   2. hub_read_skill     -> returns providers/<domain>/<name>/SKILL.md for a chosen provider
 *   3. hub_run_provider   -> shells out to `node hub/cli.mjs run-provider <id> --input <tmp>`
 *   4. hub_run_recipe     -> shells out to `node hub/cli.mjs run-recipe <id> --input <tmp> --profile <p>`
 *
 * Keep this adapter stateless and thin: all contracts, manifests, and execution logic
 * remain in `contracts/`, `providers/`, `recipes/`, and `hub/cli.mjs`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.resolve(__dirname, "..", "catalog.json");

if (!fs.existsSync(CATALOG_PATH)) {
  console.error("catalog.json not found. Run `node hub/cli.mjs catalog` first.");
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      note: "MCP adapter blueprint ready. Install @modelcontextprotocol/sdk to wire stdio transport.",
      catalog_summary: {
        providers: JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")).providers.length,
        recipes: JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8")).recipes.length,
      },
    },
    null,
    2
  )
);
