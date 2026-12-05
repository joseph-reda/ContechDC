---
title: Architecture Overview
kind: overview
project: ContechDC
summary: What ContechDC does, how its React frontend, small Node server and SQLite database fit together, how a request travels through them, and in which order to read the other PDFs.
files: []
---

## What the system does

ContechDC (the "Contech DC Dashboard") is a document-control system for a
construction consultant's site office. Engineers on site raise requests for
inspection, and the document controller (DC) numbers them, prints them as Word
documents from the office's own templates, records the consultant's answer, and
archives them. Everything runs on one office server on the local network, with no
internet and no cloud service.

The documents it manages:

| Type | Full name | Raised by | Numbered per |
|---|---|---|---|
| IR | Inspection Request | engineer (or DC) | project and discipline |
| CPR | Concrete Pouring Request | engineer (or DC) | project |
| TR | Test Report (concrete cube results) | DC only | project and discipline |
| Revision | A new revision of an IR or CPR | engineer, or created automatically by consultant action C | its parent document |
| PPIR | Post-Pour Inspection Request | legacy; still stored, hidden from lists and exports | |
| SD | Shop Drawing | the screen is hidden in `src/App.jsx`; the API remains | project and discipline |

Users and roles:

| Role | Who | Main screens |
|---|---|---|
| `engineer` | Site engineer of one discipline (`ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`) | `/engineer` (new request), `/engineer-records`, `/engineer/reports` |
| `head` | Head of a discipline | same screens as an engineer |
| `dc` | Document controller | `/dc/all` (queue), `/dc/ir`, `/dc/cpr`, `/dc/tr`, `/dc/revision`, `/dc/reports`, `/dc-archive` |
| `admin` | Office administrator | `/admin` (users, projects, catalogs, Word templates, checklists, office settings) and every DC screen |

Main workflows:

1. **Raise a request.** An engineer picks a project, location and description from
   catalogs the admin maintains. The screen previews the next document number; the
   server allocates the real one inside a transaction.
2. **Process it.** The DC sees pending requests grouped by type, discipline and
   project, downloads the Word file (cover, duplicate cover and optional checklist),
   which marks the record completed, and copies rows to Excel registers.
3. **Record the consultant's action.** A, B, C or D. Action C ("revise and resubmit")
   automatically creates a revision record.
4. **Archive.** One record or a whole group (same type, discipline and project).
   Archived records stay searchable and can be restored.
5. **Report.** Filters, charts and CSV or XLSX exports, scoped to the user's
   discipline for engineers and heads.

One code base runs as several **office instances** (for example one per company),
each with its own environment file, database, templates and document prefix.

## Architecture

```mermaid Main parts of the system and how they talk
flowchart TD
  shell["App shell<br/>src/main.jsx, src/App.jsx"]
  engineerUi["Engineer screens<br/>EngineerPage, records"]
  dcUi["DC workspace<br/>src/components/dc"]
  adminUi["Admin panel<br/>src/components/admin"]
  sharedUtils["Shared utils<br/>src/utils (numbering, ordering)"]
  http["HTTP layer<br/>backend/http-app.js"]
  routes["Routes and workflows<br/>backend/server.js"]
  config["Instance, features, office settings<br/>instance.js, features.js, office-settings.js"]
  dbLayer["Data access<br/>backend/db.js, audit.js"]
  word["Word export<br/>word.js, word-templates.js, office-zip.js"]
  excel["Reports and Excel<br/>report-excel.js, excel-files.js"]
  sqlite[("SQLite file")]
  templates[/"Word template folders"/]
  excelDir[/"Excel register folder"/]

  shell --> engineerUi
  shell --> dcUi
  shell --> adminUi
  engineerUi -- "fetch /api" --> http
  dcUi -- "fetch /api" --> http
  adminUi -- "fetch /api" --> http
  http --> routes
  routes --> config
  routes --> dbLayer
  routes --> word
  routes --> excel
  dbLayer --> sqlite
  word --> templates
  excel --> excelDir
  sharedUtils -. "imported by both sides" .-> routes
  sharedUtils -. "imported by both sides" .-> engineerUi
```

Key points:

- **One process in production.** `npm start` runs `backend/server.js`, which serves
  the built frontend from `dist/` and the API under `/api` on the same port
  (`backend/server.js:2412-2424`). In development, Vite serves the frontend on port
  5173 and proxies `/api` to the API on 5055.
- **No web framework.** `backend/http-app.js` is a small Express-like router built on
  `node:http`. `backend/server.js` (about 2,450 lines) holds nearly all routes,
  validation and workflows.
- **Shared code.** Files in `src/utils/` that hold business rules (document numbers in
  `documentNumber.js`, serial ordering in `serialOrdering.js`, checklist departments,
  the template header) are plain ES modules imported by the backend as well, so the
  browser and the server number and sort documents the same way.
- **Office files without Office libraries.** `backend/office-zip.js` reads and writes
  the zip packages of `.docx` and `.xlsx` files with `node:zlib`; `backend/word.js`
  fills `{{placeholders}}` in the template XML.

## Folder map

| Folder or file | What lives there | PDF that explains it |
|---|---|---|
| `src/main.jsx`, `src/App.jsx`, `src/config.js` | Entry point, route table, API base URL | 10 |
| `src/components/` (top level) | App header, loading screen, route guard, instance config provider, notifications, shared inputs | 10, 12 |
| `src/pages/LoginPage.jsx` | Sign-in component used by the `/` fallback | 11 |
| `src/pages/EngineerPage.jsx` | Engineer request form | 12 |
| `src/records/` | Records workspace (mine, queue, revision, archive) and reports page | 13, 14 |
| `src/components/dc/`, `src/pages/Dc*.jsx` | Document controller workspace | 20 |
| `src/pages/DCShopDrawingsPage.jsx` | Shop drawings screen (currently not routed) | 21 |
| `src/pages/SuperAdminPanel.jsx`, `src/components/admin/` | Admin panel and its tabs | 30 to 34 |
| `src/utils/` | Shared helpers: numbering, ordering, storage, session, grouping | 10, 20, 40 |
| `src/pages/login-variants/`, `src/pages/admin-concepts/` | Design explorations under `/design/*` (excluded from this pack, but see the note below) | none |
| `backend/http-app.js`, `env.js`, `dev.js`, `instance.js`, `features.js` | HTTP layer, environment loading, dev launcher, per-office configuration | 50 |
| `backend/server.js` | All API routes, split by responsibility across several PDFs | 50, 51, 53 to 57 |
| `backend/db.js`, `audit.js` | SQLite schema and data access, audit log | 52 |
| `backend/checklists.js` | Checklist catalog and validation | 53 |
| `backend/word.js`, `word-templates.js`, `office-zip.js`, `backend/templates/` | Word generation and template registry | 55 |
| `backend/report-excel.js`, `excel-files.js` | Report workbook and Excel file library | 56 |
| `backend/office-settings.js` | Office identity, logo and switches kept in the database | 57 |
| `backend/test/` | `node:test` tests (unit and integration) | referenced where relevant |
| `docs/` | Deployment guide, diagrams, this pack | none |

> **Note:** The live sign-in page on `/login` is `LoginVariantC` from
> `src/pages/login-variants/` (`src/App.jsx:99-102`), not `src/pages/LoginPage.jsx`.
> `LoginPage` is only rendered by the `/` and `*` routes when no user is known, and
> `ProtectedRoute` redirects those visitors to `/login` first, so in practice it is
> rarely or never shown.

## Request lifecycle

The sequence below follows an engineer submitting a new IR (`POST /api/irs`). Every
API call goes through the same layers; only the route handler differs.

```mermaid Request lifecycle: an engineer submits a new IR
sequenceDiagram
  participant ui as EngineerPage
  participant vite as Vite proxy (dev only)
  participant http as http-app.js
  participant auth as requireAuth
  participant route as POST /api/irs handler
  participant db as db.js
  participant sql as SQLite

  ui->>vite: POST /api/irs with JSON body and session cookie
  vite->>http: forwards to 127.0.0.1:5055
  http->>http: prepareRequest, CORS, JSON body (2 MB max), cookies
  http->>auth: api router dispatch
  auth->>sql: look up sessions joined with users by token hash
  sql-->>auth: user row or nothing
  auth-->>ui: 401 when there is no valid session
  auth->>route: req.user set, next()
  route->>route: project exists, type enabled, role and allowed types
  route->>db: withTransaction(createWorkItem)
  db->>sql: BEGIN IMMEDIATE
  db->>sql: read counter and highest serial, save project counter
  db->>sql: INSERT item JSON, COMMIT
  db-->>route: saved record with irNo and serialNumber
  route-->>ui: 201 with item and any duplicate serial warning
```

What happens on the way:

1. **Transport.** In development the Vite proxy forwards `/api`; in production the
   browser talks to Node directly. `http.createServer` hands each request to the
   root router (`backend/http-app.js:101-112`), which adds `req.path`, `req.query`,
   `res.json`, `res.cookie` and friends.
2. **Global middleware** (`backend/server.js:206-213`): CORS for the configured
   origins, the JSON body parser (refuses bodies over 2 MB), the cookie parser.
3. **API router.** `/api/health`, `/api/config`, `/api/config/logo`, `/api/login`,
   `/api/logout` and `/api/session` are registered first; then
   `api.use(requireAuth)` (`backend/server.js:801`) protects everything after it.
   Routes add `requireAdmin`, `requireDocumentControl`, `requireFeature(...)` and
   similar guards.
4. **Handler.** Validates the body, applies business rules, and writes through
   `backend/db.js`. Serial allocation runs inside `withTransaction`, which starts
   with `BEGIN IMMEDIATE` so two requests cannot take the same number.
5. **Errors.** A thrown error reaches the error middleware at
   `backend/server.js:2427-2431`, which answers with the error's `statusCode` or 500
   (and hides the message of a 500 in production).
6. **Frontend fallback.** Any other `GET` outside `/api` receives `dist/index.html`
   with `Cache-Control: no-store`, so React Router can handle the path and a page
   left after logout is never served from the browser cache.

## Data model

The database is a single SQLite file (`backend/data/contech.sqlite` by default, or
`DATABASE_FILE`). Tables are created at start-up with `CREATE TABLE IF NOT EXISTS`:
five in `backend/db.js`, one in `backend/audit.js`, two in
`backend/word-templates.js`. Documents are not spread over columns: each document
is a JSON object in `items.data`, tagged with its collection.

```mermaid Tables and their relations; most links live inside the JSON data
erDiagram
  users ||--o{ sessions : "signs in with"
  users ||--o{ items : "submits (data.user)"
  projects ||--o{ items : "contains (data.project)"
  items ||--o{ items : "revised by (data.parentDocumentId)"
  word_templates ||--|{ word_template_versions : "has versions"
  word_template_versions ||--o{ items : "checklist version used"
  users ||--o{ audit_log : "performs (actor)"

  users {
    string username PK
    string password_hash
    string fullname
    string phone
    string department
    string role
    json allowed_request_types
    string created_at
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
    json details
  }
  word_templates {
    string id PK
    string part
    string doc_type
    string department
    string active_version_id
    int archived
  }
  word_template_versions {
    string id PK
    string template_id FK
    int number
    string storage
    string file_name
    string sha256
  }
```

Only `sessions.username` and `word_template_versions.template_id` are real foreign
keys. The links from `items` to users, projects, parent documents and template
versions are values inside the JSON and are enforced by the code, not by SQLite.

| Table | Holds | Notes |
|---|---|---|
| `users` | Accounts | `role` is checked by SQLite (`admin`, `dc`, `engineer`, `head`). `allowed_request_types` is a JSON list of `ir`, `cpr`, `sd`. Usernames are case-insensitive (`COLLATE NOCASE`). |
| `sessions` | Signed-in browsers | Stores a SHA-256 hash of the token, never the token. Deleted with the user (`ON DELETE CASCADE`). |
| `projects` | One row per project | `data` holds the description and the **serial counters** (`counters`), keyed by `ARCH`, `Civil` and so on for IR, `CPR` for CPR, `TR_Civil` for TR, `SD_<dept>` for shop drawings. |
| `settings` | Key-value JSON | Location rules, description catalogs per type, checklist configuration, office settings and logo, serial order priorities, migration markers. |
| `items` | Every document | `collection` is `irs` (IR, CPR, TR and legacy PPIR together), `revs` (revisions) or `shopdrawings`. Indexed by collection and creation time. |
| `audit_log` | Administrator changes | Office settings and template changes, with old and new values in `details`. |
| `word_templates`, `word_template_versions` | Registered Word templates | Covers and checklists, each with numbered versions stored in a folder or a managed folder. |

Important fields inside `items.data` for `irs` records: `irNo` (stored number),
`serialNumber`, `requestType`, `project`, `department`, `location`, `desc`, `user`,
`revision` and `latestRevision`, `isDone`, `isArchived`, `action` (A to D),
`checklistId`, `refDrawings`, and time stamps (`sentAt`, `downloadedAt`,
`archivedAt`). Revisions in `revs` add `isRevision`, `parentDocumentId`,
`parentRequestType`, `revisionNumber` and `revNo`.

> **Note:** The stored `irNo` (`backend/server.js:1462-1470`) uses a 3-digit serial and
> no revision, for example `BADYA-CON-P1-IR-ST-007`. The name printed on the Word cover
> and used as the file name comes from `coverName` in `src/utils/documentNumber.js`:
> 4-digit serial plus the revision, for example `BADYA-CON-P1-IR-ST-0007-0`.

### Document lifecycle

A record's status is computed from two flags: `isDone` (completed) and `isArchived`.
The consultant's action (`action`) is a separate field that can be set at any time
and does not change the status, except that action C on an IR or CPR also creates a
new revision record.

```mermaid Lifecycle of an IR, CPR, TR or revision record
stateDiagram-v2
  [*] --> Pending: engineer or DC submits
  Pending --> Completed: DC downloads the Word file or marks it done
  Pending --> Archived: DC archives one record or a group
  Completed --> Archived: DC archives one record or a group
  Archived --> Pending: DC restores a record that was not done
  Archived --> Completed: DC restores a record that was done
  Pending --> [*]: DC deletes the record
  Completed --> [*]: DC deletes the record
  note right of Completed
    Action C on an IR or CPR creates
    a new revision record in Pending
  end note
```

| Transition | Endpoint | Code |
|---|---|---|
| Submit | `POST /api/irs`, `POST /api/revs` | `createWorkItem`, `createRevisionForParent` (`backend/server.js:1655`, `:1573`) |
| Complete | `POST /api/dc/documents/:id/word`, `POST /api/{collection}/mark-done` | `backend/server.js:2118`, `:1866` |
| Consultant action | `POST /api/update-action` | `backend/server.js:1990` |
| Archive | `POST /api/archive`, `/api/archive/group`, `/api/archive/project-requests` | `archiveItems` (`backend/server.js:437`) |
| Restore | `POST /api/unarchive` | `backend/server.js:1952` |
| Delete (permanent) | `POST /api/{collection}/delete` | `backend/server.js:1879` |
| Change serial | `POST /api/irs/update-ir-number` | `backend/server.js:2022` |

## Authentication and roles

**Sign-in.** `POST /api/login` looks the user up (usernames are lower-cased) and
checks the password against an `scrypt` hash with a constant-time comparison
(`verifyPassword`, `backend/db.js:79`). On success `createSession`
(`backend/server.js:638`) creates a random 32-byte token, stores only its SHA-256
hash with a 7-day expiry, and sets it as an `HttpOnly`, `SameSite=Lax` cookie. The
cookie name comes from the instance (`SESSION_COOKIE_NAME`), so two instances on one
host do not overwrite each other's session. The API also accepts the token as an
`Authorization: Bearer` header. Expired sessions are deleted whenever a new session
is created.

**In the browser.** The user object returned by the login is kept in `localStorage`
under a key namespaced per instance (`src/utils/storage.js`). On start,
`src/App.jsx:49-72` confirms it with `GET /api/session` and forgets it on failure.
`ProtectedRoute` reads the stored user on every render, redirects to `/login` when
there is none, sends a user with the wrong role to their own home screen, and also
signs the user out locally after 24 hours without navigation.
`installSessionGuards` (`src/utils/session.js:42`) sends a tab back to `/login` when
another tab signs out.

> **Warning:** Client-side checks only shape the interface. Every permission is
> enforced again by the API, and that is the part to trust when reviewing security.

**What each role may do on the API:**

| Guard | Roles | Applies to |
|---|---|---|
| none | anyone | `/api/health`, `/api/config`, `/api/config/logo`, `/api/login`, `/api/logout` |
| `requireAuth` | any signed-in user | everything else; lists of records are limited to the user's own records unless the role is `admin` or `dc` |
| `requireAdmin` | `admin` | users, projects, catalogs, Word templates, checklists configuration, office settings, system info |
| `requireDocumentControl` | `admin`, `dc` | DC queue, archive, restore, delete, actions, serial edits, Word downloads of stored documents, copy actions |
| `requireEngineerRecords` | `engineer`, `head` | `/api/engineer/*` record pages, scoped to the user's discipline |
| `requireReportsAccess` | all four roles | `/api/reports/*`; engineers and heads see only their discipline |
| route checks | per request type | TR can be created only by `admin` or `dc`; an `engineer` needs the type in `allowedRequestTypes` and always submits for their own department |

## Configuration and environments

Three layers of configuration, from fixed to editable:

| Layer | Where | Read when | Examples |
|---|---|---|---|
| Deployment values | `.env`, or the file named by `ENV_FILE` (`backend/env.js`) | every start | `PORT`, `HOST`, `CORS_ORIGIN`, `SESSION_COOKIE_NAME`, `DATABASE_FILE`, `WORD_TEMPLATE_DIR`, `EXCEL_FILES_DIR`, `CHECKLIST_TEMPLATE_DIR`, `STRICT_INSTANCE_PATHS`, `INITIAL_ADMIN_*`, `NODE_ENV` |
| First-start office values | same file, copied into the `settings` table once (`backend/office-settings.js`) | first start only | `INSTANCE_NAME`, `DOC_PREFIX`, `SD_REF_PREFIX`, `BRAND_LOGO_PATH`, `FEATURE_CHECKLIST` |
| Office settings | `settings` table, edited in Admin, Settings | live, no restart | office name, prefixes, logo, feature switches, IR/CPR/TR document-type switches |

- `backend/instance.js` validates the instance values at start (an invalid prefix or
  cookie name stops the server with a clear message) and applies the database
  overrides through `setIdentityOverride`. Every default equals the original Badya
  deployment. With `STRICT_INSTANCE_PATHS=true` the database, template and Excel
  folders must be named explicitly and the repository's own `Files/` copies are not
  used.
- `backend/features.js` holds `FEATURE_DEFINITIONS` (today only `checklist`).
  `requireFeature("checklist")` makes a route answer 404 when the feature is off.
- A switched-off document type refuses creation with 403 `DOCUMENT_TYPE_DISABLED`;
  existing records stay listed and exportable.
- The frontend reads all of this once from `GET /api/config` through
  `InstanceConfigProvider`, and uses `useInstanceConfig()`, `useFeature()` and
  `useDocumentType()` to adapt.
- Code never tests for an instance name; differences are values only. See
  `docs/multi-instance-deployment.md`.

## How to run, build and test

Requires Node.js 22.5 or newer (`node:sqlite`).

| Command | What it does |
|---|---|
| `npm install`, then copy `.env.example` to `.env` | First-time setup. The first start creates the admin from `INITIAL_ADMIN_*` when the `users` table is empty. |
| `npm run dev:all` | Starts the API (`node --watch backend/server.js`, port 5055) and Vite (port 5173) together through `backend/dev.js`. |
| `npm run dev` / `npm run dev:api` | Frontend only / API only. |
| `npm run build` | Builds the frontend into `dist/`. |
| `npm start` | Production: Node serves `dist/` and `/api` from one port (set `NODE_ENV=production` and `INITIAL_ADMIN_PASSWORD` before the first start). |
| `npm run preview` | Vite's preview of the built files (without the API). |
| `npm test` | Runs `node --test backend/test/*.test.js` (17 files; the integration test boots the real app on a throwaway database). |
| `npm run migrate:legacy-projects` | One-off import of project data from the old Firestore system (`backend/import-legacy-project-data.js`). |
| `npx eslint .` | Lint (no npm script). |

On the office server, `install-server-task.ps1` registers a Windows start-up task
that runs `server-start.ps1`, which restarts Node if it stops and logs to
`logs/site.log`. Health check: `GET /api/health`.

## How to read the other PDFs

Read 01 and 02 first, then the area you work on. Frontend PDFs are 10 to 40, backend
PDFs 50 to 57, and 99 collects the improvement suggestions.

1. `01-libraries-and-frameworks`: the packages and Node built-ins, the Vite and ESLint configuration, suggested libraries.
2. `02-architecture-overview`: this document.
3. `10-frontend-app-shell`: entry point, route table, route guard, instance config, header, notifications, session and storage helpers.
4. `11-frontend-login`: the sign-in component.
5. `12-frontend-engineer-requests`: the engineer's request form, with the searchable input and drawing-reference input.
6. `13-frontend-records-workspace`: the unified records workspace (my records, DC queue, revisions, archive).
7. `14-frontend-reports`: filters, charts and exports.
8. `20-frontend-dc-workspace`: the document controller's IR, CPR and TR workspace, grouped tables and group actions.
9. `21-frontend-dc-shop-drawings`: the shop drawings screen (not routed at the moment).
10. `30-frontend-admin-panel`: admin panel shell, dashboard, instance panel and office settings.
11. `31-frontend-admin-users-projects`: user and project management.
12. `32-frontend-admin-dc-mode`: the admin's DC mode tab.
13. `33-frontend-admin-data-management`: locations, description catalogs, sheets and subjects.
14. `34-frontend-admin-templates-checklists`: Word template and checklist management.
15. `40-frontend-shared-utilities`: document numbers, serial ordering and other helpers shared with the backend.
16. `50-backend-server-foundation`: HTTP layer, environment, dev launcher, instances, feature flags and server start-up.
17. `51-backend-auth-users`: sign-in, sessions and user accounts.
18. `52-backend-database`: SQLite schema, data access, transactions, audit log and data migrations.
19. `53-backend-projects-catalogs`: projects, locations, description catalogs and checklists.
20. `54-backend-documents-workflow`: request creation, serial numbers, revisions, DC queue and archive.
21. `55-backend-word-export`: Word generation and the template registry.
22. `56-backend-reports-excel`: reports, Excel files and engineer record pages.
23. `57-backend-office-settings`: office identity, logo and switches.
24. `99-improvement-suggestions`: ranked findings and suggested changes.
