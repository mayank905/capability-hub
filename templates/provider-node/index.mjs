/**
 * General-purpose Node.js provider entrypoint template.
 *
 * Contract rule:
 * - Read JSON input from --input
 * - Write generated files inside --artifact-dir
 * - Write JSON output (matching the implemented capability contract) to --output
 */

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && argv[i + 1]) {
      args[argv[i].slice(2)] = argv[++i];
    }
  }
  return args;
}

async function execute(payload, artifactDir) {
  const started = Date.now();
  fs.mkdirSync(artifactDir, { recursive: true });

  // TODO: Replace with your real library/API call (e.g., Remotion render, Playwright, SDK).
  return {
    echo: payload,
    provider_meta: {
      provider_id: "namespace.node_provider",
      model_or_engine: "replace-me",
      latency_ms: Date.now() - started,
    },
  };
}

const args = parseArgs(process.argv.slice(2));
if (!args.input || !args.output || !args["artifact-dir"]) {
  console.error("Usage: node index.mjs --input <in.json> --output <out.json> --artifact-dir <dir>");
  process.exit(1);
}

const payload = JSON.parse(fs.readFileSync(args.input, "utf8"));
const result = await execute(payload, path.resolve(args["artifact-dir"]));
fs.mkdirSync(path.dirname(args.output), { recursive: true });
fs.writeFileSync(args.output, JSON.stringify(result, null, 2) + "\n", "utf8");
