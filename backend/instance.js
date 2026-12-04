import fs from "node:fs";
import path from "node:path";

import { environmentFile, projectDirectory, resolveProjectPath } from "./env.js";
import { DEFAULT_COVER_PREFIX, setCoverPrefix } from "../src/utils/documentNumber.js";

// ---------------------------------------------------------------------------
// Instance configuration: everything that differs between two offices running
// this same code base. Values come from the instance's environment file; every
// default equals the original (first) deployment, so an instance with no new
// variables behaves exactly as before.
//
// Nothing here may test for a particular instance. Differences are values.
// ---------------------------------------------------------------------------

export const INSTANCE_DEFAULTS = Object.freeze({
  instanceName: "Badya",
  docPrefix: DEFAULT_COVER_PREFIX,
  sessionCookieName: "contech_session",
  databaseFile: "backend/data/contech.sqlite",
});

const LOGO_TYPES = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
});

function configError(message) {
  return new Error(`Instance configuration: ${message}`);
}

function text(env, name) {
  return String(env[name] ?? "").trim();
}

function parseBoolean(env, name, fallback) {
  const raw = text(env, name);
  if (!raw) return fallback;
  if (/^true$/i.test(raw)) return true;
  if (/^false$/i.test(raw)) return false;
  throw configError(`${name} must be "true" or "false", not "${raw}"`);
}

/** Letters, digits and single dashes, at most 40 characters (after upper-casing). */
export const DOC_PREFIX_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

function parsePrefix(raw, name) {
  const value = raw.toUpperCase();
  if (!DOC_PREFIX_PATTERN.test(value) || value.length > 40) {
    throw configError(`${name} must be letters, digits and single dashes (for example BADYA-CON), not "${raw}"`);
  }
  return value;
}

/**
 * Reference-drawing prefix derived from the document prefix: "SD" goes after
 * the first part, so BADYA-CON gives BADYA-SD-CON and a one-part prefix X gives X-SD.
 */
export function deriveSdReferencePrefix(docPrefix) {
  const [first, ...rest] = docPrefix.split("-");
  return [first, "SD", ...rest].join("-");
}

/** Reads and validates the instance values from `env`. Throws with a clear message when one is invalid. */
export function loadInstanceConfig(env = process.env) {
  const instanceName = text(env, "INSTANCE_NAME") || INSTANCE_DEFAULTS.instanceName;
  // eslint-disable-next-line no-control-regex
  if (instanceName.length > 40 || /[\u0000-\u001f\u007f]/.test(instanceName)) {
    throw configError("INSTANCE_NAME must be at most 40 printable characters");
  }

  const docPrefix = parsePrefix(text(env, "DOC_PREFIX") || INSTANCE_DEFAULTS.docPrefix, "DOC_PREFIX");
  const sdReferencePrefix = text(env, "SD_REF_PREFIX")
    ? parsePrefix(text(env, "SD_REF_PREFIX"), "SD_REF_PREFIX")
    : deriveSdReferencePrefix(docPrefix);

  const sessionCookieName = text(env, "SESSION_COOKIE_NAME") || INSTANCE_DEFAULTS.sessionCookieName;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(sessionCookieName)) {
    throw configError(`SESSION_COOKIE_NAME must be 1-64 letters, digits, dashes or underscores, not "${sessionCookieName}"`);
  }

  // The logo file is read only on the first start, when it is copied into the
  // database (brandLogo()); so only its type is checked here. After that the
  // file may be moved or deleted without stopping the server.
  let brandLogoPath = "";
  if (text(env, "BRAND_LOGO_PATH")) {
    brandLogoPath = resolveProjectPath(text(env, "BRAND_LOGO_PATH"));
    if (!LOGO_TYPES[path.extname(brandLogoPath).toLowerCase()]) {
      throw configError(`BRAND_LOGO_PATH must be a .png, .jpg, .svg or .webp file: ${brandLogoPath}`);
    }
  }

  // Strict paths: every data folder is named explicitly and nothing is read from
  // the repository's own copies or a neighbouring folder. Required for every
  // instance other than the original one, whose files the repository copies are.
  const strictPaths = parseBoolean(env, "STRICT_INSTANCE_PATHS", false);
  if (strictPaths) {
    for (const name of ["DATABASE_FILE", "WORD_TEMPLATE_DIR", "EXCEL_FILES_DIR"]) {
      if (!text(env, name)) throw configError(`${name} is required when STRICT_INSTANCE_PATHS=true`);
    }
    const templates = resolveProjectPath(text(env, "WORD_TEMPLATE_DIR"));
    if (!fs.existsSync(templates) || !fs.statSync(templates).isDirectory()) {
      throw configError(`WORD_TEMPLATE_DIR does not exist: ${templates}`);
    }
  }

  return Object.freeze({
    instanceName,
    docPrefix,
    sdReferencePrefix,
    sessionCookieName,
    brandLogoPath,
    strictPaths,
    environmentFile: environmentFile || "",
  });
}

// The environment file gives the office's identity (name, prefixes, logo) its
// first value only. On the first start the server copies it into the database
// (backend/office-settings.js); from then on the Admin page (Settings) changes
// it and setIdentityOverride() applies it. Deployment values (cookie, folders,
// strict paths) always come from the environment file.
let environmentInstance = loadInstanceConfig();
let identityOverride = null;
// Drawing reference prefixes this office used before the current one (office settings).
let sdReferencePrefixHistory = [];
let activeInstance = environmentInstance;

function recompute() {
  activeInstance = Object.freeze({ ...environmentInstance, ...(identityOverride || {}) });
  setCoverPrefix(activeInstance.docPrefix);
  return activeInstance;
}
recompute();

export function instanceConfig() {
  return activeInstance;
}

/** The values the environment file gives, before any value saved from the Admin page. */
export function environmentInstanceConfig() {
  return environmentInstance;
}

/**
 * Applies the identity saved in the database: { instanceName, docPrefix,
 * sdReferencePrefix }. An empty drawing prefix is derived from the document prefix.
 */
export function setIdentityOverride(identity) {
  if (!identity) {
    identityOverride = null;
    sdReferencePrefixHistory = [];
    return recompute();
  }
  sdReferencePrefixHistory = Array.isArray(identity.previousSdReferencePrefixes)
    ? identity.previousSdReferencePrefixes.map((prefix) => String(prefix || "").toUpperCase()).filter(Boolean)
    : [];
  const docPrefix = String(identity.docPrefix || environmentInstance.docPrefix).toUpperCase();
  identityOverride = {
    instanceName: String(identity.instanceName || environmentInstance.instanceName),
    docPrefix,
    sdReferencePrefix: String(identity.sdReferencePrefix || "").toUpperCase() || deriveSdReferencePrefix(docPrefix),
  };
  return recompute();
}

/**
 * Every drawing reference prefix this office has used: the current one, earlier
 * ones kept by the office settings, the environment file's and the original
 * default. A reference stored with any of them gets the current prefix on
 * export instead of a second prefix in front of the old one. Longest first.
 */
export function knownSdReferencePrefixes() {
  const prefixes = [
    activeInstance.sdReferencePrefix,
    ...sdReferencePrefixHistory,
    environmentInstance.sdReferencePrefix,
    deriveSdReferencePrefix(INSTANCE_DEFAULTS.docPrefix),
  ];
  return [...new Set(prefixes.filter(Boolean).map((prefix) => prefix.toUpperCase()))].sort((left, right) => right.length - left.length);
}

/** Re-reads the instance values. For tests; the running server reads them once at start. */
export function reloadInstanceConfig(env = process.env) {
  environmentInstance = loadInstanceConfig(env);
  return recompute();
}

/** The BRAND_LOGO_PATH file, for the first start's copy. Throws when it is set but missing. */
export function brandLogo() {
  const filename = activeInstance.brandLogoPath;
  if (!filename) return null;
  if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
    throw configError(`BRAND_LOGO_PATH does not exist: ${filename}`);
  }
  return { filename, contentType: LOGO_TYPES[path.extname(filename).toLowerCase()] };
}

// ---------------------------------------------------------------------------
// Data folders. Read at call time, so a test can point them elsewhere.
// ---------------------------------------------------------------------------

function configuredDirectory(name) {
  const value = text(process.env, name);
  return value ? resolveProjectPath(value) : "";
}

export function databaseFile() {
  return resolveProjectPath(text(process.env, "DATABASE_FILE") || INSTANCE_DEFAULTS.databaseFile);
}

/**
 * Folders searched, in order, for a Word template. Strict instances use only
 * WORD_TEMPLATE_DIR. Otherwise the original order is kept: WORD_TEMPLATE_DIR,
 * the repository's Files/ copy, ../Files, then the built-in backend/templates.
 */
export function wordTemplateDirectories() {
  const configured = configuredDirectory("WORD_TEMPLATE_DIR");
  if (activeInstance.strictPaths) return [configured];
  return [
    configured,
    path.join(projectDirectory, "Files"),
    path.resolve(projectDirectory, "..", "Files"),
    path.join(projectDirectory, "backend", "templates"),
  ].filter(Boolean);
}

/**
 * Where templates uploaded from the Admin page are stored: a managed subfolder
 * of WORD_TEMPLATE_DIR (the repository's Files/ folder when it is not set, as
 * for the original instance). Files placed there by hand are never searched.
 */
export function templateStorageDirectory() {
  const base = configuredDirectory("WORD_TEMPLATE_DIR") || path.join(projectDirectory, "Files");
  return path.join(base, "managed-templates");
}

/** Checklist templates: CHECKLIST_TEMPLATE_DIR, else CheachList inside the instance's (strict) or the repository's Files folder. */
export function checklistTemplateDirectory() {
  const configured = configuredDirectory("CHECKLIST_TEMPLATE_DIR");
  if (configured) return configured;
  return activeInstance.strictPaths
    ? path.join(configuredDirectory("WORD_TEMPLATE_DIR"), "CheachList")
    : path.join(projectDirectory, "Files", "CheachList");
}

/** Excel register folders. Strict instances use only EXCEL_FILES_DIR. */
export function excelDirectories() {
  const configured = configuredDirectory("EXCEL_FILES_DIR");
  if (activeInstance.strictPaths) return [configured];
  return [
    configured,
    path.resolve(projectDirectory, "..", "Files", "ExcelFiles"),
    path.join(projectDirectory, "Files", "ExcelFiles"),
  ].filter(Boolean);
}
