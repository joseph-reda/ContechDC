import { API_URL } from "../config";
import { stripBase, withBase } from "./basePath";
import { getStored, removeStored, storageKey } from "./storage";

// One place that ends a session. Everything that logs out goes through here.
// Keys are namespaced per instance (src/utils/storage.js).
const LOCAL_KEYS = ["user", "last_activity"];
const PUBLIC_PREFIXES = ["/login", "/design"];
// Design screens that sit behind ProtectedRoute: they are not public.
const PROTECTED_DESIGN_PATHS = ["/design/c/records", "/design/c/queue", "/design/c/archive", "/design/c/reports"];

export function clearLocalSession() {
  for (const key of LOCAL_KEYS) removeStored(key);
}

/**
 * Logs out: clears the local session first (so no screen can still read it),
 * asks the server to drop the session cookie, then REPLACES the current history
 * entry with the login page, so Back does not return to the protected page.
 */
export async function logout() {
  clearLocalSession();
  try {
    await fetch(`${API_URL}/logout`, { method: "POST", credentials: "include", keepalive: true });
  } catch {
    // The local session is already gone; the cookie expires on its own.
  }
  window.location.replace(withBase("/login"));
}

function isPublicPath() {
  const pathname = stripBase(window.location.pathname);
  if (PROTECTED_DESIGN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return false;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Guards against the browser Back button after logout: a page restored from the
 * back/forward cache, or an open tab of a session that another tab ended, goes
 * to the login page instead of showing protected content.
 */
export function installSessionGuards() {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && !getStored("user") && !isPublicPath()) window.location.replace(withBase("/login"));
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey("user") && !event.newValue && !isPublicPath()) window.location.replace(withBase("/login"));
  });
}
