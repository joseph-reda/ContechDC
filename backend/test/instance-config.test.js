import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// A second instance, as an office other than the original one would run it:
// its own name, prefix, cookie, database and template folder, strict folders,
// and the checklist feature off. Each test file runs in its own process.
const stamp = `${process.pid}`;
const testDatabase = path.resolve("backend", "data", `test-instance-${stamp}.sqlite`);
const testTemplates = path.resolve("backend", "data", `test-instance-templates-${stamp}`);
fs.mkdirSync(testTemplates, { recursive: true });
Object.assign(process.env, {
  INSTANCE_NAME: "Second Office",
  DOC_PREFIX: "sodic-con",
  SESSION_COOKIE_NAME: "second_session",
  FEATURE_CHECKLIST: "false",
  STRICT_INSTANCE_PATHS: "true",
  DATABASE_FILE: testDatabase,
  WORD_TEMPLATE_DIR: testTemplates,
  EXCEL_FILES_DIR: testTemplates,
  CHECKLIST_TEMPLATE_DIR: path.resolve("Files", "CheachList"),
  INITIAL_ADMIN_USERNAME: "instanceadmin",
  INITIAL_ADMIN_PASSWORD: "InstanceTest@123",
});

const { readZipEntries, writeZipEntries } = await import("../office-zip.js");
// A plain cover template in the instance's own folder (from the unbranded PPIR form).
const plainCover = readZipEntries(fs.readFileSync(path.resolve("backend", "templates", "PPIR.docx")));
fs.writeFileSync(path.join(testTemplates, "ARCH.docx"), writeZipEntries(plainCover));

const { app, publicInstanceConfig } = await import("../server.js");
const { db, findItem, saveItem, saveProject } = await import("../db.js");
const { parseFeatureFlags } = await import("../features.js");
const { INSTANCE_DEFAULTS, loadInstanceConfig, wordTemplateDirectories, excelDirectories } = await import("../instance.js");
const { createWordDocument, exportSectionOrder, EXPORT_SECTION_ORDER, SINGLE_COVER_SECTION_ORDER } = await import("../word.js");
const { coverName, coverPrefix, DEFAULT_COVER_PREFIX } = await import("../../src/utils/documentNumber.js");

function request(baseUrl, pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
}

function documentXmlOf(buffer) {
  return readZipEntries(buffer).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
}

function textOf(xml) {
  return [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join("|");
}

let server;
let baseUrl;
let adminCookie;

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = await request(baseUrl, "/login", {
    method: "POST",
    body: JSON.stringify({ username: "instanceadmin", password: "InstanceTest@123" }),
  });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get("set-cookie").split(";", 1)[0];
  saveProject({ name: "D6-A1", description: "", counters: {} });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${testDatabase}${suffix}`, { force: true });
  fs.rmSync(testTemplates, { recursive: true, force: true });
});

test("GET /api/config returns the instance's public values and nothing secret", async () => {
  const response = await request(baseUrl, "/config");
  assert.equal(response.status, 200);
  const config = await response.json();
  assert.deepEqual(config, {
    instanceName: "Second Office",
    docPrefix: "SODIC-CON",
    sdReferencePrefix: "SODIC-SD-CON",
    storageNamespace: "second_session",
    logoUrl: null,
    features: { checklist: false },
    documentTypes: { IR: true, CPR: true, TR: true },
  });
  assert.doesNotMatch(JSON.stringify(config), /sqlite|password|InstanceTest|[\\/]data[\\/]/i);
  assert.deepEqual(publicInstanceConfig(), config);
  assert.equal((await request(baseUrl, "/config/logo")).status, 404, "no custom logo: the built-in mark is used");
});

test("the session cookie uses SESSION_COOKIE_NAME and ignores another instance's cookie", async () => {
  assert.match(adminCookie, /^second_session=/);
  const own = await request(baseUrl, "/session", { headers: { Cookie: adminCookie } });
  assert.equal(own.status, 200);
  const token = adminCookie.split("=", 2)[1];
  const foreign = await request(baseUrl, "/session", { headers: { Cookie: `contech_session=${token}` } });
  assert.equal(foreign.status, 401, "a cookie under the default name is not this instance's session");
  const logout = await request(baseUrl, "/logout", { method: "POST", headers: { Cookie: `contech_session=x; ${adminCookie}` } });
  assert.match(logout.headers.get("set-cookie"), /^second_session=;/);
  const again = await request(baseUrl, "/login", { method: "POST", body: JSON.stringify({ username: "instanceadmin", password: "InstanceTest@123" }) });
  adminCookie = again.headers.get("set-cookie").split(";", 1)[0];
});

test("cover names and stored numbers use DOC_PREFIX on backend and shared helper", async () => {
  assert.equal(coverPrefix(), "SODIC-CON");
  const item = { project: "Tower B", requestType: "IR", department: "Civil", serialNumber: 7, revision: 1 };
  assert.equal(coverName(item), "SODIC-CON-TOWER-B-IR-ST-0007-1");
  assert.equal(coverName(item, 1, DEFAULT_COVER_PREFIX), "BADYA-CON-TOWER-B-IR-ST-0007-1", "an explicit prefix wins");

  const created = await request(baseUrl, "/irs", {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ project: "D6-A1", requestType: "IR", department: "ARCH", desc: "Plastering", location: "Building 1201" }),
  });
  assert.equal(created.status, 201);
  const { item: stored } = await created.json();
  assert.equal(stored.irNo, "SODIC-CON-D6-A1-IR-ARCH-001");

  const word = await request(baseUrl, `/dc/documents/${stored.id}/word`, { method: "POST", headers: { Cookie: adminCookie }, body: "{}" });
  assert.equal(word.status, 200);
  assert.match(word.headers.get("content-disposition"), /SODIC-CON-D6-A1-IR-ARCH-0001-0\.docx/);
});

test("checklist off: routes answer 404, creation ignores checklist fields, export is two covers", async () => {
  for (const [method, route] of [["GET", "/checklists/options?requestType=IR&department=ARCH"], ["GET", "/admin/checklists"], ["PUT", "/admin/checklists"]]) {
    const response = await request(baseUrl, route, { method, headers: { Cookie: adminCookie }, ...(method === "PUT" ? { body: JSON.stringify({ entries: [] }) } : {}) });
    assert.equal(response.status, 404, `${method} ${route}`);
    const body = await response.json();
    assert.equal(body.code, "FEATURE_DISABLED");
    assert.match(body.error, /checklists are turned off/i);
  }

  // A checklist sent anyway is ignored, not validated (this id does not even exist).
  const created = await request(baseUrl, "/irs", {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ project: "D6-A1", requestType: "IR", department: "ARCH", desc: "Tiling", location: "Nowhere", checklistId: "checklist-99" }),
  });
  assert.equal(created.status, 201);
  const { item } = await created.json();
  assert.equal(item.checklistId, undefined);
  assert.equal(findItem("irs", item.id).checklistId, undefined);

  const revision = await request(baseUrl, "/revs", {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ project: "D6-A1", department: "ARCH", parentRequestType: "IR", revText: "1", checklistId: "checklist-99" }),
  });
  assert.equal(revision.status, 201);
  const { item: rev } = await revision.json();
  assert.equal(rev.checklistId, undefined);
  const revisionChecklist = await request(baseUrl, `/dc/documents/${rev.id}/checklist`, { method: "POST", headers: { Cookie: adminCookie }, body: "{}" });
  assert.equal(revisionChecklist.status, 404);

  assert.deepEqual(EXPORT_SECTION_ORDER, ["cover", "cover", "checklist"], "the shared order is unchanged");
  assert.deepEqual(SINGLE_COVER_SECTION_ORDER, ["cover", "checklist"], "the single-cover order is unchanged");
  assert.deepEqual(exportSectionOrder(item), ["cover", "cover"]);
  assert.deepEqual(exportSectionOrder({ sdNo: "X-SD-1" }), ["cover"]);

  // An old record that still carries a checklist exports as two covers and no checklist; its data is kept.
  const legacy = saveItem("irs", { ...findItem("irs", item.id), checklistId: "checklist-08", checklistName: "Gypsum Board" });
  const word = await request(baseUrl, `/dc/documents/${legacy.id}/word`, { method: "POST", headers: { Cookie: adminCookie }, body: "{}" });
  assert.equal(word.status, 200);
  assert.equal(word.headers.get("x-contech-template"), "ARCH.docx");
  const xml = documentXmlOf(Buffer.from(await word.arrayBuffer()));
  assert.equal((xml.match(/<w:sectPr\b/g) || []).length, 2, "two sections: cover, cover");
  assert.doesNotMatch(xml, /checklist-08_/);
  assert.equal(findItem("irs", legacy.id).checklistId, "checklist-08", "checklist data is never deleted");
});

test("checklist on again: the same instance restores routes and the checklist pages", async () => {
  // The environment file only seeds the first start; the switch is changed in Admin → Settings.
  const turnOn = await request(baseUrl, "/admin/office-settings", { method: "PUT", headers: { Cookie: adminCookie }, body: JSON.stringify({ features: { checklist: true } }) });
  assert.equal(turnOn.status, 200);
  try {
    assert.equal((await (await request(baseUrl, "/config")).json()).features.checklist, true);
    const options = await request(baseUrl, "/checklists/options?requestType=IR&department=ARCH", { headers: { Cookie: adminCookie } });
    assert.equal(options.status, 200);
    assert.ok((await options.json()).options.length > 0);
    assert.equal((await request(baseUrl, "/admin/checklists", { headers: { Cookie: adminCookie } })).status, 200);

    const item = { requestType: "IR", department: "ARCH", project: "D6-A1", serialNumber: 3, location: "Building 1201", desc: "Gypsum", checklistId: "checklist-08", receivedDate: "2026-11-02" };
    assert.deepEqual(exportSectionOrder(item), ["cover", "cover", "checklist"]);
    const xml = documentXmlOf(await createWordDocument(item));
    assert.equal((xml.match(/<w:sectPr\b/g) || []).length, 3, "cover, cover, checklist");
    assert.match(xml, /checklist-08_/);
    assert.ok(textOf(xml).split("SODIC-CON-D6-A1-IR-ARCH-0003-0").length - 1 >= 2, "both covers carry the instance's cover name");
  } finally {
    const turnOff = await request(baseUrl, "/admin/office-settings", { method: "PUT", headers: { Cookie: adminCookie }, body: JSON.stringify({ features: { checklist: false } }) });
    assert.equal(turnOff.status, 200);
  }
});

test("strict folders: only the instance's own template folder is searched", async () => {
  assert.deepEqual(wordTemplateDirectories(), [testTemplates]);
  assert.deepEqual(excelDirectories(), [testTemplates]);
  // CPR.docx exists in the repository's built-in (Badya-branded) templates but not in this
  // instance's folder: the export must fail instead of silently using the other office's file.
  await assert.rejects(
    createWordDocument({ requestType: "CPR", department: "Civil", project: "D6-A1", serialNumber: 1, receivedDate: "2026-11-02" }),
    /Word template not found: CPR\.docx\. Searched: [^;]*test-instance-templates/,
  );
});

test("defaults equal the original deployment and invalid values are refused", () => {
  const defaults = loadInstanceConfig({});
  assert.equal(defaults.instanceName, INSTANCE_DEFAULTS.instanceName);
  assert.equal(defaults.instanceName, "Badya");
  assert.equal(defaults.docPrefix, "BADYA-CON");
  assert.equal(defaults.sdReferencePrefix, "BADYA-SD-CON");
  assert.equal(defaults.sessionCookieName, "contech_session");
  assert.equal(defaults.strictPaths, false);
  assert.deepEqual(parseFeatureFlags({}), { checklist: true });
  assert.deepEqual(parseFeatureFlags({ FEATURE_CHECKLIST: " FALSE " }), { checklist: false });
  assert.equal(loadInstanceConfig({ DOC_PREFIX: "ABC", SD_REF_PREFIX: "abc-drawings" }).sdReferencePrefix, "ABC-DRAWINGS");

  assert.throws(() => parseFeatureFlags({ FEATURE_CHECKLIST: "maybe" }), /FEATURE_CHECKLIST must be "true" or "false", not "maybe"/);
  assert.throws(() => loadInstanceConfig({ DOC_PREFIX: "BAD PREFIX" }), /DOC_PREFIX must be letters/);
  assert.throws(() => loadInstanceConfig({ SESSION_COOKIE_NAME: "a b" }), /SESSION_COOKIE_NAME/);
  assert.throws(() => loadInstanceConfig({ STRICT_INSTANCE_PATHS: "true" }), /DATABASE_FILE is required/);
  assert.throws(() => loadInstanceConfig({ BRAND_LOGO_PATH: "logo.gif" }), /BRAND_LOGO_PATH must be a \.png/);
  // The file itself is read only on the first start (office settings), so a
  // logo moved away later does not stop the server.
  assert.match(loadInstanceConfig({ BRAND_LOGO_PATH: "missing-logo.png" }).brandLogoPath, /missing-logo\.png$/);
});

test("an invalid flag stops the server before it opens a database", () => {
  const database = path.resolve("backend", "data", `test-never-created-${stamp}.sqlite`);
  const result = spawnSync(process.execPath, ["backend/server.js"], {
    env: { ...process.env, FEATURE_CHECKLIST: "yes", STRICT_INSTANCE_PATHS: "false", DATABASE_FILE: database, PORT: "0" },
    encoding: "utf8",
    timeout: 20000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /FEATURE_CHECKLIST must be "true" or "false", not "yes"/);
  assert.equal(fs.existsSync(database), false);

  const missingEnv = spawnSync(process.execPath, ["backend/server.js"], {
    env: { ...process.env, ENV_FILE: ".env.does-not-exist" },
    encoding: "utf8",
    timeout: 20000,
  });
  assert.notEqual(missingEnv.status, 0);
  assert.match(missingEnv.stderr, /ENV_FILE points to a file that does not exist/);
});
