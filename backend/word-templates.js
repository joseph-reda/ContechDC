// Word template registry: which .docx file each export uses.
//
// Every template is a row in `word_templates` (one "slot": part, document type,
// department, project, or checklist number) with numbered versions in
// `word_template_versions`. A version is either a file that already sat in the
// template folders when the registry started ("folder", found by name the way
// the original code found it) or a file uploaded from the Admin page
// ("managed", stored under a generated name in templateStorageDirectory()).
//
// resolveCoverTemplate() is the one place an export's cover template is chosen.
// Fallback order for a record of type T, department D, project P:
//   1. the active template for T + D + P
//   2. the active template for T + D (all projects)
//   3. the general template for T + P (no department)
//   4. the general template for T (no department, all projects)
// At steps 2 and 4, a slot that has never been registered falls back to the
// original file name in the template folders (ST.docx, CPR.docx, DEFAULT.docx …),
// so an instance behaves exactly as before until an administrator changes it.
// An archived template is skipped, and its slot does not revive the folder file.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { writeAudit } from "./audit.js";
import { scanChecklistFolder } from "./checklists.js";
import { checklistTemplateDirectory, templateStorageDirectory, wordTemplateDirectories } from "./instance.js";
import { readZipEntries } from "./office-zip.js";
import { normalizeChecklistDepartment, normalizeChecklistDepartmentList } from "../src/utils/checklistDepartments.js";

export const TEMPLATE_DOC_TYPES = ["IR", "CPR", "TR", "PPIR", "SD"];
export const TEMPLATE_DEPARTMENTS = ["ARCH", "ST", "ELECT", "MECH", "SURV"];
export const CHECKLIST_DEPARTMENTS = ["ARCH", "ST", "MEP", "ELEC"];
export const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;
const MAX_TEMPLATE_UNCOMPRESSED_BYTES = 80 * 1024 * 1024;
const WORD_MAIN_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const FOLDER_UPLOADER = "(template folder)";

// The file names the original code looked for, by document type and department
// ("" is the general template of the type). Used only for slots never registered.
const LEGACY_FILE_NAMES = Object.freeze({
  IR: { "": "DEFAULT.docx", ARCH: "ARCH.docx", ST: "ST.docx", ELECT: "ELECT.docx", MECH: "MECH.docx", SURV: "SURV.docx" },
  CPR: { "": "CPR.docx" },
  TR: { "": "TR.docx" },
  PPIR: { "": "PPIR.docx" },
  SD: { ARCH: "SDARCH.docx", ST: "SDST.docx", ELECT: "SDELEC.docx", MECH: "SDMEP.docx", SURV: "SDSUR.docx" },
});

function templateError(message, statusCode = 400, code = "TEMPLATE_INVALID") {
  return Object.assign(new Error(message), { statusCode, code });
}

let registryDb = null;

export function isTemplateRegistryConfigured() {
  return Boolean(registryDb);
}

/** Creates the tables and registers the files already in the template folders. */
export function configureTemplateRegistry(db) {
  registryDb = db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS word_templates (
      id TEXT PRIMARY KEY,
      part TEXT NOT NULL CHECK (part IN ('cover', 'checklist')),
      doc_type TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      project TEXT NOT NULL DEFAULT '',
      checklist_id TEXT NOT NULL DEFAULT '',
      checklist_number TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      allowed_departments TEXT NOT NULL DEFAULT '[]',
      active_version_id TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      archived_by TEXT,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS word_template_versions (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL REFERENCES word_templates(id),
      number INTEGER NOT NULL,
      storage TEXT NOT NULL CHECK (storage IN ('folder', 'managed')),
      file_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      uploaded_at TEXT NOT NULL,
      uploaded_by TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_template_versions ON word_template_versions(template_id, number DESC);
  `);
  syncFolderTemplates();
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

/** The template department code of a record (Civil and ST are ST; MEP is MECH). */
export function templateDepartment(value) {
  const checklistDepartment = normalizeChecklistDepartment(value);
  if (checklistDepartment === "ARCH") return "ARCH";
  if (checklistDepartment === "ST") return "ST";
  if (checklistDepartment === "MEP") return "MECH";
  if (checklistDepartment === "ELEC") return "ELECT";
  const department = String(value || "ST").trim().replace(/\s+/g, " ").toUpperCase();
  if (department.includes("ARCH")) return "ARCH";
  if (department.includes("ELECT")) return "ELECT";
  if (department.includes("MECH") || department.includes("MEP")) return "MECH";
  if (department.includes("SURV")) return "SURV";
  return "ST";
}

/** Document type, department and project of a record, as used to choose its cover template. */
export function coverSlotForItem(item) {
  const isShopDrawing = Boolean(item.sdNo || Array.isArray(item.sheets));
  const requestType = String(item.requestType || (item.isCPR ? "CPR" : "IR")).toUpperCase();
  return {
    docType: isShopDrawing ? "SD" : (["CPR", "TR", "PPIR"].includes(requestType) ? requestType : "IR"),
    department: templateDepartment(item.department || item.deptAbbr),
    project: String(item.project || "").trim(),
  };
}

function sameText(left, right) {
  return String(left || "").toLowerCase() === String(right || "").toLowerCase();
}

function candidateKeys({ docType, department, project }) {
  const keys = [];
  for (const dept of department ? [department, ""] : [""]) {
    for (const proj of project ? [project, ""] : [""]) keys.push({ docType, department: dept, project: proj });
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Rows and files
// ---------------------------------------------------------------------------

function now() {
  return new Date().toISOString();
}

function allRows() {
  if (!registryDb) return [];
  return registryDb.prepare("SELECT * FROM word_templates ORDER BY created_at ASC").all();
}

function rowById(id) {
  return registryDb?.prepare("SELECT * FROM word_templates WHERE id = ?").get(String(id)) || null;
}

function versionById(id) {
  return registryDb?.prepare("SELECT * FROM word_template_versions WHERE id = ?").get(String(id)) || null;
}

function versionsOf(templateId) {
  return registryDb.prepare("SELECT * FROM word_template_versions WHERE template_id = ? ORDER BY number DESC").all(templateId);
}

function searchTemplateFolders(fileName) {
  for (const directory of wordTemplateDirectories()) {
    const candidate = path.join(directory, fileName);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { path: candidate, directory };
  }
  return null;
}

const SAFE_STORED_NAME = /^[a-z0-9][a-z0-9-]{0,120}\.docx$/;

function managedPath(fileName) {
  if (!SAFE_STORED_NAME.test(fileName)) return null;
  const directory = path.resolve(templateStorageDirectory());
  const candidate = path.resolve(directory, fileName);
  return candidate.startsWith(`${directory}${path.sep}`) ? candidate : null;
}

/** Where the file of a version is now, or null when it is missing. */
export function versionFile(version, part) {
  if (!version) return null;
  if (version.storage === "managed") {
    const filename = managedPath(version.file_name);
    return filename && fs.existsSync(filename) ? { path: filename, directory: path.dirname(filename) } : null;
  }
  if (part === "checklist") {
    const directory = checklistTemplateDirectory();
    const filename = path.join(directory, path.basename(version.file_name));
    return fs.existsSync(filename) && fs.statSync(filename).isFile() ? { path: filename, directory } : null;
  }
  return searchTemplateFolders(path.basename(version.file_name));
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function insertTemplateRow(row, version) {
  registryDb.prepare(`INSERT INTO word_templates
    (id, part, doc_type, department, project, checklist_id, checklist_number, label, allowed_departments,
     active_version_id, archived, created_at, created_by, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`)
    .run(row.id, row.part, row.doc_type || "", row.department || "", row.project || "", row.checklist_id || "",
      row.checklist_number || "", row.label || "", JSON.stringify(row.allowed_departments || []),
      version.id, row.created_at, row.created_by, row.created_at, row.created_by);
  insertVersion(version);
}

function insertVersion(version) {
  registryDb.prepare(`INSERT INTO word_template_versions
    (id, template_id, number, storage, file_name, original_name, size, sha256, uploaded_at, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(version.id, version.template_id, version.number, version.storage, version.file_name,
      version.original_name, version.size || 0, version.sha256 || "", version.uploaded_at, version.uploaded_by);
}

function inTransaction(work) {
  registryDb.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    registryDb.exec("COMMIT");
    return result;
  } catch (error) {
    try { registryDb.exec("ROLLBACK"); } catch { /* Already closed. */ }
    throw error;
  }
}

function registerFolderFile(row, found, fileName) {
  const stat = fs.statSync(found.path);
  const id = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const at = now();
  insertTemplateRow({ ...row, id, created_at: at, created_by: FOLDER_UPLOADER }, {
    id: versionId,
    template_id: id,
    number: 1,
    storage: "folder",
    file_name: fileName,
    original_name: fileName,
    size: stat.size,
    sha256: sha256(fs.readFileSync(found.path)),
    uploaded_at: stat.mtime.toISOString(),
    uploaded_by: FOLDER_UPLOADER,
  });
  writeAudit({ actor: "system", action: "template.register", targetType: "word_template", targetId: id,
    summary: `Registered ${fileName} from ${found.directory}`, details: { fileName, directory: found.directory } });
}

/**
 * A folder checklist whose registered file is gone, while another file in the
 * folder carries its number (renamed or swapped by hand): that file becomes the
 * checklist's next version, still read from the folder.
 */
function followRenamedChecklistFile(row, template) {
  const active = versionById(row.active_version_id);
  if (!active || active.storage !== "folder") return false; // an uploaded file wins over the folder
  if (path.basename(active.file_name) === template.sourceName || versionFile(active, "checklist")) return false;
  const stat = fs.statSync(template.path);
  const number = (registryDb.prepare("SELECT MAX(number) AS top FROM word_template_versions WHERE template_id = ?").get(row.id).top || 0) + 1;
  const versionId = crypto.randomUUID();
  const at = now();
  insertVersion({ id: versionId, template_id: row.id, number, storage: "folder", file_name: template.sourceName,
    original_name: template.sourceName, size: stat.size, sha256: sha256(fs.readFileSync(template.path)),
    uploaded_at: stat.mtime.toISOString(), uploaded_by: FOLDER_UPLOADER });
  registryDb.prepare("UPDATE word_templates SET active_version_id = ?, updated_at = ?, updated_by = ? WHERE id = ?")
    .run(versionId, at, FOLDER_UPLOADER, row.id);
  writeAudit({ actor: "system", action: "template.folder-change", targetType: "word_template", targetId: row.id,
    summary: `${active.original_name} is no longer in the checklist folder; using ${template.sourceName} (version ${number})`,
    details: { versionId, previousVersionId: active.id, fileName: template.sourceName } });
  return true;
}

// The checklist folder's .docx names when the registry was last brought up to
// date with it. Checked on every catalog read, so a file added or renamed in the
// folder is picked up without a restart (the folder used to be read live).
let checklistFolderListing = null;

function checklistFolderNames() {
  try {
    return fs.readdirSync(checklistTemplateDirectory()).filter((name) => name.toLowerCase().endsWith(".docx")).sort().join("|");
  } catch {
    return "";
  }
}

function syncChecklistFolder(rows) {
  let changed = 0;
  checklistFolderListing = checklistFolderNames();
  for (const template of scanChecklistFolder().templates) {
    const row = rows.find((entry) => entry.part === "checklist" && entry.checklist_id === template.id);
    if (row) {
      if (!row.archived && followRenamedChecklistFile(row, template)) changed += 1;
      continue;
    }
    registerFolderFile({
      part: "checklist",
      checklist_id: template.id,
      checklist_number: template.number,
      label: template.defaultName,
      allowed_departments: template.allowedDepartments,
    }, { path: template.path, directory: path.dirname(template.path) }, template.sourceName);
    changed += 1;
  }
  return changed;
}

/**
 * Registers each template file found in the folders whose slot has never been
 * registered. Run at every start: it adds files that appeared since, and never
 * touches a slot an administrator has already changed or archived. A folder
 * checklist whose file was renamed by hand follows the new file.
 */
export function syncFolderTemplates() {
  if (!registryDb) return { registered: 0 };
  const rows = allRows();
  let registered = 0;
  inTransaction(() => {
    for (const [docType, files] of Object.entries(LEGACY_FILE_NAMES)) {
      for (const [department, fileName] of Object.entries(files)) {
        const exists = rows.some((row) => row.part === "cover" && row.doc_type === docType && row.department === department && row.project === "");
        if (exists) continue;
        const found = searchTemplateFolders(fileName);
        if (found) {
          registerFolderFile({ part: "cover", doc_type: docType, department, project: "", label: "" }, found, fileName);
          registered += 1;
        }
      }
    }
    registered += syncChecklistFolder(rows);
  });
  return { registered };
}

/**
 * Brings the registry up to date with the checklist folder when its file list
 * changed. Inside another write transaction (a request being saved) it waits
 * for the next read, so it never mixes its changes into that transaction.
 */
function refreshChecklistFolder() {
  if (!registryDb || registryDb.isTransaction || checklistFolderNames() === checklistFolderListing) return;
  try {
    inTransaction(() => syncChecklistFolder(allRows()));
  } catch (error) {
    checklistFolderListing = null; // try again on the next read
    console.warn(`Checklist folder: the template registry could not be updated: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

function legacyFileName(key) {
  return key.project ? "" : LEGACY_FILE_NAMES[key.docType]?.[key.department] || "";
}

/**
 * Chooses the cover template for a slot. Returns { path, name, directory,
 * templateId, versionId, step } or throws "Word template not found".
 * `excludeId` resolves as if that template were archived (delete preview).
 */
export function resolveCoverTemplate(slot, { excludeId = "", rows = allRows() } = {}) {
  const coverRows = rows.filter((row) => row.part === "cover" && row.doc_type === slot.docType);
  const tried = [];
  for (const [index, key] of candidateKeys(slot).entries()) {
    const keyRows = coverRows.filter((row) => row.department === key.department && sameText(row.project, key.project));
    const active = keyRows.find((row) => !row.archived && row.id !== excludeId);
    if (active) {
      const version = versionById(active.active_version_id);
      const found = versionFile(version, "cover");
      if (found) {
        return { ...found, name: version.original_name, templateId: active.id, versionId: version.id, step: index + 1, key };
      }
      tried.push(version?.original_name || active.id);
      continue;
    }
    const fileName = keyRows.length === 0 ? legacyFileName(key) : "";
    if (fileName) {
      const found = searchTemplateFolders(fileName);
      if (found) return { ...found, name: fileName, templateId: "", versionId: "", step: index + 1, key };
      tried.push(fileName);
    }
  }
  const searched = wordTemplateDirectories().join("; ");
  throw templateError(`Word template not found: ${tried[0] || `${slot.docType} ${slot.department || ""}`.trim()}. Searched: ${searched}. Configure WORD_TEMPLATE_DIR.`, 500, "TEMPLATE_NOT_FOUND");
}

/** The cover template an export of this record uses. */
export function resolveTemplateForItem(item) {
  return resolveCoverTemplate(coverSlotForItem(item));
}

/** The registered row a slot resolves to, without touching the disk (usage counts). */
function resolvedRowId(slot, coverRows, excludeId = "") {
  for (const key of candidateKeys(slot)) {
    const keyRows = coverRows.filter((row) => row.doc_type === slot.docType && row.department === key.department && sameText(row.project, key.project));
    const active = keyRows.find((row) => !row.archived && row.id !== excludeId);
    if (active) return active.id;
    if (keyRows.length === 0 && legacyFileName(key)) return `folder:${legacyFileName(key)}`;
  }
  return "";
}

// ---------------------------------------------------------------------------
// Checklists
// ---------------------------------------------------------------------------

/** The checklist catalog from the registry, in the shape checklists.js uses. */
export function registryChecklistCatalog() {
  refreshChecklistFolder();
  const templates = [];
  const invalidTemplates = [];
  for (const row of allRows().filter((entry) => entry.part === "checklist")) {
    const version = versionById(row.active_version_id);
    const found = versionFile(version, "checklist");
    if (!found) {
      invalidTemplates.push({ sourceName: version?.original_name || row.checklist_id, error: "The Word file of this checklist is missing" });
      continue;
    }
    templates.push({
      id: row.checklist_id,
      defaultName: row.label,
      sourceName: version.original_name,
      number: row.checklist_number,
      allowedDepartments: JSON.parse(row.allowed_departments || "[]"),
      path: found.path,
      versionId: version.id,
      templateId: row.id,
      archived: Boolean(row.archived),
    });
  }
  templates.sort((left, right) => Number(left.number) - Number(right.number));
  return { directory: checklistTemplateDirectory(), templates, invalidTemplates };
}

/**
 * The file of a pinned checklist version ({ path, name }), so a record keeps the
 * checklist it was created with. Null when the version or its file is gone.
 */
export function checklistVersionFile(versionId) {
  const version = versionId ? versionById(versionId) : null;
  const row = version ? rowById(version.template_id) : null;
  if (!version || row?.part !== "checklist") return null;
  const found = versionFile(version, "checklist");
  return found ? { path: found.path, name: version.original_name } : null;
}

/**
 * The checklist file a record's export uses ({ path, name }), or null to use the
 * checklist's active file. A record keeps the version it was created with
 * (checklistTemplateVersionId). Records saved before versions were pinned have
 * no pin; they were made with the folder file registered on the first start,
 * which is the checklist's first version, so they keep using that file while it
 * exists, even after an administrator replaces the checklist.
 */
export function checklistFileForRecord(item) {
  if (item?.checklistTemplateVersionId) return checklistVersionFile(item.checklistTemplateVersionId);
  if (!registryDb || !item?.checklistId) return null;
  const row = registryDb.prepare("SELECT * FROM word_templates WHERE part = 'checklist' AND checklist_id = ? ORDER BY created_at ASC")
    .get(String(item.checklistId));
  if (!row) return null;
  const first = registryDb.prepare("SELECT * FROM word_template_versions WHERE template_id = ? ORDER BY number ASC LIMIT 1").get(row.id);
  if (!first || first.storage !== "folder") return null;
  const found = versionFile(first, "checklist");
  return found ? { path: found.path, name: first.original_name } : null;
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

/**
 * Validates an uploaded template. Only .docx is accepted: a Word document
 * (not a template or macro file) that opens as a ZIP with word/document.xml,
 * within the size limits, and without a VBA project. Returns its ZIP entries.
 */
export function validateTemplateUpload(buffer, originalName) {
  const name = String(originalName || "").trim();
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw templateError("Choose a Word file to upload");
  if (/\.(docm|dotm)$/i.test(name)) throw templateError("Macro-enabled Word files (.docm, .dotm) are not accepted", 415, "TEMPLATE_MACRO");
  if (!/\.docx$/i.test(name)) throw templateError("Only Word documents (.docx) are accepted", 415, "TEMPLATE_TYPE");
  if (buffer.length > MAX_TEMPLATE_BYTES) {
    throw templateError(`The file is larger than ${MAX_TEMPLATE_BYTES / (1024 * 1024)} MB`, 413, "TEMPLATE_TOO_LARGE");
  }
  let entries;
  try {
    entries = readZipEntries(buffer, { maxUncompressedBytes: MAX_TEMPLATE_UNCOMPRESSED_BYTES });
  } catch (error) {
    throw templateError(/expands beyond/.test(error.message)
      ? "The Word file expands beyond the allowed size"
      : "The file is not a valid Word document (it could not be opened)");
  }
  const names = new Set(entries.map((entry) => entry.name));
  if (!names.has("[Content_Types].xml") || !names.has("word/document.xml")) {
    throw templateError("The file is not a valid Word document (word/document.xml is missing)");
  }
  const contentTypes = entries.find((entry) => entry.name === "[Content_Types].xml").data.toString("utf8");
  if ([...names].some((entry) => /vbaProject\.bin$|vbaData\.xml$/i.test(entry)) || /macroEnabled/i.test(contentTypes)) {
    throw templateError("The Word file contains macros, which are not accepted", 415, "TEMPLATE_MACRO");
  }
  if (!contentTypes.includes(WORD_MAIN_CONTENT_TYPE)) {
    throw templateError("The file is not a Word document (.docx); Word templates (.dotx) are not accepted", 415, "TEMPLATE_TYPE");
  }
  return entries;
}

function writeManagedFile(templateId, number, buffer) {
  const directory = path.resolve(templateStorageDirectory());
  fs.mkdirSync(directory, { recursive: true });
  const fileName = `${templateId.slice(0, 8)}-v${number}-${crypto.randomBytes(4).toString("hex")}.docx`;
  const filename = managedPath(fileName);
  if (!filename) throw templateError("Could not create a safe file name", 500);
  fs.writeFileSync(filename, buffer, { flag: "wx" });
  return fileName;
}

function displayName(originalName) {
  // Kept only as a label: never used to build a path.
  // eslint-disable-next-line no-control-regex
  return path.basename(String(originalName || "template.docx").replace(/\\/g, "/")).replace(/[\u0000-\u001f]/g, "").slice(0, 150) || "template.docx";
}

export function normalizeCoverSlotInput(input) {
  const docType = String(input.docType || "").trim().toUpperCase();
  if (!TEMPLATE_DOC_TYPES.includes(docType)) throw templateError("Choose a document type: IR, CPR, TR, PPIR or SD");
  // "" is the general template of the type, used when no department template exists.
  const department = String(input.department || "").trim().toUpperCase();
  if (department && !TEMPLATE_DEPARTMENTS.includes(department)) {
    throw templateError(`Department must be one of ${TEMPLATE_DEPARTMENTS.join(", ")}, or empty for the general template`);
  }
  const project = String(input.project || "").trim();
  if (project.length > 100) throw templateError("Project name is too long");
  return { docType, department, project };
}

function normalizeChecklistInput(input) {
  const number = Number(String(input.checklistNumber || "").trim());
  if (!Number.isInteger(number) || number < 1 || number > 99) throw templateError("Checklist number must be a whole number from 1 to 99");
  const label = String(input.label || "").trim();
  if (!label || label.length > 150) throw templateError("Checklist name is required (at most 150 characters)");
  let departments;
  try {
    departments = normalizeChecklistDepartmentList(Array.isArray(input.departments) ? input.departments : String(input.departments || "").split(","));
  } catch (error) {
    throw templateError(error.message);
  }
  if (departments.length === 0) throw templateError("Choose at least one department for the checklist");
  const checklistNumber = String(number).padStart(2, "0");
  return { checklistNumber, checklistId: `checklist-${checklistNumber}`, label, departments };
}

/** Adds a template for a slot that has no active template. */
export function createTemplate({ part, input, buffer, originalName, actor }) {
  validateTemplateUpload(buffer, originalName);
  const at = now();
  const id = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  let row;
  if (part === "checklist") {
    const checklist = normalizeChecklistInput(input);
    const existing = allRows().find((entry) => entry.part === "checklist" && entry.checklist_id === checklist.checklistId);
    if (existing) {
      throw templateError(existing.archived
        ? `Checklist ${checklist.checklistNumber} is in the archive. Restore it, or choose another number.`
        : `Checklist ${checklist.checklistNumber} already exists. Use Replace to upload a new file for it.`, 409, "TEMPLATE_EXISTS");
    }
    row = { part, checklist_id: checklist.checklistId, checklist_number: checklist.checklistNumber, label: checklist.label, allowed_departments: checklist.departments };
  } else if (part === "cover") {
    const slot = normalizeCoverSlotInput(input);
    const active = allRows().find((entry) => entry.part === "cover" && !entry.archived && entry.doc_type === slot.docType
      && entry.department === slot.department && sameText(entry.project, slot.project));
    if (active) throw templateError("A template is already active for this type, department and project. Use Replace instead.", 409, "TEMPLATE_EXISTS");
    row = { part, doc_type: slot.docType, department: slot.department, project: slot.project, label: "" };
  } else {
    throw templateError("Part must be cover or checklist");
  }
  const fileName = writeManagedFile(id, 1, buffer);
  inTransaction(() => insertTemplateRow({ ...row, id, created_at: at, created_by: actor }, {
    id: versionId, template_id: id, number: 1, storage: "managed", file_name: fileName,
    original_name: displayName(originalName), size: buffer.length, sha256: sha256(buffer), uploaded_at: at, uploaded_by: actor,
  }));
  writeAudit({ actor, action: "template.upload", targetType: "word_template", targetId: id,
    summary: `Uploaded ${displayName(originalName)} as ${describeRow(rowById(id))}`, details: { versionId, size: buffer.length } });
  return publicTemplate(rowById(id));
}

/** Uploads a new version; the previous file stays as an older version. */
export function replaceTemplate({ id, buffer, originalName, actor }) {
  const row = rowById(id);
  if (!row) throw templateError("Template not found", 404, "TEMPLATE_NOT_FOUND");
  if (row.archived) throw templateError("Restore this template before replacing it", 409, "TEMPLATE_ARCHIVED");
  validateTemplateUpload(buffer, originalName);
  const previous = versionById(row.active_version_id);
  const number = (registryDb.prepare("SELECT MAX(number) AS top FROM word_template_versions WHERE template_id = ?").get(id).top || 0) + 1;
  const fileName = writeManagedFile(id, number, buffer);
  const at = now();
  const versionId = crypto.randomUUID();
  inTransaction(() => {
    insertVersion({ id: versionId, template_id: id, number, storage: "managed", file_name: fileName,
      original_name: displayName(originalName), size: buffer.length, sha256: sha256(buffer), uploaded_at: at, uploaded_by: actor });
    registryDb.prepare("UPDATE word_templates SET active_version_id = ?, updated_at = ?, updated_by = ? WHERE id = ?").run(versionId, at, actor, id);
  });
  writeAudit({ actor, action: "template.replace", targetType: "word_template", targetId: id,
    summary: `Replaced ${describeRow(row)} with ${displayName(originalName)} (version ${number})`,
    details: { versionId, previousVersionId: previous?.id || "", size: buffer.length } });
  return publicTemplate(rowById(id));
}

export function archiveTemplate({ id, actor, items = [] }) {
  const row = rowById(id);
  if (!row) throw templateError("Template not found", 404, "TEMPLATE_NOT_FOUND");
  if (row.archived) throw templateError("This template is already in the archive", 409, "TEMPLATE_ARCHIVED");
  const impact = archiveImpact(id, items);
  if (impact.blocked) throw Object.assign(templateError(impact.blockedReason, 409, "TEMPLATE_LAST"), { impact });
  const at = now();
  registryDb.prepare("UPDATE word_templates SET archived = 1, archived_at = ?, archived_by = ?, updated_at = ?, updated_by = ? WHERE id = ?")
    .run(at, actor, at, actor, id);
  writeAudit({ actor, action: "template.archive", targetType: "word_template", targetId: id,
    summary: `Archived ${describeRow(row)}`, details: { records: impact.records, fallbacks: impact.fallbacks } });
  return publicTemplate(rowById(id));
}

export function restoreTemplate({ id, actor }) {
  const row = rowById(id);
  if (!row) throw templateError("Template not found", 404, "TEMPLATE_NOT_FOUND");
  if (!row.archived) throw templateError("This template is not archived", 409, "TEMPLATE_ACTIVE");
  if (row.part === "cover") {
    const active = allRows().find((entry) => entry.part === "cover" && !entry.archived && entry.id !== id && entry.doc_type === row.doc_type
      && entry.department === row.department && sameText(entry.project, row.project));
    if (active) {
      throw templateError("Another template is now active for this type, department and project. Archive it first, or replace it with this file.", 409, "TEMPLATE_EXISTS");
    }
  }
  const at = now();
  registryDb.prepare("UPDATE word_templates SET archived = 0, archived_at = NULL, archived_by = NULL, updated_at = ?, updated_by = ? WHERE id = ?")
    .run(at, actor, id);
  writeAudit({ actor, action: "template.restore", targetType: "word_template", targetId: id, summary: `Restored ${describeRow(row)}` });
  return publicTemplate(rowById(id));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function describeRow(row) {
  if (!row) return "template";
  if (row.part === "checklist") return `checklist ${row.checklist_number} (${row.label})`;
  const scope = [row.doc_type, row.department || "general", row.project || "all projects"].join(" · ");
  return `${scope} cover`;
}

function publicVersion(version, part) {
  const found = versionFile(version, part);
  return {
    id: version.id,
    number: version.number,
    storage: version.storage,
    fileName: version.original_name,
    size: version.size,
    uploadedAt: version.uploaded_at,
    uploadedBy: version.uploaded_by,
    available: Boolean(found),
    location: found ? found.directory : "",
  };
}

export function publicTemplate(row) {
  if (!row) return null;
  const version = versionById(row.active_version_id);
  return {
    id: row.id,
    part: row.part,
    docType: row.doc_type,
    department: row.department,
    project: row.project,
    checklistId: row.checklist_id,
    checklistNumber: row.checklist_number,
    label: row.label,
    allowedDepartments: JSON.parse(row.allowed_departments || "[]"),
    scope: row.part === "checklist" ? "checklist" : row.department ? "specific" : "general",
    archived: Boolean(row.archived),
    archivedAt: row.archived_at || "",
    archivedBy: row.archived_by || "",
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    versionCount: registryDb.prepare("SELECT COUNT(*) AS count FROM word_template_versions WHERE template_id = ?").get(row.id).count,
    activeVersion: version ? publicVersion(version, row.part) : null,
  };
}

export function getTemplate(id) {
  return publicTemplate(rowById(id));
}

export function templateVersions(id) {
  const row = rowById(id);
  if (!row) throw templateError("Template not found", 404, "TEMPLATE_NOT_FOUND");
  return versionsOf(id).map((version) => ({ ...publicVersion(version, row.part), active: version.id === row.active_version_id }));
}

/** A version's file, for download or a test export. */
export function versionDownload(versionId) {
  const version = versionById(versionId);
  if (!version) throw templateError("Template version not found", 404, "TEMPLATE_NOT_FOUND");
  const row = rowById(version.template_id);
  const found = versionFile(version, row.part);
  if (!found) throw templateError("The file of this version is missing from the template folder", 404, "TEMPLATE_FILE_MISSING");
  return { path: found.path, fileName: version.original_name, version, row };
}

function recordsUsingRows(items, rows) {
  const coverRows = rows.filter((row) => row.part === "cover");
  const counts = new Map();
  for (const item of items) {
    const id = resolvedRowId(coverSlotForItem(item), coverRows);
    if (id) counts.set(id, (counts.get(id) || 0) + 1);
    if (item.checklistId) {
      const checklist = rows.find((row) => row.part === "checklist" && row.checklist_id === item.checklistId);
      if (checklist) counts.set(checklist.id, (counts.get(checklist.id) || 0) + 1);
    }
  }
  return counts;
}

/** Every template with how many records use it now. */
export function listTemplates(items = []) {
  refreshChecklistFolder();
  const rows = allRows();
  const counts = recordsUsingRows(items, rows);
  return rows.map((row) => ({ ...publicTemplate(row), records: counts.get(row.id) || 0 }));
}

/** The template a slot would use if `excludeId` were archived, or null when none is usable. */
function fallbackFor(slot, excludeId, rows) {
  try {
    const fallback = resolveCoverTemplate(slot, { excludeId, rows });
    return {
      templateId: fallback.templateId,
      fileName: fallback.name,
      label: fallback.templateId ? describeRow(rowById(fallback.templateId)) : "the file in the template folder",
    };
  } catch {
    return null;
  }
}

/**
 * What archiving a template changes: how many records use it, and the template
 * each of them falls back to. Blocked when a slot would be left with no usable
 * template. A checklist is never blocked: records keep the version they used.
 */
export function archiveImpact(id, items = []) {
  const row = rowById(id);
  if (!row) throw templateError("Template not found", 404, "TEMPLATE_NOT_FOUND");
  if (row.part === "checklist") {
    const records = items.filter((item) => item.checklistId === row.checklist_id).length;
    return { part: "checklist", records, fallbacks: [], blocked: false, blockedReason: "" };
  }
  const rows = allRows();
  const coverRows = rows.filter((entry) => entry.part === "cover");
  const groups = new Map();
  let records = 0;
  let missing = 0;
  for (const item of items) {
    const slot = coverSlotForItem(item);
    if (resolvedRowId(slot, coverRows) !== id) continue;
    records += 1;
    const fallback = fallbackFor(slot, id, rows);
    const key = fallback ? fallback.templateId || `folder:${fallback.fileName}` : "none";
    if (!fallback) missing += 1;
    if (!groups.has(key)) groups.set(key, { ...(fallback || { templateId: "", fileName: "", label: "No template" }), records: 0, projects: new Set() });
    const group = groups.get(key);
    group.records += 1;
    if (slot.project) group.projects.add(slot.project);
  }
  const ownFallback = fallbackFor({ docType: row.doc_type, department: row.department, project: row.project }, id, rows);
  const blocked = !ownFallback || missing > 0;
  return {
    part: "cover",
    records,
    ownFallback,
    fallbacks: [...groups.values()].map((group) => ({ ...group, projects: [...group.projects].sort() })),
    blocked,
    blockedReason: blocked
      ? `${describeRow(row)} is the last usable template for ${row.doc_type}${row.department ? ` ${row.department}` : ""}. Upload a general ${row.doc_type} template first, or use Replace.`
      : "",
  };
}
