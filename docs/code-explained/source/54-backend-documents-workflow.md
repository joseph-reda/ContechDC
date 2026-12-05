---
title: "Documents Workflow: Requests, Serials, Revisions and Archive"
kind: backend
project: ContechDC
summary: How the backend creates IR, CPR, TR, revision and shop-drawing records, allocates serial numbers, lists and filters them for Document Control, and moves them through done, action, revision and archive states.
files: [backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Record classification, filtering, summaries | `backend/server.js` | 253–570 | `src/utils/documentNumber.js` (`revisionOf`), `db.js` | DC queue, archive, reports, records workspace |
| Bulk (group) archive and copy | `backend/server.js` | 318–458, 1886–1950 | `db.js` (`findItem`, `saveItem`, `listItems`) | `src/archiveService.js`, DC grouped tables |
| Serial counters and document numbers | `backend/server.js` | 1266–1281, 1393–1488 | `db.js` (`listProjects`, `saveProject`), `serialOrdering.js`, `instance.js` (`docPrefix`) | Request forms (number preview), `createWorkItem`, `update-ir-number` |
| Payload normalisation, revisions, creation | `backend/server.js` | 1490–1766 | `checklists.js`, `office-settings.js` (`assertDocumentTypeEnabled`), `features.js` | `` POST `/${collection}` ``, `POST /update-action` |
| List, queue and state-change routes | `backend/server.js` | 1769–2070 | all of the above | Engineer page, DC workspace, records workspace, DC Mode admin tab |

Routes are on the `api` router mounted at `/api` (`server.js:2412`) behind `requireAuth`. `requireDocumentControl` allows the roles `admin` and `dc`.

## Responsibilities

This part of `server.js` owns the **life of a document record**:

- **Classifying** a stored JSON record as IR, CPR, PPIR, TR, SD or a revision. There is no type column: the type is derived from fields.
- **Creating** records in the three collections `irs`, `revs` and `shopdrawings`, including validation, checklist selection and number allocation.
- **Serial numbers**: the per-scope sequence, the next-number preview, and manual renumbering by the document controller.
- **Workflow state**: done (downloaded), consultant action A–D (C creates a revision), archived and unarchived, and hard delete.
- **Listing**: the paged DC queue, the archive, per-collection lists, and the filter/summary data the pages show.
- **Bulk actions** limited to one table (type × department × project).

It does not build Word files (*55*), reports or Excel (*56*), or the catalogs and checklists it validates against (*53*).

### Vocabulary

| Term | Meaning in the code |
|---|---|
| IR | Inspection Request; `irs` collection, `requestType` `IR` (or missing and `isCPR` false). |
| CPR | Concrete Pouring Request; `irs`, `requestType: "CPR"`, also flagged `isCPR: true`. |
| TR | Test Results request; `irs`, `requestType: "TR"`, always department `Civil`, created only by admin/dc. |
| PPIR | Post-Pour IR; a legacy type that is still recognised but no longer creatable and is hidden from every list here. |
| SD | Shop drawing; `shopdrawings` collection, recognised by `sdNo`. |
| Revision | Either a record in `revs` (`isRevision: true`), or an IR/CPR/TR whose entered `revision` is above 0. |
| Serial | `serialNumber`, an integer in a sequence scoped by project + counter key. |
| Counter key | `inspectionCounterKey`: the department for IR (`ARCH`, `Civil`, …), `CPR` for CPR, `TR_<dept>` for TR. SD uses `SD_<dept>`. |

## Diagrams

```mermaid Serial-number allocation when an IR, CPR or TR is created
flowchart TD
  start["POST /irs with project, type, department"] --> tx["withTransaction BEGIN IMMEDIATE"]
  tx --> exp{"expectedIrNo sent?"}
  exp -- yes --> prev["nextInspectionNumberPreview"]
  prev --> same{"preview equals expectedIrNo?"}
  same -- no --> conflict["409 with the new preview, rollback"]
  same -- yes --> key
  exp -- no --> key["counterKey = inspectionCounterKey(type, dept)"]
  key --> counter["stored counter = project.counters[key]"]
  key --> scan["highest serialNumber in scope, archived included"]
  counter --> max["serial = MAX(counter, highest) + 1"]
  scan --> max
  max --> save1["saveProject with counters[key] = serial"]
  save1 --> num["irNo = inspectionDocumentNumber(...)"]
  num --> save2["saveItem irs record"]
  save2 --> commit["COMMIT, 201 with item and duplicate warning list"]
```

```mermaid Creating a request (engineer submits an IR)
sequenceDiagram
  participant ui as Engineer page
  participant route as POST /api/irs
  participant cw as createWorkItem
  participant chk as checklists.js
  participant db as SQLite
  ui->>route: GET /api/irs/next-number first, then POST body with expectedIrNo
  route->>route: project exists, type creatable and enabled, role allowed
  route->>cw: body plus user, engineer department forced
  cw->>cw: parse revision, TR or PPIR field rules
  cw->>chk: validateChecklistSelection when feature on
  cw->>db: BEGIN IMMEDIATE
  cw->>db: compare preview, bump counter, insert item
  db-->>cw: COMMIT
  cw-->>route: saved item
  route->>db: duplicateSerialRequests(item)
  route-->>ui: 201 success, item, duplicateSerialRequests
```

```mermaid Record lifecycle
stateDiagram-v2
  [*] --> Pending : POST create
  Pending --> Done : mark-done
  Pending --> Actioned : update-action A B D
  Done --> Actioned : update-action A B D
  Pending --> Corrected : update-action C
  Done --> Corrected : update-action C
  Corrected --> Actioned : later action
  Pending --> Archived : archive or archive group
  Done --> Archived : archive or archive group
  Actioned --> Archived : archive or archive group
  Corrected --> Archived : archive or archive group
  Archived --> Pending : unarchive, isDone false
  Archived --> Done : unarchive, isDone true
  Pending --> [*] : delete
  Done --> [*] : delete
  Archived --> [*] : delete
```

The diagram combines three independent fields: `isDone`, `action` and `isArchived`. *Corrected* means action C, which also creates a linked record in `revs` (once per parent, see `createRevisionForParent`). Unarchive only clears the archive fields, so the record returns to whatever done/action state it had.

## Endpoints

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/irs/next-number` | signed-in; engineers only for their allowed types | Preview of the next serial and `irNo` for project + type + department. | no project 400; type not IR/CPR/TR 400; type switched off 403 `DOCUMENT_TYPE_DISABLED`; engineer not allowed 403; unknown project 400 |
| GET | `/dc/queue` | admin, dc | Paged, filtered, sorted list of unarchived non-SD records with summaries and filter options. | none; `pageSize` 1–100 or `all` |
| GET | `` `/${collection}` `` | signed-in | Unarchived records of `irs`, `revs` or `shopdrawings`; admin/dc see all, others only their own. | none |
| GET | `` `/${collection}/all` `` | admin, dc | Every record of the collection, archived included. | none |
| POST | `` `/${collection}` `` | signed-in, per-role rules | Creates a record through `createWorkItem`. | see "Creation rules" below; 400, 403, 409 |
| POST | `` `/${collection}/mark-done` `` | admin, dc | Sets `isDone`, `downloadedBy`, `downloadedAt`; may overwrite `irNo`. | 404 unknown id |
| POST | `` `/${collection}/delete` `` | admin, dc | Permanently deletes one record. | 404 unknown id |
| POST | `/archive` | admin, dc | Archives one record (idempotent). | invalid collection 400; 404 |
| POST | `/archive/project-requests` | admin, dc | Archives (or previews) every unarchived normal IR/CPR/TR of one project + department. | `projectRequestArchiveCriteria`: 400/404 |
| POST | `/archive/group` | admin, dc | Archives (or previews) the listed ids of one table. | `resolveGroupRequest`: 400 `GROUP_MISMATCH`, 404 `GROUP_RECORD_MISSING` |
| POST | `/copy/group` | admin, dc | Returns the listed records of one table, sorted by serial, for clipboard copy. | as above |
| POST | `/copy/project-requests` | admin, dc | Returns the normal IR/CPR/TR records of one project + department, sorted. | as `/archive/project-requests` |
| POST | `/unarchive` | admin, dc | Clears `isArchived`, `archivedAt`, `archivedBy`, `archivedByRole`. | invalid collection 400; 404 |
| GET | `/archive/dc` | admin, dc | Paged, filtered archive with offset/cursor paging, summaries and filter options. | none |
| POST | `/update-action` | admin, dc | Sets consultant action A/B/C/D or clears it; C on an IR/CPR creates a revision. | action not A–D 400; 404; C with type switched off 403 |
| POST | `/irs/update-ir-number` | admin, dc | Renumbers an IR/CPR/TR, raises the counter, records the serial-order priority. | serial not a positive integer 400; 404 |

## How it works

### 1. Classifying records

Every stored record is a JSON blob. `documentType(item)` derives the type: `SD` when `sdNo` is set, `REVISION` when `isRevision`, otherwise `requestType` (or `CPR`/`IR` from `isCPR`), falling back to `IR`. `baseType` puts a revision under the type it revises, so revisions sit next to their family in grouped tables. `isRevisionRecord` adds the second kind of revision: an IR/CPR/TR whose typed `revision` number is above 0. It is never derived from the serial. `recordKind` reduces that to `"revision"` or `"normal"`, which is the `kind` used by group actions and filters.

PPIR records are filtered out of every list and group action here (`isPpirRecord`).

### 2. Serial numbers

The rules (see also CLAUDE.md "Serial numbers and cover names"):

- A sequence is **project + counter key**. IR and TR are per discipline (`ARCH`, `Civil`, …; TR is always `Civil`, so its key is `TR_Civil`). CPR has one sequence per project. Shop drawings use `SD_<dept>`.
- The next number is `MAX(stored counter, highest existing serial in scope, archived included) + 1` (`nextSerialNumber`). A manually raised serial therefore pushes the sequence forward even if the counter was not updated, and nothing ever lowers it.
- Creation runs the optional preview check, the counter bump and the insert in **one write transaction** (`withTransaction` → `BEGIN IMMEDIATE`). If the preview the user saw (`expectedIrNo`) is no longer the next number, the server answers 409 with the new preview and nothing is saved.
- Renumbering (`POST /irs/update-ir-number`) sets any positive serial, rebuilds `irNo`, and calls `raiseCounter`, which only moves the counter up. **Duplicates are allowed**: the response lists records with the same project, type and serial in `duplicateSerialRequests` as a warning (`backend/test/serial-counter.test.js:102-108`).

> **Note:** CLAUDE.md says duplicates in scope are rejected. The code and tests accept them and only warn. Creation can never produce a duplicate, because it always takes `MAX + 1`.

**Two number formats.** The stored `irNo` is built here by `inspectionDocumentNumber`: `{DOC_PREFIX}-{PROJECT}-{TYPE}-{DEPT}-{NNN}`, or `{DOC_PREFIX}-{PROJECT}-CPR-{NNN}`, with the serial padded to **3** digits and no revision. The cover name shown on Word documents is built separately by `coverName` in `src/utils/documentNumber.js`, with a 4-digit serial and the revision suffix. The two are expected to differ.

### 3. Creating a record

`` POST `/${collection}` `` checks, in order:

1. `project` is present and exists, or 400.
2. For `irs`: type is IR, CPR or TR (400), the type is switched on (403), TR only for admin/dc (403), engineers only for types in `allowedRequestTypes` (403).
3. For `shopdrawings`: engineers need `sd`. For `revs`: engineers need `ir` or `cpr`.
4. `user` is set to the caller, and engineers are forced to their own department.

`createWorkItem` then:

- strips client-supplied checklist path, version, name and `expectedIrNo` fields;
- for `irs`, parses `revision` (whole number ≥ 0, default 0) and applies the type rules:
  - **TR** keeps only a fixed set of fields. It requires a configured location, a description that is `SOG` or one of `general_descriptions_tr.Civil.base`, and a test age of `7 Days` or `28 Days`. It generates `desc` and sets `receivedDate` to today in Cairo.
  - **PPIR** has required-field checks. They are unreachable through the route, because PPIR is not creatable.
- validates the checklist with `validateChecklistSelection` when the `checklist` feature is on, and requires the location to be a configured one when a checklist is chosen;
- allocates the serial and saves inside the transaction;
- for `revs`, delegates to `createRevisionForParent`;
- for `shopdrawings`, takes `nextCounter(project, "SD_<dept>")` (counter only, no scan, no transaction) and builds `sdNo = {PROJECT}-SD-{DEPT}-{NNN}`.

Error mapping in the route: 409 for a stale preview, 403 for `DOCUMENT_TYPE_DISABLED`, 400 for `statusCode === 400` or any message on a fixed allow-list, and anything else is re-thrown to the app's 500 handler.

### 4. Revisions

`createRevisionForParent` creates a `revs` record. The parent selection is optional (`REV_PARENT_SELECTION_REQUIRED = false`). With a parent, the project must match, the type is taken from the parent, `revisionNumber` is the next for that parent, and `revNo` is `<parent irNo>-REV-NNN`. Without a parent, the number is the next standalone one for project + type, and `revNo` is `<PROJECT>-<TYPE>-REV-NNN`. The engineer must type the "IR Revision Number" (`revText` or `revision`). It is stored as `revision`, and it raises the parent's `latestRevision` when higher.

Action C (`POST /update-action`) calls the same function with `actionSourceId = parent id`. If a revision with that `actionSourceId` exists, it is returned instead of a new one, so pressing C twice creates only one revision.

### 5. Listing, filtering and paging

`allDocuments({ archived })` merges the three collections, drops PPIR, and adds `collection`, `requestType`, `baseType`, `kind` and `locationType`. `filterDocuments` applies the query string (table below). `summarizeDocuments` and `filterOptions` produce the counters and drop-down values the pages show. `GET /dc/queue` sorts by the requested grouping, then by `compareSerialRecords`. `GET /archive/dc` sorts by serial and supports page numbers, `offset`, or a JSON `cursors` value.

| Query parameter | Effect in `filterDocuments` |
|---|---|
| `q` / `search` | substring match on numbers, project, department, description, location, users |
| `type` | `ALL`, `REVISION`, `IR_CPR`, or a base type (`IR`, `CPR`, `TR`, `SD`) |
| `kind` | `normal` or `revision` |
| `project`, `department`, `requester`, `archivedBy` | exact match (department through `canonicalDepartment`, requester case-insensitive) |
| `action` | `none`, or a specific action letter |
| `description`, `location` | substring match |
| `minRevision` | entered revision at least this number |
| `status` | `pending` or `completed` (`isDone`) |
| `dateFrom`, `dateTo` | `YYYY-MM-DD` comparison on `reportDate` (received date first) |
| `dateRange` | `today`, `week`, `month`, `year` relative to now, on `documentDate` |

### 6. Bulk actions on one table

The DC pages show records grouped type → department → project. "Archive All" and "Copy All" send the ids shown plus that triple. `groupActionScope` validates the triple and the ids (1 to 2,000 non-empty strings, `kind` normal/revision/all). `groupRecordsFor` loads every id and checks that it belongs to the triple. A single missing id (404) or a single mismatching id (400) rejects the whole request, so nothing outside the table can change. `archiveItems` writes all records in one transaction with the same `archivedAt`.

The older `/archive/project-requests` and `/copy/project-requests` select by criteria instead of ids. They act on normal (non-revision) IR/CPR/TR in `irs` only. They appear to be used only by tests now: the frontend calls the `/group` routes.

## Functions reference {.page-break}

#### Record classification (lines 253–302)

| Function | Line | What it does |
|---|---|---|
| `recordKind(item)` | 280 | `"revision"` when `isRevisionRecord(item)`, otherwise `"normal"`. |
| `isPpirRecord(item)` | 282 | True for a PPIR record, or a revision whose `parentRequestType` is PPIR. |
| `documentDate(item)` | 286 | The first of `sentAt`, `receivedDate`, `createdAt`, `archivedAt`, or `""`. |
| `reportDate(item)` | 290 | `receivedDate` when set, otherwise `documentDate(item)`; the business date used by date filters and summaries. |

### `documentType(item)`
`backend/server.js:253` · function · internal

Returns the record's own type: `"SD"` if `sdNo` is set (even when flagged as a revision of a drawing), `"REVISION"` if `isRevision`, otherwise `requestType` upper-cased, or `"CPR"`/`"IR"` from `isCPR`. Unknown values fall back to `"IR"`.

**Called by:** almost every list, filter, summary and copy helper in this section.

### `baseType(item)`
`backend/server.js:263` · function · internal

The type used for display and grouping. A `revs` record takes its `parentRequestType` (`IR`, `CPR` or `TR`, default `IR`); everything else is `documentType`. This is why revisions appear under their family's tables.

### `isRevisionRecord(item)`
`backend/server.js:274` · function · internal

True for `revs` records, and for IR/CPR/TR records whose entered revision (`revisionOf(item)`, from `src/utils/documentNumber.js`) is above 0. Shop drawings are never revisions here.

### `allDocuments({ archived })`
`backend/server.js:294` · function · internal · reads all three collections

Concatenates `irs`, `revs` and `shopdrawings` (`listItems`). It drops PPIR, keeps only archived or only unarchived records when `archived` is a boolean, and decorates each record with `collection`, `sourceCollection`, `requestType` (= `documentType`), `baseType`, `kind` and `locationType` (with a shared cache).

**Returns:** array of decorated records. **Called by:** `GET /dc/queue`, `GET /archive/dc`, and the reports code (*56*).

### `withRecordAttribution(items)`
`backend/server.js:304` · function · internal · reads `users`

Adds `requesterName` (from `item.user`) and, when archived, `archivedByName`. The names come from a single query of all users, keyed by lower-cased username. Unknown users show as `"Unknown"`.

**Inner functions of `withRecordAttribution`**

| Function | Line | What it does |
|---|---|---|
| `identity` | 307 | Looks a username up case-insensitively and returns its `fullname`, else `username`, else `"Unknown"`. |

#### Bulk-action scope and archive helpers (lines 318–458)

| Function | Line | What it does |
|---|---|---|
| `shopDrawingGeneralType(item)` | 358 | The "Type" column for a copied shop drawing: `protoTypesText`, else `protoTypes` joined as `type (level)`, else `protoType`. |
| `eligibleProjectRequestArchiveItems({ project, requestType, department })` | 427 | Unarchived, non-PPIR, non-revision `irs` records of that project, type and (bulk-canonical) department, as `{ collection: "irs", item }`. |

### `projectRequestArchiveCriteria(body)`
`backend/server.js:318` · function · internal · used by `/archive/project-requests` and `/copy/project-requests`

Validates `{ project, requestType, department }`. The project must exist (404 otherwise; the stored spelling is used). The type must be `IR`, `CPR` or `TR`. The department is required and must be a known alias in `bulkDisciplineAliases` (`ARCH`, `ST`/`CIVIL`, `ELEC`/`ELECT`, `MEP`/`MECH`, `SUR`/`SURV`, long names).

**Returns:** `{ project, requestType, department, label }`, or `{ error, status }`.

### `groupActionScope(body, allowedTypes)`
`backend/server.js:367` · function · internal

Validates a group action request: `project`, `requestType` (or `type`) in `allowedTypes`, `department` (canonicalised with `canonicalBulkDepartment`), and `ids`. The ids must be a non-empty array of at most `GROUP_ACTION_MAX_IDS` (2,000) non-empty strings. `kind` must be `normal`, `revision` or `all`, and `revision` is refused for `SD`. Ids are trimmed and de-duplicated.

**Returns:** `{ project, requestType, department, kind, ids, label }`, or `{ error, status: 400 }`.

### `groupRecordsFor(scope)`
`backend/server.js:393` · function · internal · reads items by id

For each id, finds the collection that holds it and the record. Missing ids and PPIR records go to `missingIds`. A record belongs to the table when its project equals `scope.project` exactly, its `baseType` equals `scope.requestType`, its `recordKind` matches (unless `kind` is `all`), and its canonical department matches. Others go to `mismatchedIds`.

**Returns:** `{ records: [{ collection, item }], missingIds, mismatchedIds }`.

### `resolveGroupRequest(req, res, allowedTypes)`
`backend/server.js:412` · function · internal · writes the error response itself

Runs `groupActionScope` and `groupRecordsFor`. On any problem it sends the response (400 scope error, 404 `GROUP_RECORD_MISSING` with `missingIds`, or 400 `GROUP_MISMATCH` with `mismatchedIds`) and returns `null`. "Nothing was changed" is part of the message, because one bad id rejects all.

**Returns:** `{ scope, records }` or `null`. **Called by:** `POST /archive/group`, `POST /copy/group`.

### `archiveItems(records, user)`
`backend/server.js:437` · function · internal · writes items in a transaction

Marks every record `isArchived: true` with one shared `archivedAt`, `archivedBy` (username) and `archivedByRole`. It uses its own `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`, so a failure archives nothing.

**Returns:** the saved records (empty array for no input).

#### Filtering and summaries (lines 460–569)

### `filterDocuments(items, query)`
`backend/server.js:460` · function · internal

Applies the query-string filters listed in the table under "How it works §5" and returns the matching records. Two date systems exist. `dateFrom`/`dateTo` compare the first 10 characters of `reportDate` as plain business dates, and a record with no valid date is excluded once either bound is set. `dateRange` compares `documentDate` as an instant against "now" in the server's time zone. The free-text `search` runs last, over thirteen fields.

### `summarizeDocuments(items)`
`backend/server.js:514` · function · internal

Counts `total`, `pending`, `completed`, `archived` and `downloaded`, plus maps by type, kind, project, department, action, location and date (`reportDate`, `YYYY-MM-DD`), and `byStatus`. Missing values are counted under labels such as `"Unknown"`, `"No action"` and `"No location"`.

### `filterOptions(items)`
`backend/server.js:558` · function · internal

Sorted distinct values for the filter drop-downs: projects, departments, archivedBy, requesters, locations (or floors), actions, descriptions (`desc`/`subject`/`revNote`) and document types.

#### Serial counters and document numbers (lines 1393–1488)

| Function | Line | What it does |
|---|---|---|
| `sameProject(left, right)` | 1402 | Case-insensitive, trimmed project-name comparison. |
| `projectCode(value)` | 1450 | Project name upper-cased with spaces replaced by `-` (`"New Cairo"` → `"NEW-CAIRO"`), default `PROJECT`. |

### `projectRecord(projectName)`
`backend/server.js:1393` · function · internal · reads `projects`

Finds the stored project case-insensitively and returns its data with the stored `name`. When not found, it returns a blank record `{ name, description: "", counters: {} }`. Callers that then save it would create the project; this does not happen in practice, because routes check `projectExists` first.

### `inScopeOfCounter(item, projectName, counterKey)`
`backend/server.js:1408` · function · internal

True when a record shares the serial sequence: same project (case-insensitive), type IR/CPR/TR (`serialRequestType`), and `inspectionCounterKey(type, item.department)` equal to `counterKey`.

### `highestSerialInScope(projectName, counterKey, { excludeId })`
`backend/server.js:1416` · function · internal · scans all `irs` records

The largest safe-integer `serialNumber` among in-scope records, **archived included**, optionally excluding one id. Returns 0 when there are none.

### `nextSerialNumber(projectName, counterKey, { existingMax })`
`backend/server.js:1427` · function · internal

```js backend/server.js:1427-1431
function nextSerialNumber(projectName, counterKey, { existingMax = true } = {}) {
  const counter = Number(projectRecord(projectName).counters?.[counterKey] || 0);
  const highest = existingMax ? highestSerialInScope(projectName, counterKey) : 0;
  return Math.max(counter, highest) + 1;
}
```

This is the core rule: the next number is one above the larger of the stored counter and the highest serial in use. With `existingMax: false` (shop drawings) only the counter counts.

### `nextCounter(projectName, counterKey, { existingMax })`
`backend/server.js:1433` · function · internal · writes `projects`

Computes `nextSerialNumber` and stores it as the project's counter for that key, then returns it. `existingMax` defaults to `false`; IR/CPR/TR creation passes `true`.

### `raiseCounter(projectName, counterKey, serial)`
`backend/server.js:1441` · function · internal · writes `projects`

Stores `serial` as the counter only when it is higher than the current counter. Returns the resulting counter. It never lowers a counter, so renumbering a record downward leaves the sequence where it was.

### `inspectionCounterKey(requestType, department)`
`backend/server.js:1454` · function · internal

The sequence key: the canonical department for IR (`ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`), `CPR` for CPR, and `<TYPE>_<department>` for others (`TR_Civil`). The department defaults to `Civil`.

### `inspectionDocumentNumber(project, requestType, department, serial)`
`backend/server.js:1462` · function · internal · reads `instanceConfig().docPrefix`

Builds the stored `irNo`. CPR: `{prefix}-{PROJECT}-CPR-{NNN}`. Others: `{prefix}-{PROJECT}-{TYPE}-{DEPT}-{NNN}`, where Civil is written `ST` (`documentDepartmentCode`). The serial is padded to 3 digits (longer serials are kept whole, for example `…-ARCH-1000`).

### `nextInspectionNumberPreview(projectName, requestType, department)`
`backend/server.js:1472` · function · internal

Returns `{ project, requestType, department, counterKey, serialNumber, irNo }` for the next record, without saving anything. Throws "Select an existing project" when `listProjects()[projectName]` is missing (an exact-case key lookup), and "Invalid request type" for types other than IR/CPR/TR.

**Called by:** `GET /irs/next-number`, and `createWorkItem` (inside the transaction) to detect a stale preview.

#### Payload normalisation and revisions (lines 1490–1653)

| Function | Line | What it does |
|---|---|---|
| `optionalReference(value, field)` | 1490 | Trims a free-text reference; throws "`field` must be 500 characters or fewer". |
| `normalizedTags(tags)` | 1515 | Returns the `tags` object without its legacy `sd` entry (`{}` for a non-object). |
| `invalidRevisionError()` | 1567 | A 400 `Error`: "Revision Number must be a whole number, 0 or more". |

### `normalizeRefDrawings(body)`
`backend/server.js:1496` · function · internal

Collects referenced shop drawings from the canonical `refDrawings` and six legacy aliases (`refSD`, `SDAttatch`, `sdAttachment`, `SDattach`, `sdAttach`, `tags.sd`). It accepts strings or arrays, trims, drops blanks and de-duplicates case-insensitively. Limits: at most 20 values of up to 250 characters each.

**Returns:** `string[]`.

### `normalizedInspectionPayload(body)`
`backend/server.js:1521` · function · internal

Removes all legacy reference fields from an IR/CPR/TR body and puts back the canonical ones. Non-CPR records get `refDrawings` (always, possibly empty) and `refMethod` when given (from `refMethod` or legacy `RefMethod`). `tags` is kept without `sd`. CPR records get no reference drawings or method. `source` is also dropped.

### `duplicateSerialRequests(item)`
`backend/server.js:1543` · function · internal · scans all `irs` records

Lists other records with the same `project` (exact match), the same `serialRequestType` and the same `serialNumber`, as `{ id, irNo, requestType }`. It is returned after creation and renumbering as a warning, not an error.

> **Note:** The match ignores the department, while IR and TR sequences are per discipline. An IR in ARCH and an IR in MECH with the same serial appear to be reported as duplicates although they are in different sequences.

### `revisionNumberFor(parentDocumentId)`
`backend/server.js:1552` · function · internal

One above the highest `revisionNumber` of `revs` records with this parent.

### `standaloneRevisionNumberFor(project, parentRequestType)`
`backend/server.js:1558` · function · internal

One above the highest `revisionNumber` of `revs` records without a parent, for the same project (trimmed, case-sensitive) and parent type.

### `createRevisionForParent(body, { actionSourceId })`
`backend/server.js:1573` · function · internal · writes `revs` and possibly the parent in `irs`

Creates a revision record.

| Parameter | Type | Meaning |
|---|---|---|
| `body` | object | revision form, or the fields built by action C |
| `actionSourceId` | string | id of the record whose action C caused this; makes the call idempotent |

Steps:

1. Resolve the optional parent. An invalid id, or a project mismatch, throws.
2. Determine the type (parent's, else `body.parentRequestType`, else IR). It must be IR or CPR and switched on (`assertDocumentTypeEnabled`), and must match the body's type when both are given.
3. If `actionSourceId` matches an existing revision, return `{ item: existing, created: false }`.
4. Compute `revisionNumber` (per parent or standalone).
5. Require the typed revision: the first non-blank of `revText`, `revision`. Parse it with `parseRevision` (400 when invalid).
6. Validate an optional checklist with `requireLocation: false`.
7. Save the `revs` record with `revNo`, `displayNumber` (`REV-<TYPE>-NNN`), `revision`, `revText`, `userRevNumber`, `isRevision: true`, and fresh state flags.
8. If the entered revision is higher than the parent's `latestRevision`, update the parent.

**Returns:** `{ item, created }`. Throws plain `Error`s, mapped to 400 by the route's message list. This function does **not** run in a transaction, so a failure in step 8 would leave the revision saved without the parent update.

### `createWorkItem(collection, body)`
`backend/server.js:1655` · function · internal · writes `items`, `projects`

Creates a record in `irs`, `revs` or `shopdrawings`, as described in "How it works §3".

| Parameter | Type | Meaning |
|---|---|---|
| `collection` | string | `irs`, `revs` or `shopdrawings` |
| `body` | object | request body with `user` and (for engineers) `department` already set by the route |

```js backend/server.js:1732-1752
return withTransaction(() => {
  if (requestedNumberPreview) {
    const currentPreview = nextInspectionNumberPreview(body.project, requestType, department);
    if (currentPreview.irNo !== requestedNumberPreview) {
      const error = new Error(`The next number changed to ${currentPreview.irNo}. Review the updated preview and submit again.`);
      error.statusCode = 409;
      error.preview = currentPreview;
      throw error;
    }
  }
  const counterKey = inspectionCounterKey(requestType, department);
  const serial = nextCounter(body.project, counterKey, { existingMax: true });
  const irNo = inspectionDocumentNumber(body.project, requestType, department, serial);
  const inspection = normalizedInspectionPayload(body);
  return saveItem(collection, {
    ...inspection, id, uniqueId: id, irNo, serialNumber: serial, requestType,
    isCPR: requestType === "CPR",
    ...
```

The preview check makes the number the user saw on the form binding. If someone else took it in the meantime, the user gets a 409 with the new number instead of a silently different one.

**Returns:** the saved record. **Throws:** `Error` with `statusCode` 400 or 409, or plain `Error`s whose messages the route maps to 400.

#### Paging (line 1769)

| Function | Line | What it does |
|---|---|---|
| `pageSizeFrom(query, fallback)` | 1769 | `Number.MAX_SAFE_INTEGER` for `pageSize=all` (grouped tables need whole groups), otherwise `pageSize` clamped to 1–100, default 25. |

#### Routes

### `GET /irs/next-number`
`backend/server.js:1266` · route · signed-in

Validates `?project=` and `?requestType=` (default IR). It checks that the type is switched on and, for engineers, allowed. Engineers always use their own department; other roles pass `?department=`. Returns `nextInspectionNumberPreview(...)`. Errors are 403 for `DOCUMENT_TYPE_DISABLED` and 400 otherwise (including an unknown project).

### `GET /dc/queue`
`backend/server.js:1774` · route · admin, dc

Loads unarchived records except shop drawings, filters them with `filterDocuments`, and sorts them by `?group=` (`project`, `project-department`, `project-type`, `type`, `type-project`, `type-project-department`). Ties fall back to `compareSerialRecords`. Pages with `pageSizeFrom` and `?page=`. The response holds `items`, paging fields, `summary` (filtered), `allSummary` and `filters` (unfiltered).

### `` GET `/${collection}` `` and `` GET `/${collection}/all` ``
`backend/server.js:1808`, `1817` · generated routes for `irs`, `revs`, `shopdrawings`

The first returns unarchived non-PPIR records. Admin and dc see all of them; every other role, `head` included, sees only records whose `user` is the caller. The second (admin, dc) returns every record including archived ones. Both add `locationType`.

### `` POST `/${collection}` ``
`backend/server.js:1822` · generated route · signed-in

Runs the permission checks in "How it works §3", calls `createWorkItem` and answers 201 with `{ success, item }`, plus `duplicateSerialRequests` for `irs`. Error mapping: 409 with `preview`, 403 `DOCUMENT_TYPE_DISABLED`, 400 for known validation messages, otherwise re-thrown (500).

### `` POST `/${collection}/mark-done` ``
`backend/server.js:1866` · generated route · admin, dc

Marks a record done (downloaded). It records `downloadedBy` (from the body, else the caller) and `downloadedAt`. When the body has `irNo`, it **overwrites** the stored number without validation.

### `` POST `/${collection}/delete` ``
`backend/server.js:1879` · generated route · admin, dc

Permanently deletes a record with `deleteItem`. It writes no audit entry and does no counter change; the serial stays used because counters never go down.

### `POST /archive`
`backend/server.js:1886` · route · admin, dc

Archives one record. The collection comes from `body.collection`, else `revs` when `isRevision`, else `irs`. Already archived → `archivedCount: 0`.

### `POST /archive/project-requests`
`backend/server.js:1896` · route · admin, dc

Validates with `projectRequestArchiveCriteria` and selects with `eligibleProjectRequestArchiveItems`. `preview: true` returns only the count; otherwise it archives them in one transaction and returns the ids.

### `POST /archive/group`
`backend/server.js:1912` · route · admin, dc

Resolves the table with `resolveGroupRequest` (types IR, CPR, TR, SD) and archives the listed records that are not yet archived. `preview: true` returns `eligibleCount` and `requestedCount` without changing anything.

### `POST /copy/group`
`backend/server.js:1929` · route · admin, dc

Same scope check. Returns the records with `requestType`, a `locationType` (the shop-drawing general type for SDs) and attribution names, sorted by serial, for the "Copy All" clipboard action.

### `POST /copy/project-requests`
`backend/server.js:1938` · route · admin, dc

The criteria-based variant of copy, for normal IR/CPR/TR of one project + department.

### `POST /unarchive`
`backend/server.js:1952` · route · admin, dc

Clears `isArchived` and deletes `archivedAt`, `archivedBy`, `archivedByRole`. Done state and action are kept.

### `GET /archive/dc`
`backend/server.js:1964` · route · admin, dc

Archived records with attribution, filtered and sorted by serial. Paging uses `?page=` when above 0, otherwise `?offset=` or `?cursors={"offset":n}`. Returns `archive`, `cursors`, `hasMore`, paging fields, summaries and filter options.

### `POST /update-action`
`backend/server.js:1990` · route · admin, dc

Sets `action` to A, B, C or D, or clears it with an empty value. It records `actionUpdatedBy` (body `updatedBy` or the caller) and `actionUpdatedAt`. For action C on an `irs` record, it first checks that the type is switched on (403 otherwise, record unchanged). After saving, it calls `createRevisionForParent` with the next revision (`max(entered, latestRevision) + 1`) and `actionSourceId` = the record id. Returns `{ item, revision, revisionCreated }`.

> **Warning:** The action is saved before the revision is created and outside a transaction. If `createRevisionForParent` throws (for example a TR parent, which it refuses as "Revision type must be IR or CPR"), the action C stays saved and the route answers 500.

### `POST /irs/update-ir-number`
`backend/server.js:2022` · route · admin, dc

Renumbers an IR/CPR/TR (or legacy PPIR) record to `newSerial`, a positive integer given as a number or digit string. Inside one transaction it:

- reloads the record;
- rebuilds `irNo`;
- moves the record's entry in the `serial_order_priorities` setting to the new `[project, type, serial]` scope key, so that within duplicates the edited record sorts first (see `serialOrdering.js`);
- saves the record;
- calls `raiseCounter`.

Returns `{ irNo, item, duplicateSerialRequests }`. The `error.duplicate` branch in the catch is never triggered by current code.

## Notes and gotchas

- **Single process assumption.** `node:sqlite` is synchronous, so handlers never interleave inside one process. The `BEGIN IMMEDIATE` transactions protect atomicity (counter and insert both or neither) and would also protect against a second process sharing the file.
- **Mass assignment.** Creation spreads the request body into the saved record. Only `id`, numbers, type flags, `isDone`, `isArchived`, `sentAt`, `createdAt`, `user` and (for engineers) `department` are overwritten. A client could set fields such as `action` or `downloadedAt` at creation time.
- **Full scans.** `highestSerialInScope`, `duplicateSerialRequests`, the revision number helpers and every list route parse all records of a collection on each call. This is fine for thousands of records, slow for hundreds of thousands.
- **Shop-drawing numbers** do not scan existing serials and are not created in a transaction. A manual edit of an SD number therefore does not move its counter.
- **`head` role** can create IR, CPR, SD and revisions (the engineer-only type checks do not apply to it) but not TR, and sees only its own records in `` GET `/${collection}` ``.
- **Project name casing.** Counters and scope use case-insensitive matching (`projectRecord`, `sameProject`). `nextInspectionNumberPreview`, `duplicateSerialRequests` and `groupRecordsFor` compare exactly.
