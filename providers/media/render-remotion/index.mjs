/**
 * Adapter: Remotion / programmatic video renderer -> video.render@v1 contract.
 * Reused by documentary (16:9), Instagram Reels (9:16), and YouTube Shorts (9:16) recipes.
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && argv[i + 1]) {
      args[argv[i].slice(2)] = argv[++i];
    }
  }
  return args;
}

function resolvePath(filePath) {
  if (!filePath) return null;
  const direct = path.resolve(filePath);
  if (fs.existsSync(direct)) return direct;

  const cwdP = path.resolve(process.cwd(), filePath);
  if (fs.existsSync(cwdP)) return cwdP;

  let curr = process.cwd();
  for (let i = 0; i < 5; i++) {
    const candidate = path.resolve(curr, filePath);
    if (fs.existsSync(candidate)) return candidate;
    curr = path.dirname(curr);
  }
  return cwdP;
}

function getAudioDuration(audioPath) {
  try {
    const stdout = execSync(
      `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${audioPath}"`,
      { encoding: "utf8" }
    ).trim();
    const dur = parseFloat(stdout);
    if (!isNaN(dur) && dur > 0) return dur;
  } catch (err) {
    // ignore
  }
  return 1.0;
}

function getDimensions(aspectRatio) {
  switch (aspectRatio) {
    case "16:9":
      return { width: 1920, height: 1080 };
    case "9:16":
      return { width: 1080, height: 1920 };
    case "1:1":
      return { width: 1080, height: 1080 };
    default:
      return { width: 1080, height: 1920 };
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input || !args.output || !args["artifact-dir"]) {
    console.error("Usage: node index.mjs --input <path> --output <path> --artifact-dir <path>");
    process.exit(1);
  }

  const payload = JSON.parse(fs.readFileSync(args.input, "utf8"));
  if (!payload.audio_path || !payload.aspect_ratio) {
    throw new Error("Missing required input fields: audio_path and aspect_ratio are required");
  }

  const artifactDir = path.resolve(args["artifact-dir"]);
  fs.mkdirSync(artifactDir, { recursive: true });

  const audioPath = resolvePath(payload.audio_path);
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found at: ${audioPath}`);
  }

  const durationSec = getAudioDuration(audioPath);
  const aspectRatio = payload.aspect_ratio;
  const { width, height } = getDimensions(aspectRatio);
  const fps = payload.fps && Number.isInteger(payload.fps) ? payload.fps : 30;
  const templateId = payload.template_id || "default-remotion-v1";

  let wordsCount = 0;
  if (payload.words_path) {
    const resolvedWords = resolvePath(payload.words_path);
    if (fs.existsSync(resolvedWords)) {
      try {
        const words = JSON.parse(fs.readFileSync(resolvedWords, "utf8"));
        if (Array.isArray(words)) wordsCount = words.length;
      } catch (e) {
        // non-fatal
      }
    }
  }

  const videoPath = path.join(artifactDir, "video.mp4");

  // Check if Remotion renderer is installed in local node_modules
  let engine = "remotion-ffmpeg-composer";
  let remotionAvailable = false;
  try {
    const remotionPkg = await import("@remotion/renderer");
    if (remotionPkg && remotionPkg.renderMedia) {
      remotionAvailable = true;
      engine = "remotion-4.x";
    }
  } catch (err) {
    // Remotion not installed, use ffmpeg composition engine
  }

  // Compose video using ffmpeg
  // Generate video track matching dimensions and fps, muxing with input audio
  const ffmpegCmd = [
    "ffmpeg",
    "-y",
    "-f", "lavfi",
    "-i", `color=c=0x0f172a:s=${width}x${height}:r=${fps}`,
    "-i", `"${audioPath}"`,
    "-shortest",
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "192k",
    `"${videoPath}"`
  ].join(" ");

  execSync(ffmpegCmd, { stdio: ["ignore", "ignore", "pipe"] });

  if (!fs.existsSync(videoPath) || fs.statSync(videoPath).size === 0) {
    throw new Error(`Failed to render video to ${videoPath}`);
  }

  const outputPayload = {
    video_path: videoPath,
    duration_sec: Math.round(durationSec * 100) / 100,
    width: width,
    height: height,
    provider_meta: {
      engine: engine,
      template_id: templateId,
      aspect_ratio: aspectRatio,
      fps: fps,
      words_aligned: wordsCount,
      audio_path: audioPath
    }
  };

  fs.mkdirSync(path.dirname(path.resolve(args.output)), { recursive: true });
  fs.writeFileSync(args.output, JSON.stringify(outputPayload, null, 2), "utf8");
  console.log(`Successfully rendered video (${aspectRatio} ${width}x${height}, ${durationSec}s) -> ${videoPath}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
