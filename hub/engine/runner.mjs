/**
 * Output-Decoupled Tool Runner
 *
 * Executes registered tools and sub-tools with zero repo bloat:
 * - All outputs are generated in the caller's working directory (process.cwd()).
 * - Scratch / temporary files are placed in OS temp/cache (never in repo root/artifacts).
 * - Interpolates {source_path}, {input}, {output}, {caller_cwd}, and {cache_dir}.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

/**
 * Returns the OS-specific user cache directory for capability-hub.
 * e.g. %LOCALAPPDATA%\capability-hub\cache on Windows,
 *      ~/.cache/capability-hub on Linux/macOS.
 */
export function getCacheDir() {
  const cacheDir = path.join(os.tmpdir(), "capability-hub", "cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  return cacheDir;
}

/**
 * Executes an active tool or sub-tool with provided input payload.
 *
 * @param {object} tool - Tool descriptor from loader
 * @param {object} inputPayload - Input arguments matching input_schema
 * @param {object} [options] - Execution options
 * @param {string} [options.callerCwd] - Caller's current working directory (defaults to process.cwd())
 * @param {string} [options.outputPath] - Optional explicit output file destination
 * @returns {object} { success: boolean, data: any, outputPath: string, stdout: string, stderr: string }
 */
export function runTool(tool, inputPayload = {}, options = {}) {
  const callerCwd = options.callerCwd ? path.resolve(options.callerCwd) : process.cwd();
  const cacheDir = getCacheDir();

  // Determine output path (always in caller's directory unless caller specified otherwise)
  let outputPath;
  if (options.outputPath) {
    outputPath = path.isAbsolute(options.outputPath)
      ? options.outputPath
      : path.resolve(callerCwd, options.outputPath);
  } else if (inputPayload.output_path || inputPayload.output_file) {
    const rawOut = inputPayload.output_path || inputPayload.output_file;
    outputPath = path.isAbsolute(rawOut) ? rawOut : path.resolve(callerCwd, rawOut);
  } else {
    outputPath = path.join(callerCwd, `output_${tool.id}_${Date.now()}.json`);
  }

  // Ensure output directory exists
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  // Write input payload to OS cache directory (never repo artifacts)
  const inputFileName = `input_${tool.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`;
  const inputPath = path.join(cacheDir, inputFileName);
  fs.writeFileSync(inputPath, JSON.stringify(inputPayload, null, 2), "utf8");

  const sourcePath = tool.source_path ? path.resolve(tool.source_path) : callerCwd;
  const artifactDir = options.artifactDir
    ? path.resolve(options.artifactDir)
    : path.dirname(outputPath);

  // Interpolate CLI argv template
  const rawCli = tool.entrypoint?.cli || [];
  if (rawCli.length === 0) {
    throw new Error(`Tool '${tool.id}' has no entrypoint.cli configured.`);
  }

  const resolvedCli = rawCli.map((arg) => {
    return arg
      .replace(/\{source_path\}/g, sourcePath)
      .replace(/\{input\}/g, inputPath)
      .replace(/\{output\}/g, outputPath)
      .replace(/\{artifact_dir\}/g, artifactDir)
      .replace(/\{caller_cwd\}/g, callerCwd)
      .replace(/\{cache_dir\}/g, cacheDir);
  });

  const [cmd, ...args] = resolvedCli;
  const executionCwd = fs.existsSync(sourcePath) ? sourcePath : callerCwd;

  try {
    const result = spawnSync(cmd, args, {
      cwd: executionCwd,
      env: {
        ...process.env,
        CAPABILITY_HUB_CALLER_CWD: callerCwd,
        CAPABILITY_HUB_CACHE_DIR: cacheDir,
        CAPABILITY_HUB_OUTPUT: outputPath
      },
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024
    });

    if (result.error) {
      throw result.error;
    }

    if (result.status !== 0) {
      return {
        success: false,
        error: `Tool process exited with code ${result.status}`,
        stdout: result.stdout || "",
        stderr: result.stderr || "",
        outputPath
      };
    }

    // Try reading output file if it was created
    let outputData = null;
    if (fs.existsSync(outputPath)) {
      try {
        const fileContent = fs.readFileSync(outputPath, "utf8");
        outputData = JSON.parse(fileContent);
      } catch {
        // Output might be non-JSON binary or text
        outputData = {
          file_path: outputPath,
          size_bytes: fs.statSync(outputPath).size
        };
      }
    } else if (result.stdout) {
      // Try parsing stdout as JSON
      try {
        const jsonStart = result.stdout.indexOf("{");
        const jsonEnd = result.stdout.lastIndexOf("}");
        if (jsonStart !== -1 && jsonEnd !== -1) {
          outputData = JSON.parse(result.stdout.slice(jsonStart, jsonEnd + 1));
        } else {
          outputData = { text: result.stdout.trim() };
        }
      } catch {
        outputData = { text: result.stdout.trim() };
      }
    }

    return {
      success: true,
      data: outputData,
      outputPath,
      stdout: result.stdout || "",
      stderr: result.stderr || ""
    };
  } finally {
    // Clean up temporary input file from OS cache
    if (fs.existsSync(inputPath)) {
      try {
        fs.unlinkSync(inputPath);
      } catch {
        // ignore
      }
    }
  }
}
