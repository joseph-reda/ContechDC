// The app normally runs at the site root. A build made with Vite's `--base`
// (for example the public demo at /contechdc/) serves every page under that
// prefix. These helpers keep full-page redirects inside the prefix.
// `import.meta.env` is undefined under plain Node (tests), so guard it.
const rawBase = (import.meta.env && import.meta.env.BASE_URL) || "/";

export const BASE = rawBase.endsWith("/") ? rawBase.slice(0, -1) : rawBase;

export function withBase(path) {
  if (!BASE) return path;
  return `${BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export function stripBase(pathname) {
  if (!BASE) return pathname;
  if (pathname === BASE) return "/";
  return pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : pathname;
}

export const IS_DEMO = Boolean(import.meta.env && import.meta.env.VITE_DEMO);
