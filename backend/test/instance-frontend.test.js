import assert from "node:assert/strict";
import test from "node:test";

import {
  getStored,
  LEGACY_NAMESPACE,
  readStoredUser,
  removeStored,
  setStorageNamespace,
  setStored,
  storageKey,
  storeUser,
} from "../../src/utils/storage.js";
import { documentTitle, isDocumentTypeOn, isFeatureOn, logoSource, normalizeInstanceConfig, PRODUCT_NAME } from "../../src/utils/instanceConfig.js";
import { dcNavItems } from "../../src/utils/dcNav.js";
import { decodeTemplateHeader, encodeTemplateHeader } from "../../src/utils/templateHeader.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    keys: () => [...values.keys()].sort(),
  };
}

test("browser storage keys carry the instance namespace", () => {
  const storage = memoryStorage();
  setStorageNamespace("second_session", storage);
  assert.equal(storageKey("user"), "second_session:user");
  storeUser({ username: "eng", role: "engineer" }, storage);
  setStored("last_activity", 5, storage);
  assert.deepEqual(storage.keys(), ["second_session:last_activity", "second_session:user"]);
  assert.deepEqual(readStoredUser(storage), { username: "eng", role: "engineer" });
  removeStored("user", storage);
  assert.equal(getStored("user", storage), null);
});

test("two namespaces on one origin never read or overwrite each other", () => {
  const storage = memoryStorage();
  setStorageNamespace("first_session", storage);
  storeUser({ username: "a" }, storage);
  setStorageNamespace("second_session", storage);
  assert.equal(readStoredUser(storage), null);
  storeUser({ username: "b" }, storage);
  setStorageNamespace("first_session", storage);
  assert.deepEqual(readStoredUser(storage), { username: "a" });
});

test("the original instance's unprefixed keys move under its namespace once, so its people stay signed in", () => {
  const storage = memoryStorage({ user: '{"username":"dc1"}', last_activity: "100", system_start_time: "1", other: "x" });
  setStorageNamespace(LEGACY_NAMESPACE, storage);
  assert.deepEqual(readStoredUser(storage), { username: "dc1" });
  assert.deepEqual(storage.keys(), ["contech_session:last_activity", "contech_session:system_start_time", "contech_session:user", "other"]);

  // Another instance never adopts unprefixed keys.
  const shared = memoryStorage({ user: '{"username":"dc1"}' });
  setStorageNamespace("second_session", shared);
  assert.equal(readStoredUser(shared), null);
  assert.deepEqual(shared.keys(), ["user"]);
});

test("instance config is normalized for the UI and the tab title", () => {
  const config = normalizeInstanceConfig({ instanceName: " Sodic ", docPrefix: "sodic-con", storageNamespace: "s", logoUrl: "/api/config/logo", features: { checklist: false, sd: true } });
  assert.equal(config.instanceName, "Sodic");
  assert.equal(config.docPrefix, "SODIC-CON");
  assert.equal(isFeatureOn(config, "checklist"), false);
  assert.equal(isFeatureOn(config, "sd"), true);
  assert.equal(isFeatureOn(config, "unknown"), false);
  assert.equal(documentTitle(config), `Sodic · ${PRODUCT_NAME}`);
  assert.equal(logoSource(config, "/contechdc/api"), "/contechdc/api/config/logo");
  assert.equal(logoSource(normalizeInstanceConfig({}), "/api"), null);
});

test("document types from the office settings: missing means on, off hides the DC page", () => {
  const defaults = normalizeInstanceConfig({});
  assert.deepEqual(defaults.documentTypes, { IR: true, CPR: true, TR: true }, "an older server sends no switches");
  const config = normalizeInstanceConfig({ documentTypes: { IR: true, CPR: false, TR: false } });
  assert.equal(isDocumentTypeOn(config, "ir"), true);
  assert.equal(isDocumentTypeOn(config, "CPR"), false);
  assert.equal(isDocumentTypeOn(config, "SD"), true, "types the office cannot switch are not hidden by this helper");

  const keys = (items) => items.map((item) => item.key);
  assert.deepEqual(keys(dcNavItems("ir", config.documentTypes)), ["ir", "archive", "revision", "report"]);
  assert.deepEqual(keys(dcNavItems("", { IR: false, CPR: false, TR: true })), ["tr", "archive", "report"], "no IR and no CPR: no revisions");
  assert.deepEqual(keys(dcNavItems("")), ["ir", "cpr", "tr", "archive", "revision", "report"], "without settings nothing is hidden");
  assert.equal(dcNavItems("tr", { IR: true, CPR: true, TR: true }).find((item) => item.key === "tr").current, true);
});

test("template names travel in a response header as Latin-1 safe text", () => {
  assert.equal(encodeTemplateHeader("ARCH.docx + 1-Checklist for Concrete.docx"), "ARCH.docx + 1-Checklist for Concrete.docx");
  for (const name of ["نموذج فحص.docx", "100% – final.docx", "cover “v2”.docx", ""]) {
    const encoded = encodeTemplateHeader(name);
    assert.match(encoded, /^[\x20-\x7E]*$/, name);
    assert.equal(decodeTemplateHeader(encoded), name);
  }
  assert.equal(encodeTemplateHeader(null), "");
  assert.equal(decodeTemplateHeader("50%-bad"), "50%-bad", "a value that is not percent-encoded is shown as it is");
});
