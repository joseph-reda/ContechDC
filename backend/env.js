import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Loads the instance's environment file once, before any other backend module
// reads process.env. Variables already set in the process environment win.
//
// One code base runs as several instances (one per office). Each instance has
// its own file: `.env` by default, or the file named by ENV_FILE, for example
// ENV_FILE=.env.sodic. A named file that does not exist stops the start: an
// instance must never run silently on another instance's defaults.

const backendDirectory = path.dirname(fileURLToPath(import.meta.url));
export const projectDirectory = path.resolve(backendDirectory, "..");

export function resolveProjectPath(value) {
  return path.isAbsolute(value) ? value : path.resolve(projectDirectory, value);
}

function parseEnvironmentFile(filename) {
  const values = {};
  for (const rawLine of fs.readFileSync(filename, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    values[key] = line.slice(separator + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return values;
}

function loadEnvironmentFile() {
  const named = String(process.env.ENV_FILE || "").trim();
  const filename = resolveProjectPath(named || ".env");
  if (!fs.existsSync(filename)) {
    if (named) throw new Error(`ENV_FILE points to a file that does not exist: ${filename}`);
    return null;
  }
  for (const [key, value] of Object.entries(parseEnvironmentFile(filename))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  return filename;
}

export const environmentFile = loadEnvironmentFile();
