---
title: Database, Audit Log and Data Migrations
kind: backend
project: ContechDC
summary: How the SQLite database is opened and shaped, how JSON documents are stored and read, how transactions protect serial numbers, the administrator audit log, and the two one-off data migration scripts.
files: [backend/db.js, backend/audit.js, backend/normalize-civil-discipline.js, backend/import-legacy-project-data.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Open SQLite, create tables, seed admin, migrate, data helpers | `backend/db.js` | 237 | `node:sqlite`, `node:crypto`, `instance.js`, `src/utils/serialOrdering.js` | `server.js`, both scripts below |
| Administrator audit trail | `backend/audit.js` | 45 | the `db` handle passed in | `server.js`, `office-settings.js`, `word-templates.js` |
| One-off: rename ST/structural to `Civil` | `backend/normalize-civil-discipline.js` | 45 | `db.js` | run by hand |
| One-off: import projects and catalogs from the old Firestore app | `backend/import-legacy-project-data.js` | 207 | `db.js`, Google OAuth and Firestore REST | `npm run migrate:legacy-projects` |

## Responsibilities

The database layer owns:

- **The storage engine.** Node's built-in `node:sqlite` (`DatabaseSync`, Node 22.5 or newer). It is synchronous, with no ORM and no external driver. There is one database file per office instance (`DATABASE_FILE`, from `instance.js`).
- **The schema.** Five core tables (`users`, `sessions`, `projects`, `settings`, `items`). Two other modules add their own tables to the same file: `audit_log` (this PDF) and the Word template registry (`word_templates`, `word_template_versions`, PDF 55).
- **A document store on top of SQL.** IRs, CPRs, TRs, PPIRs, revisions and shop drawings are JSON blobs in `items.data`. Projects and settings are JSON blobs too. The SQL columns hold only the key, the collection and timestamps.
- **Password hashing** and the public user shape (used by PDF 51).
- **Transactions** for work that must not interleave, such as serial-number allocation.
- **Start-up data tasks:** creating the first admin and a one-time revision-number migration.

It does **not** validate document contents, compute serial numbers or decide permissions. That is all in `server.js` (PDFs 51, 53, 54).

## Diagrams

```mermaid SQLite tables in one instance database (JSON columns hold the document shapes below)
erDiagram
users ||--o{ sessions : "owns"
users {
  string username PK
  string password_hash
  string fullname
  string phone
  string department
  string role
  json allowed_request_types
  string created_at
  string updated_at
}
sessions {
  string token_hash PK
  string username FK
  string expires_at
  string created_at
}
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
  string created_at
  string updated_at
}
audit_log {
  int id PK
  string at
  string actor
  string action
  string target_type
  string target_id
  string summary
  json details
}
word_templates ||--o{ word_template_versions : "versions"
word_templates {
  string id PK
  string part
  string active_version_id
  int archived
}
word_template_versions {
  string id PK
  string template_id FK
  int number
  string storage
  string file_name
}
```

The only foreign keys SQLite enforces are `sessions.username` (with `ON DELETE CASCADE`) and `word_template_versions.template_id`. The links between JSON documents are by value only, so nothing in the database enforces them:

- a revision's `parentDocumentId` points to an `irs` item;
- an item's `project` names a `projects` row;
- an item's `user` names a `users` row.

```mermaid JSON document shapes stored in the data columns (main fields only)
erDiagram
PROJECT_DATA ||--o{ INSPECTION_ITEM : "project name"
INSPECTION_ITEM ||--o{ REVISION_ITEM : "parentDocumentId"
PROJECT_DATA ||--o{ SHOP_DRAWING_ITEM : "project name"
PROJECT_DATA {
  string name
  string description
  json counters
  string updatedAt
}
INSPECTION_ITEM {
  string id
  string requestType
  string irNo
  int serialNumber
  string project
  string department
  string location
  string desc
  int revision
  int latestRevision
  bool isCPR
  bool isDone
  bool isArchived
  string checklistId
  json refDrawings
  string user
  string createdAt
}
REVISION_ITEM {
  string id
  string parentDocumentId
  string parentRequestType
  int revisionNumber
  string revNo
  int revision
  bool isRevision
  bool isArchived
}
SHOP_DRAWING_ITEM {
  string id
  string sdNo
  int serialNumber
  string project
  string department
  bool isArchived
}
```

```mermaid What importing db.js does, once per process
flowchart TD
a["databaseFile() from instance.js"] --> b["mkdir the parent folder"]
b --> c["open DatabaseSync<br/>WAL, foreign_keys ON"]
c --> d["CREATE TABLE IF NOT EXISTS<br/>users, sessions, projects, settings, items"]
d --> e{"users has phone column?"}
e -- "no" --> f["ALTER TABLE add phone"]
e -- "yes" --> g["ensureInitialAdmin()"]
f --> g
g --> h["migrateRevisionNumbers()<br/>skipped when already done"]
h --> i["export db and helpers"]
```

## Stored shapes in detail

**`items` collections.** The `collection` column is limited to `irs`, `revs` and `shopdrawings` by a `CHECK` constraint.

| Collection | What it holds | Number fields written by `server.js` |
|---|---|---|
| `irs` | IR, CPR, TR and older PPIR records. The type is the `requestType` field (`isCPR` is kept for old records). | `irNo` (for example `PREFIX-PROJECT-IR-ST-007`), `serialNumber`, `revision`, `latestRevision` |
| `revs` | Revisions of an IR or CPR, linked to a parent or standalone | `revNo`, `displayNumber`, `revisionNumber`, `revision`, `revText`, `userRevNumber` |
| `shopdrawings` | Shop drawing (SD) requests | `sdNo` (`PROJECT-SD-ST-001`), `serialNumber` |

Every item also carries:

- `id` and `uniqueId` (the same UUID);
- `isDone` and `isArchived` (archiving is a flag, not a move to another table);
- `sentAt` and `createdAt`;
- whatever request fields the form sent (location, description, tags, references, checklist ids).

**`projects.data`:** `{ name, description, counters, updatedAt }`. `counters` maps a counter key to the last serial number used. The keys are:

- `ARCH` and `Civil` for IRs (one per discipline);
- `CPR` for CPRs (one per project);
- `TR_Civil` for TRs;
- `SD_<department>` for shop drawings.

**`settings` keys** (each `data` is one JSON value):

| Key | Content | Owner |
|---|---|---|
| `general_descriptions`, `general_descriptions_cpr`, `general_descriptions_ppir`, `general_descriptions_tr`, `general_descriptions_sd` | Description catalogs per department (`base`, `floors`, `levels`, ...) | PDF 53 |
| `location_rules` | `{ [project]: { rules: [{ pattern, type, floors }] } }` | PDF 53 |
| `word_checklists` | Checklist configuration | PDF 53 |
| `serial_order_priorities` | `{ [scopeKey]: itemId }`: which record wins when two share a serial | PDF 54, read by `listItems` |
| `office_settings`, `office_logo` | Office identity, switches and logo | PDF 57 |
| `migration_revision_number_v1` | `{ at, changed }`: marks the migration below as done | this PDF |

## Endpoints

This module has no HTTP routes. Its helpers are called by the routes documented in PDFs 50 to 57.

## How it works

1. **Opening.** `databasePath` is computed once from `DATABASE_FILE` (default `backend/data/contech.sqlite`). The folder is created if needed. WAL journaling lets readers continue while a write is in progress. `foreign_keys = ON` makes the session cascade work.
2. **Schema evolution.** Tables are created with `IF NOT EXISTS`. A column added later (`users.phone`) is added with `ALTER TABLE` when `PRAGMA table_info` does not list it. There is no general migration framework. One-off data changes are guarded by a marker in `settings`.
3. **Reading documents.** `listItems` and `findItem` parse `data` and overlay `id`, `uniqueId` and `createdAt` from the SQL columns. A row with broken JSON becomes `{}` instead of crashing. `listItems("irs")` also marks each record that holds its scope's serial-order priority, then sorts with the shared `sortSerialRecords`, so the backend and the UI order records the same way.
4. **Writing documents.** `saveItem` and `saveProject` are upserts (`INSERT ... ON CONFLICT DO UPDATE`). They replace the whole JSON blob and keep the original `created_at`.
5. **Transactions.** `withTransaction(work)` runs `BEGIN IMMEDIATE`. That takes SQLite's write lock at the start, so two requests, or two server processes on the same file, cannot both read a counter before either writes it. Nested calls join the outer transaction. Any error rolls back and is re-thrown.
6. **Start-up tasks.** `ensureInitialAdmin()` and `migrateRevisionNumbers()` run when the module loads, so they also run when either migration script imports `db.js`.

## Functions reference {.page-break}

#### backend/db.js

| Function / export | Line | What it does |
|---|---|---|
| `databasePath` | 10 | Absolute path of this instance's database file. Shown in the start-up log and in `/admin/system-info`. |
| `db` | 14 | The open `DatabaseSync` handle. `server.js` uses it directly for user and session SQL. |
| `now()` | 61 | The current time as an ISO string. |
| `parseJson(value, fallback)` | 63 | `JSON.parse` that returns `fallback` instead of throwing. |
| `canonicalDepartment(value)` | 67 | `st`, `civil`, `structural` or `structure` (any case) become `Civil`; anything else is trimmed and upper-cased. A duplicate of the function at `server.js:121`. |
| `getSetting(key, fallback)` | 124 | Parsed `settings.data` for `key`, or `fallback` (default `{}`) when the row is missing. |
| `setSetting(key, value)` | 129 | Upserts the JSON value and stamps `updated_at`. |
| `listProjects()` | 135 | `{ [name]: data }` for every project, sorted by name (case-insensitive). |
| `deleteItem(collection, id)` | 232 | Hard-deletes one item. Returns `true` when a row was removed. |

### `hashPassword(password)`
`backend/db.js:73` · function · exported

Hashes a password with scrypt: a 16-byte random salt and a 64-byte key, using Node's default cost parameters. **Returns:** `"scrypt:<saltHex>:<hashHex>"`. The algorithm name is stored in the string, so a stronger algorithm could be added later and recognised. **Called by:** `insertUser`, the `POST /users` update branch, `ensureInitialAdmin`.

### `verifyPassword(password, stored)`
`backend/db.js:79` · function · exported

Splits the stored string and rejects anything that is not `scrypt` with a salt and a hash. It then recomputes the hash with the stored salt and compares with `crypto.timingSafeEqual`. A length check comes first, because `timingSafeEqual` throws on different lengths. **Returns:** boolean. **Called by:** `POST /login`.

> **Note:** `scryptSync` is synchronous and deliberately slow, so every login attempt blocks the event loop briefly (PDF 51, notes).

### `publicUser(row)`
`backend/db.js:87` · function · exported

Converts a `users` row to the shape the browser receives: `{ username, fullname, phone, department, role, allowedRequestTypes }`.

- The password hash is never included.
- The department is canonicalised, so `ST` becomes `Civil`.
- `allowed_request_types` is parsed, defaulting to `["ir"]`. The retired `ppir` and `tr` entries are filtered out, because TR is not a per-engineer permission.

**Called by:** every user and session route, and by the document routes to read an engineer's permissions.

### `ensureInitialAdmin()`
`backend/db.js:100` · function · exported · runs at load (line 236)

Does nothing when any user exists. Otherwise it creates the first administrator:

- username from `INITIAL_ADMIN_USERNAME` (default `admin`);
- password from `INITIAL_ADMIN_PASSWORD` (default `Admin@12345`);
- full name from `INITIAL_ADMIN_FULLNAME`;
- department `ADMIN` and request types `ir`, `cpr`, `sd`.

In production it throws when `INITIAL_ADMIN_PASSWORD` is not set, which stops the first start. When the default password is used, it prints a warning to change it.

### `saveProject(project)`
`backend/db.js:143` · function · exported

Trims the name, stamps `updatedAt` and upserts the row. It keeps the original `created_at` when the project already exists. **Returns:** the stored data object. **Called by:** the project routes and the serial counter helpers `nextCounter` and `raiseCounter` (PDF 54).

### `listItems(collection, { includeArchived = true })`
`backend/db.js:154` · function · exported

Loads **every** row of a collection, newest first, and parses each JSON blob. Archived records are included unless `includeArchived: false`. For `irs` it then adds the derived `serialOrderPriority` flag and sorts by serial order (see `src/utils/serialOrdering.js`, PDF 40).

```js backend/db.js:161-166
if (collection !== "irs") return items;
const priorities = getSetting("serial_order_priorities", {});
return sortSerialRecords(items.map((item) => ({
  ...item,
  serialOrderPriority: priorities[serialPriorityScopeKey(item)] === item.id,
})));
```

`serialOrderPriority` is computed, not stored. Code that saves an item it got from `listItems` should drop the flag first, as `migrateRevisionNumbers` does (line 223).

Almost every API route calls `listItems`, often more than once. The cost grows with the total number of records.

### `findItem(collection, id)`
`backend/db.js:169` · function · exported

Returns one item from the given collection with the same overlay of `id`, `uniqueId` and `createdAt` as `listItems`, or `null`. It is not sorted and has no `serialOrderPriority` flag.

### `saveItem(collection, item)`
`backend/db.js:176` · function · exported

Upserts an item. The id is `item.id`, or `item.uniqueId` when `id` is missing. The whole object becomes the new JSON blob. `created_at` is taken from `item.createdAt`, falling back to now. On conflict, only `data` and `updated_at` change. The `collection` column is **not** updated, so saving an existing id under another collection changes the data but leaves the row in its old collection. **Returns:** the stored object.

### `withTransaction(work)`
`backend/db.js:192` · function · exported

Runs `work()` inside `BEGIN IMMEDIATE ... COMMIT`, and `ROLLBACK` on any thrown error. A module-level `transactionDepth` makes nested calls run inside the outer transaction, with no savepoints. **Returns:** whatever `work` returns.

**Called by:**

- IR, CPR and TR creation (`createWorkItem`);
- serial edits and other counter work in `server.js`;
- `migrateRevisionNumbers`.

> **Warning:** `work` must be synchronous. An `async` function would return a promise at once, the transaction would commit before the awaited work ran, and later writes would happen outside it.

### `migrateRevisionNumbers()`
`backend/db.js:212` · function · internal · runs at load (line 237)

A one-time data migration, skipped once the `migration_revision_number_v1` setting exists. It gives every `irs` and `revs` record an integer `revision`:

- a valid existing value is kept;
- a revision record otherwise takes the number the engineer typed (`userRevNumber`) when it is a whole number;
- everything else gets 0.

`irs` records also get `latestRevision`. All changes and the marker are written in one transaction.

**Inner functions of `migrateRevisionNumbers`**

| Function | Line | What it does |
|---|---|---|
| `whole(value)` | 214 | Returns a non-negative safe integer (a number, or a string of up to 9 digits), otherwise `null`. |

#### backend/audit.js

The audit log records administrator changes: office settings, Word templates and checklist configuration. The application only appends to it. Its handle is set by `configureAudit`, and before that both functions do nothing. So unit tests that never open a database can still call code that audits.

### `configureAudit(db)`
`backend/audit.js:6` · function · exported · called at `server.js:199`

Stores the database handle and creates `audit_log`. It also creates an index on `(target_type, target_id, at DESC)` for the per-target history queries.

### `writeAudit({ actor, action, targetType, targetId, summary, details })`
`backend/audit.js:24` · function · exported

Appends one row with the current time. The actor defaults to `system`. `targetId` is turned into a string, and `details` is stored as JSON. It is a no-op when the log is not configured.

**Called by:**

- office settings (`office-settings.js`);
- Word template create, replace, archive and restore (`word-templates.js`);
- `PUT /admin/checklists` (`server.js:969` onwards).

### `listAudit({ targetType, targetId, limit = 100 })`
`backend/audit.js:31` · function · exported

Returns the newest entries first. It can filter by target type and id, and clamps the limit to 1 to 500. Each row is mapped to camelCase with `details` parsed (`{}` when the JSON is broken). Values are bound as SQL parameters; only the fixed clause text is concatenated.

**Called by:** `GET /admin/office-settings` (history, 50 entries) and `GET /admin/word-templates/:id/history`.

#### backend/normalize-civil-discipline.js

A script with no functions: three top-level loops run when it is executed with `node backend/normalize-civil-discipline.js`. It has no npm script. It rewrites old structural department names to the canonical `Civil`, and prints a JSON summary `{ usersUpdated, itemsUpdated, projectsUpdated }`.

| Step | Lines | What it changes |
|---|---|---|
| Users | 8–14 | `users.department` set to `canonicalDepartment(department)` when it differs (this also upper-cases other departments) |
| Items | 16–24 | `data.department` in every item, in every collection |
| Projects | 26–43 | Merges the counters `ST` into `Civil` and `SD_ST` into `SD_Civil`, keeping the higher number, then deletes the old keys |

It runs without a transaction, and `JSON.parse` on a broken row would stop it half-way. It does not touch the `TR_ST` counter key or the department keys inside the description catalogs in `settings`. Importing `db.js` also runs `ensureInitialAdmin` and the revision migration. Take a copy of the database file before running it.

#### backend/import-legacy-project-data.js

Imports **projects, location rules and description catalogs** from the previous Firestore-based application. Records (`requests`, `shopdrawings`) are read only to discover project names. No IR or SD documents are imported.

```
npm run migrate:legacy-projects -- --service-account <key.json> [--dry-run]
npm run migrate:legacy-projects -- --source-json <export.json> [--dry-run]
```

| Function | Line | What it does |
|---|---|---|
| `argument(name)` | 8 | The value after a command-line flag, or `""`. |
| `base64url(value)` | 13 | Base64url encoding for the JWT parts. |
| `firestoreValue(value)` | 41 | Converts one Firestore REST typed value (`stringValue`, `integerValue`, `mapValue`, `arrayValue` and so on) into plain JSON, recursively. |
| `documentValue(document)` | 53 | `{ id, data }` from a Firestore document (the id is the last segment of `name`). |
| `cleanName(value)` | 74 | Trimmed text, at most 100 characters. |
| `uniqueText(values)` | 78 | Trimmed, non-empty, de-duplicated strings from an array. |
| `cleanRules(rules)` | 82 | Normalises location rules to `{ pattern, type, floors? }`. The type defaults to `IR`. Rules without a pattern and exact duplicates are dropped. |
| `mergeCatalog(existing, imported)` | 97 | A union of the `base`, `floors`, `levels`, `elements` and `grades` lists. Existing values come first. |
| `maxCounters(existing, imported)` | 106 | Per counter key, the higher of the two numbers. Serial counters never go backwards. |

### `accessToken(account)`
`backend/import-legacy-project-data.js:17` · async function · calls `https://oauth2.googleapis.com/token`

Creates a service-account JWT by hand: an RS256 header and the `datastore` scope, valid for one hour, signed with `crypto.createSign`. It then exchanges the JWT for an OAuth access token. This avoids depending on the Google SDK. Throws with Google's error description on failure.

### `fetchCollection(projectId, token, collection)`
`backend/import-legacy-project-data.js:58` · async function · calls the Firestore REST API

Pages through one collection, 300 documents at a time, following `nextPageToken`. **Returns:** `[{ id, data }]`. Throws on any HTTP error.

### `main()`
`backend/import-legacy-project-data.js:111` · async function · entry point

1. Prints usage on `--help`. Requires exactly one of `--service-account` or `--source-json`.
2. Loads the six source collections, from the JSON export or live from Firestore.
3. **Projects.** Each project is merged into the existing ones: a description is added only when there is none yet, and counters are combined with `maxCounters`. A project named only by a location rule, request or shop drawing is created empty.
4. **Location rules.** Merged per project with `cleanRules`.
5. **Catalogs.** `general_descriptions` and `general_descriptions_cpr` are merged per department with `mergeCatalog`.
6. Unless `--dry-run` is given, everything is written in one `BEGIN IMMEDIATE` transaction.
7. Prints a JSON summary of added, merged and unchanged counts.

The script's last lines (204–207) print a clear failure message, set exit code 1 on error, and always close the database. It can be run again safely: merges are unions and counters only rise.

## Notes and gotchas

- **One file per office.** Never point two instances at the same `DATABASE_FILE`. WAL mode plus `BEGIN IMMEDIATE` keep a second process on the same file *consistent*, but the offices' data would mix.
- **Do not commit the database.** `backend/data/` is git-ignored.
- **Everything is synchronous.** `node:sqlite` blocks the event loop for each query. This is fine at office scale, but large `listItems` scans happen on almost every request.
- **No indexes on JSON fields.** Lookups by project, serial number or parent are done in JavaScript after loading a whole collection.
- **Deletion is real deletion.** `deleteItem` removes the row. The workflow normally archives (`isArchived: true`) instead.
- **Timestamps** are ISO 8601 UTC strings everywhere, so string comparison is time comparison.
