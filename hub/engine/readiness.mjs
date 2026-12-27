/**
 * Zero-Token Local Readiness Engine
 *
 * Evaluates whether an external tool, service, or composite sub-tool is ready
 * to execute on this machine.
 *
 * CRITICAL TOKEN-SAFETY GUARANTEE:
 * - This engine NEVER makes network or cloud API calls.
 * - It only inspects local filesystem presence and process.env key presence.
 * - Live E2E tests are strictly deferred to explicit user invocation.
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

/**
 * Checks if a binary or command is resolvable in PATH on this OS.
 */
function isBinaryInPath(binName) {
  const isWin = process.platform === "win32";
  const checkCmd = isWin ? `where.exe ${binName}` : `which ${binName}`;
  try {
    execSync(checkCmd, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks local readiness for a tool or sub-tool manifest.
 *
 * @param {object} item - Tool or sub-tool manifest
 * @param {string} [parentSourcePath] - Fallback source_path from parent plugin if nested
 * @returns {object} Readiness report
 */
export function checkReadiness(item, parentSourcePath = null) {
  const sourcePath = item.source_path || parentSourcePath || null;
  const missingPrereqs = [];

  // 1. Check source_path if specified
  if (sourcePath) {
    const resolvedSource = path.resolve(sourcePath);
    if (!fs.existsSync(resolvedSource)) {
      missingPrereqs.push(`source_path missing: ${resolvedSource}`);
    }
  }

  // 2. Check auth environment variables (key presence only, never calls API)
  const authEnv = item.auth_env || [];
  const missingAuth = [];
  for (const envVar of authEnv) {
    if (!process.env[envVar] || process.env[envVar].trim() === "") {
      missingAuth.push(envVar);
    }
  }
  if (missingAuth.length > 0) {
    missingPrereqs.push(`Missing required environment variables: ${missingAuth.join(", ")}`);
  }

  // 3. Check readiness files if specified
  const readinessFiles = item.readiness?.files || [];
  const baseDir = sourcePath ? path.resolve(sourcePath) : process.cwd();
  for (const relFile of readinessFiles) {
    const targetFile = path.resolve(baseDir, relFile);
    if (!fs.existsSync(targetFile)) {
      missingPrereqs.push(`Missing file: ${relFile} (expected at ${targetFile})`);
    }
  }

  // 4. Check readiness binaries in PATH
  const readinessBinaries = item.readiness?.binaries || [];
  for (const bin of readinessBinaries) {
    if (!isBinaryInPath(bin)) {
      missingPrereqs.push(`Missing binary in PATH: ${bin}`);
    }
  }

  const isReady = missingPrereqs.length === 0;

  let state = "ready";
  if (!isReady) {
    if (missingAuth.length > 0 && missingPrereqs.length === 1) {
      state = "missing_auth";
    } else {
      state = "needs_install";
    }
  }

  const installCommand = item.install?.command || null;
  const installGuide = item.install?.guide || null;

  return {
    isReady,
    state,
    missingPrereqs,
    installCommand,
    installGuide,
    sourcePath: sourcePath ? path.resolve(sourcePath) : null
  };
}
