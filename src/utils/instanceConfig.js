// The instance values the frontend receives from GET /api/config. One build
// serves every instance: nothing here is decided at build time.
//
// Plain ESM with no browser-only imports: tests import it under Node.

export const PRODUCT_NAME = "Contech DC Dashboard";

function cleanText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

/** Fills in and type-checks the values the server sent. Unknown flags are kept; missing ones are false. */
export function normalizeInstanceConfig(raw = {}) {
  const features = raw && typeof raw.features === "object" && raw.features ? raw.features : {};
  return Object.freeze({
    instanceName: cleanText(raw.instanceName),
    docPrefix: cleanText(raw.docPrefix).toUpperCase(),
    sdReferencePrefix: cleanText(raw.sdReferencePrefix).toUpperCase(),
    storageNamespace: cleanText(raw.storageNamespace),
    logoUrl: raw.logoUrl ? String(raw.logoUrl) : null,
    features: Object.freeze(Object.fromEntries(Object.entries(features).map(([name, value]) => [name, value === true]))),
  });
}

export function isFeatureOn(config, name) {
  return Boolean(config?.features?.[name]);
}

/** Browser tab title: the instance first, so people always know which office they are in. */
export function documentTitle(config, page = "") {
  return [cleanText(config?.instanceName), cleanText(page), PRODUCT_NAME].filter(Boolean).join(" · ");
}

/** The logo address under the frontend's API root (the server returns it as /api/...). */
export function logoSource(config, apiUrl = "/api") {
  if (!config?.logoUrl) return null;
  return config.logoUrl.startsWith("/api/") ? `${apiUrl}${config.logoUrl.slice(4)}` : config.logoUrl;
}
