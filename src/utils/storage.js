// Browser storage, namespaced per instance.
//
// Two instances on the same host keep separate localStorage only when their
// origins differ (another port does that). Instances served under sub-paths of
// one origin would share it, so every key carries the instance's namespace
// (its session cookie name, from GET /api/config): "contech_session:user".
//
// Plain ESM with no browser-only imports: tests import it under Node.

export const STORED_KEYS = Object.freeze(["user", "last_activity", "system_start_time"]);
// The original deployment's namespace. Its keys were stored without a prefix;
// they move under the prefix once, so signed-in people stay signed in.
export const LEGACY_NAMESPACE = "contech_session";

let namespace = "";

function browserStorage(storage) {
  return storage || globalThis.localStorage || null;
}

export function storageNamespace() {
  return namespace;
}

export function storageKey(name) {
  return namespace ? `${namespace}:${name}` : name;
}

export function setStorageNamespace(value, storage) {
  namespace = String(value || "").trim();
  const store = browserStorage(storage);
  if (!store || namespace !== LEGACY_NAMESPACE) return;
  for (const name of STORED_KEYS) {
    const legacy = store.getItem(name);
    if (legacy === null) continue;
    if (store.getItem(storageKey(name)) === null) store.setItem(storageKey(name), legacy);
    store.removeItem(name);
  }
}

export function getStored(name, storage) {
  return browserStorage(storage)?.getItem(storageKey(name)) ?? null;
}

export function setStored(name, value, storage) {
  browserStorage(storage)?.setItem(storageKey(name), String(value));
}

export function removeStored(name, storage) {
  browserStorage(storage)?.removeItem(storageKey(name));
}

/** The signed-in user saved at login, or null. */
export function readStoredUser(storage) {
  try {
    return JSON.parse(getStored("user", storage) || "null");
  } catch {
    return null;
  }
}

export function storeUser(user, storage) {
  setStored("user", JSON.stringify(user), storage);
}
