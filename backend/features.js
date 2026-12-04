import "./env.js";

// ---------------------------------------------------------------------------
// Feature flags: the features one instance has and another does not.
//
// Flags come from the instance's environment file only. They are read and
// validated once, here; an invalid value stops the start with a clear message.
// They cannot be changed from the Admin page (the page shows them read-only).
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

let activeFlags = parseFeatureFlags();

export function featureFlags() {
  return activeFlags;
}

export function isFeatureEnabled(name) {
  if (!Object.hasOwn(FEATURE_DEFINITIONS, name)) throw new Error(`Unknown feature flag: ${name}`);
  return activeFlags[name];
}

/** Re-reads the flags from the environment. For tests; the running server reads them once at start. */
export function reloadFeatureFlags(env = process.env) {
  activeFlags = parseFeatureFlags(env);
  return activeFlags;
}

/** Route guard: a turned-off feature answers 404, as if the route did not exist. */
export function requireFeature(name) {
  return (_req, res, next) => {
    if (isFeatureEnabled(name)) return next();
    const label = FEATURE_DEFINITIONS[name].label;
    return res.status(404).json({
      error: `${label} are turned off for this instance`,
      code: "FEATURE_DISABLED",
      feature: name,
    });
  };
}
