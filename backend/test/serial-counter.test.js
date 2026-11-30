import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const testDatabase = path.resolve("backend", "data", `serial-counter-${process.pid}.sqlite`);
process.env.DATABASE_FILE = testDatabase;
process.env.INITIAL_ADMIN_USERNAME = "counteradmin";
process.env.INITIAL_ADMIN_PASSWORD = "CounterAdmin@123";

const { app } = await import("../server.js");
const { db, listProjects, saveItem, saveProject } = await import("../db.js");

function request(baseUrl, pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
}

function seed(project, type, department, serialNumber, extra = {}) {
  const id = `${project}-${type}-${department}-${serialNumber}`.toLowerCase();
  return saveItem("irs", {
    id,
    uniqueId: id,
    project,
    requestType: type,
    department,
    serialNumber,
    irNo: `BADYA-CON-${project}-${type}-${department}-${String(serialNumber).padStart(3, "0")}`,
    createdAt: `2026-01-01T08:${String(serialNumber % 60).padStart(2, "0")}:00.000Z`,
    user: "seed",
    isDone: false,
    isArchived: false,
    ...extra,
  });
}

test("serial edits move the counter to the highest serial and never back, duplicates allowed", async (context) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${testDatabase}${suffix}`, { force: true });
  });

  const login = await request(baseUrl, "/login", {
    method: "POST",
    body: JSON.stringify({ username: "counteradmin", password: "CounterAdmin@123" }),
  });
  assert.equal(login.status, 200);
  const headers = { Cookie: login.headers.get("set-cookie").split(";", 1)[0] };

  const counters = (project) => listProjects()[project].counters;
  const edit = (id, newSerial) => request(baseUrl, "/irs/update-ir-number", {
    method: "POST", headers, body: JSON.stringify({ uniqueId: id, newSerial }),
  });
  const create = (project, requestType, department, extra = {}) => request(baseUrl, "/irs", {
    method: "POST",
    headers,
    body: JSON.stringify({
      project,
      requestType,
      department,
      location: "Zone 1",
      category: "SOG",
      testAge: "28 Days",
      desc: "Counter test",
      ...extra,
    }),
  });

  // The highest existing ARCH serial is 788; a second ARCH record has serial 5.
  saveProject({ name: "A7", description: "Counter scope", counters: { ARCH: 788, MECH: 3 } });
  saveProject({ name: "OTHER", description: "Untouched scope", counters: { ARCH: 40 } });
  seed("A7", "IR", "ARCH", 788);
  const movable = seed("A7", "IR", "ARCH", 5);
  seed("A7", "IR", "MECH", 3);
  seed("OTHER", "IR", "ARCH", 40);

  // 1. Edit to a higher number: 5 -> 999. The counter follows and next create is 1000.
  const higher = await edit(movable.id, 999);
  assert.equal(higher.status, 200);
  assert.equal((await higher.json()).item.serialNumber, 999);
  assert.equal(counters("A7").ARCH, 999);
  const afterHigher = await create("A7", "IR", "ARCH");
  assert.equal(afterHigher.status, 201);
  const created1000 = (await afterHigher.json()).item;
  assert.equal(created1000.serialNumber, 1000);
  assert.equal(created1000.irNo, "BADYA-CON-A7-IR-ARCH-1000");
  assert.equal(counters("A7").ARCH, 1000);

  // 2. Edit to a lower number: the counter must not go down.
  const lower = await edit(movable.id, 10);
  assert.equal(lower.status, 200);
  assert.equal(counters("A7").ARCH, 1000);
  const afterLower = await create("A7", "IR", "ARCH");
  assert.equal((await afterLower.json()).item.serialNumber, 1001);

  // 3. Duplicate serials are allowed: the edit succeeds and the response only warns.
  const duplicate = await edit(movable.id, 788);
  assert.equal(duplicate.status, 200);
  const duplicateBody = await duplicate.json();
  assert.equal(duplicateBody.item.serialNumber, 788);
  assert.equal(duplicateBody.duplicateSerialRequests.length, 1);
  assert.equal(counters("A7").ARCH, 1001, "a duplicate edit does not move the counter");
  const afterDuplicate = await create("A7", "IR", "ARCH");
  assert.equal((await afterDuplicate.json()).item.serialNumber, 1002);
  assert.equal((await edit(movable.id, 10)).status, 200);

  // 4. The same number in another discipline, type or project is a different scope.
  const otherDiscipline = await edit(seed("A7", "IR", "MECH", 9).id, 788);
  assert.equal(otherDiscipline.status, 200);
  assert.equal(counters("A7").MECH, 788);
  assert.equal(counters("OTHER").ARCH, 40, "another project is untouched");
  const sameNumberOtherType = await edit(seed("A7", "TR", "ST", 7).id, 788);
  assert.equal(sameNumberOtherType.status, 200);
  assert.deepEqual((await sameNumberOtherType.json()).duplicateSerialRequests, []);

  // 5. Archived records still count towards the highest serial.
  seed("A7", "IR", "ELECT", 60, { isArchived: true });
  const afterArchived = await create("A7", "IR", "ELECT");
  assert.equal((await afterArchived.json()).item.serialNumber, 61);

  // 6. The next number comes from MAX(existing) + 1 even if the stored counter is stale.
  saveProject({ name: "STALE", description: "Counter behind its records", counters: { ARCH: 2 } });
  seed("STALE", "IR", "ARCH", 41);
  const afterStale = await create("STALE", "IR", "ARCH");
  assert.equal((await afterStale.json()).item.serialNumber, 42);

  // 7. CPR is numbered per project, TR per discipline.
  saveProject({ name: "CPR-SCOPE", description: "CPR scope", counters: {} });
  const cprFirst = seed("CPR-SCOPE", "CPR", "Civil", 1);
  const cprBump = await edit(cprFirst.id, 250);
  assert.equal(cprBump.status, 200);
  assert.equal(counters("CPR-SCOPE").CPR, 250);
  const cprNext = await create("CPR-SCOPE", "CPR", "Civil", { floorInput: "Ground Floor" });
  assert.equal((await cprNext.json()).item.serialNumber, 251);

  // 8. Concurrent creates never hand out the same number.
  saveProject({ name: "RACE", description: "Concurrent creates", counters: { ARCH: 10 } });
  const responses = await Promise.all(Array.from({ length: 8 }, () => create("RACE", "IR", "ARCH")));
  const serials = [];
  for (const response of responses) {
    assert.equal(response.status, 201);
    serials.push((await response.json()).item.serialNumber);
  }
  assert.deepEqual([...serials].sort((a, b) => a - b), [11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(counters("RACE").ARCH, 18);

  // 9. The preview endpoint agrees with what create will assign.
  const preview = await request(baseUrl, "/irs/next-number?project=RACE&requestType=IR&department=ARCH", { headers });
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).serialNumber, 19);
});
