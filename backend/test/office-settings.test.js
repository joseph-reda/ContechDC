import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// One office's server with a throwaway database and folders. Its environment
// file gives the first values; after the first start they live in the database
// and change only from Admin → Settings.
const stamp = `${process.pid}`;
const testDatabase = path.resolve("backend", "data", `test-office-settings-${stamp}.sqlite`);
const testFolder = path.resolve("backend", "data", `test-office-settings-${stamp}`);
const testChecklists = path.join(testFolder, "CheachList");
fs.mkdirSync(testChecklists, { recursive: true });
// A 1×1 PNG used both as the environment logo and as an upload.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const environmentLogo = path.join(testFolder, "env-logo.png");
fs.writeFileSync(environmentLogo, PNG);
Object.assign(process.env, {
  INSTANCE_NAME: "First Office",
  DOC_PREFIX: "first-con",
  SESSION_COOKIE_NAME: "office_settings_test",
  FEATURE_CHECKLIST: "false",
  BRAND_LOGO_PATH: environmentLogo,
  STRICT_INSTANCE_PATHS: "true",
  DATABASE_FILE: testDatabase,
  WORD_TEMPLATE_DIR: testFolder,
  EXCEL_FILES_DIR: testFolder,
  CHECKLIST_TEMPLATE_DIR: testChecklists,
  INITIAL_ADMIN_USERNAME: "officeadmin",
  INITIAL_ADMIN_PASSWORD: "OfficeTest@123",
});
delete process.env.SD_REF_PREFIX;

const { readZipEntries, writeZipEntries } = await import("../office-zip.js");
// A plain cover so IR exports work in this strict office (from the unbranded PPIR form).
fs.writeFileSync(path.join(testFolder, "ARCH.docx"), writeZipEntries(readZipEntries(fs.readFileSync(path.resolve("backend", "templates", "PPIR.docx")))));

const { app } = await import("../server.js");
const { db, findItem, saveItem, saveProject } = await import("../db.js");
const { configureOfficeSettings } = await import("../office-settings.js");
const { instanceConfig, reloadInstanceConfig } = await import("../instance.js");

let server;
let baseUrl;
let adminCookie;
let engineerCookie;
let dcCookie;

function request(pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
}

async function login(username, password) {
  const response = await request("/login", { method: "POST", body: JSON.stringify({ username, password }) });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";", 1)[0];
}

function saveSettings(body, cookie = adminCookie) {
  return request("/admin/office-settings", { method: "PUT", headers: { Cookie: cookie }, body: JSON.stringify(body) });
}

async function config() {
  return (await request("/config")).json();
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  adminCookie = await login("officeadmin", "OfficeTest@123");
  saveProject({ name: "P1", description: "", counters: {} });
  for (const account of [
    { username: "office.engineer", role: "engineer", department: "ARCH", allowedRequestTypes: ["ir", "cpr"] },
    { username: "office.dc", role: "dc" },
  ]) {
    const created = await request("/users", { method: "POST", headers: { Cookie: adminCookie }, body: JSON.stringify({ ...account, password: "123456" }) });
    assert.equal(created.status, 201);
  }
  engineerCookie = await login("office.engineer", "123456");
  dcCookie = await login("office.dc", "123456");
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${testDatabase}${suffix}`, { force: true });
  fs.rmSync(testFolder, { recursive: true, force: true });
});

test("the first start copies the environment values into the database", async () => {
  const response = await request("/admin/office-settings", { headers: { Cookie: adminCookie } });
  assert.equal(response.status, 200);
  const { settings, history, deployment } = await response.json();
  assert.equal(settings.instanceName, "First Office");
  assert.equal(settings.docPrefix, "FIRST-CON");
  assert.equal(settings.sdReferencePrefix, "", "no SD_REF_PREFIX: derived from the document prefix");
  assert.equal(settings.effectiveSdReferencePrefix, "FIRST-SD-CON");
  assert.deepEqual(settings.features, { checklist: false });
  assert.deepEqual(settings.documentTypes, { IR: true, CPR: true, TR: true });
  assert.equal(settings.logo.fileName, "env-logo.png", "BRAND_LOGO_PATH is copied into the database");
  assert.equal(history.at(-1).action, "office.seed");
  assert.equal(deployment.databaseFile, testDatabase);

  const publicConfig = await config();
  assert.equal(publicConfig.instanceName, "First Office");
  assert.equal(publicConfig.docPrefix, "FIRST-CON");
  assert.match(publicConfig.logoUrl, /^\/api\/config\/logo\?v=/);
  const logo = await request("/config/logo");
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get("content-type"), "image/png");
  assert.match(logo.headers.get("content-security-policy"), /sandbox/);
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), PNG);
});

test("a later start keeps the saved values and ignores a changed environment file", async () => {
  const messages = [];
  process.env.INSTANCE_NAME = "Renamed In Env";
  process.env.DOC_PREFIX = "ENV-CHANGED";
  try {
    configureOfficeSettings(db, { log: (line) => messages.push(line) });
  } finally {
    process.env.INSTANCE_NAME = "First Office";
    process.env.DOC_PREFIX = "first-con";
  }
  assert.equal(instanceConfig().instanceName, "First Office");
  assert.equal((await config()).docPrefix, "FIRST-CON");
  assert.match(messages.join("\n"), /INSTANCE_NAME, DOC_PREFIX.*only applied to the first start/);
  const seeds = (await (await request("/admin/office-settings", { headers: { Cookie: adminCookie } })).json()).history
    .filter((entry) => entry.action === "office.seed");
  assert.equal(seeds.length, 1, "the copy from the environment file happens once");
});

test("a logo file moved away after the first start does not stop the server", async () => {
  // The file was copied into the database on the first start; the next start
  // must not need it any more.
  const missing = path.join(testFolder, "moved-away.png");
  try {
    assert.doesNotThrow(() => reloadInstanceConfig({ ...process.env, BRAND_LOGO_PATH: missing }));
    assert.doesNotThrow(() => configureOfficeSettings(db, { log: () => {} }));
    assert.equal((await request("/config/logo")).status, 200, "the logo is served from the database");
  } finally {
    reloadInstanceConfig(process.env);
  }
});

test("only administrators read or change the office settings", async () => {
  assert.equal((await fetch(`${baseUrl}/admin/office-settings`)).status, 401);
  for (const cookie of [engineerCookie, dcCookie]) {
    assert.equal((await request("/admin/office-settings", { headers: { Cookie: cookie } })).status, 403);
    assert.equal((await saveSettings({ instanceName: "Hijack" }, cookie)).status, 403);
    assert.equal((await request("/admin/office-settings/logo", { method: "DELETE", headers: { Cookie: cookie } })).status, 403);
  }
  assert.equal((await config()).instanceName, "First Office");
});

test("invalid values are refused and nothing is saved", async () => {
  for (const [body, pattern] of [
    [{ docPrefix: "BAD PREFIX" }, /letters, digits and single dashes/],
    [{ docPrefix: "" }, /prefix is required/],
    [{ instanceName: "   " }, /Office name is required/],
    [{ instanceName: "x".repeat(41) }, /at most 40/],
    [{ sdReferencePrefix: "a--b" }, /letters, digits/],
    [{ features: { checklist: "yes" } }, /must be true or false/],
    [{ features: { unknown: true } }, /Unknown features entry/],
    [{ documentTypes: { SD: true } }, /Unknown document types entry/],
    [{ documentTypes: { IR: false, CPR: false, TR: false } }, /At least one document type/],
    [{ storageNamespace: "other" }, /Unknown setting/],
  ]) {
    const response = await saveSettings(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match((await response.json()).error, pattern);
  }
  const { settings } = await (await request("/admin/office-settings", { headers: { Cookie: adminCookie } })).json();
  assert.equal(settings.docPrefix, "FIRST-CON");
  assert.deepEqual(settings.documentTypes, { IR: true, CPR: true, TR: true });
});

test("a new prefix applies at once to numbers, cover names and the audit log", async () => {
  const response = await saveSettings({ instanceName: "Second Name", docPrefix: "next-con" });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.deepEqual(saved.changes.map((change) => [change.field, change.before, change.after]), [
    ["instanceName", "First Office", "Second Name"],
    ["docPrefix", "FIRST-CON", "NEXT-CON"],
  ]);
  assert.equal(saved.history[0].action, "office.update");
  assert.deepEqual(saved.history[0].details.changes.map((change) => change.field), ["instanceName", "docPrefix"]);

  const publicConfig = await config();
  assert.equal(publicConfig.instanceName, "Second Name");
  assert.equal(publicConfig.docPrefix, "NEXT-CON");
  assert.equal(publicConfig.sdReferencePrefix, "NEXT-SD-CON");

  const preview = await (await request("/irs/next-number?project=P1&requestType=IR&department=ARCH", { headers: { Cookie: adminCookie } })).json();
  assert.equal(preview.irNo, "NEXT-CON-P1-IR-ARCH-001");

  const created = await request("/irs", { method: "POST", headers: { Cookie: engineerCookie }, body: JSON.stringify({ project: "P1", requestType: "IR", location: "Block 1", desc: "Plaster", revision: 0 }) });
  assert.equal(created.status, 201);
  const { item } = await created.json();
  const exported = await request(`/dc/documents/${item.id}/word`, { method: "POST", headers: { Cookie: dcCookie }, body: "{}" });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /filename="NEXT-CON-P1-IR-ARCH-0001-0\.docx"/);

  const unchanged = await saveSettings({ docPrefix: "NEXT-CON" });
  assert.deepEqual((await unchanged.json()).changes, [], "saving the same value records nothing");
});

test("drawing references stored with an earlier prefix get the current prefix once", async () => {
  const base = readZipEntries(fs.readFileSync(path.resolve("backend", "templates", "PPIR.docx")));
  fs.writeFileSync(path.join(testFolder, "ELECT.docx"), writeZipEntries(base.map((entry) => entry.name === "word/document.xml"
    ? { ...entry, data: Buffer.from(entry.data.toString("utf8").replace(/(<w:body\b[^>]*>)/, "$1<w:p><w:r><w:t>REFS {{RefSD}}</w:t></w:r></w:p>")) }
    : entry)));
  // The office used FIRST-CON (drawing references FIRST-SD-CON) until the previous test.
  saveItem("irs", { id: "refs-old-prefix", project: "P1", requestType: "IR", department: "ELECT", serialNumber: 40, irNo: "FIRST-CON-P1-IR-ELECT-040",
    location: "Block 1", desc: "Cables", revision: 0, refDrawings: ["FIRST-SD-CON-P1-ELECT-SD-017", "SD-018"], user: "office.engineer", createdAt: new Date().toISOString() });
  const exported = await request("/dc/documents/refs-old-prefix/word", { method: "POST", headers: { Cookie: dcCookie }, body: "{}" });
  assert.equal(exported.status, 200, await exported.clone().text());
  const xml = readZipEntries(Buffer.from(await exported.arrayBuffer())).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  assert.match(xml, /REFS NEXT-SD-CON-P1-ELECT-SD-017, NEXT-SD-CON-P1-ELECT-SD-018/);
  assert.doesNotMatch(xml, /FIRST-SD-CON/);
  const { settings } = await (await request("/admin/office-settings", { headers: { Cookie: adminCookie } })).json();
  assert.equal(settings.previousSdReferencePrefixes, undefined, "the earlier prefixes are kept internally, not shown");
});

test("a document type turned off cannot be created; its records stay readable and exportable", async () => {
  const existing = saveItem("irs", { id: "existing-cpr-7", project: "P1", requestType: "CPR", department: "Civil", serialNumber: 7, irNo: "OLD-CPR-007", location: "Slab", desc: "Pour", revision: 0, user: "office.engineer", createdAt: new Date().toISOString() });
  assert.equal((await saveSettings({ documentTypes: { CPR: false } })).status, 200);
  assert.deepEqual((await config()).documentTypes, { IR: true, CPR: false, TR: true });

  const refused = await request("/irs", { method: "POST", headers: { Cookie: engineerCookie }, body: JSON.stringify({ project: "P1", requestType: "CPR", location: "Slab", desc: "Pour", revision: 0 }) });
  assert.equal(refused.status, 403);
  const body = await refused.json();
  assert.equal(body.code, "DOCUMENT_TYPE_DISABLED");
  assert.match(body.error, /CPR requests are turned off for this office/);
  assert.equal((await request("/irs/next-number?project=P1&requestType=CPR", { headers: { Cookie: adminCookie } })).status, 403);

  const revision = await request("/revs", { method: "POST", headers: { Cookie: engineerCookie }, body: JSON.stringify({ project: "P1", parentDocumentId: existing.id, parentRequestType: "CPR", revText: "1" }) });
  assert.equal(revision.status, 403, "a CPR revision is a new CPR document");

  const actionC = await request("/update-action", { method: "POST", headers: { Cookie: dcCookie }, body: JSON.stringify({ collection: "irs", id: existing.id, action: "C" }) });
  assert.equal(actionC.status, 403);
  assert.equal(findItem("irs", existing.id).action, undefined, "a refused action C leaves the record unchanged");

  const listed = await (await request("/irs/all", { headers: { Cookie: dcCookie } })).json();
  assert.ok(listed.irs.some((record) => record.id === existing.id), "existing CPR records stay listed");
  const reports = await (await request("/reports/records?type=CPR", { headers: { Cookie: dcCookie } })).json();
  assert.ok(JSON.stringify(reports).includes(existing.id), "and stay in Reports");
  const ir = await request("/irs", { method: "POST", headers: { Cookie: engineerCookie }, body: JSON.stringify({ project: "P1", requestType: "IR", location: "Block 2", desc: "Paint", revision: 0 }) });
  assert.equal(ir.status, 201, "other types are not affected");

  assert.equal((await saveSettings({ documentTypes: { CPR: true } })).status, 200);
  const again = await request("/irs", { method: "POST", headers: { Cookie: engineerCookie }, body: JSON.stringify({ project: "P1", requestType: "CPR", location: "Slab", desc: "Pour", revision: 0 }) });
  assert.equal(again.status, 201, "turning the type on again restores creation");
});

test("the checklist switch is saved in the database and guards the checklist routes", async () => {
  assert.equal((await request("/checklists/options?requestType=IR&department=ARCH", { headers: { Cookie: adminCookie } })).status, 404);
  assert.equal((await saveSettings({ features: { checklist: true } })).status, 200);
  assert.equal((await config()).features.checklist, true);
  assert.notEqual((await request("/checklists/options?requestType=IR&department=ARCH", { headers: { Cookie: adminCookie } })).status, 404);
  assert.equal((await saveSettings({ features: { checklist: false } })).status, 200);
  assert.equal((await request("/admin/checklists", { headers: { Cookie: adminCookie } })).status, 404);
});

test("the logo is uploaded, replaced and removed from the Admin page", async () => {
  const upload = (data, name) => request("/admin/office-settings/logo", {
    method: "PUT",
    headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(name) },
    body: data,
  });
  const wrongType = await upload(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "logo.svg");
  assert.equal(wrongType.status, 400);
  assert.equal((await wrongType.json()).code, "LOGO_TYPE");
  const tooLarge = await upload(Buffer.concat([PNG, Buffer.alloc(600 * 1024)]), "big.png");
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).code, "LOGO_TOO_LARGE");
  const badName = await request("/admin/office-settings/logo", {
    method: "PUT",
    headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream", "X-File-Name": "100%-logo.png" },
    body: PNG,
  });
  assert.equal(badName.status, 200, "a malformed file name falls back to a plain one");
  assert.equal((await badName.json()).settings.logo.fileName, "logo");

  const replaced = await upload(PNG, "new logo.png");
  assert.equal(replaced.status, 200);
  const settings = (await replaced.json()).settings;
  assert.equal(settings.logo.fileName, "new logo.png");
  assert.equal((await request("/config/logo")).status, 200);

  const removed = await request("/admin/office-settings/logo", { method: "DELETE", headers: { Cookie: adminCookie } });
  assert.equal(removed.status, 200);
  const after = await removed.json();
  assert.equal(after.settings.logo, null);
  assert.equal(after.config.logoUrl, null);
  assert.equal((await request("/config/logo")).status, 404);
  assert.deepEqual(after.history.slice(0, 2).map((entry) => entry.summary), ["Removed the logo (new logo.png)", "Replaced the logo (logo → new logo.png)"]);
});
