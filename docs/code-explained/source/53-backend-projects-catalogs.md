---
title: Projects, Locations, Catalogs and Checklists
kind: backend
project: ContechDC
summary: How the backend stores projects, per-project location rules, the description and title catalogs engineers pick from, and the Word checklist catalog with its per-department assignments.
files: [backend/checklists.js, backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Projects (create, update, delete) | `backend/server.js` | 575–629, 858–885 | `db.js` (`listProjects`, `saveProject`, `projects` table) | Admin → Data Management, every request form |
| Location rules and location lists | `backend/server.js` | 227–240, 246–251, 887–925, 1283–1286 | `settings` key `location_rules` | Engineer and DC request forms, TR validation, record lists (`locationType`) |
| Description catalogs (IR, CPR, PPIR, TR, SD) | `backend/server.js` | 140–194, 1288–1353 | `settings` keys `general_descriptions*` | Engineer page, DC request form, admin catalog editor |
| Sheet and subject title catalogs | `backend/server.js` | 1355–1390 | `settings` keys `sheet_titles`, `subject_titles` | Shop-drawing form, admin catalog editor |
| Checklist catalog and assignments | `backend/checklists.js` (all), `backend/server.js` 242–244, 927–982 | 1–269 | `instance.js`, `office-zip.js`, `src/utils/checklistDepartments.js`, `word-templates.js` (provider), `audit.js` | Request creation (`createWorkItem`), Word export (`word.js`), admin `ChecklistManagementSection.jsx` |

All routes below are registered on the `api` router, which is mounted at `/api` (`backend/server.js:2412`), so `/projects` is reached as `/api/projects`. Every route here sits after `api.use(requireAuth)` (`server.js:801`), so the caller must be signed in.

## Responsibilities

This module owns the **reference data** that request forms are built from:

- **Projects**: name, description and the serial **counters** blob. The counters are only validated and stored here; how they are advanced is explained in *54 Documents Workflow*.
- **Location rules** per project: a pattern (for example `Villa 12`), a location type and an optional list of floors. Each pattern × floor pair becomes a selectable location string.
- **Description catalogs**: the "general description" pick-lists per request type and discipline, seeded with defaults on the first start.
- **Sheet titles and subject titles** for shop drawings.
- **Checklists**: which approved Word checklist templates exist, which departments each may serve, and which ones the office has assigned to each department and project.

It does **not** own the Word template files themselves (registration, versions, upload: *55 Word Export*), the creation of requests (*54*), or users (*51/52*).

All catalogs except projects are JSON values in the `settings` table (`getSetting` / `setSetting` in `db.js`), keyed as follows:

| Settings key | Shape | Written by |
|---|---|---|
| `location_rules` | `{ [project]: { rules: [{ pattern, type, floors[] }] } }` | `POST /location-rules`, `DELETE /projects/:name` |
| `general_descriptions` (IR), `_cpr`, `_ppir`, `_tr` | `{ [department]: { base[], floors[], levels[] } }` | start-up seed, `POST /admin/general-descriptions` |
| `general_descriptions_sd` | `{ [department]: { base[], elements[] } }` | `POST /admin/general-descriptions-sd` |
| `sheet_titles` | `{ [department]: [{ title, abbr }] }` | `` POST `/admin/${route}` `` |
| `subject_titles` | `{ [department]: string[] }` | `` POST `/admin/${route}` `` |
| `word_checklists` (`CHECKLIST_SETTING_KEY`) | `{ entries: [{ id, name, departments[], projects?[] }] }` | `PUT /admin/checklists` |

## Diagrams

```mermaid Data this module reads and writes
erDiagram
  projects {
    string name PK
    json data
    string created_at
    string updated_at
  }
  settings {
    string key PK
    json data
    string updated_at
  }
  items {
    string id PK
    string collection
    json data
  }
  projects ||--o| settings : "location_rules entry by name"
  projects ||--o{ items : "item.data.project"
  settings ||--o{ items : "checklistId refers to word_checklists entry"
```

```mermaid How a request form gets its checklist options
sequenceDiagram
  participant ui as Engineer page
  participant api as GET /api/checklists/options
  participant cat as checklists.js
  participant reg as word-templates.js registry
  participant db as settings table
  ui->>api: requestType, project, department
  api->>cat: getChecklistCatalogInfo()
  cat->>reg: catalogProvider() (registryChecklistCatalog)
  reg-->>cat: templates and invalidTemplates
  api->>db: getSetting word_checklists
  api->>cat: checklistConfiguration(stored, templates)
  api->>cat: checklistOptions(...)
  cat-->>api: id, number, name list
  api-->>ui: options and canonical department
```

```mermaid Filters applied by checklistOptions
flowchart TD
  start["checklistOptions(requestType, department, project)"] --> type{"type is IR or CPR?"}
  type -- no --> empty["return empty list"]
  type -- yes --> dept["requiredChecklistDepartment (400 if unknown)"]
  dept --> f1["entry assigned to this department"]
  f1 --> f2["entry has no projects list, or lists this project"]
  f2 --> f3["template still approved and not archived"]
  f3 --> f4["template allowed for this department by the fixed map"]
  f4 --> out["map to id, number, name"]
```

## Endpoints

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/projects` | any signed-in user | Returns every project from `listProjects()` as `{ projects: { [name]: data } }`. | none |
| POST | `/projects` | admin | Creates a project, or updates it when `allowUpdate: true`. | `normalizeProjectPayload` (400); existing name without `allowUpdate` → 409 |
| DELETE | `/projects/:name` | admin | Deletes a project with no linked records and removes its location rules. | linked records → 409; unknown → 404 |
| GET | `/location-rules` | any signed-in user | Returns the whole `location_rules` setting. | none |
| POST | `/location-rules` | admin | Replaces the rules of one project. | project must exist (404); ≤200 rules; unique patterns (case-insensitive); text via `cleanCatalogText` (400) |
| GET | `/locations` | any signed-in user | Lists selectable locations of a project and the `types_map` location → type. | none; adds locations of existing IR records unless `requestType=TR` |
| GET | `/checklists/options` | any signed-in user; feature `checklist` | Checklists an IR/CPR may pick for a department and project. Engineers always get their own department. | feature off → 404 `FEATURE_DISABLED`; unknown department → 400 `CHECKLIST_DEPARTMENT_UNRECOGNIZED` |
| GET | `/admin/checklists` | admin; feature `checklist` | Assignments, approved templates with usage counts, the fixed department map, invalid files, projects, departments. | errors from the catalog → their status or 500 |
| PUT | `/admin/checklists` | admin; feature `checklist` | Validates and saves the assignments; writes an audit entry with before/after. | `validateChecklistConfiguration` → 400 |
| GET | `/sd-types` | any signed-in user | Distinct location types of a project (used as shop-drawing types). | none |
| GET | `/admin/general-descriptions` | admin | Returns all five description catalogs. | none |
| POST | `/admin/general-descriptions` | admin | Sets `{ base, floors, levels }` for one department of the catalog chosen by `type`. | `cleanCatalogText`, `normalizeCatalogObject` → 400 |
| DELETE | `/admin/general-descriptions/:department` | admin | Removes one department from the catalog chosen by `?type=`. | none (missing key is a no-op) |
| POST | `/admin/general-descriptions-sd` | admin | Sets `{ base, elements }` for one department of the SD catalog. | as above → 400 |
| DELETE | `/admin/general-descriptions-sd/:department` | admin | Removes one department from the SD catalog. | none |
| GET | `/general-descriptions` | any signed-in user | The pick-lists for one request type and department, merged with the project's floors. | none |
| GET | `` `/admin/${route}` `` | admin | Generated for `sheet-titles` and `subject-titles`: the whole catalog. | none |
| GET | `` `/admin/${route}/:department` `` | admin | One department's list (`sheets` or `subjects`). | none |
| POST | `` `/admin/${route}` `` | admin | Sets one department's list via `normalizeStringCatalog`. | 400 on invalid text |
| DELETE | `` `/admin/${route}/:department` `` | admin | Removes one department's list. | none |
| GET | `` `/${route}/:department` `` | any signed-in user | Read-only copy of the same lists for engineers (`/sheet-titles/:department`, `/subject-titles/:department`). | none |

## How it works

### Projects

1. `POST /projects` passes the body to `normalizeProjectPayload`. The name is 3–100 characters with no control characters. The description is at most 2,000 characters. `counters` is an object of `[A-Za-z0-9_]{1,40}` keys to whole numbers 0–1,000,000. Any thrown `Error` becomes a 400 with its message.
2. `projectExists` checks the `projects` table. The column is `COLLATE NOCASE` (`db.js:35`), so `Badya` and `BADYA` are the same project. An existing name returns 409 unless the client sends `allowUpdate: true`, in which case `saveProject` upserts it.
3. Saving a project **replaces its counters** with what the client sent. The admin UI is expected to send the current counters back. Lowering a counter here is possible, but the next serial is still `MAX(counter, highest existing serial) + 1` (see *54*), so existing numbers are never reused.
4. `DELETE /projects/:name` refuses when any item in `irs`, `revs` or `shopdrawings` has `project === name`. Then it deletes the row and that project's `location_rules` entry.

### Locations

`configuredLocations(project)` expands the rules into a map of location string → type. A rule `{ pattern: "Villa 12", type: "Villa", floors: ["Ground Floor", "Roof"] }` yields `"Villa 12 - Ground Floor"` and `"Villa 12 - Roof"`, both typed `Villa`. A rule with no floors yields `"Villa 12"`. The map is used in three places:

- `GET /locations` returns its keys. For IR, CPR and SD forms it also adds every location already used by an `irs` record of that project, because legacy projects may have records but no rules yet.
- TR creation and checklist selection require the location to be a key of this map (`createWorkItem`, *54*).
- Record lists add `locationType` to each record via `locationTypeFor`, with a per-request cache.

### Description and title catalogs

On start, `ensureDefaultDescriptionCatalogs()` writes `DEFAULT_DESCRIPTION_CATALOGS` for each of the four keys that does not exist yet. It never overwrites an administrator's edits. `descriptionCatalogKey(type)` picks the key from a request type.

`GET /general-descriptions` maps the department code to the catalog's long name (`ARCH` → `Architectural`, `CIVIL` → `Civil`, …). It falls back to the `Civil` catalog for CPR, and adds the project's rule floors to the catalog floors. For a TR in Civil it puts `SOG` first in `base`. This matters because TR creation accepts only `SOG` or a value from `general_descriptions_tr.Civil.base`.

The sheet and subject title routes are produced by a loop over `[route, key, singular]` triples (`server.js:1355`). The admin variants can write; a second loop (`server.js:1383`) adds read-only `` `/${route}/:department` `` routes that engineers may call.

### Checklists

A checklist is an approved Word template named `NN-Name.docx`. `NN` must appear in `CHECKLIST_DEPARTMENT_TEMPLATE_MAP`, which fixes which of the four checklist departments (`ARCH`, `ST`, `MEP`, `ELEC`) may ever use it. The server installs `registryChecklistCatalog` from `word-templates.js` as the catalog provider (`server.js:204`). Without a provider (unit tests that load `checklists.js` alone) the catalog comes from scanning the folder.

The office then saves a **configuration** (`word_checklists`). It is an ordered list of entries, each with a display name, a subset of the allowed departments and optionally a list of projects. When nothing is stored, `defaultChecklistConfiguration` assigns every non-archived template to all its allowed departments, under its default name.

Two questions are answered from that data:

- **Which checklists may this form offer?** `checklistOptions` (flowchart above).
- **Is this submitted checklist valid, and what do we store?** `validateChecklistSelection`, called from `createWorkItem` and `createRevisionForParent` (*54*) and from Word export. It returns the id, number, configured name, department, two-digit location code, template path and version id.

Checklist errors are `Error` objects with `statusCode = 400` and a `code` (`CHECKLIST_VALIDATION_ERROR` or `CHECKLIST_DEPARTMENT_UNRECOGNIZED`). The routes copy both into the response.

## Functions reference {.page-break}

#### backend/checklists.js

Module constants: `CHECKLIST_SETTING_KEY = "word_checklists"` (line 12) and `CHECKLIST_DEPARTMENT_TEMPLATE_MAP` (lines 14–19). The map is frozen, from department to allowed checklist numbers: `ARCH` 6–20, `ST` 1, 2, 3, 19, `MEP` 18, 26, 27, 30, 31, 36–39, `ELEC` 27–34, 39. `checklistWorkflowDepartment` (line 28) is exported as an alias of `normalizeChecklistDepartment` from `src/utils/checklistDepartments.js`. It turns `Civil`, `STRUCTURAL`, `MECH`, `ELECT` and similar into `ST`, `MEP`, `ELEC` or `ARCH`, or `""`.

| Function | Line | What it does |
|---|---|---|
| `checklistError(message, code)` | 21 | Builds an `Error` with `statusCode = 400` and `code` (default `CHECKLIST_VALIDATION_ERROR`). |
| `requiredChecklistDepartment(value)` | 30 | Normalises a department to `ARCH`/`ST`/`MEP`/`ELEC`; throws `CHECKLIST_DEPARTMENT_UNRECOGNIZED` with a diagnostic listing supported values. |
| `checklistLocationCode(value)` | 38 | Exported. Returns the last two digits of a location (`"Villa 12"` → `"12"`), or `""` when it does not end in two digits. |
| `configuredChecklistDirectory()` | 45 | Exported. Returns `checklistTemplateDirectory()` from `instance.js` (`CHECKLIST_TEMPLATE_DIR` or the instance's `CheachList` folder). |
| `departmentsForChecklistNumber(checklistNumber)` | 62 | Lists the departments whose entry in the fixed map contains this number. |
| `setChecklistCatalogProvider(provider)` | 94 | Exported. Installs (or clears, for a non-function) the catalog provider. |
| `getChecklistCatalogInfo()` | 98 | Exported. Returns `{ directory, templates, invalidTemplates }` from the provider, or from `scanChecklistFolder()`. |
| `projectMatches(entry, project)` | 150 | True when the entry has no `projects` list, or lists `project` (case-insensitive); false for a blank project when a list exists. |
| `checklistConfiguration(storedValue, approvedTemplates)` | 198 | Exported. The default configuration when nothing valid is stored, otherwise the stored value re-validated (so a template that disappeared throws). |

### `validateDocxBuffer(buffer, filename)`
`backend/checklists.js:49` · function · internal · uses `readZipEntries` (`office-zip.js`)

Checks that a file is a real Word document. It must unzip, and it must contain `[Content_Types].xml` and `word/document.xml`. Otherwise it throws a 400 checklist error naming the file.

**Returns:** nothing. **Called by:** `approvedTemplateFromFilename`.

### `approvedTemplateFromFilename(directory, filename)`
`backend/checklists.js:69` · function · internal · reads the file from disk

Turns a file name into a template descriptor, or `null` when the name is not an approved checklist.

| Parameter | Type | Meaning |
|---|---|---|
| `directory` | string | the checklist folder |
| `filename` | string | a `.docx` file name in that folder |

The name must match `^(\d{1,2})-(.+)\.docx$` (case-insensitive) with a number from 1 to 99. The number, zero-padded to two digits, must belong to at least one department in `CHECKLIST_DEPARTMENT_TEMPLATE_MAP`. The file is then read and validated with `validateDocxBuffer`, which throws on a corrupt file.

**Returns:** `{ id: "checklist-NN", defaultName, sourceName, number: "NN", allowedDepartments, path }` or `null`.
**Called by:** `scanChecklistFolder`.

### `scanChecklistFolder()`
`backend/checklists.js:103` · function · exported · reads the checklist folder

Lists every `.docx` in the checklist folder, sorted by name. Each file is passed to `approvedTemplateFromFilename`. Files with an unapproved name go to `invalidTemplates` with "Filename or checklist number is not approved". Files that fail validation go there with the thrown message. Approved templates are sorted by checklist number. A missing folder returns empty lists rather than failing.

**Returns:** `{ directory, templates, invalidTemplates }`.
**Called by:** `getChecklistCatalogInfo` when no provider is installed. `word-templates.js` uses the same naming rules when registering folder files.

### `publicChecklistTemplate(template)`
`backend/checklists.js:123` · function · exported

Copies only the fields that are safe to send to the browser: `id`, `defaultName`, `sourceName`, `number`, `allowedDepartments`, `archived`, and `templateId` when present. It strips the absolute `path`.

**Called by:** `GET /admin/checklists`.

### `normalizeProjectList(value, id)`
`backend/checklists.js:135` · function · internal

Validates the optional `projects` list of a configuration entry. `undefined`/`null` becomes `[]`. Otherwise it must be an array of at most 200 names, each 1–100 characters after trimming. Duplicates are dropped case-insensitively, and the first spelling is kept. Throws a 400 checklist error naming the entry `id`.

**Returns:** `string[]`. **Called by:** `validateChecklistConfiguration`.

### `defaultChecklistConfiguration(approvedTemplates)`
`backend/checklists.js:156` · function · exported

The configuration used before an administrator saves one: every non-archived approved template, under its default name, assigned to all its allowed departments, with no project restriction. `approvedTemplates` defaults to the current catalog.

**Returns:** `{ entries: [{ id, name, departments }] }`.

### `validateChecklistConfiguration(input, approvedTemplates)`
`backend/checklists.js:166` · function · exported · used by `PUT /admin/checklists`

Validates a configuration posted by the admin screen and returns the cleaned version to store.

| Parameter | Type | Meaning |
|---|---|---|
| `input` | object | `{ entries: [...] }` from the request body |
| `approvedTemplates` | array | the approved catalog (defaults to the current one) |

Rules, each failing with a 400 checklist error:

- `entries` is an array of at most 100 items.
- Each `id` is an approved template, used once.
- `name` is 1–150 characters.
- `departments` is an array of recognised department aliases, normalised with `normalizeChecklistDepartmentList`. Each must be in the template's `allowedDepartments`, so the fixed number map cannot be bypassed.
- `projects` goes through `normalizeProjectList` and is stored only when non-empty.

The order of `entries` is kept, because it is the order engineers see.

**Returns:** `{ entries }`. Archived templates are accepted here; they are filtered out later by `checklistOptions`.

### `checklistOptions({ requestType, department, project, configuration, approvedTemplates })`
`backend/checklists.js:203` · function · exported · used by `GET /checklists/options`

Returns the checklists a request form may offer. Only `IR` and `CPR` have checklists; any other type gets `[]`. The department must be recognised, or it throws 400. Entries are then kept when all of these hold (see the flowchart above):

- assigned to that department;
- not restricted to other projects, or `project` is `undefined` (older clients that do not send a project see every entry);
- the template is still approved and not archived;
- the fixed map still allows that department.

**Returns:** `[{ id, number, name }]` in configuration order.

> **Note:** A department that has no checklist mapping (for example `SURV`) makes `requiredChecklistDepartment` throw. So `GET /checklists/options` appears to answer 400 for Survey users rather than an empty list. Not verified against the UI.

### `validateChecklistSelection({ checklistId, requestType, department, location, project, configuration, approvedTemplates, requireConfigured, requireLocation })`
`backend/checklists.js:222` · function · exported · used by `createWorkItem`, `createRevisionForParent` and `word.js`

Validates the checklist chosen on a request and returns what to store and export.

| Parameter | Type | Meaning |
|---|---|---|
| `checklistId` | string | chosen id; blank means "no checklist" and returns `null` immediately |
| `requestType` | string | must be IR or CPR |
| `department` | string | record department, normalised |
| `location` | string | must end in two digits when `requireLocation` is true |
| `project` | string \| undefined | when defined, the configured entry must allow it |
| `requireConfigured` | boolean, default true | false lets export accept archived or unassigned templates already on old records |
| `requireLocation` | boolean, default true | revisions pass false |

```js backend/checklists.js:241-258
const template = templates.find((entry) => entry.id === id);
// An archived checklist can no longer be chosen, but records that already use it still export.
if (!template || (requireConfigured && template.archived)) {
  throw checklistError("The selected checklist template is missing, invalid, or not approved");
}
if (!template.allowedDepartments.includes(workflowDepartment)) {
  throw checklistError("The selected checklist is not eligible for this department");
}
let name = template.defaultName;
if (requireConfigured) {
  const config = configuration || defaultChecklistConfiguration(templates);
  const configured = config.entries.find((entry) => entry.id === id && entry.departments.includes(workflowDepartment));
  if (!configured) throw checklistError("The selected checklist is not assigned to this department");
  if (project !== undefined && !projectMatches(configured, project)) {
    throw checklistError("The selected checklist is not assigned to this project");
  }
  name = configured.name;
}
```

The fixed department map is always enforced, even for export. The office configuration (assignment, project, archived state) is enforced only when creating (`requireConfigured`). This is why an old record keeps exporting after its checklist is archived or reassigned.

**Returns:** `null` or `{ id, number, name, department, locationCode, templatePath, sourceName, templateVersionId? }`.

#### backend/server.js (lines 140–252)

| Function | Line | What it does |
|---|---|---|
| `descriptionCatalogKey(type)` | 179 | Maps a request type to its settings key: `CPR` → `general_descriptions_cpr`, `PPIR` → `_ppir`, `TR` → `_tr`, anything else (including blank) → `general_descriptions`. |
| `currentChecklistConfiguration(templates)` | 242 | Reads `word_checklists` from settings and passes it through `checklistConfiguration` with the given templates. |

### `descriptionCatalog(baseByDepartment, floors)`
`backend/server.js:145` · function · internal

Builds a default description catalog. For each department → base-descriptions pair it creates `{ base, floors, levels }`. `floors` defaults to `DEFAULT_FLOORS` (SOG … Elevation) and is copied per department. `levels` is `["FFL", "SSL", "TOS", "TOC"]` for `Survey` and `[]` otherwise. It is used only to build `DEFAULT_DESCRIPTION_CATALOGS` (lines 152–177).

### `ensureDefaultDescriptionCatalogs()`
`backend/server.js:187` · function · internal · runs once at module load (line 194)

For each key of `DEFAULT_DESCRIPTION_CATALOGS`, writes the default catalog only when the `settings` row does not exist yet. Administrator edits, including deliberately emptied catalogs, are never overwritten on restart.

**Side effects:** inserts rows into `settings`.

### `configuredLocations(project)`
`backend/server.js:227` · function · internal · reads `location_rules`

Expands a project's location rules into `{ [location]: type }`. Rules with a blank pattern are skipped. A rule with floors produces `"<pattern> - <floor>"` per floor; without floors it produces the bare pattern. A later rule overwrites the type of a duplicate string.

**Returns:** object map. **Called by:** `locationTypeFor`, `GET /locations`, and `createWorkItem` (TR and checklist checks).

### `locationTypeFor(item, cache)`
`backend/server.js:246` · function · internal

Returns the configured location type of a record's `location`, or `""`. When a `Map` cache is passed, each project's map is computed once per request. This matters in list endpoints that decorate hundreds of records.

**Called by:** `allDocuments`, the `` `/${collection}` `` list routes and the copy routes (*54*).

#### backend/server.js (lines 575–629)

| Function | Line | What it does |
|---|---|---|
| `projectExists(name)` | 583 | True when a `projects` row has this trimmed name (case-insensitive through the column collation). |

### `cleanCatalogText(value, label, { maxLength })`
`backend/server.js:575` · function · internal

The common text validator for catalog and project values. It trims the value and throws a plain `Error` when the result is blank, longer than `maxLength` (default 200), or contains ASCII control characters. The message starts with `label`, so the 400 response says which field failed.

**Returns:** the trimmed string. **Called by:** every write route in this section, `normalizeProjectPayload`, `normalizeCatalogObject`, `normalizeStringCatalog`.

### `normalizeProjectPayload(body)`
`backend/server.js:587` · function · internal · used by `POST /projects`

Validates a project form. The name is checked by `cleanCatalogText` (max 100) and must be at least 3 characters. The description is optional, up to 2,000 characters, and may contain tabs and new lines but no other control characters. Each `counters` entry must have a key matching `^[A-Za-z0-9_]{1,40}$` (for example `ARCH`, `CPR`, `TR_Civil`, `SD_Civil`) and a whole-number value from 0 to 1,000,000. A non-object `counters` becomes `{}`.

**Returns:** `{ name, description, counters }`. Throws `Error` (→ 400).

### `normalizeCatalogObject(value, label, fields)`
`backend/server.js:608` · function · internal

Validates an object of string lists, for example `{ base, floors, levels }`. Each listed field defaults to `[]`, must hold at most 200 values, and each value goes through `cleanCatalogText`. Duplicates are removed. Fields not listed in `fields` are dropped.

**Returns:** a new object with exactly `fields`. **Called by:** `POST /admin/general-descriptions`, `POST /admin/general-descriptions-sd`.

### `normalizeStringCatalog(value, label, { objectEntries })`
`backend/server.js:619` · function · internal

Validates a list of at most 200 entries. In plain mode it returns de-duplicated cleaned strings (subject titles). With `objectEntries` it returns `{ title, abbr }` objects (sheet titles). The abbreviation defaults to `getInitials(title)`, at most 20 characters. Duplicates are not removed in object mode.

**Called by:** `` POST `/admin/${route}` ``.

#### backend/server.js routes (lines 858–988 and 1283–1392)

### `GET /projects`
`backend/server.js:858` · route · any signed-in user

Returns `{ projects }` from `listProjects()`: an object keyed by stored name, including each project's `counters`.

### `POST /projects`
`backend/server.js:860` · route · admin

Creates or (with `allowUpdate: true`) updates a project through `normalizeProjectPayload` and `saveProject`. Returns `{ project }`. 409 for an existing name without `allowUpdate`; 400 on validation errors.

### `DELETE /projects/:name`
`backend/server.js:872` · route · admin

Counts records in all three collections whose `project` equals the name exactly. If there are any, it returns 409. Otherwise it deletes the row (404 if none) and removes `location_rules[name]`.

> **Warning:** The linked-record count compares names case-sensitively, while the `DELETE` matches case-insensitively. Deleting `badya` when records say `Badya` would succeed and leave those records orphaned. The rules cleanup uses the exact key too.

### `GET /location-rules` and `POST /location-rules`
`backend/server.js:887`, `889` · routes · read: any signed-in user; write: admin

`POST` replaces one project's rules. Each rule has a `pattern` (max 200), a `type` (max 50) and `floors` (each max 100, de-duplicated). Patterns must be unique per project, case-insensitively. It returns the full updated setting.

### `GET /locations`
`backend/server.js:913` · route · any signed-in user

Returns `{ locations, types_map }` for `?project=`. Unless `?requestType=TR`, it appends the locations already used by any `irs` record of the project and de-duplicates them. TR is excluded because a TR must use a configured location.

### `GET /checklists/options`
`backend/server.js:927` · route · feature `checklist`

Engineers are forced to their own `department`; other roles pass `?department=`. A missing `?project=` means "do not narrow by project". The response is `{ options, department }`, where `department` is the canonical checklist department.

### `GET /admin/checklists`
`backend/server.js:944` · route · admin, feature `checklist`

Builds the admin screen's data. It counts how many records use each `checklistId` (through `templateRecords()`), then returns the current entries, the public templates with `records` counts, the fixed mapping, invalid files, project names and `CHECKLIST_DEPARTMENTS`.

### `PUT /admin/checklists`
`backend/server.js:964` · route · admin, feature `checklist`

Validates the body with `validateChecklistConfiguration` and stores it under `word_checklists`. It then writes an audit entry `checklist.configure` with the previous and new entries. Returns `{ success, entries }`.

### `GET /sd-types`
`backend/server.js:1283` · route · any signed-in user

Returns the distinct, non-empty `type` values of a project's location rules as `{ types }`.

### `GET /admin/general-descriptions`
`backend/server.js:1288` · route · admin

Returns the five description catalogs under their settings keys.

### `POST /admin/general-descriptions` and `DELETE /admin/general-descriptions/:department`
`backend/server.js:1296`, `1309` · routes · admin

`POST` picks the catalog with `descriptionCatalogKey(body.type)`, validates `descriptions` as `{ base, floors, levels }` and sets it for `body.department`. `DELETE` picks the catalog from `?type=` and removes the department key.

### `POST /admin/general-descriptions-sd` and `DELETE /admin/general-descriptions-sd/:department`
`backend/server.js:1317`, `1329` · routes · admin

The same operations for `general_descriptions_sd`, whose departments hold `{ base, elements }`.

### `GET /general-descriptions`
`backend/server.js:1336` · route · any signed-in user

Returns `{ base, floors, levels, department, requestType }` for `?requestType=`, `?dept=` and `?project=`.

```js backend/server.js:1339-1348
const departmentMap = { ARCH: "Architectural", CIVIL: "Civil", ELECT: "Electrical", MECH: "Mechanical", SURV: "Survey" };
const rawDepartment = canonicalDepartment(req.query.dept);
const department = departmentMap[rawDepartment.toUpperCase()] || rawDepartment;
const selected = values[department] || (requestType === "CPR" ? values.Civil : null) || { base: [], floors: [], levels: [] };
...
  base: [...new Set((requestType === "TR" && department === "Civil" ? ["SOG", ...base] : base).filter(Boolean))],
  floors: [...new Set([...(Array.isArray(selected.floors) ? selected.floors : []), ...projectFloors].filter(Boolean))],
```

`canonicalDepartment` turns `ST`/`Structural` into `Civil` first, so every structural alias lands on the Civil catalog. The catalog floors are merged with all floors from the project's location rules.

### `` GET `/admin/${route}` `` and `` GET `/admin/${route}/:department` ``
`backend/server.js:1359`, `1360` · generated routes · admin

Generated for `route` = `sheet-titles` (key `sheet_titles`, list name `sheets`) and `subject-titles` (key `subject_titles`, list name `subjects`). They return the whole catalog or one department's list (`[]` when missing).

### `` POST `/admin/${route}` `` and `` DELETE `/admin/${route}/:department` ``
`backend/server.js:1363`, `1374` · generated routes · admin

`POST` reads `body.department` and `body[singular]`, validates them with `normalizeStringCatalog` (object mode for sheets), and stores the list. `DELETE` removes one department.

### `` GET `/${route}/:department` ``
`backend/server.js:1387` · generated routes · any signed-in user

Read-only access to the same two catalogs, so the engineer's shop-drawing form can load sheet and subject titles without admin rights.

## Notes and gotchas

- **Settings are read-modify-write without a transaction.** Each catalog route reads the whole setting, changes one key and writes it back. `node:sqlite` is synchronous and the server runs in one process, so two requests cannot interleave inside a handler. Running two server processes on one database file could lose an edit.
- **Project names are case-insensitive** in the `projects` table, but several places compare `item.project` exactly (project delete, `location_rules` keys, `GET /locations`). Keep project names consistent in casing.
- **`/locations` reads every IR record** on each call to collect legacy locations. This is fine at current sizes, but it grows with the database.
- **The checklist feature switch** (`FEATURE_CHECKLIST`, Admin → Settings) turns the three checklist routes into 404 `FEATURE_DISABLED`. Request creation then ignores a submitted `checklistId` rather than rejecting it.
- **Checklist numbers and departments are fixed in code** (`CHECKLIST_DEPARTMENT_TEMPLATE_MAP`). Adding a new checklist number means a code change, not just a new file. A file whose number is not in the map is listed as invalid.
- **Department vocabularies differ.** Records use `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`. Checklists use `ARCH`, `ST`, `MEP`, `ELEC`. Description catalogs use long names (`Architectural`, …). Each boundary converts explicitly; Survey has no checklist department.
