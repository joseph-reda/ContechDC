---
title: "Admin: Word Templates and Checklists"
kind: frontend
project: ContechDC
summary: How the admin manages the Word files that exports are built from (covers and checklists), with upload checks, versions, archive and restore, and how checklists are offered per department and project.
files: [src/components/admin/ChecklistManagementSection.jsx, src/components/admin/WordTemplatesSection.jsx, src/components/admin/TemplateDialogs.jsx, src/components/admin/templateApi.js]
---

## At a glance

| Screen | Route | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|---|
| Word templates | `/admin` → Data Setup → "Word templates" | `admin` | `src/components/admin/WordTemplatesSection.jsx` | 219 | `GET /api/admin/word-templates`, `POST /api/admin/word-templates/:id/restore` (plus the dialogs) |
| Word checklists | `/admin` → Data Setup → "Word checklists" (only when the `checklist` feature is on) | `admin` | `src/components/admin/ChecklistManagementSection.jsx` | 301 | `GET /api/admin/checklists`, `PUT /api/admin/checklists`, `GET /api/admin/word-templates`, `POST /api/admin/word-templates/:id/restore` (plus the dialogs) |
| Shared dialogs | opened from both sections (and `Dialog` from the Settings tab) | `admin` | `src/components/admin/TemplateDialogs.jsx` | 376 | `POST .../inspect`, `POST /api/admin/word-templates`, `POST .../:id/replace`, `GET .../:id/impact`, `DELETE .../:id`, `GET .../:id/history`, `GET .../versions/:versionId/download`, `POST .../versions/:versionId/sample` |
| Request helpers | imported by all of the above and `OfficeSettingsTab.jsx` | — | `src/components/admin/templateApi.js` | 92 | the `fetch` wrappers used by every call above |

Both sections are rendered by `DataManagementTab` (`src/components/admin/DataManagementTab.jsx:865-866`), which passes its own `showToast(message, type)` as the only prop. The checklists section exists only when `useFeature("checklist")` is true (`DataManagementTab.jsx:44-45`); the backend also guards the checklist routes with `requireFeature("checklist")`. Every route used here requires the `admin` role (`backend/server.js:944-1250`).

Two words used throughout:

- A **template** is a registered Word file plus its versions. Its `part` is either `cover` (a cover page for a document type, department and project) or `checklist` (a checklist file with a number and a label).
- A **checklist entry** is an assignment: which departments and projects may choose a checklist, under which name, and in which order. Entries are saved as one setting, separately from the files.

## What the user sees and does

**Word templates.** A header explains the fallback order the export uses (`Type + department + project` → `Type + department (all projects)` → `Type, general template + project` → `Type, general template (all projects)`, from `TEMPLATE_FALLBACK_ORDER`, `backend/server.js:1097-1102`) and shows where uploaded files are stored. Below are two filters (type, department), a count of active and archived templates, the active table, and a collapsible archive table. Each row shows the type and scope badge, department and project, the file in use with its version and storage (template folder or uploaded), how many records use it, and the last change. Row actions: **Replace** (or **Restore** when archived), **Download**, **Versions**, **Delete** (moves to the archive).

**Word checklists.** A header with **New checklist** and **Save checklists** (enabled only when there are unsaved changes, which also shows "Unsaved changes"). Department tabs `ARCH`, `ST (Civil)`, `MEP (Mechanical)`, `ELEC (Electrical)` (the checklist department keys, not the user departments). For the selected department, the screen lists:

- "Offered to …": the assigned checklists, in order, each with ↑/↓ buttons, an editable name, a project picker (all projects or a chosen subset), and **Assigned** / **Replace file** / **Versions** / **Delete**;
- "Available for …, not offered": eligible checklists not assigned here, with **Assign**;
- a warning block listing checklist files that could not be read (`invalidTemplates`);
- a collapsible list of archived checklists with **Restore** and **Versions**.

**Dialogs.**

- *Upload / Replace / New checklist* (`TemplateUploadDialog`): choose the slot (cover: document type, department, project; checklist: number, name, departments), pick a `.docx`, and the server checks it at once. The dialog lists every `{{placeholder}}` found, warns about required placeholders missing, placeholders the export does not fill, and placeholders the current file has that the new one lacks. Save is enabled only after a clean check.
- *Delete* (`TemplateArchiveDialog`): first loads the impact (records using it, which template they fall back to, whether archiving is blocked) and only then enables **Move to archive**.
- *Versions* (`TemplateVersionsDialog`): every version with Download and **Test export** (a sample document built with this version), plus the audit trail.

## Diagrams

```mermaid Component tree
flowchart TD
  data["DataManagementTab (Data Setup)"] --> wts["WordTemplatesSection"]
  data --> cms["ChecklistManagementSection"]
  wts --> table["TemplateTable"]
  table --> row["TemplateRow"]
  cms --> picker["ProjectPicker"]
  wts --> upload["TemplateUploadDialog"]
  wts --> archive["TemplateArchiveDialog"]
  wts --> versions["TemplateVersionsDialog"]
  cms --> upload
  cms --> archive
  cms --> versions
  upload --> report["PlaceholderReport"]
  upload --> dialog["Dialog"]
  archive --> dialog
  versions --> dialog
  api["templateApi.js"] -.-> wts
  api -.-> cms
  api -.-> upload
```

```mermaid Uploading a template: check first, then save
sequenceDiagram
  actor Admin
  participant Dlg as TemplateUploadDialog
  participant API as "/api/admin/word-templates"
  participant Sec as "Section (templates or checklists)"
  Admin->>Dlg: picks a .docx file
  Dlg->>Dlg: local check of extension and size
  Dlg->>API: POST /inspect?slot query (raw file body)
  API-->>Dlg: placeholders, unknown, missingRequired, missingFromCurrent
  Dlg->>Dlg: show PlaceholderReport, enable Save
  Admin->>Dlg: clicks Upload or Replace
  Dlg->>API: POST ?slot query, or POST /:id/replace
  API-->>Dlg: saved template
  Dlg->>Sec: onSaved(template)
  Sec->>API: reload the list
```

```mermaid Checklist assignment editing
stateDiagram-v2
  [*] --> Loaded
  Loaded --> Dirty: assign, rename, reorder or pick projects
  Dirty --> Dirty: more edits
  Dirty --> Saving: Save checklists
  Saving --> Loaded: PUT ok, reload
  Saving --> Dirty: error toast
  Dirty --> Dirty: file replaced or restored (reload keeps entries)
  Loaded --> Loaded: file replaced or restored (reload replaces entries)
```

## How it works

### Word templates section

1. **Loading.** An effect fetches `GET /api/admin/word-templates` whenever `reloadKey` changes (`WordTemplatesSection.jsx:96-102`); `load()` just increments the key. A `cancelled` flag stops a late answer from overwriting state after unmount or a newer reload. The response carries `templates`, `docTypes`, `departments`, `checklistDepartments`, `projects`, `knownPlaceholders`, `maxBytes`, `storageDirectory`, `fallbackOrder` and `checklistEnabled`; the whole object is also passed to the upload dialog as `meta`.
2. **Filtering.** `typeOptions` (`:123-127`) lists the document types from the server, hides `PPIR` unless a PPIR template exists, and adds `CHECKLIST` when checklists are enabled. `matches` (`:129-134`) applies the type filter and the department filter; "General (fallback)" means `department === ""`, and checklists never match a department filter.
3. **Actions.** `onAction(action, template)` (`:109-121`) opens the dialog for `replace`, `versions` and `archive`; `restore` is done in place with `POST /api/admin/word-templates/:id/restore`. Every dialog calls `afterChange`, which closes it and reloads.
4. **Errors.** A failed first load shows the message and a **Try again** button; a later failed reload keeps the old data.

### Word checklists section

1. **Loading.** `fetchAll` (`ChecklistManagementSection.jsx:65`) loads `GET /api/admin/checklists` and `GET /api/admin/word-templates` in parallel. The first gives the checklist catalogue (`templates`, each with `id`, `number`, `defaultName`, `sourceName`, `allowedDepartments`, `archived`, `records` and `templateId`), the saved `entries`, `projects` and `invalidTemplates`; the second gives the template records the dialogs need (`templateMeta`).
2. **Applying.** `apply` (`:49-63`) normalizes each entry's departments with `normalizeChecklistDepartmentList` (`src/utils/checklistDepartments.js`), which maps aliases such as `Civil` or `MECH` to `ST` and `MEP`. With `{ keepEntries: true }` it refreshes files and metadata but keeps the admin's unsaved assignments.
3. **Rows.** `rows` (`:85-91`) takes the active checklists allowed for the selected department, then splits them into `assigned` (in the order of `entries`) and `unassigned`.
4. **Editing.** All edits go through `edit`, which sets `dirty`. `updateEntry` creates an entry on first change (name defaults to the file's `defaultName`), `toggleAssignment` adds or removes the selected department, and `move` swaps the entry with its visible neighbour in the global `entries` array, so the order is shared by all departments.
5. **Saving.** `save` (`:126-143`) sends `{ entries }` with canonical departments to `PUT /api/admin/checklists`; the server validates against the catalogue and writes an audit entry (`backend/server.js:964-984`). Then the section reloads.
6. **File actions.** `openTemplateDialog` maps a checklist row to its template record (`templateRecord` matches `templateId`) and opens the shared dialog. After a replace, archive or restore the section reloads with `keepEntries: dirty`, so unsaved assignments survive.

### Dialogs

1. **`Dialog`** focuses the first button, input or select when it opens, closes on Escape or a click on the backdrop (unless `busy`), and gives focus back to the previously focused element when it closes.
2. **`TemplateUploadDialog`** keeps the chosen slot in state, rejects non-`.docx` files, macro-enabled files and files over `meta.maxBytes` locally, and builds a `checkKey` from file name, size, modification time and the slot query. An effect posts the file to `/inspect` whenever the key changes; the answer is stored with the key it belongs to, so an old answer never shows for a new file. For a new checklist the inspect query is just `part=checklist`, so typing the label does not re-upload the file.
3. **`TemplateArchiveDialog`** loads the impact on open. When the server refuses the delete, it shows the error and, if the error carries a fresh `impact`, displays it.
4. **`TemplateVersionsDialog`** loads `GET .../:id/history` (versions and audit entries). **Test export** calls `downloadSampleExport`, which posts to `.../versions/:versionId/sample` and saves the returned `.docx` through a temporary object URL.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/admin/word-templates` | `WordTemplatesSection` effect, `fetchAll` | List templates and upload metadata | none | table rows, filters, dialog `meta` |
| `GET /api/admin/checklists` | `fetchAll` | Checklist catalogue and saved assignments | none | `entries`, `templates`, `projects`, `invalidTemplates` |
| `PUT /api/admin/checklists` | `save` | Save assignments, names, projects and order | `{ entries: [{ id, name, departments, projects }] }` | success only; then reload |
| `POST /api/admin/word-templates/inspect?…` | `TemplateUploadDialog` effect | Check a file without storing it | raw `.docx` bytes, `X-File-Name` header | `PlaceholderReport` |
| `POST /api/admin/word-templates?…` | `TemplateUploadDialog.save` (create) | Register a new cover or checklist template | raw `.docx` bytes; slot in the query string | `data.template` for the toast and `onSaved` |
| `POST /api/admin/word-templates/:id/replace` | `TemplateUploadDialog.save` (replace) | Add a new active version | raw `.docx` bytes | `data.template` |
| `GET /api/admin/word-templates/:id/impact` | `TemplateArchiveDialog` effect | What archiving would change | none | `impact` (records, fallbacks, ownFallback, blocked, assignments) |
| `DELETE /api/admin/word-templates/:id` | `TemplateArchiveDialog.archive` | Move to the archive | none | success; on error `data.impact` |
| `POST /api/admin/word-templates/:id/restore` | `onAction`, `restore` | Bring an archived template back | none | success only |
| `GET /api/admin/word-templates/:id/history` | `TemplateVersionsDialog` effect | Versions and audit trail | none | `versions`, `audit` |
| `GET /api/admin/word-templates/versions/:versionId/download` | `<a href>` from `versionDownloadUrl` | Download one version | none | the file (browser download) |
| `POST /api/admin/word-templates/versions/:versionId/sample` | `downloadSampleExport` | Build a test export with sample data | none | `.docx` blob saved to disk |

Files are sent as the raw request body (`Content-Type: application/octet-stream`) with the original name URL-encoded in `X-File-Name` (`templateApi.js:24-31`); there is no multipart parsing on either side.

## Files

| File | Lines | Role |
|---|---|---|
| `src/components/admin/WordTemplatesSection.jsx` | 219 | Table of every Word template with filters, archive and row actions |
| `src/components/admin/ChecklistManagementSection.jsx` | 301 | Checklist assignment editor per department and project |
| `src/components/admin/TemplateDialogs.jsx` | 376 | Shared modal, upload/replace, archive and versions dialogs |
| `src/components/admin/templateApi.js` | 92 | `fetch` wrappers, download helpers, labels and formatters |

Styles come from `src/components/admin/word-templates.css` (classes `wtm-*` and `ckm-*`).

## Functions reference {.page-break}

#### src/components/admin/WordTemplatesSection.jsx

`SCOPE_LABELS` (`:10-14`) maps a template's `scope` (`specific`, `general`, `checklist`) to the badge text.

### `typeOf(template)`
`src/components/admin/WordTemplatesSection.jsx:16` · function · not exported

Returns `"CHECKLIST"` for checklist templates and the document type (`IR`, `CPR`, `TR`, …) otherwise. Used by the type filter and `typeOptions`.

### `TemplateRow({ template, onAction })`
`src/components/admin/WordTemplatesSection.jsx:20` · React component · not exported

One table row. Shows type and scope badge; departments (all allowed departments for a checklist) and project or label; the active file with "v{n} of {count}" and its storage; a red "File missing" note when the active version's file is not on disk (exports then fall back to the next template); the record count; the last change date and author. The action buttons call `onAction(action, template)`; **Download** is a plain link to `versionDownloadUrl(file.id)` and appears only when the file is available.

| Prop | Type | Meaning |
|---|---|---|
| `template` | object | one entry of `templates` from `GET /api/admin/word-templates` |
| `onAction` | function | `(action, template)` with action `replace`, `restore`, `versions` or `archive` |

### `TemplateTable({ templates, onAction, caption })`
`src/components/admin/WordTemplatesSection.jsx:65` · React component · not exported

Renders the table header and one `TemplateRow` per template. `caption` is screen-reader only (`wtm-sr`). Used twice: active templates and archive.

### `WordTemplatesSection({ showToast })`
`src/components/admin/WordTemplatesSection.jsx:88` · React component · default export · calls `GET /api/admin/word-templates`, `POST /api/admin/word-templates/:id/restore`

The Word templates screen. State: `data` (the full server response), `loadError`, `typeFilter`, `departmentFilter`, `dialog` (`{ kind, template }` or `null`) and `reloadKey`.

**Returns:** an error panel with **Try again** when the first load failed, a loading line while `data` is `null`, otherwise the screen. **Side effects:** network calls, toasts.

```jsx src/components/admin/WordTemplatesSection.jsx:129-134
const matches = useCallback((template) => {
  if (typeFilter !== "all" && typeOf(template) !== typeFilter) return false;
  if (departmentFilter === "all") return true;
  if (template.part === "checklist") return false;
  return template.department === (departmentFilter === "general" ? "" : departmentFilter);
}, [typeFilter, departmentFilter]);
```

General templates are stored with an empty department, so the "General (fallback)" option is translated to `""` before comparing.

**Inner functions of `WordTemplatesSection`**

| Function | Line | What it does |
|---|---|---|
| `load` | 104 | Increments `reloadKey`, which re-runs the loading effect. |
| `closeDialog` | 106 | Clears `dialog`. |
| `afterChange` | 107 | Closes the dialog and reloads; passed as `onSaved` / `onArchived`. |
| `onAction` | 109 | Opens the dialog for an action, or restores an archived template directly and reloads. |
| `matches` | 129 | Applies the type and department filters to one template (excerpt above). |

#### src/components/admin/ChecklistManagementSection.jsx

`DEPARTMENTS` (`:12-17`) lists the four checklist department tabs: `ARCH`, `ST`, `MEP`, `ELEC`.

### `ProjectPicker({ checklistId, projects, selected, onChange })`
`src/components/admin/ChecklistManagementSection.jsx:19` · React component · not exported

A `<details>` drop-down of checkboxes. The summary reads "All projects" (empty selection), the single project's name, or "N projects". Checking "All projects" clears the selection; an empty list means the checklist is offered in every project.

| Prop | Type | Meaning |
|---|---|---|
| `checklistId` | string | used in the summary's accessible label |
| `projects` | string[] | every project name from the server |
| `selected` | string[] | projects currently chosen for this checklist |
| `onChange` | function | receives the new list |

**Inner functions of `ProjectPicker`**

| Function | Line | What it does |
|---|---|---|
| `toggle` | 21 | Adds or removes one project from `selected` and calls `onChange`. |

### `ChecklistManagementSection({ showToast })`
`src/components/admin/ChecklistManagementSection.jsx:36` · React component · default export · calls `GET/PUT /api/admin/checklists`, `GET /api/admin/word-templates`, `POST /api/admin/word-templates/:id/restore`

The checklist assignment editor. State: `loading`, `saving`, `dirty`, `selectedDepartment` (default `ST`), `entries`, `templates` (checklist catalogue), `projects`, `invalidTemplates`, `templateMeta` (the word-templates response) and `dialog`. Derived: `activeTemplates`, `archivedTemplates` and `rows`.

**Returns:** a loading line, then the screen. **Side effects:** network calls, toasts.

```jsx src/components/admin/ChecklistManagementSection.jsx:114-124
const move = (templateId, direction) => edit((current) => {
  const visible = rows.assigned.map((template) => template.id);
  const position = visible.indexOf(templateId);
  const neighbour = visible[position + direction];
  if (position < 0 || !neighbour) return current;
  const next = [...current];
  const from = next.findIndex((entry) => entry.id === templateId);
  const to = next.findIndex((entry) => entry.id === neighbour);
  [next[from], next[to]] = [next[to], next[from]];
  return next;
});
```

The order lives in the single `entries` array, but the neighbour is chosen among the checklists visible for the current department. Swapping two entries therefore also changes their relative order in any other department where both are assigned.

**Inner functions of `ChecklistManagementSection`**

| Function | Line | What it does |
|---|---|---|
| `apply` | 49 | Stores loaded data; replaces `entries` (normalized) and clears `dirty` unless `keepEntries` is set. |
| `fetchAll` | 65 | Loads `GET /api/admin/checklists` and `GET /api/admin/word-templates` in parallel. |
| `load` | 67 | `fetchAll` then `apply`, with an error toast. Used after save and after file changes. |
| `templateRecord` | 79 | Finds the word-template record for a checklist through its `templateId`. |
| `edit` | 93 | Applies an updater to `entries` and marks the screen dirty. |
| `updateEntry` | 98 | Updates one checklist's entry, creating it (default name, no departments, no projects) if missing. |
| `toggleAssignment` | 106 | Adds or removes the selected department on a checklist's entry. |
| `move` | 114 | Swaps a checklist with its visible neighbour (excerpt above). |
| `save` | 126 | Sends canonical entries with `PUT /api/admin/checklists`, toasts and reloads. |
| `restore` | 145 | Restores an archived checklist file, then reloads keeping unsaved entries. |
| `openTemplateDialog` | 155 | Opens the replace, versions or archive dialog for a checklist; errors when its template record is missing. |
| `closeDialog` | 164 | Clears `dialog`. |
| `afterTemplateChange` | 165 | Closes the dialog and reloads, keeping entries when there are unsaved edits. |
| `renderRow` | 172 | Renders one checklist row; `assignedIndex` present means it is assigned (order buttons and project picker shown). |

#### src/components/admin/TemplateDialogs.jsx

### `Dialog({ title, labelId, onClose, busy, children, wide, role })`
`src/components/admin/TemplateDialogs.jsx:19` · React component · exported · also used by `OfficeSettingsTab.jsx`

A modal panel in the admin style: backdrop, `aria-modal`, a heading tied to `aria-labelledby`. `role` defaults to `"dialog"` (the archive dialog uses `"alertdialog"`), `wide` widens the panel. While `busy` is true, Escape and backdrop clicks are ignored.

**Side effects:** moves focus into the panel on open and back on close; adds a `keydown` listener on `document`.

**Inner functions of `Dialog`**

| Function | Line | What it does |
|---|---|---|
| `onKey` | 24 | Calls `onClose` on Escape when not busy. |

### `PlaceholderReport({ report })`
`src/components/admin/TemplateDialogs.jsx:41` · React component · not exported

Renders the server's inspect result: the number of placeholders found, the file name and size, one chip per placeholder (amber when the export does not know it), and either a list of warnings (required missing, unknown, missing compared with the current file) or a green "every placeholder is filled" line. Returns `null` without a report.

### `TemplateUploadDialog({ mode, template, meta, preset, onClose, onSaved, showToast })`
`src/components/admin/TemplateDialogs.jsx:72` · React component · exported · calls `POST /api/admin/word-templates/inspect`, `POST /api/admin/word-templates`, `POST /api/admin/word-templates/:id/replace`

Uploads a new template (`mode="create"`) or a new version of one (`mode="replace"`). In replace mode it explains which exports are affected and that the current file stays as an older version.

| Prop | Type | Meaning |
|---|---|---|
| `mode` | `"create"` or `"replace"` | what the dialog does |
| `template` | object | the template being replaced (replace mode) |
| `meta` | object | `GET /api/admin/word-templates` response: `docTypes`, `departments`, `projects`, `checklistDepartments`, `maxBytes`, `checklistEnabled` |
| `preset` | object | initial slot values; `{ part: "checklist", departments: [...] }` from the checklists section hides the Part choice |
| `onClose` / `onSaved` | functions | close, or close-and-reload after a save |
| `showToast` | function | the parent's toast |

```jsx src/components/admin/TemplateDialogs.jsx:103-119
const inspectQuery = replacing || part === "cover" ? slotQuery() : "part=checklist";
const localError = !file ? ""
  : !/\.docx$/i.test(file.name) ? (/\.(docm|dotm)$/i.test(file.name) ? "Macro-enabled Word files are not accepted." : "Only Word documents (.docx) are accepted.")
    : file.size > meta.maxBytes ? `The file is larger than ${Math.round(meta.maxBytes / (1024 * 1024))} MB.` : "";
const checkKey = file && !localError ? `${file.name}|${file.size}|${file.lastModified}|${inspectQuery}` : "";
useEffect(() => {
  if (!checkKey) return undefined;
  let cancelled = false;
  sendFile(`/admin/word-templates/inspect?${inspectQuery}`, file)
    .then((data) => { if (!cancelled) setCheck({ key: checkKey, report: data, error: "" }); })
    .catch((caught) => { if (!cancelled) setCheck({ key: checkKey, report: null, error: caught.message }); });
  return () => { cancelled = true; };
}, [checkKey, file, inspectQuery]);
const current = check.key === checkKey;
```

The check result is tagged with the key it answers; `checking` is simply "there is a key and the stored answer is for another key". This avoids a separate loading flag and never shows a stale report. `canSave` requires a file, a report, no error, no running check, not saving, and (for a new checklist) a number, a label and at least one department.

**Inner functions of `TemplateUploadDialog`**

| Function | Line | What it does |
|---|---|---|
| `slotQuery` | 87 | Builds the query string of the target slot: `templateId` when replacing; `part`, `docType`, `department`, `project` for a cover; `part`, `checklistNumber`, `label`, `departments` for a checklist. |
| `save` | 125 | Posts the file to `/:id/replace` or to `/admin/word-templates?{slot}`, toasts and calls `onSaved`; shows the error inside the dialog. |
| `toggleChecklistDepartment` | 140 | Adds or removes a department from the new checklist's allowed departments. |

### `TemplateArchiveDialog({ template, onClose, onArchived, showToast })`
`src/components/admin/TemplateDialogs.jsx:228` · React component · exported · calls `GET /api/admin/word-templates/:id/impact`, `DELETE /api/admin/word-templates/:id`

Shows exactly what archiving changes before it happens. For a checklist: how many records use it (they keep their file) and in which departments and projects engineers lose it. For a cover: records using it today, which fallback template each group of records will use, which template new exports of the same slot will use, and the server's `blockedReason` when archiving is not allowed. **Move to archive** stays disabled until the impact is loaded and not blocked.

**Inner functions of `TemplateArchiveDialog`**

| Function | Line | What it does |
|---|---|---|
| `archive` | 240 | Sends the `DELETE`, toasts and calls `onArchived`; on failure shows the error and any `impact` in the error data. |

### `TemplateVersionsDialog({ template, onClose, showToast })`
`src/components/admin/TemplateDialogs.jsx:306` · React component · exported · calls `GET /api/admin/word-templates/:id/history`, `POST /api/admin/word-templates/versions/:versionId/sample`

A wide dialog with a versions table (number, "In use" badge, file, storage, size, upload date and author, Download, Test export) and the audit history, labelled with `AUDIT_LABELS` (`:297-303`: register, upload, replace, archive, restore).

**Inner functions of `TemplateVersionsDialog`**

| Function | Line | What it does |
|---|---|---|
| `testExport` | 317 | Marks the version busy, calls `downloadSampleExport` and toasts the downloaded file name. |

#### src/components/admin/templateApi.js

### `readJson(response)`
`src/components/admin/templateApi.js:4` · async function · not exported

Parses the JSON body (an empty object when there is none) and throws when `!response.ok`. The thrown `Error` carries the server's `error` text (or "Request failed (status)") plus `data` and `status`, which the archive dialog uses to read `caught.data.impact`.

### `getJson(path)`
`src/components/admin/templateApi.js:10` · async function · exported

`GET {API_URL}{path}` with `credentials: "include"`, through `readJson`.

### `sendJson(path, method, body)`
`src/components/admin/templateApi.js:14` · async function · exported

Sends a request (default `POST`) with a JSON body when `body` is given, otherwise with no body and no content type.

### `sendFile(path, file, method)`
`src/components/admin/templateApi.js:24` · async function · exported

Sends a `File` as the raw body (`application/octet-stream`) with `X-File-Name: encodeURIComponent(file.name)`, default `POST`.

### `versionDownloadUrl(versionId)`
`src/components/admin/templateApi.js:33` · function · exported

Returns `{API_URL}/admin/word-templates/versions/{id}/download`, used as a link `href` (the session cookie authenticates it).

### `downloadSampleExport(versionId)`
`src/components/admin/templateApi.js:38` · async function · exported · calls `POST /api/admin/word-templates/versions/:versionId/sample`

Requests a test export, reads the file name from `Content-Disposition` (`filename="…"`, else `template-test.docx`), saves the blob through a temporary `<a download>` and revokes the object URL after one second. Returns the file name.

### `describeTemplate(template)`
`src/components/admin/templateApi.js:69` · function · exported

A human label: `Checklist {n} · {label}` for checklists, otherwise `docType · department label (or "general") · project (or "all projects")`. Used in titles, aria-labels and toasts.

### `formatDate(value)` and `formatSize(bytes)`

| Function | Line | What it does |
|---|---|---|
| `formatDate(value)` | 79 | Formats a date with the browser locale (short month, day, hour, minute); "—" for empty or invalid values. |
| `formatSize(bytes)` | 86 | Formats a size as B, KB (no decimals) or MB (one decimal). |

`DEPARTMENT_LABELS` (`:58-67`) maps department values to display labels, including `""` → "General (all departments)" and the checklist keys `MEP` and `ELEC`.

## Notes and gotchas

- **Two department vocabularies.** Cover templates use `ARCH`, `ST`, `ELECT`, `MECH`, `SURV` (from the server's `departments`); checklists use `ARCH`, `ST`, `MEP`, `ELEC`. `normalizeChecklistDepartmentList` translates aliases on load and save.
- **Unsaved checklist edits are only in memory.** File actions keep them (`keepEntries: dirty`), but leaving the Data Setup section or reloading the page discards them without a warning.
- **Order is global.** Reordering in one department tab changes the shared `entries` order (see `move`).
- **Archive, not delete.** "Delete" always archives; the file is kept and can be restored. The server may block archiving (`impact.blocked`), for example when no fallback would remain.
- **Records keep their checklist file.** Replacing or archiving a checklist affects new requests only; existing records export with the version they were created with.
- **Dialog focus.** `Dialog` moves focus in and out but does not trap Tab inside the panel. Its effect depends on `busy`, so the cleanup (focus back to the opener) and re-focus run each time `busy` changes.
- **No multipart.** Uploads are raw bodies; the server reads the name from `X-File-Name`.
