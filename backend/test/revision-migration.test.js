import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const database = path.resolve("backend", "data", `revision-migration-${process.pid}.sqlite`);
process.env.DATABASE_FILE = database;
process.env.INITIAL_ADMIN_USERNAME = "migrationadmin";
process.env.INITIAL_ADMIN_PASSWORD = "MigrationAdmin@123";

const dbUrl = new URL("../db.js", import.meta.url).href;

test("existing records get an integer revision once, never taken from the serial number", () => {
  // Stage 1: an old database whose records have no `revision` property.
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    const { saveItem, setSetting, db } = await import(${JSON.stringify(dbUrl)});
    const base = { project: "P", department: "Civil", isArchived: false, createdAt: "2026-01-01T08:00:00.000Z" };
    saveItem("irs", { ...base, id: "ir-no-revision", requestType: "IR", serialNumber: 788 });
    saveItem("irs", { ...base, id: "ir-valid", requestType: "IR", serialNumber: 12, revision: 2 });
    saveItem("irs", { ...base, id: "ir-junk", requestType: "IR", serialNumber: 5, revision: "abc" });
    saveItem("revs", { ...base, id: "rev-numeric", isRevision: true, userRevNumber: "7" });
    saveItem("revs", { ...base, id: "rev-text", isRevision: true, userRevNumber: "C-BADYA-CON-P-IR-ST-788" });
    setSetting("migration_revision_number_v1", null); // as if the migration had never run
    db.close();
  `], { env: process.env });

  // Stage 2: the next start migrates them.
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", `
    const { findItem, getSetting, db } = await import(${JSON.stringify(dbUrl)});
    const read = (collection, id) => findItem(collection, id).revision;
    console.log(JSON.stringify({
      noRevision: read("irs", "ir-no-revision"), valid: read("irs", "ir-valid"), junk: read("irs", "ir-junk"),
      numeric: read("revs", "rev-numeric"), text: read("revs", "rev-text"),
      done: Boolean(getSetting("migration_revision_number_v1", null)),
    }));
    db.close();
  `], { env: process.env, encoding: "utf8" });
  const result = JSON.parse(output.trim().split("\n").at(-1));
  assert.deepEqual(result, { noRevision: 0, valid: 2, junk: 0, numeric: 7, text: 0, done: true });
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${database}${suffix}`, { force: true });
});
