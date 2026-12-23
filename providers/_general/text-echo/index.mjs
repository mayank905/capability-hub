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

const args = parseArgs(process.argv.slice(2));
const payload = JSON.parse(fs.readFileSync(args.input, "utf8"));
const started = Date.now();

let text = String(payload.text ?? "");
const mode = payload.mode || "echo";
if (mode === "uppercase") text = text.toUpperCase();
else if (mode === "lowercase") text = text.toLowerCase();
else if (mode === "trim") text = text.trim();

const artifactDir = path.resolve(args["artifact-dir"]);
fs.mkdirSync(artifactDir, { recursive: true });
const outFile = path.join(artifactDir, "result.txt");
fs.writeFileSync(outFile, text, "utf8");

const result = {
  text,
  char_count: text.length,
  text_path: outFile,
  provider_meta: {
    provider_id: "text.echo",
    model_or_engine: "node-stdlib",
    mode,
    latency_ms: Date.now() - started,
  },
};

fs.mkdirSync(path.dirname(args.output), { recursive: true });
fs.writeFileSync(args.output, JSON.stringify(result, null, 2) + "\n", "utf8");
