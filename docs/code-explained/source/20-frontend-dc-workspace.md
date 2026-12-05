---
title: Document Controller Workspace (IR, CPR, TR)
kind: frontend
project: ContechDC
summary: How the document controller's IR, CPR and TR pages load the queue, group records into Type > Project > Department tables, and run per-row and per-table actions (Word, copy, archive) without ever reaching outside one table.
files: [src/components/dc/DcWorkspacePage.jsx, src/components/dc/DcGroupedTables.jsx, src/components/dc/DcRequestForm.jsx, src/components/dc/DocumentReferences.jsx, src/components/dc/useGroupActions.jsx, src/pages/DcIrPage.jsx, src/pages/DcCprPage.jsx, src/pages/DcTrPage.jsx, src/archiveService.js, src/excelClipboardService.js, src/utils/dcGroups.js, src/utils/dcNav.js, src/utils/dcSections.js]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/dc/ir`, `/dc/cpr`, `/dc/tr` | `dc` and `admin` roles (`ProtectedRoute` in `src/App.jsx:239-258`) | `src/components/dc/DcWorkspacePage.jsx` | 412 | `GET /api/dc/queue`, `POST /api/dc/documents/:id/word`, `POST /api/dc/documents/:id/checklist`, `POST /api/dc/documents/:id/references`, `POST /api/irs/mark-done`, `POST /api/revs/mark-done`, `POST /api/archive`, `POST /api/irs/update-ir-number`, `POST /api/copy/group`, `POST /api/archive/group` |
| `/dc/tr` only (creation form) | `dc`, `admin` | `src/components/dc/DcRequestForm.jsx` | 234 | `GET /api/projects`, `GET /api/locations`, `GET /api/general-descriptions`, `GET /api/irs/next-number`, `POST /api/irs` |

Terms used throughout:

- **IR** inspection request, **CPR** concrete pouring request, **TR** test report. All three live in the `irs` collection; revisions of them live in `revs`.
- **DC** document controller, the role that issues Word documents, copies register rows into Excel and archives finished records.
- A **table** (also "group") is the set of records sharing one type, one project and one department, plus one *kind* (`normal` requests or `revision` records).

The three page files are thin wrappers: they only choose the fixed type, the header section key and the texts, and render the shared `DcWorkspacePage`. The other DC screens (`/dc/all`, `/dc/revision`, `/dc-archive`) use the records workspace (see the records-workspace PDF), but they reuse `DcGroupedTables`, `useGroupActions` and the same grouping utilities described here.

## What the user sees and does

A document controller opens one of IR, CPR or TR from the header navigation. The page shows:

1. A title, subtitle and a **Refresh** button.
2. A strip of counters: matching, pending, completed and downloaded records (plus per-type counters when no type is fixed).
3. For TR only: a **Test report details** form that creates a new TR (DC staff create TRs; engineers cannot).
4. If the office has switched the type off in Admin → Settings, an amber notice says no new records can be created, but existing ones stay listed and usable.
5. A filter bar: free-text search, project, discipline, status, requests/revisions, location, description, date range and **Reset filters (n)**.
6. The records, split into nested sections: **Type** heading, then **Project** heading, then one table per **Department**, and under it a separate **Revisions** table for the same type, project and department when there are revisions. Each table header has **Copy All n** and **Archive All n** buttons.
7. Each row shows the document number with its revision, an **Edit serial** link, description and location, the attachment references, who submitted it and when, the Word/checklist status, and the row actions: **Copy**, **Edit Ref Drawings** (not for CPR), **Word** (or **Combined Word** for CPR with checklists on), **Download checklist** and **Complete** (revision rows), and **Archive**.

States: a loading indicator while the queue loads, a red error box when it fails, "No matching records" when the filtered list is empty. Revision rows are tinted yellow (`dc-row--revision`); completed rows get `row-done`.

## Diagrams

```mermaid Component tree of the DC workspace pages
flowchart TD
  irPage["DcIrPage"] --> workspace["DcWorkspacePage"]
  cprPage["DcCprPage"] --> workspace
  trPage["DcTrPage"] --> workspace
  workspace --> header["AppHeader (nav from dcNav.js)"]
  workspace --> trForm["DcRequestForm (TR only)"]
  workspace --> grouped["DcGroupedTables"]
  workspace --> hook["useGroupActions"]
  grouped --> groups["dcGroups.js groupByTypeProjectDepartment"]
  groups --> sections["dcSections.js canonicalDiscipline"]
  workspace --> refs["DocumentReferences"]
  hook --> archiveSvc["archiveService.js"]
  hook --> clip["excelClipboardService.js"]
  hook --> dialog["ArchiveGroupDialog"]
```

```mermaid Records are nested Type, then Project, then Department, then kind
flowchart LR
  records["Queue items"] --> type["Type: IR / CPR / TR / SD"]
  type --> project["Project"]
  project --> dept["Department (canonical)"]
  dept --> normal["Table: normal requests"]
  dept --> revs["Table: revisions"]
```

```mermaid Archive All for one table (two steps, server-checked)
sequenceDiagram
  actor DC as Document controller
  participant Table as DcGroupedTables
  participant Hook as useGroupActions
  participant Svc as archiveService
  participant API as Server
  DC->>Table: click Archive All n
  Table->>Hook: requestArchive(table)
  Hook->>Svc: previewGroupArchive(table)
  Svc->>API: POST /api/archive/group (preview true, ids, type, dept, project, kind)
  API-->>Svc: eligibleCount or 400 GROUP_MISMATCH
  Hook-->>DC: ArchiveGroupDialog shows count and the triple
  DC->>Hook: confirm
  Hook->>Svc: archiveGroup(table)
  Svc->>API: POST /api/archive/group
  API-->>Hook: archivedCount
  Hook->>Table: onArchived refreshes the queue
```

## How it works

1. **Mount.** A wrapper page renders `DcWorkspacePage` with `fixedType` (`IR`, `CPR` or `TR`). The page reads the user from browser storage (`readStoredUser`), whether checklists are on (`useFeature("checklist")`) and whether the type is enabled (`useDocumentType`).
2. **Loading the queue.** One effect (`DcWorkspacePage.jsx:91-120`) fetches `GET /api/dc/queue` with `page=1`, `pageSize=all`, every filter and `type` forced to `fixedType`. Typing in the search box is debounced by 250 ms; other filters fire at once. An `AbortController` cancels the previous request when the filters change. The response gives `items`, `summary`, `filters` (options for the selects) and `total`. The list is never paged, because a table must hold its whole group for Copy All and Archive All to be honest (the server comment at `backend/server.js:1770` says the same).
3. **Refreshing.** Every successful action bumps `refreshToken`, which re-runs the load effect. The **Refresh** button does the same.
4. **Grouping.** `DcGroupedTables` calls `groupByTypeProjectDepartment` (`src/utils/dcGroups.js:91`). Each record gets a type (`groupTypeOf`: a revision takes its parent's type), a kind (`recordKindOf`), a canonical department (`canonicalDiscipline`, which maps ST/structural to `Civil`, ELEC to `ELECT`, and so on) and its project. Records with the same four values share a table key (`tableKey`). Tables are then nested by type (fixed order IR, CPR, TR, SD), project (alphabetical, numeric-aware) and department (ARCH, Civil, ELECT, MECH, SURV). Rows inside a table are sorted by serial number (`compareSerialWithinScope` from `serialOrdering.js`), then revision, creation time and id, so the order is stable between loads.
5. **Row actions.** Each row action runs through `withBusy`, which keeps a `Set` of busy ids in a ref so a double click cannot start the same work twice, and marks the row busy in state so its buttons disable.
   - **Word** posts to `/api/dc/documents/:id/word`. The server builds the document and marks the record done; the page downloads the blob under the cover name (`documentFileBase`) and shows which template the server used (header `X-Contech-Template`).
   - **Download checklist** (revisions, checklists on) posts to `/api/dc/documents/:id/checklist`.
   - **Complete** (revisions only) posts to `/api/{collection}/mark-done`. Normal records do not need it: downloading the Word file completes them.
   - **Edit serial** opens an inline input; `saveSerial` checks for a positive safe integer and posts `/api/irs/update-ir-number`. The server may warn about other records with the same serial; the page shows that warning.
   - **Edit Ref Drawings** opens a modal with one reference per line and posts the list to `/api/dc/documents/:id/references`; the returned record replaces the row in place, without a reload.
   - **Copy** writes one tab-separated Excel row to the clipboard (`copyRow`).
   - **Archive** asks `window.confirm`, then posts `/api/archive`. A ref (`archiveOperation`) stops a second archive starting before the first ends.
6. **Table actions (Copy All, Archive All).** `useGroupActions` owns them, so every page that shows grouped tables behaves the same. Copy All asks the server for the table's records (`POST /api/copy/group`) and writes them as Excel rows. Archive All first asks for a preview count, shows `ArchiveGroupDialog`, and archives only after the person confirms.
7. **TR creation.** On `/dc/tr`, `DcRequestForm` loads projects, then for the chosen project loads locations, TR descriptions and the next serial number in parallel. It builds the final description ("Compressive Strength Test Results for X at Y 7 Days.") and a cover-name preview. On submit it sends `expectedIrNo`; when another request took that number meanwhile, the server answers 409 with a new preview and the form shows it.

### Why Copy All and Archive All must stay inside one table

A table is the unit people check visually: one type, one project, one department, one kind. A bulk action that silently included records from another project or discipline would archive work nobody reviewed, or paste wrong rows into another project's Excel register. The code defends this at three levels:

- **The client sends the exact rows.** `groupActionPayload` (`src/archiveService.js:10`) sends the table's `requestType`, `kind`, `department`, `project` and the `ids` of the rows shown, nothing broader.
- **The server re-checks every id.** `groupRecordsFor` and `resolveGroupRequest` (`backend/server.js:393-425`) load each id and compare its project, base type, kind and canonical department with the triple. If any id is missing (404 `GROUP_RECORD_MISSING`) or belongs elsewhere (400 `GROUP_MISMATCH`), *nothing* is changed. Archiving then runs in one transaction (`archiveItems`, `BEGIN IMMEDIATE`).
- **The UI makes the scope visible.** Each button's `aria-label`, the success toast and the confirmation dialog all name the type, department and project (`describeTable`), and the dialog says the revisions (or the normal requests) of the same group are not touched. Buttons are disabled for a table with no project or no department, because the server would refuse the request.

Revisions get their own table for the same reason: they are a different kind of record with their own completion flow, so "archive all IRs of Civil in A7" must not sweep up the IR revisions of that group.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/dc/queue` | `DcWorkspacePage` load effect | Active IR/CPR/TR records and revisions with filters | query: `page`, `pageSize=all`, filters, `type` | `items`, `summary`, `filters`, `total` |
| `POST /api/dc/documents/:id/word` | `downloadWord` | Generate the Word file, mark the record done | `{}` | `.docx` blob, `X-Contech-Template` header |
| `POST /api/dc/documents/:id/checklist` | `downloadRevisionChecklist` | Checklist document for a revision | none | `.docx` blob |
| `POST /api/irs/mark-done`, `POST /api/revs/mark-done` | `markDone` | Mark a revision completed | `uniqueId`, `downloadedBy` | success only |
| `POST /api/archive` | `archive` | Archive one record | `uniqueId`, `collection` | success only |
| `POST /api/irs/update-ir-number` | `saveSerial` | Change a record's serial | `uniqueId`, `newSerial` | `irNo`, `duplicateSerialRequests` |
| `POST /api/dc/documents/:id/references` | `saveReferences` | Save reference drawings | `refDrawings` array | updated `item` |
| `POST /api/copy/group` | `copyGroupRecords` via `copyAll` | Records of one table, ready to copy | table payload | `records` |
| `POST /api/archive/group` | `previewGroupArchive`, `archiveGroup` | Preview count, then archive one table | table payload (+ `preview: true`) | `eligibleCount`, `archivedCount` |
| `GET /api/projects` | `DcRequestForm` | Project names | none | `projects` keys |
| `GET /api/locations` | `DcRequestForm` | Locations of the project for TR | query `project`, `requestType` | `locations` |
| `GET /api/general-descriptions` | `DcRequestForm` | TR descriptions for Civil | query `project`, `dept`, `requestType` | `base` |
| `GET /api/irs/next-number` | `DcRequestForm` | Authoritative next TR number | query `project`, `requestType`, `department` | `irNo`, `serialNumber` |
| `POST /api/irs` | `DcRequestForm` `submit` | Create the TR | `requestType`, `project`, `location`, `category`, `testAge`, `expectedIrNo` | `item`, `duplicateSerialRequests`, 409 `preview` |

## Files

| File | Lines | Role |
|---|---|---|
| `src/components/dc/DcWorkspacePage.jsx` | 412 | The shared DC page: loading, filters, rows, row actions, reference modal |
| `src/components/dc/DcGroupedTables.jsx` | 173 | Renders the nested Type > Project > Department tables and their bulk buttons |
| `src/components/dc/useGroupActions.jsx` | 115 | Hook for Copy All / Archive All, with the confirmation dialog |
| `src/components/dc/DcRequestForm.jsx` | 234 | TR creation form shown on `/dc/tr` |
| `src/components/dc/DocumentReferences.jsx` | 12 | Small definition list of IR Attach, Ref SD, Ref Method |
| `src/pages/DcIrPage.jsx` | 5 | IR wrapper |
| `src/pages/DcCprPage.jsx` | 17 | CPR wrapper, subtitle depends on the checklist feature |
| `src/pages/DcTrPage.jsx` | 13 | TR wrapper, turns on the creation form |
| `src/archiveService.js` | 40 | Payload and requests for one table's bulk actions |
| `src/excelClipboardService.js` | 88 | Builds tab-separated Excel rows and writes them to the clipboard |
| `src/utils/dcGroups.js` | 148 | The only place that decides how records are grouped and ordered into tables |
| `src/utils/dcNav.js` | 55 | DC and engineer navigation lists and home routes |
| `src/utils/dcSections.js` | 70 | Discipline normalisation and labels; an older project > type grouping kept for tests |

## Functions reference {.page-break}

#### src/pages/DcIrPage.jsx, DcCprPage.jsx, DcTrPage.jsx

### `DcIrPage()`
`src/pages/DcIrPage.jsx:3` · component · exported (default) · route `/dc/ir`

Renders `DcWorkspacePage` with `fixedType="IR"`, `section="ir"` and IR texts. No state.

### `DcCprPage()`
`src/pages/DcCprPage.jsx:4` · component · exported (default) · route `/dc/cpr`

Renders `DcWorkspacePage` with `fixedType="CPR"`. It reads `useFeature("checklist")` only to pick the subtitle: with checklists the Word file holds cover, cover again, checklist; without, just the two covers. This matches the backend export order (`EXPORT_SECTION_ORDER` / `SINGLE_COVER_SECTION_ORDER` in `backend/word.js`).

### `DcTrPage()`
`src/pages/DcTrPage.jsx:3` · component · exported (default) · route `/dc/tr`

Renders `DcWorkspacePage` with `fixedType="TR"` and `creationType="TR"`, which turns on the `DcRequestForm` and the "Project register" heading.

#### src/components/dc/DcWorkspacePage.jsx

Module constants: `typeStyles` (pill colours per type, currently unused in the render), `EMPTY_FILTERS` (default filter values).

| Function | Line | What it does |
|---|---|---|
| `isRevisionRow(item)` | 31 | True when the record is a revision record or has a revision number above 0. Drives the yellow row and `data-kind`. |
| `numberFor(item)` | 35 | The visible number: `irNo`, `revNo` or `sdNo`, else a dash. |
| `typeFor(item)` | 40 | The type shown for a row; a revision shows the type it revises (from `baseType` or `parentRequestType`). |
| `Pill({ children, className })` | 46 | Small rounded label used for Completed / Pending. |
| `Stat({ label, value, tone })` | 50 | One counter cell of the summary strip; shows 0 for a missing value. |

### `DcWorkspacePage({ fixedType, creationType, section, title, subtitle })`
`src/components/dc/DcWorkspacePage.jsx:59` · component · exported (default) · calls `GET /api/dc/queue` and the row action endpoints

The shared document-control page. It loads the queue for one type, renders the filters, delegates the table layout to `DcGroupedTables` and implements every per-row action.

| Prop | Type | Meaning |
|---|---|---|
| `fixedType` | string | `IR`, `CPR` or `TR`; forces the queue `type` filter and hides the type select. Empty means all types. |
| `creationType` | string | `TR` shows the TR creation form and register heading |
| `section` | string | Key passed to `AppHeader` so the right nav item is current |
| `title`, `subtitle` | string | Page texts |

**State:** `items`, `summary`, `filterOptions`, `filters`, `total`, `loading`, `error`, `busy` (id to operation name), `editingId` and `serialDraft` (inline serial edit), `referenceItem` and `referenceDraft` (reference modal), `refreshToken`. Refs: `archiveOperation`, `busyOperations`.
**Side effects:** network calls, file downloads through a temporary `<a download>`, clipboard writes, toasts through `useNotifications`.
**Calls:** `useGroupActions`, `DcGroupedTables`, `DcRequestForm`, `DocumentReferences`, `copyRow`, `documentFileBase`, `decodeTemplateHeader`.

```jsx src/components/dc/DcWorkspacePage.jsx:128-136
const withBusy = async (id, task, operation = "working") => {
  if (busyOperations.current.has(id)) return;
  busyOperations.current.add(id);
  setBusy((current) => ({ ...current, [id]: operation }));
  try { await task(); } finally {
    busyOperations.current.delete(id);
    setBusy((current) => ({ ...current, [id]: "" }));
  }
};
```

The ref is checked synchronously, so two clicks in the same frame cannot both pass, which `useState` alone would not guarantee. The state copy exists only to re-render the disabled buttons.

**Inner functions of `DcWorkspacePage`**

| Function | Line | What it does |
|---|---|---|
| `updateFilter` | 122 | Sets one filter key; the load effect re-runs. |
| `resetFilters` | 125 | Restores `EMPTY_FILTERS`, keeping the fixed type. |
| `withBusy` | 128 | Runs one row task at a time per id (see excerpt). |
| `downloadWord` | 138 | Posts to `/dc/documents/:id/word`, downloads the `.docx` named by `documentFileBase`, reports the template used, refreshes. |
| `downloadRevisionChecklist` | 167 | Posts to `/dc/documents/:id/checklist` for a revision and downloads `<revNo>-rev<n>-checklist.docx`. |
| `markDone` | 193 | Posts to `/{collection}/mark-done` for a revision; collection comes from the record (`revs` for revisions). |
| `archive` | 210 | Confirms with `window.confirm`, then posts `/archive` for one record; guarded by `archiveOperation`. |
| `saveSerial` | 234 | Validates the inline serial (digits, safe integer, at least 1) and posts `/irs/update-ir-number`; shows a warning toast when the serial is shared with other records. |
| `editReferences` | 261 | Opens the reference modal pre-filled from `refDrawings`, `refSD` or `SDAttatch`, one per line. |
| `saveReferences` | 267 | Splits the text on newlines, commas or semicolons, posts it, and swaps the returned record into `items`. |
| `copyOne` | 290 | Copies one row as an Excel line via `copyRow`. |
| `renderRecordRow` | 297 | Builds the `<tr>` for one record: number and revision, description or revision notes, references, submitter, status, actions. Passed to `DcGroupedTables` as `renderRow`. |

#### src/components/dc/DcGroupedTables.jsx

| Function | Line | What it does |
|---|---|---|
| `plural(count, noun)` | 6 | "1 record" / "3 records". |
| `statusBreakdown(items)` | 10 | Text such as "5 pending · 7 completed · 1 archived", leaving out zero parts. The text carries the meaning; colour is only a hint. |

### `DcGroupedTables(props)`
`src/components/dc/DcGroupedTables.jsx:38` · component · exported (default) · used by `DcWorkspacePage`, `DCShopDrawingsPage`, `DCModeTab`, `records-workspace.jsx`

Renders records as nested sections: a type section, project sections inside it, and per department one table for normal requests and one for revisions. Each table header shows the department, the type and project (`dgt__triple`), the row count with its status breakdown, and the Copy All / Archive All buttons.

| Prop | Type | Meaning |
|---|---|---|
| `items` | array | Records to group |
| `columns` | string[] | Header cells |
| `renderRow` | function | Returns one `<tr>` for a record |
| `typeOf` | function | Optional override of `groupTypeOf` |
| `tableClassName`, `scrollClassName`, `headerCellClassName` | string | Styling hooks |
| `allowArchive` | boolean | Hides Archive All (the SD page hides it when viewing archived records) |
| `mergeKinds` | boolean | When true, normal requests and revisions share one table (kind `all`) |
| `sortOrder` | string | Optional creation-date order inside tables (records workspace) |
| `onCopyAll`, `onArchiveAll` | function | Receive the clicked table object |
| `busyKey` | string | `copy:<key>` or `archive:<key>` while an action runs |
| `disabled` | boolean | Disables every bulk button (for example while loading) |

**Returns:** `null` when there are no records. Buttons for a table with an empty project or department are disabled (`incomplete`), and only types listed in `COPY_ALL_TYPES` / `ARCHIVE_ALL_TYPES` get buttons.

**Inner functions of `DcGroupedTables`**

| Function | Line | What it does |
|---|---|---|
| `run` | 58 | Returns a click handler that calls `preventDefault` and runs the handler for that table only when nothing is busy and the component is not disabled. Buttons stay enabled during work so focus and scroll do not jump. |

#### src/components/dc/useGroupActions.jsx

### `ArchiveGroupDialog({ table, count, busy, onCancel, onConfirm })`
`src/components/dc/useGroupActions.jsx:9` · component · not exported

The confirmation for Archive All: an `alertdialog` that states the count and lists Type, Department and Project, and explains that the other kind of the group and other groups are untouched. Focus starts on **Cancel**; Escape and a click on the backdrop cancel unless the archive is running.

**Inner functions of `ArchiveGroupDialog`**

| Function | Line | What it does |
|---|---|---|
| `onKey` | 13 | Document keydown listener: Escape cancels when not busy. |

### `useGroupActions({ notify, onArchived })`
`src/components/dc/useGroupActions.jsx:50` · hook · exported (default) · calls `POST /api/copy/group`, `POST /api/archive/group`

Gives every grouped page the same Copy All and Archive All behaviour. A ref `lock` allows only one bulk action at a time across all tables of the page.

| Parameter | Type | Meaning |
|---|---|---|
| `notify` | function | `notify(message, tone)` with tone `success`, `warning` or `error` |
| `onArchived` | function | Called with the server result after a successful archive, usually to reload |

**Returns:** `{ busyKey, copyAll, requestArchive, dialog }`. `dialog` is the `ArchiveGroupDialog` element or `null`; the page renders it. `busyKey` stays `archive:<key>` while the confirmed archive runs.

**Inner functions of `useGroupActions`**

| Function | Line | What it does |
|---|---|---|
| `copyAll` | 55 | Fetches the table's records from the server (`copyGroupRecords`) and writes them with `copyAllRows`; the toast names the table. |
| `requestArchive` | 74 | Step 1: asks for a preview count; warns when nothing is eligible, otherwise opens the dialog. |
| `confirmArchive` | 91 | Step 2: archives the same table, notifies, closes the dialog and calls `onArchived`; on error the dialog stays open. |
| `cancelArchive` | 108 | Closes the dialog. |

Copy All asks the server instead of using the rows on screen so that the copied data is the authoritative, attribution-complete version (`withRecordAttribution`, `locationType`) in serial order.

#### src/components/dc/DcRequestForm.jsx

Module constants: `REQUEST_TYPE = "TR"`, `TR_DEPARTMENT = "Civil"` (TRs are always structural), `TEST_AGES` (`7 Days`, `28 Days`), `TR_REVISION = 0`.

### `readJson(path, signal)`
`src/components/dc/DcRequestForm.jsx:14` · async function · not exported

Fetches `API_URL + path` with the session cookie and an abort signal, parses JSON (falls back to `{}`) and throws the server's `error` text on a non-OK response.

### `DcRequestForm({ onCreated })`
`src/components/dc/DcRequestForm.jsx:25` · component · exported (default) · calls `POST /api/irs`

The TR creation form. Four fields (project, location, description, test age) use `SearchableInput`. Two effects load data: the first loads projects (re-run by `reloadToken`), the second loads locations, Civil TR descriptions and the next number for the selected project in parallel, and clears choices that are no longer valid. `description` and `nextCoverName` are derived with `useMemo`; the cover name uses the shared `coverName` rule.

| Prop | Type | Meaning |
|---|---|---|
| `onCreated` | function | Called with the created item; the workspace uses it to refresh the queue |

**Side effects:** network calls, toasts. After a successful save it clears location, description and test age and bumps `reloadToken` to fetch the next free number.

```jsx src/components/dc/DcRequestForm.jsx:127-135
          // The server refuses the save when another request took this number meanwhile.
          ...(nextNumber?.irNo ? { expectedIrNo: nextNumber.irNo } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409 && data.preview) {
        setNextNumber(data.preview);
        throw new Error(data.error || "The next number changed. Review it and save again.");
      }
```

The previewed number is a promise to the user; sending it back lets the server refuse instead of silently issuing a different number.

**Inner functions of `DcRequestForm`**

| Function | Line | What it does |
|---|---|---|
| `update` | 104 | Sets one field; changing the project also clears the location. |
| `submit` | 108 | Checks that every choice is one of the loaded options, posts the TR, handles the 409 number race and duplicate-serial warnings, resets the form. |

#### src/components/dc/DocumentReferences.jsx

### `DocumentReferences({ item })`
`src/components/dc/DocumentReferences.jsx:3` · component · exported (default)

Shows three reference fields of a record as a definition list: **IR Attach**, **Ref SD** and **Ref Method**, using `documentReferences` from `src/utils/documentDisplay.js`, which merges the many legacy field spellings (`refDrawings`, `SDAttatch`, `sdAttach`, ...). Empty values show a dash.

#### src/archiveService.js

### `groupActionPayload(table, extra)`
`src/archiveService.js:10` · function · exported

Builds the body of every bulk request: `requestType`, `kind` (default `normal`), `department`, `project` and the `ids` of the table's rows, plus `extra` (for example `{ preview: true }`). This is the client half of the one-table guarantee.

### `postGroupAction(apiUrl, path, table, extra)`
`src/archiveService.js:21` · async function · not exported

Posts the payload as JSON with credentials and returns the parsed body, or throws the server's `error` text.

| Function | Line | What it does |
|---|---|---|
| `copyGroupRecords(apiUrl, table)` | 33 | `POST /copy/group` for the table. |
| `previewGroupArchive(apiUrl, table)` | 34 | `POST /archive/group` with `preview: true`; returns `eligibleCount`. |
| `archiveGroup(apiUrl, table)` | 35 | `POST /archive/group` for real; returns `archivedCount`. |
| `groupArchiveSummary({ type, department, project, count })` | 37 | Builds "Archive 2 records — IR · Civil (ST) · Project A7". Only the tests use it now. |

#### src/excelClipboardService.js

The four copied columns are `COPY_COLUMNS`: description, location, type (the configured *location* type, not the request type) and received date. These match the office's Excel register.

| Function | Line | What it does |
|---|---|---|
| `displayedDescription(item)` | 4 | Description shown and copied: SD `subject`, otherwise `desc`, `revNote` or `subject`. |
| `cell(value)` | 9 | Replaces tabs and line breaks with spaces so one record stays one Excel row. |
| `copyDate(value)` | 13 | Keeps `YYYY-MM-DD`; otherwise converts a timestamp to the calendar date in Africa/Cairo. |
| `copyFields(item)` | 26 | The four column values of a record. |
| `convertIRToExcelRow(item)` | 36 | One tab-separated row. |
| `convertToExcelText(items)` | 41 | Rows joined with newlines. |
| `copyRow(item)` | 79 | Writes one row to the clipboard. |
| `copyAllRows(items)` | 83 | Writes many rows; throws on an empty list. |

**Inner functions of `copyDate`**

| Function | Line | What it does |
|---|---|---|
| `part` | 22 | Picks the year, month or day part from `Intl.DateTimeFormat.formatToParts`. |

### `writeClipboardText(value)`
`src/excelClipboardService.js:46` · async function · exported

Tries `navigator.clipboard.writeText`. That API is often denied on a plain-HTTP intranet address, so on failure it falls back to a hidden read-only `<textarea>` and `document.execCommand("copy")`, focusing with `preventScroll` and restoring the previous focus so the page does not jump. Throws a readable error when neither method works.

#### src/utils/dcGroups.js

Constants: `TYPE_ORDER` (IR, CPR, TR, SD), `DEPARTMENT_ORDER`, `COPY_ALL_TYPES` and `ARCHIVE_ALL_TYPES` (mirrored by `groupCopyTypes` / `groupArchiveTypes` on the server), `TYPE_NAMES`, `KINDS` (`normal`, `revision`, `all`).

| Function | Line | What it does |
|---|---|---|
| `mergedKind()` | 27 | Kind function that puts every record in kind `all` (used when `mergeKinds` is set). |
| `groupTypeOf(item)` | 33 | Type a record is listed under: `baseType`, else SD for a shop drawing, else the parent's type for a revision (IR when unknown), else `requestType` or CPR/IR. |
| `recordKindOf(item)` | 48 | Uses the server's `kind` when present; otherwise `revision` for revision records or for IR/CPR/TR with revision above 0. Shop drawings are always `normal`. |
| `compareText(left, right)` | 55 | Case-insensitive, numeric-aware English comparison. |
| `rank(list, value)` | 56 | Position in an order list; unknown values go last. |
| `tableKey(type, department, project, kind)` | 58 | JSON string identifying one table; normal tables omit the kind. |
| `describeTable(table)` | 145 | "IR Revisions · Civil (ST) · Project A7", used in labels, toasts and the dialog. |

### `compareWithinTable(left, right)`
`src/utils/dcGroups.js:64` · function · not exported

Row order inside a table. Serial-ordered records (IR, CPR, TR) use the shared `compareSerialWithinScope`. Otherwise records with a serial come first by serial, then by revision number, then creation time, then id, so equal rows never swap between loads.

**Inner functions of `compareWithinTable`**

| Function | Line | What it does |
|---|---|---|
| `serialOf` | 68 | The record's serial as a positive safe integer, or `null`. |

### `groupByTypeProjectDepartment(items, typeOf, kindOf, sortOrder)`
`src/utils/dcGroups.js:91` · function · exported

The single place that decides the nesting of every DC list. It buckets records by `tableKey`, sorts each table, pairs the normal and revision table of each type/project/department, and nests them by type and project.

**Returns:** `{ tableCount, types: [{ type, name, count, projects: [{ project, count, departments: [{ department, label, table, revisionTable, tables }] }] }] }`. Each table is `{ key, type, kind, department, departmentLabel, project, items }`. Groups without records are never created. Throws when `items` is not an array.

**Inner functions of `groupByTypeProjectDepartment`**

| Function | Line | What it does |
|---|---|---|
| `sum` | 125 | Total rows across the tables of a list of department entries. |

#### src/utils/dcNav.js

Constants: `DC_NAV` (IR, CPR, TR, Archive, Revision, Report; the SD entry is commented out), `ENGINEER_NAV`, `DC_HOME` (`/dc/all`), `ENGINEER_HOME`, `ADMIN_HOME`.

### `dcNavItems(currentKey, documentTypes)`
`src/utils/dcNav.js:35` · function · exported · used by `AppHeader`

Returns the DC navigation with `current` set. Entries for a document type the office switched off are hidden, and Revision is hidden when both IR and CPR are off (revisions exist only for those two). Without `documentTypes` nothing is hidden.

**Inner functions of `dcNavItems`**

| Function | Line | What it does |
|---|---|---|
| `on` | 36 | True unless the type is explicitly `false` in `documentTypes`. |

| Function | Line | What it does |
|---|---|---|
| `engineerNavItems(currentKey)` | 43 | Engineer navigation with `current` set. |
| `isEngineerRole(role)` | 47 | True for `engineer` and `head`. |
| `homeFor(role)` | 51 | Home route for a role: `/admin`, `/engineer` or `/dc/all`. Used by the header logo. |

#### src/utils/dcSections.js

| Function | Line | What it does |
|---|---|---|
| `canonicalDiscipline(value)` | 6 | Maps department aliases to canonical names: st/civil/structural to `Civil`, elec/electrical to `ELECT`, mep/mechanical to `MECH`, sur/survey to `SURV`; anything else upper-cased. |
| `disciplineLabel(value)` | 15 | Display label: "Civil (ST)", "Electrical (ELEC)", "Mechanical (MEP)", "Survey (SUR)", or the canonical name, or "Unassigned". |
| `requestTypeOf(item)` | 23 | Older type rule where revisions are their own `REVISION` type. |
| `rowsInProjectTypeSection(items, project, type)` | 30 | Records of one project and type (older Copy All scope). |
| `groupDcSections(items)` | 35 | Older Project > Type > Discipline grouping. No page uses it today; the tests in `backend/test/clipboard.test.js` and `serial-ordering.test.js` still do. |

## Notes and gotchas

- **Type off, records kept.** When Admin → Settings turns a type off, the page still lists, copies, exports and archives its records; only `DcRequestForm` is hidden (`typeEnabled`) and the server refuses creation with 403 `DOCUMENT_TYPE_DISABLED`.
- **Completing records.** Downloading the Word file marks an IR/CPR/TR done on the server; only revisions have a **Complete** button.
- **Copy on revision rows** is disabled per row, but Copy All works on a revision table.
- **CPR has no reference drawings**: the button is hidden and the server refuses with 400.
- **No paging, by design**: `pageSize=all`. Large queues load at once; the server caps a bulk action at 2,000 ids (`GROUP_ACTION_MAX_IDS`).
- **Separate tables for revisions**: nobody passes `mergeKinds` today, so IR/CPR/TR pages show a normal table and a revision table per group, even though a comment in `dcGroups.js:25` says those pages use the merged kind.
- **Timezone**: dates are shown and copied in Africa/Cairo (`displayTimestamp`, `copyDate`).
- **Clipboard on HTTP**: the fallback copy path exists because the office server runs on a plain-HTTP intranet address.
