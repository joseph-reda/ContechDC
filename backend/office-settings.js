// ---------------------------------------------------------------------------
// Office settings: the values that make this server one office's site.
//
// Each office runs its own server and database, so there is exactly one set of
// settings here: the office name, the document number prefix, the drawing
// reference prefix, the logo, the feature switches (Word checklists) and the
// document types the office uses (IR, CPR, TR).
//
// On the first start the values are copied from the environment file
// (INSTANCE_NAME, DOC_PREFIX, SD_REF_PREFIX, BRAND_LOGO_PATH, FEATURE_*), so
// an existing office keeps exactly what it had. From then on they live in the
// database and are changed from the Admin page (Settings); the environment
// file is no longer read for them. Every change is written to the audit log.
//
// Deployment values (port, cookie name, database and data folders) stay in the
// environment file: they belong to the server, not to the office.
// ---------------------------------------------------------------------------
import fs from "node:fs";
import path from "node:path";

import { writeAudit } from "./audit.js";
import { environmentFeatureFlags, FEATURE_DEFINITIONS, setFeatureOverrides } from "./features.js";
import {
  brandLogo,
  deriveSdReferencePrefix,
  DOC_PREFIX_PATTERN,
  environmentInstanceConfig,
  setIdentityOverride,
} from "./instance.js";

export const OFFICE_SETTINGS_KEY = "office_settings";
export const OFFICE_LOGO_KEY = "office_logo";
export const OFFICE_AUDIT_TARGET = "office_settings";
/** Document types an office can turn on or off. SD and PPIR are not managed here. */
export const OFFICE_DOCUMENT_TYPES = Object.freeze(["IR", "CPR", "TR"]);
export const MAX_LOGO_BYTES = 512 * 1024;

const FIELD_LABELS = Object.freeze({
  instanceName: "Office name",
  docPrefix: "Document number prefix",
  sdReferencePrefix: "Drawing reference prefix",
});

let database = null;
let current = null;
let currentLogo = null;

function settingsError(message, code = "INVALID_SETTING") {
  return Object.assign(new Error(message), { statusCode: 400, code });
}

function readSetting(key) {
  const row = database.prepare("SELECT data FROM settings WHERE key = ?").get(key);
  if (!row) return null;
  try { return JSON.parse(row.data); } catch { return null; }
}

function writeSetting(key, value) {
  database.prepare(`INSERT INTO settings (key, data, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
    .run(key, JSON.stringify(value), new Date().toISOString());
}

function deleteSetting(key) {
  database.prepare("DELETE FROM settings WHERE key = ?").run(key);
}

/** The values the environment file gives: what the first start copies into the database. */
export function settingsFromEnvironment() {
  const environment = environmentInstanceConfig();
  return {
    instanceName: environment.instanceName,
    docPrefix: environment.docPrefix,
    // Empty means "derived from the document prefix", as when SD_REF_PREFIX is not set.
    sdReferencePrefix: String(process.env.SD_REF_PREFIX || "").trim() ? environment.sdReferencePrefix : "",
    features: { ...environmentFeatureFlags() },
    documentTypes: Object.fromEntries(OFFICE_DOCUMENT_TYPES.map((type) => [type, true])),
  };
}

const MAX_PREFIX_HISTORY = 20;

function cleanPrefixHistory(value) {
  if (!Array.isArray(value)) return [];
  const prefixes = value.map((prefix) => String(prefix || "").trim().toUpperCase()).filter((prefix) => DOC_PREFIX_PATTERN.test(prefix));
  return [...new Set(prefixes)].slice(0, MAX_PREFIX_HISTORY);
}

function effectiveSdReferencePrefix(settings) {
  return settings.sdReferencePrefix || deriveSdReferencePrefix(settings.docPrefix);
}

/** Fills in anything a stored value lacks (a feature added after the office was set up). */
function complete(stored) {
  const defaults = settingsFromEnvironment();
  const features = {};
  for (const name of Object.keys(FEATURE_DEFINITIONS)) {
    features[name] = typeof stored?.features?.[name] === "boolean" ? stored.features[name] : defaults.features[name];
  }
  const documentTypes = {};
  for (const type of OFFICE_DOCUMENT_TYPES) {
    documentTypes[type] = typeof stored?.documentTypes?.[type] === "boolean" ? stored.documentTypes[type] : true;
  }
  return {
    instanceName: String(stored?.instanceName || defaults.instanceName),
    docPrefix: String(stored?.docPrefix || defaults.docPrefix).toUpperCase(),
    sdReferencePrefix: String(stored?.sdReferencePrefix || "").toUpperCase(),
    features,
    documentTypes,
    previousSdReferencePrefixes: cleanPrefixHistory(stored?.previousSdReferencePrefixes),
    updatedAt: stored?.updatedAt || "",
    updatedBy: stored?.updatedBy || "",
  };
}

function apply(settings) {
  current = settings;
  setIdentityOverride({
    instanceName: settings.instanceName,
    docPrefix: settings.docPrefix,
    sdReferencePrefix: settings.sdReferencePrefix,
    previousSdReferencePrefixes: settings.previousSdReferencePrefixes,
  });
  setFeatureOverrides(settings.features);
}

// --- Logo -------------------------------------------------------------------

const LOGO_EXTENSION_TYPES = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
});

/** Image type from the file's first bytes. Uploads accept PNG, JPEG and WebP only. */
export function sniffLogoType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return "";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return "";
}

function logoMeta(logo) {
  if (!logo) return null;
  return {
    fileName: logo.fileName,
    contentType: logo.contentType,
    size: logo.size,
    updatedAt: logo.updatedAt,
    updatedBy: logo.updatedBy,
  };
}

function loadLogo() {
  const stored = readSetting(OFFICE_LOGO_KEY);
  if (!stored?.data || !stored.contentType) return null;
  const data = Buffer.from(stored.data, "base64");
  return { ...stored, data, size: data.length };
}

/** The office logo copied from BRAND_LOGO_PATH on the first start, if any. */
function logoFromEnvironment() {
  const logo = brandLogo();
  if (!logo) return null;
  const data = fs.readFileSync(logo.filename);
  return {
    fileName: path.basename(logo.filename),
    contentType: LOGO_EXTENSION_TYPES[path.extname(logo.filename).toLowerCase()] || logo.contentType,
    data: data.toString("base64"),
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
  };
}

// --- Start ------------------------------------------------------------------

/**
 * Loads the office settings, copying them from the environment file on the
 * first start. Safe to run on every start: an existing value is never replaced.
 */
export function configureOfficeSettings(db, { log = console.log } = {}) {
  database = db;
  const stored = readSetting(OFFICE_SETTINGS_KEY);
  if (!stored) {
    // Read the logo first: a BRAND_LOGO_PATH that does not exist stops the first
    // start before anything is saved, so the next start seeds again.
    const logo = logoFromEnvironment();
    const seeded = { ...settingsFromEnvironment(), updatedAt: new Date().toISOString(), updatedBy: "system" };
    writeSetting(OFFICE_SETTINGS_KEY, seeded);
    if (logo && !readSetting(OFFICE_LOGO_KEY)) writeSetting(OFFICE_LOGO_KEY, logo);
    writeAudit({
      actor: "system",
      action: "office.seed",
      targetType: OFFICE_AUDIT_TARGET,
      targetId: "office",
      summary: "Office settings copied from the environment file on the first start",
      details: { after: { ...seeded, logo: logo ? { fileName: logo.fileName, contentType: logo.contentType } : null } },
    });
    log?.("Office settings: copied from the environment file into the database (first start). Change them in Admin → Settings.");
  } else {
    const ignored = ["INSTANCE_NAME", "DOC_PREFIX", "SD_REF_PREFIX", "BRAND_LOGO_PATH",
      ...Object.values(FEATURE_DEFINITIONS).map((definition) => definition.env)]
      .filter((name) => String(process.env[name] ?? "").trim());
    if (ignored.length) {
      log?.(`Office settings: read from the database. ${ignored.join(", ")} in the environment file only applied to the first start; change these in Admin → Settings.`);
    }
  }
  apply(complete(readSetting(OFFICE_SETTINGS_KEY)));
  currentLogo = loadLogo();
  return current;
}

// --- Read -------------------------------------------------------------------

/** The office settings in use. Before the database is opened (unit tests): the environment values. */
export function officeSettings() {
  return current || complete(null);
}

export function isDocumentTypeEnabled(type) {
  const key = String(type || "").trim().toUpperCase();
  if (!OFFICE_DOCUMENT_TYPES.includes(key)) return true;
  return officeSettings().documentTypes[key] !== false;
}

export function enabledDocumentTypes() {
  return { ...officeSettings().documentTypes };
}

/** The refusal for creating a document of a type the office turned off. */
export function documentTypeDisabledError(type) {
  const key = String(type || "").trim().toUpperCase();
  return Object.assign(
    new Error(`${key} requests are turned off for this office. An administrator can turn them on in Admin → Settings.`),
    { statusCode: 403, code: "DOCUMENT_TYPE_DISABLED", documentType: key },
  );
}

/** Throws documentTypeDisabledError when the type is turned off. */
export function assertDocumentTypeEnabled(type) {
  if (!isDocumentTypeEnabled(type)) throw documentTypeDisabledError(type);
}

export function officeLogo() {
  return currentLogo;
}

/** Everything the Admin Settings page shows. */
export function publicOfficeSettings() {
  const settings = officeSettings();
  return {
    instanceName: settings.instanceName,
    docPrefix: settings.docPrefix,
    sdReferencePrefix: settings.sdReferencePrefix,
    effectiveSdReferencePrefix: effectiveSdReferencePrefix(settings),
    features: { ...settings.features },
    featureDefinitions: Object.fromEntries(Object.entries(FEATURE_DEFINITIONS)
      .map(([name, definition]) => [name, { label: definition.label }])),
    documentTypes: { ...settings.documentTypes },
    documentTypeList: [...OFFICE_DOCUMENT_TYPES],
    logo: logoMeta(currentLogo),
    maxLogoBytes: MAX_LOGO_BYTES,
    updatedAt: settings.updatedAt,
    updatedBy: settings.updatedBy,
  };
}

// --- Change -----------------------------------------------------------------

function cleanName(value) {
  const name = String(value ?? "").trim();
  if (!name) throw settingsError("Office name is required");
  // eslint-disable-next-line no-control-regex
  if (name.length > 40 || /[\u0000-\u001f\u007f]/.test(name)) throw settingsError("Office name must be at most 40 printable characters");
  return name;
}

function cleanPrefix(value, label, { optional = false } = {}) {
  const prefix = String(value ?? "").trim().toUpperCase();
  if (!prefix && optional) return "";
  if (!prefix) throw settingsError(`${label} is required`);
  if (!DOC_PREFIX_PATTERN.test(prefix) || prefix.length > 40) {
    throw settingsError(`${label} must be letters, digits and single dashes, at most 40 characters (for example BADYA-CON)`);
  }
  return prefix;
}

function cleanSwitches(value, names, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw settingsError(`${label} must be an object`);
  const result = {};
  for (const [name, on] of Object.entries(value)) {
    if (!names.includes(name)) throw settingsError(`Unknown ${label.toLowerCase()} entry: ${name}`);
    if (typeof on !== "boolean") throw settingsError(`${label} ${name} must be true or false`);
    result[name] = on;
  }
  return result;
}

const EDITABLE_FIELDS = new Set(["instanceName", "docPrefix", "sdReferencePrefix", "features", "documentTypes"]);

/**
 * Validates and saves a change. `input` holds only the fields being changed.
 * Returns { settings, changes }: one entry per changed value with its old and new value.
 */
export function updateOfficeSettings(input, actor) {
  if (!database) throw Object.assign(new Error("Office settings are not configured"), { statusCode: 500 });
  if (!input || typeof input !== "object" || Array.isArray(input)) throw settingsError("Settings must be an object");
  for (const key of Object.keys(input)) {
    if (!EDITABLE_FIELDS.has(key)) throw settingsError(`Unknown setting: ${key}`);
  }
  const before = officeSettings();
  const next = { ...before, features: { ...before.features }, documentTypes: { ...before.documentTypes } };
  if ("instanceName" in input) next.instanceName = cleanName(input.instanceName);
  if ("docPrefix" in input) next.docPrefix = cleanPrefix(input.docPrefix, "Document number prefix");
  if ("sdReferencePrefix" in input) next.sdReferencePrefix = cleanPrefix(input.sdReferencePrefix, "Drawing reference prefix", { optional: true });
  if ("features" in input) Object.assign(next.features, cleanSwitches(input.features, Object.keys(FEATURE_DEFINITIONS), "Features"));
  if ("documentTypes" in input) Object.assign(next.documentTypes, cleanSwitches(input.documentTypes, OFFICE_DOCUMENT_TYPES, "Document types"));
  if (!OFFICE_DOCUMENT_TYPES.some((type) => next.documentTypes[type])) {
    throw settingsError("At least one document type must stay on", "LAST_DOCUMENT_TYPE");
  }

  const changes = [];
  for (const field of ["instanceName", "docPrefix", "sdReferencePrefix"]) {
    if (before[field] !== next[field]) changes.push({ field, label: FIELD_LABELS[field], before: before[field], after: next[field] });
  }
  for (const [name, definition] of Object.entries(FEATURE_DEFINITIONS)) {
    if (before.features[name] !== next.features[name]) {
      changes.push({ field: `features.${name}`, label: definition.label, before: before.features[name], after: next.features[name] });
    }
  }
  for (const type of OFFICE_DOCUMENT_TYPES) {
    if (before.documentTypes[type] !== next.documentTypes[type]) {
      changes.push({ field: `documentTypes.${type}`, label: `${type} requests`, before: before.documentTypes[type], after: next.documentTypes[type] });
    }
  }
  if (!changes.length) return { settings: publicOfficeSettings(), changes };

  // Drawing references already stored with the old prefix must still be
  // recognised on export, so the old prefix is kept (not shown, not editable).
  const oldSdPrefix = effectiveSdReferencePrefix(before);
  const newSdPrefix = effectiveSdReferencePrefix(next);
  if (oldSdPrefix !== newSdPrefix) {
    next.previousSdReferencePrefixes = cleanPrefixHistory([oldSdPrefix, ...before.previousSdReferencePrefixes])
      .filter((prefix) => prefix !== newSdPrefix);
  }

  const saved = { ...next, updatedAt: new Date().toISOString(), updatedBy: String(actor || "") };
  writeSetting(OFFICE_SETTINGS_KEY, saved);
  writeAudit({
    actor,
    action: "office.update",
    targetType: OFFICE_AUDIT_TARGET,
    targetId: "office",
    summary: `Changed ${changes.map((change) => change.label).join(", ")}`,
    details: { changes },
  });
  apply(complete(saved));
  return { settings: publicOfficeSettings(), changes };
}

/** Saves an uploaded logo (PNG, JPEG or WebP, at most MAX_LOGO_BYTES). */
export function setOfficeLogo(buffer, fileName, actor) {
  if (!database) throw Object.assign(new Error("Office settings are not configured"), { statusCode: 500 });
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw settingsError("Choose an image file to upload");
  if (buffer.length > MAX_LOGO_BYTES) throw Object.assign(new Error(`The logo must be at most ${Math.round(MAX_LOGO_BYTES / 1024)} KB`), { statusCode: 413, code: "LOGO_TOO_LARGE" });
  const contentType = sniffLogoType(buffer);
  if (!contentType) throw settingsError("The logo must be a PNG, JPEG or WebP image", "LOGO_TYPE");
  const cleanFileName = path.basename(String(fileName || "logo")).replace(/[^\w .()-]/g, "_").slice(0, 120) || "logo";
  const before = logoMeta(currentLogo);
  const stored = {
    fileName: cleanFileName,
    contentType,
    data: buffer.toString("base64"),
    updatedAt: new Date().toISOString(),
    updatedBy: String(actor || ""),
  };
  writeSetting(OFFICE_LOGO_KEY, stored);
  currentLogo = loadLogo();
  writeAudit({
    actor,
    action: "office.logo",
    targetType: OFFICE_AUDIT_TARGET,
    targetId: "office",
    summary: before ? `Replaced the logo (${before.fileName} → ${cleanFileName})` : `Uploaded the logo (${cleanFileName})`,
    details: { changes: [{ field: "logo", label: "Logo", before: before?.fileName || null, after: cleanFileName }] },
  });
  return publicOfficeSettings();
}

/** Removes the uploaded logo; the site then shows the built-in mark. */
export function removeOfficeLogo(actor) {
  if (!database) throw Object.assign(new Error("Office settings are not configured"), { statusCode: 500 });
  const before = logoMeta(currentLogo);
  if (!before) return publicOfficeSettings();
  deleteSetting(OFFICE_LOGO_KEY);
  currentLogo = null;
  writeAudit({
    actor,
    action: "office.logo",
    targetType: OFFICE_AUDIT_TARGET,
    targetId: "office",
    summary: `Removed the logo (${before.fileName})`,
    details: { changes: [{ field: "logo", label: "Logo", before: before.fileName, after: null }] },
  });
  return publicOfficeSettings();
}
