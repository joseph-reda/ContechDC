import assert from "node:assert/strict";
import test from "node:test";

import { groupByTypeProjectDepartment } from "../../src/utils/dcGroups.js";
import {
  DEFAULT_SORT_ORDER,
  SORT_NEWEST,
  SORT_OLDEST,
  compareSerialRecords,
  compareSerialRecordsByOrder,
  normalizeSortOrder,
} from "../../src/utils/serialOrdering.js";

const record = (id, project, type, department, serialNumber, createdAt) => ({
  id, uniqueId: id, project, requestType: type, department, serialNumber, ...(createdAt ? { createdAt } : {}),
});

const sample = [
  record("ir-1", "P1", "IR", "Civil", 1, "2026-03-10T08:00:00.000Z"),
  record("ir-2", "P1", "IR", "Civil", 2, "2026-01-05T08:00:00.000Z"), // serial 2 but created first
  record("ir-3", "P1", "IR", "Civil", 3), // no creation date: falls back to the serial number, counted as oldest
  record("ir-4", "P1", "IR", "Civil", 4, "2026-05-20T08:00:00.000Z"),
  record("cpr-1", "P1", "CPR", "Civil", 1, "2026-02-01T08:00:00.000Z"),
  record("cpr-2", "P1", "CPR", "Civil", 2, "2026-06-01T08:00:00.000Z"),
  record("ir-p2-1", "P2", "IR", "Civil", 1, "2026-07-01T08:00:00.000Z"),
  record("ir-arch-1", "P1", "IR", "ARCH", 1, "2026-04-01T08:00:00.000Z"),
  record("ir-arch-2", "P1", "IR", "ARCH", 2, "2026-02-01T08:00:00.000Z"),
];

const tableRows = (groups) => groups.types.flatMap((type) => type.projects.flatMap((project) => project.departments.flatMap((entry) => entry.tables.map((table) => [
  `${type.type}/${project.project}/${entry.department}`, table.items.map((item) => item.id),
]))));

test("the default order is oldest first, as the lists always were", () => {
  assert.equal(DEFAULT_SORT_ORDER, SORT_OLDEST);
  assert.equal(normalizeSortOrder(undefined), SORT_OLDEST);
  assert.equal(normalizeSortOrder("nonsense"), SORT_OLDEST);
  assert.equal(normalizeSortOrder("newest"), SORT_NEWEST);
});

test("grouped tables order their rows by creation date and never move the groups", () => {
  const oldest = tableRows(groupByTypeProjectDepartment(sample, undefined, undefined, SORT_OLDEST));
  const newest = tableRows(groupByTypeProjectDepartment(sample, undefined, undefined, SORT_NEWEST));

  assert.deepEqual(oldest.map(([group]) => group), newest.map(([group]) => group), "groups stay in place");
  assert.deepEqual(Object.fromEntries(oldest), {
    "IR/P1/ARCH": ["ir-arch-2", "ir-arch-1"],
    "IR/P1/Civil": ["ir-3", "ir-2", "ir-1", "ir-4"],
    "IR/P2/Civil": ["ir-p2-1"],
    "CPR/P1/Civil": ["cpr-1", "cpr-2"],
  });
  for (const [group, rows] of newest) {
    assert.deepEqual(rows, [...Object.fromEntries(oldest)[group]].reverse(), `${group} is exactly reversed`);
  }
});

test("without a sort order the established serial order is kept", () => {
  const rows = Object.fromEntries(tableRows(groupByTypeProjectDepartment(sample)));
  assert.deepEqual(rows["IR/P1/Civil"], ["ir-1", "ir-2", "ir-3", "ir-4"]);
});

test("the flat My records order keeps project and type and only flips the rows inside them", () => {
  const heads = (list) => list.map((item) => `${item.project}/${item.requestType}`);
  const base = [...sample].sort(compareSerialRecords);
  const oldest = [...sample].sort(compareSerialRecordsByOrder(SORT_OLDEST));
  const newest = [...sample].sort(compareSerialRecordsByOrder(SORT_NEWEST));
  assert.deepEqual(heads(oldest), heads(base));
  assert.deepEqual(heads(newest), heads(base));
  const inRun = (list) => list.filter((item) => item.project === "P1" && item.requestType === "CPR").map((item) => item.id);
  assert.deepEqual(inRun(oldest), ["cpr-1", "cpr-2"]);
  assert.deepEqual(inRun(newest), ["cpr-2", "cpr-1"]);
});
