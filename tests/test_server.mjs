import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CLI_PATH = path.join(ROOT_DIR, "hub", "cli.mjs");

const port = 4399;
const server = spawn(process.execPath, [CLI_PATH, "serve", "--port", String(port)], {
  cwd: ROOT_DIR,
  stdio: ["ignore", "pipe", "pipe"],
});

server.stdout.on("data", async (d) => {
  const str = d.toString();
  if (str.includes("listening on")) {
    try {
      // 1. GET /health
      const hRes = await fetch(`http://127.0.0.1:${port}/health`);
      const hJson = await hRes.json();
      if (!hJson.ok) throw new Error("Health check failed");
      console.log("Health OK:", hJson);

      // 2. GET /catalog
      const cRes = await fetch(`http://127.0.0.1:${port}/catalog`);
      const cJson = await cRes.json();
      if (!cJson.version) throw new Error("Catalog check failed");
      console.log("Catalog OK: Providers =", cJson.providers.length);

      // 3. POST /providers/text.echo/run
      const pRes = await fetch(`http://127.0.0.1:${port}/providers/text.echo/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "  hello server  ", mode: "uppercase" }),
      });
      const pJson = await pRes.json();
      if (pJson.text !== "  HELLO SERVER  ") {
        throw new Error(`Unexpected provider output: ${JSON.stringify(pJson)}`);
      }
      console.log("Provider run OK:", pJson.text);

      // 4. POST /recipes/recipe.sample_text_pipeline.v1/run
      const rRes = await fetch(`http://127.0.0.1:${port}/recipes/recipe.sample_text_pipeline.v1/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const rJson = await rRes.json();
      if (!rJson.outputs || !rJson.outputs.final_text) {
        throw new Error(`Unexpected recipe output: ${JSON.stringify(rJson)}`);
      }
      console.log("Recipe run OK:", rJson.outputs.final_text);

      // 5. OPTIONS preflight
      const optRes = await fetch(`http://127.0.0.1:${port}/health`, { method: "OPTIONS" });
      if (optRes.status !== 204) throw new Error(`OPTIONS preflight status was ${optRes.status}`);
      console.log("CORS preflight OK (204)");

      console.log("ALL SERVER SMOKE TESTS PASSED!");
    } catch (err) {
      console.error("Test failed:", err);
      process.exitCode = 1;
    } finally {
      server.kill();
    }
  }
});

server.stderr.on("data", (d) => console.error("Server stderr:", d.toString()));
server.on("exit", () => process.exit(process.exitCode || 0));
