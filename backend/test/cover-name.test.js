import assert from "node:assert/strict";
import test from "node:test";

import { createWordDocument, EXPORT_SECTION_ORDER } from "../word.js";
import { readZipEntries } from "../office-zip.js";
import {
  coverName,
  documentFileBase,
  parseRevision,
  revisionOf,
  formatSerialNumber,
  REVISION,
  sanitizeNamePart,
} from "../../src/utils/documentNumber.js";

const base = { project: "Project", department: "ARCH", serialNumber: 1 };

test("cover name follows BADYA-CON-{Project}-{Type}-{Department}-{NNNN}-{Revision}", () => {
  assert.equal(REVISION, 0);
  assert.equal(coverName({ ...base, requestType: "IR" }), "BADYA-CON-PROJECT-IR-ARCH-0001-0");
  assert.equal(coverName({ ...base, requestType: "IR", serialNumber: 788 }), "BADYA-CON-PROJECT-IR-ARCH-0788-0");
  assert.equal(coverName({ ...base, requestType: "IR", serialNumber: 999 }), "BADYA-CON-PROJECT-IR-ARCH-0999-0");
  assert.equal(coverName({ ...base, requestType: "TR", department: "Civil" }), "BADYA-CON-PROJECT-TR-ST-0001-0");
  assert.equal(coverName({ ...base, isCPR: true, department: "elect" }), "BADYA-CON-PROJECT-CPR-ELECT-0001-0");
  // Revision is a parameter, so it can be changed later in one place.
  assert.equal(coverName({ ...base, requestType: "IR" }, 2), "BADYA-CON-PROJECT-IR-ARCH-0001-2");
});

test("the revision is the entered IR Revision Number, never the serial number", () => {
  const base788 = { project: "Tower B", department: "Civil", requestType: "IR", serialNumber: 788 };
  assert.equal(coverName({ ...base788, revision: 2 }), "BADYA-CON-TOWER-B-IR-ST-0788-2");
  assert.equal(coverName({ ...base788, revision: 0 }), "BADYA-CON-TOWER-B-IR-ST-0788-0");
  assert.equal(coverName({ ...base788, revision: "12" }), "BADYA-CON-TOWER-B-IR-ST-0788-12", "not zero-padded");
  assert.equal(coverName(base788), "BADYA-CON-TOWER-B-IR-ST-0788-0", "a record without a revision is revision 0");
  assert.equal(documentFileBase({ ...base788, revision: 2 }), "BADYA-CON-TOWER-B-IR-ST-0788-2");
  assert.equal(revisionOf({ revision: 2, serialNumber: 788 }), 2);
  assert.equal(revisionOf({ serialNumber: 788 }), 0);
  assert.equal(revisionOf({ revision: -1 }), 0);
  assert.deepEqual(["0", "7", " 3 ", 4, "x", "1.5", "-1", "", null, 1.5].map(parseRevision), [0, 7, 3, 4, null, null, null, null, null, null]);
});

test("serial numbers pad to four digits and are never truncated", () => {
  assert.equal(formatSerialNumber(1), "0001");
  assert.equal(formatSerialNumber(9999), "9999");
  assert.equal(formatSerialNumber(10000), "10000");
  assert.equal(formatSerialNumber(1234567), "1234567");
  assert.match(coverName({ ...base, requestType: "IR", serialNumber: 12345 }), /-ARCH-12345-0$/);
});

test("project and department names are uppercased and made safe for file names", () => {
  assert.equal(sanitizeNamePart("  Tower  B / Phase*2 ", "X"), "TOWER-B-PHASE2");
  assert.equal(sanitizeNamePart('a<b>c:"d"|e?', "X"), "ABCDE");
  assert.equal(sanitizeNamePart("///", "FALLBACK"), "FALLBACK");
  const name = coverName({ project: "my  project: v2", department: "Civil", requestType: "IR", serialNumber: 7 });
  assert.equal(name, "BADYA-CON-MY-PROJECT-V2-IR-ST-0007-0");
  assert.doesNotMatch(name, /[\\/:*?"<>| ]/);
});

test("records without the format fall back to their stored number", () => {
  assert.equal(coverName({ sdNo: "SD-1", project: "P", serialNumber: 1 }), "");
  assert.equal(coverName({ isRevision: true, project: "P", serialNumber: 1 }), "");
  assert.equal(documentFileBase({ sdNo: "BADYA-P-SD-ST-001" }), "BADYA-P-SD-ST-001");
  assert.equal(documentFileBase({ ...base, requestType: "IR", irNo: "OLD" }), "BADYA-CON-PROJECT-IR-ARCH-0001-0");
  // Legacy rows without serialNumber still get their serial from the stored number.
  assert.equal(coverName({ project: "P", requestType: "IR", department: "ARCH", irNo: "BADYA-CON-P-IR-ARCH-042" }), "BADYA-CON-P-IR-ARCH-0042-0");
});

function textOf(xml) {
  return [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join("|");
}

test("export is one document: cover, the same cover again, then the checklist", async () => {
  assert.deepEqual(EXPORT_SECTION_ORDER, ["cover", "cover", "checklist"]);
  const item = {
    requestType: "IR",
    department: "Civil",
    project: "Tower B",
    serialNumber: 788,
    revision: 2,
    irNo: "BADYA-CON-TOWER-B-IR-ST-788",
    location: "Building 1201",
    category: "Concrete Works",
    desc: "Concrete inspection",
    checklistId: "checklist-01",
    receivedDate: "2026-11-02",
  };
  const expectedName = "BADYA-CON-TOWER-B-IR-ST-0788-2";
  const output = await createWordDocument(item);
  const documentXml = readZipEntries(output).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  const text = textOf(documentXml);

  const first = text.indexOf(expectedName);
  const second = text.indexOf(expectedName, first + 1);
  const checklist = text.indexOf("STAGE A");
  assert.ok(first >= 0 && second > first, "the cover name is printed on both covers");
  assert.equal(text.split(expectedName).length - 1, 2);
  assert.ok(checklist > second, "the checklist follows the second cover");
  assert.doesNotMatch(text, /TOWER-B-IR-ST-788(?!\d)/, "the old three-digit number is gone");

  // The two covers are byte-for-byte the same content between page breaks.
  const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(documentXml)[1];
  const parts = body.split(/<w:p><w:pPr><w:sectPr\b[\s\S]*?<\/w:sectPr><\/w:pPr><\/w:p>/);
  assert.equal(parts.length, 3, "three sections, each ended by a section break");
  const normalise = (xml) => xml.replace(/(<wp:docPr\b[^>]*\bid=")\d+(")/g, "$1#$2");
  assert.equal(normalise(parts[0]), normalise(parts[1]));
  assert.ok(parts[2].includes("STAGE A"));
  // Every section starts on a new page and drawing ids stay unique.
  const sections = documentXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g);
  assert.equal(sections.length, 3);
  assert.ok(sections.every((section) => /<w:type w:val="nextPage"\/>/.test(section)));
  const drawingIds = [...documentXml.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)].map((match) => match[1]);
  assert.equal(new Set(drawingIds).size, drawingIds.length);
});

test("without a checklist the export is the cover twice, and shop drawings keep one cover", async () => {
  const withoutChecklist = await createWordDocument({
    requestType: "TR", department: "Civil", project: "P", serialNumber: 3, irNo: "BADYA-CON-P-TR-ST-003",
    location: "Zone 1", category: "SOG", desc: "Test report", receivedDate: "2026-11-02",
  });
  const trXml = readZipEntries(withoutChecklist).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  assert.equal(textOf(trXml).split("BADYA-CON-P-TR-ST-0003-0").length - 1, 2);
  assert.equal((trXml.match(/<w:sectPr\b/g) || []).length, 2);

  const shopDrawing = await createWordDocument({
    sdNo: "BADYA-P-SD-ST-001", department: "Civil", project: "P", sheets: [], receivedDate: "2026-11-02",
  });
  const sdXml = readZipEntries(shopDrawing).find((entry) => entry.name === "word/document.xml").data.toString("utf8");
  assert.equal(textOf(sdXml).split("BADYA-P-SD-ST-001").length - 1 <= 1, true);
});
