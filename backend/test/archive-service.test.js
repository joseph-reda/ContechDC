import assert from "node:assert/strict";
import test from "node:test";

import { groupActionPayload, groupArchiveSummary } from "../../src/archiveService.js";
import { groupByTypeProjectDepartment, tableKey } from "../../src/utils/dcGroups.js";
import { DC_NAV } from "../../src/utils/dcNav.js";

const record = (id, project, type, department, serialNumber, extra = {}) => ({
  id, uniqueId: id, project, requestType: type, department, serialNumber, createdAt: `2026-01-01T08:00:0${serialNumber % 10}.000Z`, ...extra,
});

// SD is hidden per request (commented out in src/utils/dcNav.js). Restore "SD" after "TR" with its href when it returns.
test("the DC navigation lists IR, CPR, TR, Archive, Revision, Report in that order", () => {
  assert.deepEqual(DC_NAV.map((item) => item.label), ["IR", "CPR", "TR", "Archive", "Revision", "Report"]);
  assert.deepEqual(DC_NAV.map((item) => item.href), ["/dc/ir", "/dc/cpr", "/dc/tr", "/dc-archive", "/dc/revision", "/dc/reports"]);
});

test("records nest Type > Project > Department, one table per combination", () => {
  const rows = [
    record("c-a7-2", "A7", "IR", "Civil", 2), record("c-a7-1", "A7", "IR", "ST", 1), record("c-a6-1", "A6", "IR", "Civil", 1),
    record("ar-a7-1", "A7", "IR", "ARCH", 1), record("ar-a6-1", "A6", "IR", "ARCH", 1),
    record("el-a7-1", "A7", "IR", "ELECT", 1), record("el-a6-1", "A6", "IR", "ELECT", 1),
    record("cpr-a7", "A7", "CPR", "Civil", 1), record("tr-a7", "A7", "TR", "Civil", 1),
    { id: "rev", uniqueId: "rev", isRevision: true, project: "A7", department: "Civil" },
  ];
  const { types, tableCount } = groupByTypeProjectDepartment(rows);
  // A revision is listed with the type it revises, in its own table inside the group.
  assert.deepEqual(types.map((group) => group.type), ["IR", "CPR", "TR"]);
  assert.equal(tableCount, 6 + 1 + 1 + 1);

  // IR > A6 > ARCH / Civil / ELECT, then IR > A7 > ARCH / Civil / ELECT.
  const ir = types[0];
  assert.deepEqual(ir.projects.map((project) => project.project), ["A6", "A7"]);
  assert.deepEqual(ir.projects.map((project) => project.departments.map((entry) => entry.department)), [["ARCH", "Civil", "ELECT"], ["ARCH", "Civil", "ELECT"]]);
  assert.deepEqual(ir.projects.map((project) => project.count), [3, 5]); // A7 also counts its revision record
  // "ST" and "Civil" are the same department; serial numbers sort inside a table.
  const civilA7 = ir.projects[1].departments[1].table;
  assert.deepEqual(civilA7.items.map((item) => item.id), ["c-a7-1", "c-a7-2"]);
  assert.equal(civilA7.key, tableKey("IR", "Civil", "A7"));
  // Every record sits in exactly one table, and a table never mixes type, project or department.
  const tables = types.flatMap((group) => group.projects.flatMap((project) => project.departments.flatMap((entry) => entry.tables)));
  assert.equal(tables.reduce((sum, table) => sum + table.items.length, 0), rows.length);
  for (const table of tables) {
    for (const item of table.items) assert.equal(String(item.project), table.project);
  }
});

test("revisions get their own sub-table inside the Type > Project > Department group", () => {
  const rows = [
    record("ir-787", "A7", "IR", "Civil", 787, { revision: 0 }),
    record("ir-788", "A7", "IR", "Civil", 788, { revision: 2 }),
    record("ir-790", "A7", "IR", "Civil", 790, { revision: 1 }),
    record("cpr-4", "A7", "CPR", "Civil", 4, { revision: 3 }),
    record("ir-other", "A7", "IR", "ARCH", 1, { revision: 1 }),
    { id: "rev-ir", uniqueId: "rev-ir", isRevision: true, parentRequestType: "IR", revision: 5, project: "A7", department: "Civil" },
    { id: "rev-cpr", uniqueId: "rev-cpr", isRevision: true, parentRequestType: "CPR", revision: 1, project: "A7", department: "Civil" },
  ];
  const { types } = groupByTypeProjectDepartment(rows);
  assert.deepEqual(types.map((group) => group.type), ["IR", "CPR"]);
  const civil = types[0].projects[0].departments.find((entry) => entry.department === "Civil");
  assert.deepEqual(civil.table.items.map((item) => item.id), ["ir-787"], "the main table holds the normal requests only");
  assert.deepEqual(civil.revisionTable.items.map((item) => item.id), ["ir-788", "ir-790", "rev-ir"], "revision numbers above 0 and revision records, never a CPR");
  assert.equal(civil.revisionTable.kind, "revision");
  assert.equal(civil.revisionTable.key, tableKey("IR", "Civil", "A7", "revision"));
  assert.notEqual(civil.revisionTable.key, civil.table.key);
  assert.deepEqual(civil.tables.map((table) => table.kind), ["normal", "revision"]);
  // A group that only has revisions has no main table.
  const arch = types[0].projects[0].departments.find((entry) => entry.department === "ARCH");
  assert.equal(arch.table, undefined);
  assert.deepEqual(arch.revisionTable.items.map((item) => item.id), ["ir-other"]);
  // The CPR group: its revision record and the CPR with revision 3 sit in the CPR revisions table.
  const cpr = types[1].projects[0].departments[0];
  assert.deepEqual(cpr.revisionTable.items.map((item) => item.id), ["cpr-4", "rev-cpr"]);
  // Counts include both tables; the bulk payload carries the kind so the server keeps them apart.
  assert.equal(types[0].count, 5);
  assert.deepEqual(groupActionPayload(civil.revisionTable), {
    requestType: "IR", kind: "revision", department: "Civil", project: "A7", ids: ["ir-788", "ir-790", "rev-ir"],
  });
  assert.equal(groupActionPayload(civil.table).kind, "normal");
  // The IR / CPR / TR pages merge both kinds into one table per group.
  const merged = groupByTypeProjectDepartment(rows, undefined, () => "all");
  const mergedCivil = merged.types[0].projects[0].departments.find((entry) => entry.department === "Civil");
  assert.equal(mergedCivil.revisionTable, undefined);
  assert.deepEqual(mergedCivil.table.items.map((item) => item.id), ["ir-787", "ir-788", "ir-790", "rev-ir"]);
  assert.equal(groupActionPayload(mergedCivil.table).kind, "all");
  // Shop drawings flagged as a revision of a drawing stay shop drawings.
  const sd = groupByTypeProjectDepartment([{ id: "sd", sdNo: "SD-1", isRevision: true, project: "A7", department: "Civil" }]);
  assert.equal(sd.types[0].type, "SD");
  assert.equal(sd.types[0].projects[0].departments[0].revisionTable, undefined);
});

test("empty input has no groups, and the payload binds ids to the table's triple", () => {
  assert.deepEqual(groupByTypeProjectDepartment([]), { types: [], tableCount: 0 });
  const [{ table }] = groupByTypeProjectDepartment([record("one", "A7", "IR", "Civil", 1), record("two", "A7", "IR", "Civil", 2)]).types[0].projects[0].departments;
  assert.deepEqual(groupActionPayload(table, { preview: true }), {
    requestType: "IR", kind: "normal", department: "Civil", project: "A7", ids: ["one", "two"], preview: true,
  });
  assert.equal(groupArchiveSummary({ type: "IR", department: "Civil (ST)", project: "A7", count: 2 }), "Archive 2 records — IR · Civil (ST) · Project A7");
});
