---
title: Shop Drawings Screen
kind: frontend
project: ContechDC
summary: The document controller's shop drawing (SD) register, which is currently hidden from routing and navigation: how it loads, filters, groups and acts on shop drawings.
files: [src/pages/DCShopDrawingsPage.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/dc/shopdrawings` (commented out in `src/App.jsx:228-237`) | `dc`, `admin` when enabled | `src/pages/DCShopDrawingsPage.jsx` | 382 | `GET /api/shopdrawings/all`, `GET /api/projects`, `POST /api/shopdrawings/generate-word`, `POST /api/shopdrawings/mark-done`, `POST /api/archive`, `POST /api/unarchive`, `POST /api/shopdrawings/delete`, `POST /api/update-action`, `POST /api/copy/group`, `POST /api/archive/group` |

> **Note:** Shop drawings are "hidden per request". The lazy import (`src/App.jsx:18`), the route, and the SD entry in `DC_NAV` (`src/utils/dcNav.js:9`) are all commented out, and the admin dashboard hides its SD counters. The page still builds and is kept so SD can be restored by uncommenting those lines. The backend SD endpoints stay live.

A **shop drawing** (SD) is a contractor drawing an engineer submits for review. It has an `sdNo`, a subject, a general type (the prototype types it covers), a list of sheets with their own revisions, and a review **action** code A to D set by document control. SD records live in the `shopdrawings` collection, not in `irs`.

## What the user sees and does

The page uses the same direction-C shell as the IR/CPR/TR workspace (`dwc` classes):

1. Title "Shop drawings", a subtitle explaining that Copy All and Archive All act on one table, and **Refresh**.
2. Four counters over all loaded drawings: Total, Pending, Completed, Archived.
3. Filters: search (number, subject, project, person), project, department, status (Active only, Pending, Completed, Archived, All records) and **Reset filters**.
4. Grouped tables via `DcGroupedTables`: type SD, then project, then department. Columns: SD number, Revision (the sheet revisions), Subject with references, General type, Sheets (expandable list), Submitted, Status, Actions.
5. Row actions: **Word**, **Copy**, **Archive** or **Restore**, **Delete** (permanent), and an **Action** select A to D for active records.
6. Table actions: Copy All and Archive All (Archive All hidden while the status filter is "Archived").

States: loading indicator on the first load, an error box with **Try again**, two empty states ("No shop drawings yet" or "No shop drawings match these filters") and a footer "x of y records".

## Diagrams

```mermaid Component tree of the shop drawings page
flowchart TD
  page["DCShopDrawingsPage"] --> header["AppHeader (current sd)"]
  page --> stats["Stat x4"]
  page --> grouped["DcGroupedTables"]
  grouped --> row["renderRow per drawing"]
  row --> sheets["SheetsCell"]
  row --> refs["DocumentReferences"]
  page --> hook["useGroupActions"]
  hook --> dialog["ArchiveGroupDialog"]
```

```mermaid Word download also completes the drawing
sequenceDiagram
  actor DC as Document controller
  participant Page as DCShopDrawingsPage
  participant API as Server
  DC->>Page: click Word
  Page->>API: POST /api/shopdrawings/generate-word
  API-->>Page: docx blob
  Page->>DC: browser downloads sdNo.docx
  Page->>API: POST /api/shopdrawings/mark-done (only if pending and active)
  Page->>API: GET /api/shopdrawings/all
  API-->>Page: fresh list
```

```mermaid Lifecycle of a shop drawing on this page
stateDiagram-v2
  [*] --> Pending: engineer submits
  Pending --> Completed: Word downloaded
  Pending --> Archived: Archive
  Completed --> Archived: Archive or Archive All
  Archived --> Pending: Restore (if not done)
  Archived --> Completed: Restore (if done)
  Pending --> [*]: Delete
  Completed --> [*]: Delete
  Archived --> [*]: Delete
```

## How it works

1. **Load.** On mount `loadAll` fetches every shop drawing, archived ones included (`GET /api/shopdrawings/all`), and the project names in parallel. A failing project request is ignored (the select is just empty); a failing drawing request shows the error box.
2. **Filter in the browser.** Unlike the IR/CPR/TR workspace, filtering is client-side (`filtered` memo). The search matches `sdNo`, `subject`, `project` and `user`. The department filter accepts the record's `department` or `deptAbbr`. The status filter defaults to "Active only".
3. **Group.** `DcGroupedTables` groups the filtered rows; `groupTypeOf` returns SD for every record with an `sdNo`, and `recordKindOf` treats all shop drawings as `normal`, so each project/department has one table and no revision sub-table.
4. **Row actions** go through `runRow`, which allows one row action at a time on the whole page (a single `rowLock` ref and a single `busy` id).
5. **Word** downloads the generated `.docx`, then marks the drawing done if it was pending and active, then reloads the list. **Archive** and **Restore** call the shared `/archive` and `/unarchive` endpoints with `collection: "shopdrawings"`. **Delete** removes the record permanently after a `window.confirm`. **Action** posts the chosen code to `/update-action`.
6. **Table actions** use `useGroupActions` exactly as on the IR/CPR/TR pages; after an archive the list reloads (`refreshList`). The server checks that every id belongs to SD, that project and department; see the DC workspace PDF for the one-table guarantee.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/shopdrawings/all` | `loadShopDrawings` | All drawings, archived included | none | `shopdrawings` |
| `GET /api/projects` | `loadAll` | Project select options | none | keys of `projects` |
| `POST /api/shopdrawings/generate-word` | `downloadWord` | Word document of one drawing | `uniqueId`, `downloadedBy` | `.docx` blob |
| `POST /api/shopdrawings/mark-done` | `downloadWord` | Complete the drawing after download | `uniqueId`, `downloadedBy` | success only |
| `POST /api/archive` | `archiveOne` | Archive one drawing | `uniqueId`, `collection` | success only |
| `POST /api/unarchive` | `restoreOne` | Restore one drawing | `uniqueId`, `collection` | success only |
| `POST /api/shopdrawings/delete` | `deleteOne` | Permanent delete | `uniqueId` | success only |
| `POST /api/update-action` | `setAction` | Set review action A to D | `uniqueId`, `collection`, `action`, `updatedBy` | success only |
| `POST /api/copy/group`, `POST /api/archive/group` | `useGroupActions` | Copy All, Archive All for one table | table payload | records, counts |

## Files

| File | Lines | Role |
|---|---|---|
| `src/pages/DCShopDrawingsPage.jsx` | 382 | The whole SD register screen, with its small helper components |

## Functions reference {.page-break}

#### src/pages/DCShopDrawingsPage.jsx

Module constants: `DEPARTMENTS` (value and label of the five disciplines), `STATUS_FILTERS`, `COLUMNS`.

| Function | Line | What it does |
|---|---|---|
| `idOf(sd)` | 39 | The record id: `uniqueId` or `id`. |
| `generalType(sd)` | 42 | The drawing's general type from mixed old and new data: `protoTypesText`, else the `protoTypes` list as "Type (level), ...", else `protoType`, else a dash. Also used as the copied "type" column. |
| `statusOf(sd)` | 50 | Label and tone: Archived, Completed or Pending. |
| `Stat({ label, value, tone })` | 56 | One counter of the summary strip. |

### `SheetsCell({ sd })`
`src/pages/DCShopDrawingsPage.jsx:66` · component · not exported

Shows "n sheets" as a toggle button (`aria-expanded`); when open, lists each sheet's number (or abbreviation, or "Sheet n"), title and revision. Shows "No sheets" when the drawing has none.

| Prop | Type | Meaning |
|---|---|---|
| `sd` | object | The shop drawing; reads `sheets` |

### `DCShopDrawingsPage()`
`src/pages/DCShopDrawingsPage.jsx:91` · component · exported (default) · calls the SD endpoints listed above

The SD register. Holds `shopDrawings`, `projects`, `loading`, `error`, `busy` (the id of the row being worked on) and `filters`; derives `filtered`, `summary` and `filtersActive` with `useMemo`/plain expressions; renders the grouped tables and the archive dialog from `useGroupActions`.

**Side effects:** network calls, file downloads, clipboard writes, toasts, `window.confirm` prompts.
**Calls:** `useGroupActions`, `DcGroupedTables`, `copyRow`, `displayTimestamp`, `revisionLabel`, `readStoredUser`.

```jsx src/pages/DCShopDrawingsPage.jsx:156-161
const runRow = async (sd, task) => {
  if (rowLock.current) return;
  rowLock.current = true;
  setBusy(idOf(sd));
  try { await task(); } finally { rowLock.current = false; setBusy(""); }
};
```

This is stricter than `withBusy` in the IR/CPR/TR workspace: there, different rows can work in parallel; here a click on any row is ignored while another row's action runs (only that row's buttons look disabled).

**Inner functions of `DCShopDrawingsPage`**

| Function | Line | What it does |
|---|---|---|
| `loadShopDrawings` | 102 | Fetches `/shopdrawings/all` and stores the list; throws the server error. |
| `loadAll` | 109 | Sets loading, loads drawings and projects in parallel, records an error message. Used on mount, by Refresh and by Try again. |
| `refreshList` | 127 | Reloads only the drawings and turns a failure into an error toast; passed to `useGroupActions` as `onArchived`. |
| `setFilter` | 130 | Sets one filter key. |
| `runRow` | 156 | One row action at a time (see excerpt). |
| `post` | 163 | JSON POST helper that throws the server error or the given fallback text. |
| `copyOne` | 175 | Copies one Excel row, passing `generalType` as the location type column. |
| `downloadWord` | 184 | Downloads the Word file, marks a pending active drawing done, reloads. |
| `archiveOne` | 212 | Confirms, archives one drawing, reloads. |
| `restoreOne` | 223 | Confirms, restores an archived drawing, reloads. |
| `deleteOne` | 234 | Confirms "cannot be undone", deletes permanently, reloads. |
| `setAction` | 245 | Saves the review action code A to D. |
| `renderRow` | 253 | Builds the `<tr>` for one drawing, including the action select for active records. |

## Notes and gotchas

- **Dormant screen.** No route renders this page today; `AppHeader current="sd"` matches no navigation item. Treat changes here as untested until SD is restored.
- **Permanent delete exists here and only here** among DC screens. The server endpoint `POST /api/shopdrawings/delete` hard-deletes the record (`deleteItem`), so it is reachable by any `dc` user through the API even while the page is hidden.
- **Department filter does not canonicalise.** It compares the raw `department`/`deptAbbr` with the select value, while the grouping canonicalises aliases (ST to Civil), so a legacy "ST" drawing appears in the Civil table but disappears when "Civil" is selected.
- **Word errors** show a generic message; the server's error text is not read (`DCShopDrawingsPage.jsx:192`).
- **Attribution from the browser**: `downloadedBy` and `updatedBy` come from browser storage (`readStoredUser`), not from the server session.
