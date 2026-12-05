import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// A strict instance with its own throwaway database and template folders, so
// nothing here reads or writes the repository's Files/ or a real database.
const stamp = `${process.pid}`;
const testDatabase = path.resolve("backend", "data", `test-templates-db-${stamp}.sqlite`);
const testTemplates = path.resolve("backend", "data", `test-word-templates-${stamp}`);
const testChecklists = path.join(testTemplates, "CheachList");
fs.mkdirSync(testChecklists, { recursive: true });
Object.assign(process.env, {
  STRICT_INSTANCE_PATHS: "true",
  FEATURE_CHECKLIST: "true",
  DATABASE_FILE: testDatabase,
  WORD_TEMPLATE_DIR: testTemplates,
  EXCEL_FILES_DIR: testTemplates,
  CHECKLIST_TEMPLATE_DIR: testChecklists,
  INITIAL_ADMIN_USERNAME: "templateadmin",
  INITIAL_ADMIN_PASSWORD: "TemplateTest@123",
});

const { readZipEntries, writeZipEntries } = await import("../office-zip.js");

const coverBase = readZipEntries(fs.readFileSync(path.resolve("backend", "templates", "PPIR.docx")));
const checklistBase = readZipEntries(fs.readFileSync(path.resolve("Files", "CheachList", "8-Checklist for Gypsum Board.docx")));

/** A Word file whose body starts with a marker paragraph and the given extra text. */
function makeDocx(marker, { base = coverBase, extra = "{{irNo}}", entries = [] } = {}) {
  const output = base.map((entry) => entry.name === "word/document.xml"
    ? { ...entry, data: Buffer.from(entry.data.toString("utf8").replace(/(<w:body\b[^>]*>)/, `$1<w:p><w:r><w:t>${marker} ${extra}</w:t></w:r></w:p>`)) }
    : entry);
  return writeZipEntries([...output, ...entries]);
}

// The folder files an instance already had before the registry existed.
fs.writeFileSync(path.join(testTemplates, "ARCH.docx"), makeDocx("FOLDER-ARCH"));
fs.writeFileSync(path.join(testTemplates, "DEFAULT.docx"), makeDocx("FOLDER-DEFAULT"));
fs.writeFileSync(path.join(testTemplates, "CPR.docx"), makeDocx("FOLDER-CPR"));
fs.writeFileSync(path.join(testChecklists, "8-Checklist for Gypsum Board.docx"), makeDocx("FOLDER-CHECKLIST-08", { base: checklistBase }));

const { app } = await import("../server.js");
const { decodeTemplateHeader } = await import("../../src/utils/templateHeader.js");
const { corsMiddleware } = await import("../http-app.js");
const { db, saveItem, saveProject, findItem } = await import("../db.js");

let baseUrl;
let server;
let adminCookie;
let engineerCookie;

function request(pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(options.body && typeof options.body === "string" ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
}

function upload(pathname, buffer, fileName, cookie = adminCookie) {
  return fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(fileName) },
    body: buffer,
  });
}

async function templates() {
  const response = await request("/admin/word-templates", { headers: { Cookie: adminCookie } });
  assert.equal(response.status, 200);
  return (await response.json()).templates;
}

function findTemplate(list, { part = "cover", docType, department = "", project = "", checklistId, archived = false }) {
  return list.find((template) => template.part === part && template.archived === archived
    && (part === "checklist" ? template.checklistId === checklistId
      : template.docType === docType && template.department === department && template.project === project));
}

async function exportText(id) {
  const response = await request(`/dc/documents/${id}/word`, { method: "POST", headers: { Cookie: adminCookie }, body: "{}" });
  assert.equal(response.status, 200, await response.clone().text());
  const xml = readZipEntries(Buffer.from(await response.arrayBuffer())).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  return { template: response.headers.get("x-contech-template"), text: [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join("|") };
}

function saveRecord(id, fields) {
  saveItem("irs", { id, uniqueId: id, serialNumber: 1, revision: 0, receivedDate: "2026-12-01", desc: "Template test", ...fields });
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = await request("/login", { method: "POST", body: JSON.stringify({ username: "templateadmin", password: "TemplateTest@123" }) });
  assert.equal(login.status, 200);
  adminCookie = login.headers.get("set-cookie").split(";", 1)[0];
  saveProject({ name: "P1", description: "", counters: {} });
  saveProject({ name: "P2", description: "", counters: {} });
  const user = await request("/users", {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ username: "arch.engineer", password: "123456", role: "engineer", department: "ARCH", allowedRequestTypes: ["ir"] }),
  });
  assert.equal(user.status, 201);
  const engineerLogin = await request("/login", { method: "POST", body: JSON.stringify({ username: "arch.engineer", password: "123456" }) });
  engineerCookie = engineerLogin.headers.get("set-cookie").split(";", 1)[0];
  const rules = await request("/location-rules", {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ project: "P1", rules: [{ pattern: "Building 1201", type: "Building", floors: [] }] }),
  });
  assert.equal(rules.status, 200);
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${testDatabase}${suffix}`, { force: true });
  fs.rmSync(testTemplates, { recursive: true, force: true });
});

test("first start registers the files already in the folders, and exports do not change", async () => {
  const list = await templates();
  const arch = findTemplate(list, { docType: "IR", department: "ARCH" });
  assert.ok(arch, "ARCH.docx is registered as the IR ARCH template");
  assert.equal(arch.activeVersion.storage, "folder");
  assert.equal(arch.scope, "specific");
  assert.equal(findTemplate(list, { docType: "IR" }).scope, "general", "DEFAULT.docx is the IR general fallback");
  assert.ok(findTemplate(list, { docType: "CPR" }));
  assert.ok(findTemplate(list, { part: "checklist", checklistId: "checklist-08" }));
  assert.equal(findTemplate(list, { docType: "IR", department: "ELECT" }), undefined, "no file, no row");

  saveRecord("rec-arch", { requestType: "IR", department: "ARCH", project: "P1" });
  saveRecord("rec-elect", { requestType: "IR", department: "ELECT", project: "P1" });
  assert.match((await exportText("rec-arch")).text, /FOLDER-ARCH/);
  // ELECT.docx is not in the folder: the IR general fallback (DEFAULT.docx) is used.
  assert.match((await exportText("rec-elect")).text, /FOLDER-DEFAULT/);
  assert.equal((await templates()).find((template) => template.id === arch.id).records, 1);
});

test("only administrators reach the template routes", async () => {
  const arch = findTemplate(await templates(), { docType: "IR", department: "ARCH" });
  for (const [pathname, options] of [
    ["/admin/word-templates", {}],
    [`/admin/word-templates/${arch.id}/impact`, {}],
    [`/admin/word-templates/${arch.id}`, { method: "DELETE" }],
    [`/admin/word-templates/versions/${arch.activeVersion.id}/download`, {}],
  ]) {
    const response = await request(pathname, { ...options, headers: { Cookie: engineerCookie } });
    assert.equal(response.status, 403, pathname);
  }
  assert.equal((await upload("/admin/word-templates?part=cover&docType=IR&department=MECH", makeDocx("X"), "x.docx", engineerCookie)).status, 403);
  assert.equal((await request("/admin/word-templates")).status, 401);
});

test("uploads accept only safe .docx files and store them under a generated name", async () => {
  const valid = makeDocx("UPLOADED-ELECT");
  const reject = async (buffer, name, status, pattern) => {
    const response = await upload("/admin/word-templates?part=cover&docType=IR&department=ELECT", buffer, name);
    assert.equal(response.status, status, name);
    assert.match((await response.json()).error, pattern);
  };
  await reject(Buffer.from("plain text"), "notes.txt", 415, /Only Word documents/);
  await reject(valid, "macro.docm", 415, /Macro-enabled/);
  await reject(Buffer.from("not a zip at all"), "broken.docx", 400, /not a valid Word document/);
  await reject(makeDocx("M", { entries: [{ name: "word/vbaProject.bin", data: Buffer.from("vba") }] }), "hidden-macro.docx", 415, /macros/);
  await reject(writeZipEntries([{ name: "hello.txt", data: Buffer.from("x") }]), "empty.docx", 400, /word\/document\.xml is missing/);
  await reject(Buffer.concat([valid, Buffer.alloc(10.5 * 1024 * 1024)]), "huge.docx", 413, /larger than 10 MB/);
  const tooBigForTheServer = await upload("/admin/word-templates?part=cover&docType=IR&department=ELECT", Buffer.alloc(13 * 1024 * 1024), "big.docx");
  assert.equal(tooBigForTheServer.status, 413);

  const response = await upload("/admin/word-templates?part=cover&docType=IR&department=ELECT", valid, "..\\..\\..\\outside-evil.docx");
  assert.equal(response.status, 201, await response.clone().text());
  const { template } = await response.json();
  assert.equal(template.activeVersion.fileName, "outside-evil.docx", "only the base name is kept, as a label");
  assert.equal(template.activeVersion.storage, "managed");
  const stored = fs.readdirSync(path.join(testTemplates, "managed-templates"));
  assert.equal(stored.length, 1);
  assert.match(stored[0], /^[a-z0-9-]+\.docx$/);
  assert.ok(!fs.existsSync(path.resolve(testTemplates, "..", "outside-evil.docx")));
  assert.match((await exportText("rec-elect")).text, /UPLOADED-ELECT/, "the new specific template wins over the general one");

  const duplicate = await upload("/admin/word-templates?part=cover&docType=IR&department=ELECT", valid, "again.docx");
  assert.equal(duplicate.status, 409);
});

test("inspect lists placeholders, unknown ones, missing required ones and what the current file has", async () => {
  const response = await upload("/admin/word-templates/inspect?part=cover&docType=IR&department=ARCH", makeDocx("I", { base: [
    ...coverBase.filter((entry) => entry.name !== "word/document.xml"),
    { name: "word/document.xml", data: Buffer.from(coverBase.find((entry) => entry.name === "word/document.xml").data.toString("utf8").replace(/\{\{[^}]*\}\}/g, "")) },
  ], extra: "{{ProjectName}} {{ConsultantSignature}}" }), "check.docx");
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.ok(report.placeholders.some((placeholder) => placeholder.key === "projectname" && placeholder.known));
  assert.deepEqual(report.unknown, ["ConsultantSignature"]);
  assert.deepEqual(report.missingRequired, ["irno"]);
  assert.equal(report.comparedWith, "ARCH.docx");
  assert.ok(report.missingFromCurrent.includes("irno"));
});

test("replace keeps the old version; delete archives and falls back; restore brings it back", async () => {
  const arch = findTemplate(await templates(), { docType: "IR", department: "ARCH" });
  const replaced = await upload(`/admin/word-templates/${arch.id}/replace`, makeDocx("REPLACED-ARCH"), "ARCH v2.docx");
  assert.equal(replaced.status, 200);
  assert.equal((await replaced.json()).template.versionCount, 2);
  assert.match((await exportText("rec-arch")).text, /REPLACED-ARCH/, "export after replace uses the new file");

  const history = await (await request(`/admin/word-templates/${arch.id}/history`, { headers: { Cookie: adminCookie } })).json();
  assert.deepEqual(history.versions.map((version) => [version.number, version.active]), [[2, true], [1, false]]);
  const oldDownload = await request(`/admin/word-templates/versions/${history.versions[1].id}/download`, { headers: { Cookie: adminCookie } });
  assert.equal(oldDownload.status, 200);
  assert.match(readZipEntries(Buffer.from(await oldDownload.arrayBuffer())).find((entry) => entry.name === "word/document.xml").data.toString("utf8"), /FOLDER-ARCH/);

  const impact = await (await request(`/admin/word-templates/${arch.id}/impact`, { headers: { Cookie: adminCookie } })).json();
  assert.equal(impact.impact.records, 1);
  assert.equal(impact.impact.blocked, false);
  assert.equal(impact.impact.ownFallback.fileName, "DEFAULT.docx");
  assert.deepEqual(impact.impact.fallbacks.map((fallback) => [fallback.fileName, fallback.records, fallback.projects]), [["DEFAULT.docx", 1, ["P1"]]]);

  const archived = await request(`/admin/word-templates/${arch.id}`, { method: "DELETE", headers: { Cookie: adminCookie } });
  assert.equal(archived.status, 200);
  assert.equal((await archived.json()).template.archived, true);
  // The folder file ARCH.docx is still there, but the archived slot does not revive it.
  assert.ok(fs.existsSync(path.join(testTemplates, "ARCH.docx")));
  assert.match((await exportText("rec-arch")).text, /FOLDER-DEFAULT/);

  const restored = await request(`/admin/word-templates/${arch.id}/restore`, { method: "POST", headers: { Cookie: adminCookie } });
  assert.equal(restored.status, 200);
  assert.match((await exportText("rec-arch")).text, /REPLACED-ARCH/);

  const audit = (await (await request(`/admin/word-templates/${arch.id}/history`, { headers: { Cookie: adminCookie } })).json()).audit;
  assert.deepEqual(audit.map((entry) => entry.action), ["template.restore", "template.archive", "template.replace", "template.register"]);
  assert.ok(audit.slice(0, 3).every((entry) => entry.actor === "templateadmin"));
});

test("the last usable template of a type cannot be deleted; a project template falls back to the type's", async () => {
  const cpr = findTemplate(await templates(), { docType: "CPR" });
  const blocked = await request(`/admin/word-templates/${cpr.id}`, { method: "DELETE", headers: { Cookie: adminCookie } });
  assert.equal(blocked.status, 409);
  const body = await blocked.json();
  assert.equal(body.code, "TEMPLATE_LAST");
  assert.equal(findTemplate(await templates(), { docType: "CPR" }).archived, false);

  const projectSpecific = await upload("/admin/word-templates?part=cover&docType=CPR&department=&project=P2", makeDocx("CPR-P2"), "cpr-p2.docx");
  assert.equal(projectSpecific.status, 201);
  saveRecord("rec-cpr-p1", { requestType: "CPR", department: "Civil", project: "P1" });
  saveRecord("rec-cpr-p2", { requestType: "CPR", department: "Civil", project: "P2" });
  assert.match((await exportText("rec-cpr-p1")).text, /FOLDER-CPR/);
  assert.match((await exportText("rec-cpr-p2")).text, /CPR-P2/);
  const { template } = await projectSpecific.json();
  const impact = (await (await request(`/admin/word-templates/${template.id}/impact`, { headers: { Cookie: adminCookie } })).json()).impact;
  assert.equal(impact.ownFallback.fileName, "CPR.docx");
  assert.equal((await request(`/admin/word-templates/${template.id}`, { method: "DELETE", headers: { Cookie: adminCookie } })).status, 200);
  assert.match((await exportText("rec-cpr-p2")).text, /FOLDER-CPR/);
});

test("test export renders a version with sample data", async () => {
  const arch = findTemplate(await templates(), { docType: "IR", department: "ARCH" });
  const response = await request(`/admin/word-templates/versions/${arch.activeVersion.id}/sample`, { method: "POST", headers: { Cookie: adminCookie } });
  assert.equal(response.status, 200);
  const xml = readZipEntries(Buffer.from(await response.arrayBuffer())).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  assert.match(xml, /REPLACED-ARCH/);
  assert.match(xml, /SAMPLE DATA/);
});

test("checklists: create, assign by department and project, reorder, replace, archive and restore", async () => {
  const created = await upload("/admin/word-templates?part=checklist&checklistNumber=50&label=Checklist%20for%20Ceilings&departments=ARCH",
    makeDocx("UPLOADED-CHECKLIST-50", { base: checklistBase }), "ceilings.docx");
  assert.equal(created.status, 201, await created.clone().text());
  const checklistTemplate = (await created.json()).template;
  assert.equal(checklistTemplate.checklistId, "checklist-50");
  const duplicate = await upload("/admin/word-templates?part=checklist&checklistNumber=50&label=Again&departments=ARCH", makeDocx("X", { base: checklistBase }), "again.docx");
  assert.equal(duplicate.status, 409);

  const admin = await (await request("/admin/checklists", { headers: { Cookie: adminCookie } })).json();
  assert.ok(admin.templates.some((template) => template.id === "checklist-50" && template.archived === false));
  assert.deepEqual(admin.projects.sort(), ["P1", "P2"]);

  // Edit: rename, assign 50 to ARCH for P1 only, and put it before 08 (reorder).
  const saved = await request("/admin/checklists", {
    method: "PUT",
    headers: { Cookie: adminCookie },
    body: JSON.stringify({ entries: [
      { id: "checklist-50", name: "Ceilings", departments: ["ARCH"], projects: ["P1"] },
      { id: "checklist-08", name: "Gypsum Board", departments: ["ARCH"] },
    ] }),
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const options = async (project) => (await (await request(`/checklists/options?requestType=IR&department=ARCH${project === undefined ? "" : `&project=${project}`}`, { headers: { Cookie: engineerCookie } })).json()).options.map((option) => option.id);
  assert.deepEqual(await options("P1"), ["checklist-50", "checklist-08"], "saved order is the order engineers see");
  assert.deepEqual(await options("P2"), ["checklist-08"], "checklist 50 is limited to P1");
  assert.deepEqual(await options(), ["checklist-50", "checklist-08"]);

  const wrongProject = await request("/irs", {
    method: "POST",
    headers: { Cookie: engineerCookie },
    body: JSON.stringify({ project: "P2", department: "ARCH", requestType: "IR", location: "Building 1201", desc: "Ceiling", checklistId: "checklist-50" }),
  });
  assert.equal(wrongProject.status, 400);

  const createdRecord = await request("/irs", {
    method: "POST",
    headers: { Cookie: engineerCookie },
    body: JSON.stringify({ project: "P1", department: "ARCH", requestType: "IR", location: "Building 1201", desc: "Ceiling", checklistId: "checklist-50", checklistTemplateVersionId: "forged" }),
  });
  assert.equal(createdRecord.status, 201, await createdRecord.clone().text());
  const record = (await createdRecord.json()).item;
  assert.equal(record.checklistName, "Ceilings");
  assert.equal(findItem("irs", record.id).checklistTemplateVersionId, checklistTemplate.activeVersion.id, "the record pins the checklist version it was created with");
  assert.match((await exportText(record.id)).text, /UPLOADED-CHECKLIST-50/);

  // Replace the checklist file: the existing record keeps its version, a new one gets the new file.
  const replaced = await upload(`/admin/word-templates/${checklistTemplate.id}/replace`, makeDocx("REPLACED-CHECKLIST-50", { base: checklistBase }), "ceilings v2.docx");
  assert.equal(replaced.status, 200);
  const oldExport = await exportText(record.id);
  assert.match(oldExport.text, /UPLOADED-CHECKLIST-50/);
  assert.doesNotMatch(oldExport.text, /REPLACED-CHECKLIST-50/);
  assert.match(oldExport.template, /\+ ceilings\.docx$/, "the export names the checklist version it used");
  const second = await request("/irs", {
    method: "POST",
    headers: { Cookie: engineerCookie },
    body: JSON.stringify({ project: "P1", department: "ARCH", requestType: "IR", location: "Building 1201", desc: "Ceiling 2", checklistId: "checklist-50" }),
  });
  assert.match((await exportText((await second.json()).item.id)).text, /REPLACED-CHECKLIST-50/);

  // Delete (archive): impact names the assignments, engineers lose it, old records still export.
  const impact = (await (await request(`/admin/word-templates/${checklistTemplate.id}/impact`, { headers: { Cookie: adminCookie } })).json()).impact;
  assert.equal(impact.records, 2);
  assert.deepEqual(impact.assignments, { departments: ["ARCH"], projects: ["P1"] });
  assert.equal((await request(`/admin/word-templates/${checklistTemplate.id}`, { method: "DELETE", headers: { Cookie: adminCookie } })).status, 200);
  assert.deepEqual(await options("P1"), ["checklist-08"]);
  assert.match((await exportText(record.id)).text, /UPLOADED-CHECKLIST-50/);
  const archivedPick = await request("/irs", {
    method: "POST",
    headers: { Cookie: engineerCookie },
    body: JSON.stringify({ project: "P1", department: "ARCH", requestType: "IR", location: "Building 1201", desc: "Ceiling 3", checklistId: "checklist-50" }),
  });
  assert.equal(archivedPick.status, 400);
  const archivedAdmin = await (await request("/admin/checklists", { headers: { Cookie: adminCookie } })).json();
  assert.ok(archivedAdmin.entries.some((entry) => entry.id === "checklist-50"), "the assignment is kept for a restore");

  assert.equal((await request(`/admin/word-templates/${checklistTemplate.id}/restore`, { method: "POST", headers: { Cookie: adminCookie } })).status, 200);
  assert.deepEqual(await options("P1"), ["checklist-50", "checklist-08"]);
});

test("with Word checklists turned off, checklist templates are hidden and their routes refused", async () => {
  const setChecklist = (on) => request("/admin/office-settings", { method: "PUT", headers: { Cookie: adminCookie, "Content-Type": "application/json" }, body: JSON.stringify({ features: { checklist: on } }) });
  assert.equal((await setChecklist(false)).status, 200);
  try {
    assert.ok((await templates()).every((template) => template.part === "cover"));
    const response = await upload("/admin/word-templates?part=checklist&checklistNumber=51&label=X&departments=ARCH", makeDocx("X", { base: checklistBase }), "x.docx");
    assert.equal(response.status, 404);
    assert.equal((await response.json()).code, "FEATURE_DISABLED");
    assert.equal((await request("/admin/checklists", { headers: { Cookie: adminCookie } })).status, 404);
  } finally {
    assert.equal((await setChecklist(true)).status, 200);
  }
});

test("a template named in Arabic exports, and the download header names it", async () => {
  const arabicName = "نموذج فحص – ميكانيكا.docx";
  const response = await upload("/admin/word-templates?part=cover&docType=IR&department=MECH", makeDocx("ARABIC-NAME-MECH"), arabicName);
  assert.equal(response.status, 201, await response.clone().text());
  saveRecord("rec-mech-arabic", { requestType: "IR", department: "MECH", project: "P1" });
  const exported = await exportText("rec-mech-arabic");
  assert.match(exported.text, /ARABIC-NAME-MECH/);
  assert.equal(decodeTemplateHeader(exported.template), arabicName);
  assert.equal(decodeTemplateHeader("ARCH.docx + 1-Checklist.docx"), "ARCH.docx + 1-Checklist.docx", "plain names are sent unchanged");
});

test("records saved before checklists were pinned keep their folder file after a replace", async () => {
  // A record from before versions were pinned: a folder checklist, no checklistTemplateVersionId.
  saveRecord("rec-legacy-checklist", { requestType: "IR", department: "ARCH", project: "P1", location: "Building 1201", checklistId: "checklist-08", checklistName: "Gypsum Board" });
  assert.match((await exportText("rec-legacy-checklist")).text, /FOLDER-CHECKLIST-08/);
  const checklist = findTemplate(await templates(), { part: "checklist", checklistId: "checklist-08" });
  const replaced = await upload(`/admin/word-templates/${checklist.id}/replace`, makeDocx("REPLACED-CHECKLIST-08", { base: checklistBase }), "gypsum v2.docx");
  assert.equal(replaced.status, 200, await replaced.clone().text());
  const legacy = await exportText("rec-legacy-checklist");
  assert.match(legacy.text, /FOLDER-CHECKLIST-08/);
  assert.doesNotMatch(legacy.text, /REPLACED-CHECKLIST-08/);
  const created = await request("/irs", {
    method: "POST",
    headers: { Cookie: engineerCookie },
    body: JSON.stringify({ project: "P1", department: "ARCH", requestType: "IR", location: "Building 1201", desc: "Gypsum", checklistId: "checklist-08" }),
  });
  assert.equal(created.status, 201, await created.clone().text());
  assert.match((await exportText((await created.json()).item.id)).text, /REPLACED-CHECKLIST-08/, "a new record uses the replacement");
});

test("a checklist file added or renamed in the folder is picked up without a restart", async () => {
  const original = path.join(testChecklists, "10-Checklist for Masonry works.docx");
  fs.writeFileSync(original, makeDocx("FOLDER-CHECKLIST-10", { base: checklistBase }));
  const added = findTemplate(await templates(), { part: "checklist", checklistId: "checklist-10" });
  assert.ok(added, "a new folder file is registered on the next read");
  assert.equal(added.activeVersion.fileName, "10-Checklist for Masonry works.docx");
  saveRecord("rec-checklist-10", { requestType: "IR", department: "ARCH", project: "P1", location: "Building 1201", checklistId: "checklist-10", checklistName: "Masonry" });
  assert.match((await exportText("rec-checklist-10")).text, /FOLDER-CHECKLIST-10/);

  // Renamed by hand: the checklist follows the file that now carries its number.
  const renamed = path.join(testChecklists, "10-Masonry works v2.docx");
  fs.renameSync(original, renamed);
  fs.writeFileSync(renamed, makeDocx("RENAMED-CHECKLIST-10", { base: checklistBase }));
  const followed = findTemplate(await templates(), { part: "checklist", checklistId: "checklist-10" });
  assert.equal(followed.id, added.id, "the same checklist, not a second one");
  assert.equal(followed.activeVersion.fileName, "10-Masonry works v2.docx");
  assert.equal(followed.activeVersion.storage, "folder");
  assert.match((await exportText("rec-checklist-10")).text, /RENAMED-CHECKLIST-10/);
  const admin = await (await request("/admin/checklists", { headers: { Cookie: adminCookie } })).json();
  assert.ok(!admin.invalidTemplates?.some((entry) => /Masonry/.test(entry.sourceName)), "the checklist is not reported as missing");
});

test("upload bodies are read only by upload routes, after the permission check, within their limit", async () => {
  // An anonymous raw body is never read as an upload.
  const anonymous = await fetch(`${baseUrl}/admin/word-templates?part=cover&docType=IR`, {
    method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: Buffer.alloc(3 * 1024 * 1024),
  });
  assert.equal(anonymous.status, 401);
  const login = await fetch(`${baseUrl}/login`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: Buffer.alloc(1024) });
  assert.ok(login.status >= 400 && login.status < 500, `a raw body on a JSON route is refused, got ${login.status}`);

  // A streamed body with no Content-Length is cut off at the limit.
  const chunk = Buffer.alloc(1024 * 1024);
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent >= 12) return controller.close();
      sent += 1;
      controller.enqueue(chunk);
    },
  });
  const streamed = await fetch(`${baseUrl}/admin/word-templates/inspect?part=cover&docType=IR`, {
    method: "POST", duplex: "half",
    headers: { Cookie: adminCookie, "Content-Type": "application/octet-stream", "X-File-Name": "big.docx" },
    body: stream,
  });
  assert.equal(streamed.status, 413);
  assert.equal((await streamed.json()).code, "TEMPLATE_TOO_LARGE");

  // A ZIP whose entry declares a tiny size but inflates to far more is refused before it is expanded.
  const honest = writeZipEntries([...coverBase.filter((entry) => entry.name !== "word/document.xml"),
    { name: "word/document.xml", data: Buffer.alloc(40 * 1024 * 1024, 0x41) }]);
  const bomb = Buffer.from(honest);
  let central = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  while (central >= 0) {
    const nameLength = bomb.readUInt16LE(central + 28);
    if (bomb.subarray(central + 46, central + 46 + nameLength).toString("utf8") === "word/document.xml") bomb.writeUInt32LE(10, central + 24);
    central = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), central + 4);
  }
  assert.throws(() => readZipEntries(bomb, { maxUncompressedBytes: 80 * 1024 * 1024 }), /size mismatch in word\/document\.xml/);
  const refused = await upload("/admin/word-templates?part=cover&docType=IR&department=SURV", bomb, "bomb.docx");
  assert.equal(refused.status, 400);
});

test("cross-origin uploads may send the file name and read the template name", () => {
  const headers = {};
  const res = { statusCode: 200, setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end() {} };
  corsMiddleware(["http://frontend.test"])({ method: "OPTIONS", headers: { origin: "http://frontend.test" } }, res, () => {});
  assert.match(headers["access-control-allow-headers"], /X-File-Name/);
  assert.match(headers["access-control-expose-headers"], /X-Contech-Template/);
});
