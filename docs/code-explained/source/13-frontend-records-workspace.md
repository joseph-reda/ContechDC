---
title: Records Workspace (My Records, Queue, Revision, Archive)
kind: frontend
project: ContechDC
summary: One configurable list screen that serves the engineer's "My records" page and the document controller's queue, revision register and archive, with its filters, grouped tables and row actions.
files: [src/records/records-workspace.jsx, src/records/combobox.jsx]
---

## At a glance

| Route(s) | Mode | Who uses it | Main file | API endpoints called |
|---|---|---|---|---|
| `/engineer-records` | `mine` | `engineer`, `head` | `src/records/records-workspace.jsx` (907 lines) | `GET /api/engineer/records/page`, `GET /api/session` |
| `/dc/all` (also where `/dc` and a DC user's `/` redirect) | `queue` | `dc`, `admin` | same | `GET /api/dc/queue`, row and group actions |
| `/dc/revision` | `revision` | `dc`, `admin` | same | `GET /api/dc/queue?kind=revision`, row and group actions |
| `/dc-archive` | `archive` | `dc`, `admin` | same | `GET /api/archive/dc`, `POST /api/update-action`, `POST /api/unarchive` |
| `/design/c/records`, `/design/c/queue`, `/design/c/archive` | same modes | design preview routes | same | same |

`src/App.jsx` lazy-loads the component and wraps every route in `ProtectedRoute` with the roles above. The filter dropdowns use `Combobox` from `src/records/combobox.jsx`, which is also used by the reports page.

## What the user sees and does

The screen is one component, `RecordsWorkspace`, driven by a `mode` prop. A table of settings, `MODES` (`records-workspace.jsx:28-90`), decides the title, the endpoint, which columns appear, and which actions are allowed:

| Mode | Title | Endpoint | Layout | Row actions |
|---|---|---|---|---|
| `mine` | My records | `/engineer/records/page` | one flat table, 25 rows per page, sortable | none (action shown read-only) |
| `queue` | Document control queue | `/dc/queue` | grouped tables, all rows | Copy, Word, Complete (revisions), Archive |
| `revision` | Revision register | `/dc/queue` with `kind=revision` | grouped tables, all rows | Copy, Word, Complete |
| `archive` | Archived records | `/archive/dc` | grouped tables, all rows, sortable, fewer columns | action select (A to D), Restore, Copy, Word |

Every mode shows:

1. A header (`AppHeader`), a title and a subtitle. In `mine` mode a line names the engineer's discipline and its record count (`scope`).
2. Four summary tiles: Records, Pending, Completed, Archived (from the server's `summary`).
3. A filter panel: a search box, comboboxes for type, project, discipline, location, status, description (and action in the archive), and a date range. The record count, a sort toggle (sortable modes), "Copy visible rows" (only for a paged DC list, which no current mode is), and "Reset filters".
4. The records: grouped tables per type, project and department (`DcGroupedTables`) in DC modes, or one paged table in `mine` mode. Grouped tables offer **Copy all** and **Archive all** per table through `useGroupActions`.

States: skeleton rows or "Loading records…" while loading; "No records match these filters" with a Clear filters button when empty; a sign-in notice on 401/403; an error notice with **Try again** on other failures. Short messages appear in a toast that hides itself after 4.2 seconds.

## Diagrams

```mermaid Component tree of the records workspace
flowchart TD
  routes["App.jsx routes"] --> guard["ProtectedRoute"]
  guard --> ws["RecordsWorkspace (mode)"]
  ws --> header["AppHeader"]
  ws --> cb["Combobox filters"]
  ws --> grouped["DcGroupedTables (DC modes)"]
  ws --> flat["Flat paged table (mine)"]
  grouped --> row["renderRow"]
  flat --> row
  row --> refs["DocumentReferences"]
  ws --> ga["useGroupActions (Copy all, Archive all dialog)"]
  ws --> clip["excelClipboardService copyRow"]
```

```mermaid Loading the list after a filter change
sequenceDiagram
  actor User
  participant WS as RecordsWorkspace
  participant API as Node API
  User->>WS: types in search or picks a filter
  WS->>WS: setFilter resets page to 1
  WS->>WS: load is recreated, 260 ms timer starts
  WS->>WS: previous request aborted
  WS->>API: GET endpoint with filters, page, pageSize
  alt 401 or 403
    API-->>WS: refused
    WS->>WS: authError, show sign-in notice
  else OK
    API-->>WS: rows, total, summary, filters, scope
    WS->>WS: set rows, meta, summary, options
  end
```

```mermaid Life of a record as seen from the DC modes
stateDiagram-v2
  [*] --> Pending: engineer submits
  Pending --> Completed: Word downloaded or Complete clicked
  Pending --> Archived: Archive or Archive all
  Completed --> Archived: Archive or Archive all
  Archived --> Pending: Restore (archive mode)
```

## How it works

1. **Mode configuration.** `config = MODES[mode] || MODES.mine`. Flags such as `grouped`, `sortable`, `withAction`, `withRowActions`, `withRestore`, `showPeople` and `readonlyAction` switch parts of the UI on and off; the `columns` memo (`:412-446`) builds the header list from them, and in archive mode drops the columns listed in `ARCHIVE_HIDDEN_COLUMNS` because the group headers already show type, project and department.
2. **Session.** On mount the component reads `GET /api/session` to know the user name; it is only used as `downloadedBy` when a revision is completed.
3. **Loading** (`load`, `:196-240`). Builds the query from the non-empty filters, adds `includeArchived=true` in `mine` mode, `sort` when the server sorts (`mine` only), the mode's `fixedParams`, and paging: grouped modes ask for `page=1&pageSize=all` because group actions must see whole groups. The previous request is aborted through `abortRef`. An effect calls `load` 260 ms after the last change (`:242-245`), which debounces typing in the search box.
4. **Sorting.** `sortOrder` (newest or oldest first by creation date) is kept for the visit only. In `mine` mode it goes to the server so every page agrees; in archive mode it is passed to `DcGroupedTables`, which re-orders rows on screen. Queue and revision modes are always ordered by serial number.
5. **Row actions.** Each action sets `savingId` to disable that row's buttons, calls the API, then updates `rows` locally instead of reloading: archive and restore remove the row and decrement `meta.total`; complete sets `isDone`; a new action letter replaces `action`. Word download reloads the list afterwards because the server marks the record as downloaded.
6. **Group actions.** `useGroupActions` supplies `copyAll` and `requestArchive` (with its confirmation `dialog`) to `DcGroupedTables`; after a group archive it calls `load`.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/session` | mount effect | current user | none | `user.username` |
| `GET /api/engineer/records/page` | `load` (`mine`) | discipline records, paged | query: filters, `includeArchived`, `sort`, `page`, `pageSize` | `records`, `total`, `totalPages`, `summary`, `filters`, `scope` |
| `GET /api/dc/queue` | `load` (`queue`, `revision`) | active documents (no SD) | query: filters, `kind=revision` for the register, `pageSize=all` | `items`, `summary`, `filters` |
| `GET /api/archive/dc` | `load` (`archive`) | archived documents | query: filters, `pageSize=all` | `archive`, `summary`, `filters` |
| `POST /api/update-action` | `updateAction` | set action A, B, C or D | `{ collection, action, uniqueId }` | success only; row updated locally |
| `POST /api/unarchive` | `restore` | restore an archived record | `{ collection, uniqueId }` | success only; row removed locally |
| `POST /api/dc/documents/:id/word` | `downloadWord` | generate the Word file | `{}` | `.docx` blob, `x-contech-template` header for the toast |
| `POST /api/archive` | `archiveItem` | archive one record | `{ uniqueId, collection, role }` | success only; row removed locally |
| `POST /api/{collection}/mark-done` | `completeItem` | mark a revision complete | `{ uniqueId, downloadedBy }` | success only; row marked done |

The group actions (`Copy all`, `Archive all`) call their own endpoints through `src/archiveService.js`; they are described in the DC workspace section.

## Files

| File | Lines | Role |
|---|---|---|
| `src/records/records-workspace.jsx` | 907 | the screen: mode table, data helpers, loading, filters, row actions, both table layouts |
| `src/records/combobox.jsx` | 195 | filter dropdown with a search box, keyboard support and optional free-text value |

## Functions reference {.page-break}

#### src/records/records-workspace.jsx

Small pure helpers that read a record object. They tolerate the different shapes of IR, CPR, TR, revision and shop-drawing records.

| Function | Line | What it does |
|---|---|---|
| `statusOf(item)` | 114 | Returns `{ label, tone }`: Archived when `isArchived`, Completed when `isDone`, otherwise Pending. |
| `typeOf(item)` | 120 | `REVISION` for revisions, `SD` when `sdNo` is set, otherwise `requestType` (or CPR/IR from `isCPR`) upper-cased. Used for the clipboard `locationType`. |
| `shownType(item)` | 127 | The Type column: `baseType` when present (a revision shows the type it revises), else `typeOf`. |
| `numberFor(item)` | 131 | First of `irNo`, `revNo`, `sdNo`, `displayNumber`, `uniqueId`, `id`, or a dash. |
| `dateFor(item, mode)` | 135 | Archive mode: `archivedAt`, then `sentAt`, then `createdAt`. Other modes: `sentAt`, `createdAt`, `receivedDate`. |
| `shortDate(value)` | 140 | Formats a date as `05 Dec 2026` (`en-GB`); an unparsable value shows its first 10 characters; empty shows a dash. |
| `attachmentsOf(item)` | 148 | Unique attachment texts from every array in `item.tags` plus the older `item.attachments`. |
| `referencesOf(item)` | 155 | The `refDrawings` array as strings, empty values removed. |

### `RecordsWorkspace({ mode })`
`src/records/records-workspace.jsx:159` · React component · default export · calls the endpoints in the API calls table

The single list screen behind four routes. It owns the filters, paging, sort order, loaded rows, summary, filter options, toast and per-row busy state, and renders either grouped tables or one paged table.

| Prop | Type | Meaning |
|---|---|---|
| `mode` | `"mine"` \| `"queue"` \| `"revision"` \| `"archive"` | picks an entry of `MODES`; unknown values fall back to `mine` |

**Returns:** JSX.
**Side effects:** network calls, a debounce timer, an abort controller, a toast timer, file download through a temporary `<a>` element, clipboard writes.
**Calls:** `Combobox`, `DcGroupedTables`, `useGroupActions`, `DocumentReferences`, `copyRow`, `copyAllRows`, `documentFileBase`, `decodeTemplateHeader`, `isCompletedDocument`, `revisionLabel`, `revisionNumberName`, `withBase`.

```jsx src/records/records-workspace.jsx:208-213
if (mode === "mine") params.set("includeArchived", "true");
if (serverSort) params.set("sort", serverSort);
for (const [key, value] of Object.entries(config.fixedParams || {})) params.set(key, value);
// Grouped tables hold whole groups, so those screens are never paged.
params.set("page", config.grouped ? "1" : String(page));
params.set("pageSize", config.grouped ? "all" : String(PAGE_SIZE));
```

`pageSize=all` matters because **Copy all** and **Archive all** must act on every record of a type, project and department group; a paged list would silently act on a partial group. The server's `pageSizeFrom` has no cap for `all` for the same reason.

**Inner functions of `RecordsWorkspace`**

| Function | Line | What it does |
|---|---|---|
| `load` | 196 | `useCallback`: aborts the previous request, builds the query, fetches the mode's endpoint, and stores rows, meta, summary, filter options and scope; sets `authError` on 401/403. |
| `setFilter` | 249 | Curried setter `setFilter(key)(value)`: resets to page 1 and stores one filter value. |
| `toggleSortOrder` | 254 | Switches newest/oldest first and resets to page 1. |
| `resetFilters` | 259 | Restores `EMPTY_FILTERS` and page 1. |
| `updateAction` | 264 | `POST /api/update-action` with the chosen letter; updates the row on success, toasts on failure. |
| `restore` | 283 | `POST /api/unarchive`; removes the row and decrements the total. |
| `notify` | 303 | Shows the toast with a tone and hides it after 4.2 s. |
| `downloadWord` | 310 | `POST /api/dc/documents/:id/word`, saves the blob as `{documentFileBase}.docx`, names the template used in the toast, then reloads. |
| `archiveItem` | 343 | `POST /api/archive` for one record; removes the row. |
| `completeItem` | 364 | `POST /api/{collection}/mark-done`; marks the row done. Offered for revisions that are not done. |
| `copyOne` | 389 | Copies one row for Excel through `copyRow`. |
| `copyVisible` | 398 | Copies all loaded non-revision rows through `copyAllRows`; shown only for a paged DC list. |
| `renderRow` | 448 | Renders one `<tr>`: the engineer layout (document, revision, location, description, attachments and references, downloaded/archived, action) or the DC layout driven by the mode flags. Completed rows get the `row-done` class. |

Inline handlers also dismiss the toast (`:677`) and move between pages (`:888`, `:894`).

#### src/records/combobox.jsx

### `Combobox({ label, value, options, onChange, placeholder, allowCustom, customLabel, id })`
`src/records/combobox.jsx:9` · React component · named export

A filter dropdown. A trigger button shows the current value or the placeholder; opening it shows a search box and a list that narrows as the user types. The first list entry is always the placeholder ("All types", "Any location"…), which clears the filter. With `allowCustom`, a typed text that matches no option is offered first as `Contains "text"` (or the `customLabel` given), so the user can filter by free text. A small × button next to the trigger clears the value.

| Prop | Type | Meaning |
|---|---|---|
| `label` | string | visible label and ARIA names |
| `value` | string | current filter value (controlled) |
| `options` | string array | choices; matched case-insensitively |
| `onChange` | function | receives the chosen value, or `""` to clear |
| `placeholder` | string | text of the "no filter" choice, default `"All"` |
| `allowCustom` | boolean | allow a free-text value |
| `customLabel` | string | prefix of the free-text choice, default `"Use"` |
| `id` | string | optional id for the trigger; otherwise generated with `useId` |

**Returns:** JSX.
**Side effects:** while open, a document `mousedown` listener closes it on outside clicks; opening focuses the search box on the next animation frame; choosing returns focus to the trigger.

**Inner functions of `Combobox`**

| Function | Line | What it does |
|---|---|---|
| `onPointerDown` | 40 | Document listener: closes the popup when the click is outside the root element. |
| `choose` | 55 | Applies the option at an index (the typed text when it is the custom entry), closes the popup and refocuses the trigger. |
| `onListKeyDown` | 64 | Arrow keys move the active option, Enter chooses it, Escape closes and refocuses, Tab closes. |

## Notes and gotchas

- **Two dropdown components.** This screen uses `Combobox`; the engineer form uses `SearchableInput`. They behave differently (button trigger with a search box versus a typing input; free text allowed versus not; `mousedown` versus `pointerdown`). Keep this in mind when fixing a dropdown bug.
- **Local updates.** After archive, restore, complete or an action change, the row is updated locally, but the summary tiles are not recalculated until the next load.
- **Action C.** Choosing action C on an IR in the archive makes the server create a revision; the page only updates the action letter, so the new revision appears in the revision register on its next load.
- **Error messages.** Row actions show fixed messages such as "Action could not be saved." and do not read the server's error text.
- **Single-row archive** in the queue has no confirmation, unlike **Archive all**, which opens a dialog. Archived rows can be restored from the archive.
- **SD is hidden.** `TYPE_OPTIONS` leaves out `SD`, and `/api/dc/queue` drops SD records on the server.
- **Free-text filters.** Location and description accept any text (`allowCustom`); the server applies them as filters through `filterDocuments`.
