import { canonicalDiscipline, disciplineLabel } from "./dcSections.js";
import { revisionOf } from "./documentNumber.js";
import { comparatorForSortOrder, compareSerialWithinScope, isSerialOrderedRecord } from "./serialOrdering.js";

// Grouping of the Document Control lists: Type > Project > Department.
// One table holds the records that share all three, and nothing else. Revisions
// are a separate kind: inside each Type > Project > Department group they get
// their own table (the "revisions sub-table") below the normal requests.
// This is the only place that decides the nesting; every DC page renders it.

export const TYPE_ORDER = ["IR", "CPR", "TR", "SD"];
const DEPARTMENT_ORDER = ["ARCH", "Civil", "ELECT", "MECH", "SURV"];

// The types the bulk buttons exist for. The server enforces the same lists.
export const COPY_ALL_TYPES = ["IR", "CPR", "TR", "SD"];
export const ARCHIVE_ALL_TYPES = ["IR", "CPR", "TR", "SD"];

export const TYPE_NAMES = {
  IR: "Inspection Requests",
  CPR: "Concrete Pouring Requests",
  TR: "Test Reports",
  SD: "Shop Drawings",
};

// "all" is a table that holds the normal requests and the revisions together (the IR, CPR and TR pages).
export const KINDS = { normal: "normal", revision: "revision", all: "all" };
export const mergedKind = () => KINDS.all;

/**
 * The type a record is listed under: IR, CPR, TR or SD. A revision record takes
 * the type of the document it revises (an IR revision is listed with the IRs).
 */
export function groupTypeOf(item) {
  if (item?.baseType) return String(item.baseType).toUpperCase();
  if (item?.sdNo) return "SD"; // a shop drawing flagged as a revision of a drawing is still an SD
  if (item?.isRevision) {
    const parent = String(item.parentRequestType || "IR").toUpperCase();
    return ["IR", "CPR", "TR"].includes(parent) ? parent : "IR";
  }
  return String(item?.requestType || (item?.isCPR ? "CPR" : "IR")).toUpperCase();
}

/**
 * "revision" for a record submitted as a revision, otherwise "normal". The server
 * sends the kind; for other callers a record is a revision when it is a revision
 * record, or an IR / CPR / TR with an entered revision number above 0.
 */
export function recordKindOf(item) {
  if (item?.kind === KINDS.revision || item?.kind === KINDS.normal) return item.kind;
  if (item?.sdNo) return KINDS.normal;
  if (item?.isRevision) return KINDS.revision;
  return ["IR", "CPR", "TR"].includes(groupTypeOf(item)) && revisionOf(item) > 0 ? KINDS.revision : KINDS.normal;
}

const compareText = (left, right) => String(left).localeCompare(String(right), "en", { numeric: true, sensitivity: "base" });
const rank = (list, value) => { const index = list.indexOf(value); return index < 0 ? list.length : index; };

export function tableKey(type, department, project, kind = KINDS.normal) {
  return JSON.stringify(kind === KINDS.normal ? [type, department, project] : [type, department, project, kind]);
}

// Stable order inside a table: serial number first (IR, CPR, TR), then the
// creation time, then the id, so equal rows never swap places between loads.
function compareWithinTable(left, right) {
  if (isSerialOrderedRecord(left) && isSerialOrderedRecord(right)) return compareSerialWithinScope(left, right);
  // Shop drawings and revisions of IR / CPR / TR carry a serial number; standalone
  // revision records do not and follow the numbered ones, lowest revision first.
  const serialOf = (item) => { const value = Number(item?.serialNumber); return Number.isSafeInteger(value) && value >= 1 ? value : null; };
  const leftSerial = serialOf(left);
  const rightSerial = serialOf(right);
  if (leftSerial !== rightSerial) {
    if (leftSerial === null) return 1;
    if (rightSerial === null) return -1;
    return leftSerial - rightSerial;
  }
  const revisionOrder = revisionOf(left) - revisionOf(right);
  if (revisionOrder) return revisionOrder;
  const created = String(left?.createdAt || "").localeCompare(String(right?.createdAt || ""));
  return created || compareText(left?.id || left?.uniqueId || "", right?.id || right?.uniqueId || "");
}

/**
 * Splits records into tables. Returns:
 *   { types: [{ type, name, count, projects: [{ project, count,
 *       departments: [{ department, label, table, revisionTable, tables }] }] }], tableCount }
 * where a table = { key, type, kind, department, departmentLabel, project, items }.
 * `table` holds the normal requests of the group and `revisionTable` its revisions;
 * either is undefined when the group has no such records, and `tables` lists the
 * ones that exist, normal first. Groups with no records are never created.
 */
export function groupByTypeProjectDepartment(items, typeOf = groupTypeOf, kindOf = recordKindOf, sortOrder = undefined) {
  if (!Array.isArray(items)) throw new Error("Records must be an array");
  // Without a sortOrder the established order (serial number first) is kept. With one,
  // only the rows inside each table are ordered by creation date; groups never move.
  const compareRows = sortOrder ? comparatorForSortOrder(sortOrder) : compareWithinTable;
  const byKey = new Map();
  for (const item of items) {
    const type = typeOf(item);
    const kind = kindOf(item);
    const department = canonicalDiscipline(item.department);
    const project = String(item.project || "");
    const key = tableKey(type, department, project, kind);
    if (!byKey.has(key)) byKey.set(key, { key, type, kind, department, departmentLabel: disciplineLabel(department), project, items: [] });
    byKey.get(key).items.push(item);
  }
  const tables = [...byKey.values()].map((table) => ({ ...table, items: [...table.items].sort(compareRows) }));

  // One entry per Type > Project > Department; it owns the normal and the revisions table.
  const entries = new Map();
  for (const table of tables) {
    const entryKey = JSON.stringify([table.type, table.project, table.department]);
    if (!entries.has(entryKey)) entries.set(entryKey, { type: table.type, project: table.project, department: table.department, label: table.departmentLabel });
    entries.get(entryKey)[table.kind === KINDS.revision ? "revisionTable" : "table"] = table;
  }
  for (const entry of entries.values()) entry.tables = [entry.table, entry.revisionTable].filter(Boolean);

  const types = new Map();
  for (const entry of entries.values()) {
    if (!types.has(entry.type)) types.set(entry.type, new Map());
    const projects = types.get(entry.type);
    if (!projects.has(entry.project)) projects.set(entry.project, []);
    projects.get(entry.project).push(entry);
  }

  const sum = (list) => list.reduce((total, entry) => total + entry.tables.reduce((inner, table) => inner + table.items.length, 0), 0);
  return {
    tableCount: tables.length,
    types: [...types]
      .sort(([a], [b]) => rank(TYPE_ORDER, a) - rank(TYPE_ORDER, b) || compareText(a, b))
      .map(([type, projects]) => {
        const projectList = [...projects]
          .sort(([a], [b]) => compareText(a, b))
          .map(([project, list]) => ({
            project,
            count: sum(list),
            departments: [...list]
              .sort((a, b) => rank(DEPARTMENT_ORDER, a.department) - rank(DEPARTMENT_ORDER, b.department) || compareText(a.department, b.department))
              .map(({ type: _type, project: _project, ...entry }) => entry),
          }));
        return { type, name: TYPE_NAMES[type] || type, count: projectList.reduce((total, entry) => total + entry.count, 0), projects: projectList };
      }),
  };
}

export function describeTable(table) {
  const type = table.kind === KINDS.revision ? `${table.type} Revisions` : table.type;
  return `${type} · ${table.departmentLabel} · Project ${table.project || "Unassigned"}`;
}
