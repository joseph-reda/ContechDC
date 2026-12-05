// The instance values the frontend receives from GET /api/config. One build
// serves every instance: nothing here is decided at build time.
//
// Plain ESM with no browser-only imports: tests import it under Node.

export const PRODUCT_NAME = "Contech DC Dashboard";

function cleanText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

/** Document types an office can turn on or off (Admin → Settings). */
export const OFFICE_DOCUMENT_TYPES = Object.freeze(["IR", "CPR", "TR"]);

/** Fills in and type-checks the values the server sent. Unknown flags are kept; missing ones are false. */
export function normalizeInstanceConfig(raw = {}) {
  const features = raw && typeof raw.features === "object" && raw.features ? raw.features : {};
  const types = raw && typeof raw.documentTypes === "object" && raw.documentTypes ? raw.documentTypes : {};
  return Object.freeze({
    instanceName: cleanText(raw.instanceName),
    docPrefix: cleanText(raw.docPrefix).toUpperCase(),
    sdReferencePrefix: cleanText(raw.sdReferencePrefix).toUpperCase(),
    storageNamespace: cleanText(raw.storageNamespace),
    logoUrl: raw.logoUrl ? String(raw.logoUrl) : null,
    features: Object.freeze(Object.fromEntries(Object.entries(features).map(([name, value]) => [name, value === true]))),
    // A type the server does not mention is on (an older server knows no switches).
    documentTypes: Object.freeze(Object.fromEntries(OFFICE_DOCUMENT_TYPES.map((type) => [type, types[type] !== false]))),
  });
}

export function isFeatureOn(config, name) {
  return Boolean(config?.features?.[name]);
}

/** True unless the office turned the type off. Types the office cannot switch (SD) are always "on" here. */
export function isDocumentTypeOn(config, type) {
  const key = String(type || "").trim().toUpperCase();
  if (!OFFICE_DOCUMENT_TYPES.includes(key)) return true;
  return config?.documentTypes?.[key] !== false;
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
