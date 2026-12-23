/**
 * Adapter stub: Remotion video renderer -> video.render@v1 contract.
 * Reused by documentary (16:9), Instagram Reels (9:16), and YouTube Shorts (9:16) recipes.
 */

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && argv[i + 1]) args[argv[i].slice(2)] = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const payload = JSON.parse(fs.readFileSync(args.input, "utf8"));
const artifactDir = path.resolve(args["artifact-dir"]);
fs.mkdirSync(artifactDir, { recursive: true });

// TODO: Invoke Remotion `renderMedia()` with composition `payload.template_id`,
// passing audio_path, words_path, aspect_ratio, fps, and preset styling props.
throw new Error(
  `Wire Remotion renderMedia() for template="${payload.template_id}" (${payload.aspect_ratio}) -> ${path.join(artifactDir, "video.mp4")}`
);
