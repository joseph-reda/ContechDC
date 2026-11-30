import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const testDatabase = path.resolve("backend", "data", `group-actions-${process.pid}.sqlite`);
process.env.DATABASE_FILE = testDatabase;
process.env.INITIAL_ADMIN_USERNAME = "groupadmin";
process.env.INITIAL_ADMIN_PASSWORD = "GroupAdmin@123";

const { app } = await import("../server.js");
const { db, findItem, saveItem, saveProject } = await import("../db.js");

test.after(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${testDatabase}${suffix}`, { force: true });
});

function request(baseUrl, pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
}

function seed(project, type, department, serialNumber, extra = {}) {
  const id = `${project}-${type}-${department}-${serialNumber}`.toLowerCase();
  saveItem("irs", {
    id, uniqueId: id, project, requestType: type, department, serialNumber,
    irNo: `BADYA-CON-${project}-${type}-${department}-${String(serialNumber).padStart(3, "0")}`,
    createdAt: `2026-01-01T08:${String(serialNumber % 60).padStart(2, "0")}:00.000Z`,
    user: "seed", isDone: false, isArchived: false, ...extra,
  });
  return id;
}

test("Copy All and Archive All act only on one type + department + project table", async (context) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  context.after(async () => { await new Promise((resolve) => server.close(resolve)); });

  const login = await request(baseUrl, "/login", {
    method: "POST", body: JSON.stringify({ username: "groupadmin", password: "GroupAdmin@123" }),
  });
  const cookie = login.headers.get("set-cookie").split(";", 1)[0];
  const post = (pathname, body, headers = { Cookie: cookie }) => request(baseUrl, pathname, { method: "POST", headers, body: JSON.stringify(body) });

  // Civil / Architecture / Electrical each sent IRs for projects A7 and A6.
  const ids = {};
  for (const department of ["Civil", "ARCH", "ELECT"]) {
    for (const project of ["A7", "A6"]) {
      ids[`${department}/${project}`] = [seed(project, "IR", department, 3), seed(project, "IR", department, 1), seed(project, "IR", department, 2)];
    }
  }
  const civilA7Cpr = seed("A7", "CPR", "Civil", 1);
  const civilA7Tr = seed("A7", "TR", "Civil", 1);
  saveItem("revs", { id: "rev-civil-a7", uniqueId: "rev-civil-a7", revNo: "REV-1", isRevision: true, project: "A7", department: "Civil", isArchived: false, createdAt: "2026-01-02T08:00:00.000Z" });
  const archivedState = () => Object.fromEntries([...Object.values(ids).flat(), civilA7Cpr, civilA7Tr].map((id) => [id, findItem("irs", id).isArchived]));

  // Copy All: only the records of the table, ordered by serial number.
  const copy = await post("/copy/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"] });
  assert.equal(copy.status, 200);
  const copied = await copy.json();
  assert.deepEqual(copied.records.map((record) => record.serialNumber), [1, 2, 3]);
  assert.ok(copied.records.every((record) => record.project === "A7" && record.department === "Civil" && record.requestType === "IR"));

  // The department can be written as an alias: ST means Civil.
  assert.equal((await post("/copy/group", { project: "A7", requestType: "IR", department: "ST", ids: ids["Civil/A7"] })).status, 200);

  // Any id from another department, project or type rejects the whole request.
  for (const [label, foreign] of [
    ["other department", ids["ARCH/A7"][0]],
    ["other project", ids["Civil/A6"][0]],
    ["other type", civilA7Cpr],
    ["revision", "rev-civil-a7"],
  ]) {
    for (const endpoint of ["/copy/group", "/archive/group"]) {
      const response = await post(endpoint, { project: "A7", requestType: "IR", department: "Civil", ids: [...ids["Civil/A7"], foreign] });
      assert.equal(response.status, 400, `${endpoint} must reject ${label}`);
      const body = await response.json();
      assert.equal(body.code, "GROUP_MISMATCH");
      assert.deepEqual(body.mismatchedIds, [foreign]);
    }
  }
  assert.ok(Object.values(archivedState()).every((archived) => archived === false), "a rejected request changes nothing");

  // Unknown ids, missing fields, wrong types and anonymous callers.
  assert.equal((await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ["nope"] })).status, 404);
  assert.equal((await post("/archive/group", { project: "A7", requestType: "IR", ids: ids["Civil/A7"] })).status, 400, "department is required");
  assert.equal((await post("/archive/group", { requestType: "IR", department: "Civil", ids: ids["Civil/A7"] })).status, 400, "project is required");
  assert.equal((await post("/archive/group", { project: "A7", department: "Civil", ids: ids["Civil/A7"] })).status, 400, "type is required");
  assert.equal((await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: [] })).status, 400, "ids are required");
  assert.equal((await post("/copy/group", { project: "A7", requestType: "REVISION", department: "Civil", ids: ["rev-civil-a7"] })).status, 400, "REVISION is a kind, not a type");
  assert.equal((await post("/copy/group", { project: "A7", requestType: "IR", kind: "other", department: "Civil", ids: ids["Civil/A7"] })).status, 400, "kind must be normal, revision or all");
  assert.ok([401, 403].includes((await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"] }, {})).status));

  // Preview counts without changing anything.
  const preview = await (await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"], preview: true })).json();
  assert.equal(preview.eligibleCount, 3);
  assert.ok(Object.values(archivedState()).every((archived) => archived === false));

  // Archive All: exactly the three Civil / A7 IRs.
  const archived = await (await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"] })).json();
  assert.equal(archived.archivedCount, 3);
  assert.deepEqual(new Set(archived.archivedIds), new Set(ids["Civil/A7"]));
  const state = archivedState();
  for (const [group, groupIds] of Object.entries(ids)) {
    for (const id of groupIds) assert.equal(state[id], group === "Civil/A7", `${id} in ${group}`);
  }
  assert.equal(state[civilA7Cpr], false);
  assert.equal(state[civilA7Tr], false);
  assert.equal(findItem("revs", "rev-civil-a7").isArchived, false);

  // Archiving the same table again is a no-op, and archived records stay copyable.
  assert.equal((await (await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"] })).json()).archivedCount, 0);
  assert.equal((await post("/copy/group", { project: "A7", requestType: "IR", department: "Civil", ids: ids["Civil/A7"] })).status, 200);

  // A revision table can be archived on its own: kind "revision" under the type it revises.
  assert.equal((await post("/archive/group", { project: "A7", requestType: "IR", department: "Civil", ids: ["rev-civil-a7"] })).status, 400, "a revision is not in the normal table");
  assert.equal((await post("/archive/group", { project: "A7", requestType: "CPR", kind: "revision", department: "Civil", ids: ["rev-civil-a7"] })).status, 400, "an IR revision is not in the CPR revision table");
  const revisionArchive = await (await post("/archive/group", { project: "A7", requestType: "IR", kind: "revision", department: "Civil", ids: ["rev-civil-a7"] })).json();
  assert.equal(revisionArchive.archivedCount, 1);

  saveProject({ name: "A6", description: "Scope test", counters: {} });
  // The old project-wide endpoints now also require a department.
  assert.equal((await post("/archive/project-requests", { project: "A6", requestType: "IR" })).status, 400);
  assert.equal((await post("/copy/project-requests", { project: "A6", requestType: "IR" })).status, 400);

  // Archived records keep their attachments: IR Attachments (tags.engineer) and Ref Drawings (refDrawings).
  const withAttachments = seed("A7", "IR", "Civil", 9, { tags: { engineer: ["Method Statement MS-014"] }, refDrawings: ["SD-ARCH-017"], revision: 2 });
  assert.equal((await (await post("/archive/group", { project: "A7", requestType: "IR", kind: "revision", department: "Civil", ids: [withAttachments] })).json()).archivedCount, 1);
  const archivedRegister = await (await request(baseUrl, "/archive/dc?pageSize=all", { headers: { Cookie: cookie } })).json();
  const archivedRecord = archivedRegister.archive.find((record) => record.id === withAttachments);
  assert.deepEqual(archivedRecord.tags, { engineer: ["Method Statement MS-014"] });
  assert.deepEqual(archivedRecord.refDrawings, ["SD-ARCH-017"]);
  assert.equal(archivedRecord.revision, 2);
  assert.equal((await request(baseUrl, "/archive/dc?pageSize=all")).status, 401, "the archive stays behind the session");

  // The Revision page lists active records whose own revision is 1 or higher.
  const revised = seed("A6", "CPR", "Civil", 7, { revision: 3 });
  const original = seed("A6", "CPR", "Civil", 8, { revision: 0 });
  const revisedQueue = await (await request(baseUrl, "/dc/queue?minRevision=1&pageSize=all", { headers: { Cookie: cookie } })).json();
  const revisedIds = revisedQueue.items.map((record) => record.id);
  assert.ok(revisedIds.includes(revised), "a CPR with revision 3 is listed");
  assert.ok(!revisedIds.includes(original), "revision 0 is not listed");
  assert.ok(!revisedIds.includes(withAttachments), "archived records are not listed (they are in the Archive)");
  assert.ok(revisedQueue.items.every((record) => Number(record.revision) >= 1));

  // Shop drawings use the same group actions: one type (SD) + project + department.
  const sd = (id, department, general) => saveItem("shopdrawings", {
    id, uniqueId: id, sdNo: `BADYA-A7-SD-${department}-001`, project: "A7", department, subject: "Slab drawings",
    protoTypesText: general, serialNumber: 1, isArchived: false, createdAt: "2026-01-03T08:00:00.000Z",
  });
  sd("sd-civil", "Civil", "Slab (L1)");
  sd("sd-arch", "ARCH", "Finishes");
  const sdCopy = await (await post("/copy/group", { project: "A7", requestType: "SD", department: "Civil", ids: ["sd-civil"] })).json();
  assert.equal(sdCopy.records.length, 1);
  assert.equal(sdCopy.records[0].locationType, "Slab (L1)", "the copied Type is the general type");
  const sdMixed = await post("/archive/group", { project: "A7", requestType: "SD", department: "Civil", ids: ["sd-civil", "sd-arch"] });
  assert.equal(sdMixed.status, 400);
  assert.equal(findItem("shopdrawings", "sd-civil").isArchived, false);
  assert.equal((await (await post("/archive/group", { project: "A7", requestType: "SD", department: "Civil", ids: ["sd-civil"] })).json()).archivedCount, 1);
  assert.equal(findItem("shopdrawings", "sd-civil").isArchived, true);
  assert.equal(findItem("shopdrawings", "sd-arch").isArchived, false);

  // Grouped pages load whole groups: pageSize=all lifts the 100-record cap.
  for (let serial = 1; serial <= 130; serial += 1) seed("BULK", "IR", "ARCH", serial);
  const capped = await (await request(baseUrl, "/dc/queue?project=BULK&pageSize=100", { headers: { Cookie: cookie } })).json();
  assert.equal(capped.items.length, 100);
  const all = await (await request(baseUrl, "/dc/queue?project=BULK&pageSize=all", { headers: { Cookie: cookie } })).json();
  assert.equal(all.items.length, 130);
  assert.equal(all.totalPages, 1);
});

test("revisions are their own kind: separate from normal requests, grouped under the type they revise", async (context) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  context.after(async () => { await new Promise((resolve) => server.close(resolve)); });
  const login = await request(baseUrl, "/login", { method: "POST", body: JSON.stringify({ username: "groupadmin", password: "GroupAdmin@123" }) });
  const cookie = login.headers.get("set-cookie").split(";", 1)[0];
  const get = async (pathname) => (await request(baseUrl, pathname, { headers: { Cookie: cookie } })).json();
  const post = (pathname, body) => request(baseUrl, pathname, { method: "POST", headers: { Cookie: cookie }, body: JSON.stringify(body) });

  const normalIr = seed("REV1", "IR", "Civil", 787, { revision: 0 });
  const irRevision = seed("REV1", "IR", "Civil", 788, { revision: 2 });
  const irRevisionTwo = seed("REV1", "IR", "Civil", 789, { revision: 1 });
  const cprRevision = seed("REV1", "CPR", "Civil", 5, { revision: 4 });
  const normalCpr = seed("REV1", "CPR", "Civil", 4);
  saveItem("revs", { id: "rev1-cpr-rev", uniqueId: "rev1-cpr-rev", revNo: "REV1-CPR-REV-001", isRevision: true, parentRequestType: "CPR", revision: 3, project: "REV1", department: "Civil", isArchived: false, createdAt: "2026-01-02T08:00:00.000Z" });

  // Every record says which type it belongs to and whether it is a revision.
  const queue = await get("/dc/queue?project=REV1&pageSize=all");
  const byId = Object.fromEntries(queue.items.map((record) => [record.id, record]));
  assert.deepEqual([normalIr, irRevision, normalCpr, cprRevision].map((id) => byId[id].kind), ["normal", "revision", "normal", "revision"]);
  assert.equal(byId[irRevision].baseType, "IR");
  assert.equal(byId["rev1-cpr-rev"].baseType, "CPR", "a revision record takes the type it revises");
  assert.equal(byId["rev1-cpr-rev"].kind, "revision");
  assert.equal(byId[irRevision].revision, 2);

  // The IR list holds IR records only: a CPR revision never appears there.
  const irList = await get("/dc/queue?type=IR&project=REV1&pageSize=all");
  assert.deepEqual(new Set(irList.items.map((record) => record.id)), new Set([normalIr, irRevision, irRevisionTwo]));
  const cprList = await get("/dc/queue?type=CPR&project=REV1&pageSize=all");
  assert.deepEqual(new Set(cprList.items.map((record) => record.id)), new Set([normalCpr, cprRevision, "rev1-cpr-rev"]));

  // The Revision page asks for revisions of every type and nothing else.
  const revisionPage = await get("/dc/queue?kind=revision&project=REV1&pageSize=all");
  assert.deepEqual(new Set(revisionPage.items.map((record) => record.id)), new Set([irRevision, irRevisionTwo, cprRevision, "rev1-cpr-rev"]));
  assert.ok(revisionPage.items.every((record) => record.kind === "revision"));
  assert.equal(revisionPage.summary.byKind.revision, 4);
  const normalOnly = await get("/dc/queue?kind=normal&project=REV1&pageSize=all");
  assert.deepEqual(new Set(normalOnly.items.map((record) => record.id)), new Set([normalIr, normalCpr]));

  // Copy All / Archive All: the normal table and the revisions table each act on their own records.
  const group = (kind, ids, extra = {}) => ({ project: "REV1", requestType: "IR", department: "Civil", kind, ids, ...extra });
  assert.equal((await post("/copy/group", group("normal", [normalIr, irRevision]))).status, 400, "a revision cannot ride along with the normal table");
  assert.equal((await post("/archive/group", group("revision", [irRevision, normalIr]))).status, 400, "a normal request cannot ride along with the revisions table");
  const copiedRevisions = await (await post("/copy/group", group("revision", [irRevision, irRevisionTwo]))).json();
  assert.deepEqual(copiedRevisions.records.map((record) => record.revision), [2, 1], "each row keeps the revision number the engineer entered");
  assert.deepEqual(copiedRevisions.records.map((record) => record.serialNumber), [788, 789]);
  const archivedRevisions = await (await post("/archive/group", group("revision", [irRevision, irRevisionTwo]))).json();
  assert.equal(archivedRevisions.archivedCount, 2);
  assert.equal(findItem("irs", normalIr).isArchived, false, "archiving the revisions leaves the normal request");
  assert.equal(findItem("irs", normalCpr).isArchived, false);
  assert.equal(findItem("irs", cprRevision).isArchived, false, "and the CPR revisions");
  // The IR / CPR / TR pages show requests and revisions in one table: kind "all" covers both, still one type + project + department.
  const mergedCopy = await post("/copy/group", group("all", [normalIr, irRevision, irRevisionTwo]));
  assert.equal(mergedCopy.status, 200);
  assert.deepEqual((await mergedCopy.json()).records.map((record) => record.serialNumber), [787, 788, 789]);
  assert.equal((await post("/copy/group", group("all", [normalIr, normalCpr]))).status, 400, "a CPR still cannot ride along with the IR table");
  const archivedNormal = await (await post("/archive/group", group("normal", [normalIr]))).json();
  assert.equal(archivedNormal.archivedCount, 1);

  // The archive keeps the same separation.
  const archive = await get("/archive/dc?project=REV1&pageSize=all");
  const archiveKinds = Object.fromEntries(archive.archive.map((record) => [record.id, record.kind]));
  assert.equal(archiveKinds[normalIr], "normal");
  assert.equal(archiveKinds[irRevision], "revision");
});

test("long department names, an empty revText and pageSize=all behave", async (context) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  context.after(async () => { await new Promise((resolve) => server.close(resolve)); });

  const login = await request(baseUrl, "/login", {
    method: "POST", body: JSON.stringify({ username: "groupadmin", password: "GroupAdmin@123" }),
  });
  const cookie = login.headers.get("set-cookie").split(";", 1)[0];
  const post = (pathname, body) => request(baseUrl, pathname, { method: "POST", headers: { Cookie: cookie }, body: JSON.stringify(body) });

  // The page groups "Electrical" under ELECT, so the server must accept that table.
  const electrical = [seed("L1", "IR", "Electrical", 1), seed("L1", "IR", "Electrical", 2)];
  const copy = await post("/copy/group", { project: "L1", requestType: "IR", department: "ELECT", ids: electrical });
  assert.equal(copy.status, 200);
  assert.equal((await copy.json()).count, 2);
  const archive = await post("/archive/group", { project: "L1", requestType: "IR", department: "ELECT", ids: electrical });
  assert.equal((await archive.json()).archivedCount, 2);

  // pageSize=all returns every row, with no cap.
  for (let serial = 1; serial <= 130; serial += 1) seed("L2", "IR", "Civil", serial);
  const queue = await (await request(baseUrl, "/dc/queue?pageSize=all&project=L2", { headers: { Cookie: cookie } })).json();
  assert.equal(queue.items.length, 130);
  assert.equal(queue.total, 130);
});
