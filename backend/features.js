import "./env.js";

// ---------------------------------------------------------------------------
// Feature flags: the features one instance has and another does not.
//
// The environment file gives each flag its first value: it is read and
// validated once, here, and an invalid value stops the start with a clear
// message. On the first start the server copies the values into the database
// (backend/office-settings.js); from then on the Admin page (Settings) is the
// only place they change, and setFeatureOverrides() applies them.
//
// Adding a flag is three steps:
//   1. Add one line to FEATURE_DEFINITIONS below.
//   2. Add one line to .env.example with its default.
//   3. Wrap the feature: isFeatureEnabled("name") / requireFeature("name") in
//      the backend, useFeature("name") in the frontend.
// ---------------------------------------------------------------------------

export const FEATURE_DEFINITIONS = Object.freeze({
  checklist: { env: "FEATURE_CHECKLIST", default: true, label: "Word checklists" },
});

function parseBoolean(raw, variable) {
  const value = String(raw).trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${variable} must be "true" or "false", not "${raw}". Fix it in the instance's environment file.`);
}

/** Reads every flag from `env`. Unset or empty means the default. Throws on an invalid value. */
export function parseFeatureFlags(env = process.env) {
  const flags = {};
  for (const [name, definition] of Object.entries(FEATURE_DEFINITIONS)) {
    const raw = env[definition.env];
    flags[name] = raw === undefined || String(raw).trim() === "" ? definition.default : parseBoolean(raw, definition.env);
  }
  return Object.freeze(flags);
}

let environmentFlags = parseFeatureFlags();
// Values saved from the Admin page; null until the office settings are loaded
// (unit tests that never open the database keep the environment values).
let overrides = null;
let activeFlags = environmentFlags;

function recompute() {
  activeFlags = Object.freeze({ ...environmentFlags, ...(overrides || {}) });
  return activeFlags;
}

export function featureFlags() {
  return activeFlags;
}

/** The values the environment file gives: the defaults copied on the first start. */
export function environmentFeatureFlags() {
  return environmentFlags;
}

export function isFeatureEnabled(name) {
  if (!Object.hasOwn(FEATURE_DEFINITIONS, name)) throw new Error(`Unknown feature flag: ${name}`);
  return activeFlags[name];
}

/** Applies the flags saved in the database (office settings). Unknown names are ignored. */
export function setFeatureOverrides(values) {
  overrides = values
    ? Object.fromEntries(Object.keys(FEATURE_DEFINITIONS).filter((name) => typeof values[name] === "boolean").map((name) => [name, values[name]]))
    : null;
  return recompute();
}

/** Re-reads the flags from the environment. For tests; the running server reads them once at start. */
export function reloadFeatureFlags(env = process.env) {
  environmentFlags = parseFeatureFlags(env);
  return recompute();
}

/** Route guard: a turned-off feature answers 404, as if the route did not exist. */
export function requireFeature(name) {
  return (_req, res, next) => {
    if (isFeatureEnabled(name)) return next();
    const label = FEATURE_DEFINITIONS[name].label;
    return res.status(404).json({
      error: `${label} are turned off for this office`,
      code: "FEATURE_DISABLED",
      feature: name,
    });
  };
}
