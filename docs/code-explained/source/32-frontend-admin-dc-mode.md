---
title: "Admin: DC Mode Tab"
kind: frontend
project: ContechDC
summary: How the administrator's "DC Workspace" tab lists, filters, approves, archives, deletes, renumbers and exports every IR, CPR, TR and revision record.
files: [src/components/admin/DCModeTab.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/admin#dc` (tab "DC Workspace" of `SuperAdminPanel`) | `admin` only | `src/components/admin/DCModeTab.jsx` | 1,811 | `GET /api/irs`, `/api/revs`, `/api/shopdrawings` (and their `/all` variants), `GET /api/projects`, `POST /api/{irs,revs,shopdrawings}/mark-done`, `POST /api/{...}/delete`, `POST /api/archive`, `POST /api/unarchive`, `POST /api/update-action`, `POST /api/irs/update-ir-number`, `POST /api/generate-word`, `POST /api/shopdrawings/generate-word`, `POST /api/dc/documents/:id/references`, plus the group copy/archive endpoints through `useGroupActions` |

**Where it is shown.** `src/App.jsx:126-133` mounts `SuperAdminPanel` at `/admin` behind `ProtectedRoute allowedRoles={["admin"]}`; admins also land on `SuperAdminPanel` from `/` and from any unknown path (`src/App.jsx:284-319`). `SuperAdminPanel` declares its tabs in a `TABS` array (`src/pages/SuperAdminPanel.jsx:20-27`); this component is the last entry, `{ id: "dc", label: "DC Workspace", component: DCModeTab }` (line 26). The active tab comes from the URL hash, so the tab is reached at `/admin#dc` (lines 49-50, 85). The panel renders it as `<ActiveComponent />` with **no props** (line 127), which matters because `DCModeTab` expects a `user` prop (see Notes).

This tab is an older, admin-side copy of the document controller's workspace. The live DC screens (`/dc/*`, built on `src/components/dc/DcWorkspacePage.jsx` and `src/records/`) are explained in their own PDFs; this one only shares their grouped tables (`DcGroupedTables`), the Copy All / Archive All hook (`useGroupActions`) and the drawing-references cell (`DocumentReferences`).

## What the user sees and does

The administrator sees a heading "Document Controller Mode", a **Refresh Data** button and a badge with the user name, then three view tabs with counts:

- **Pending**: records that are neither done nor archived.
- **Archive**: archived records.
- **All**: every record returned by the `/all` endpoints.

Below come three statistic cards (Pending, Completed, Archived; a fourth Shop Drawings card is commented out), a filter bar (search, project, department, type, status in the All view only, sort field and direction), a row of removable "active filter" chips, and finally the records. Records are drawn by `DcGroupedTables`, which groups them by type, then department, then project and gives each table its own Copy All and (outside the Archive view) Archive All buttons.

Each row offers: details (eye icon), edit drawing references (paper clip, IR/TR only), download Word, update serial number (not for revisions, shop drawings or archived rows), approve (pending rows), archive or restore, delete permanently, and an A/B/C/D consultant **action** selector.

States: a spinner while the first load runs (`loading && currentData.length === 0`), an empty state "No items found" with a Clear Filters button, toasts for success, warning and error, and three modal dialogs (details, update serial number, edit drawing references), each with a keyboard focus trap.

## Diagrams

```mermaid Component tree of the DC Mode tab
flowchart TD
  panel["SuperAdminPanel (/admin#dc)"] --> tab["DCModeTab"]
  tab --> filters["Filter bar and active-filter chips"]
  tab --> grouped["DcGroupedTables (shared)"]
  grouped --> row["renderItemRow (one tr per record)"]
  row --> refs["DocumentReferences (shared)"]
  tab --> hook["useGroupActions (Copy All / Archive All)"]
  hook --> archDlg["archive confirmation dialog"]
  tab --> details["Details dialog"]
  tab --> serial["Update IR Number dialog"]
  tab --> refEdit["Edit Ref Drawings dialog"]
  tab -.-> dead["RevisionChip, AdminTableRow, ProjectSection (defined, never rendered)"]
```

```mermaid Data flow of a row action (archive, approve, delete, action, serial)
sequenceDiagram
  actor Admin
  participant Row as renderItemRow button
  participant Tab as DCModeTab handler
  participant API as Node API
  participant DB as SQLite items
  Admin->>Row: click action
  Row->>Tab: handleArchive(item) for example
  Tab->>Admin: window.confirm
  Admin-->>Tab: OK
  Tab->>API: POST /api/archive with uniqueId and collection
  API->>DB: set isArchived on the record
  API-->>Tab: 200 success
  Tab->>Tab: showToast then loadAllData
  Tab->>API: 10 GET requests (irs, revs, shopdrawings x3, projects)
  API-->>Tab: lists
  Tab-->>Admin: re-render tables and counts
```

```mermaid Lifecycle of a record as this tab changes it
stateDiagram-v2
  [*] --> Pending : engineer submits
  Pending --> Completed : Approve or Word download (mark-done)
  Pending --> Archived : Archive
  Completed --> Archived : Archive
  Archived --> Pending : Restore (when isDone was false)
  Archived --> Completed : Restore (when isDone was true)
  Pending --> [*] : Delete (permanent)
  Completed --> [*] : Delete (permanent)
  Archived --> [*] : Delete (permanent)
```

## How it works

1. **Mount.** `useEffect` at line 571 calls `loadAllData()` once. That runs four loaders in parallel: `loadPendingData`, `loadArchiveData`, `loadAllIRsData` and `loadProjects`. The first three each fetch three collections (`irs`, `revs`, `shopdrawings`), so one refresh costs ten requests, and the `/all` endpoints are fetched twice (once for the archive view and once for the all view).
2. **Nine lists in state.** The results go into nine arrays (`pendingIRs`, `pendingRevisions`, `pendingSD`, `archiveIRs`, ... `allSD`, lines 506-514). Pending lists are filtered client-side to `!isDone && !isArchived`; archive lists to `isArchived`.
3. **Statistics.** `stats` (`useMemo`, line 677) counts the pending and archive arrays by project, department and status. See the Notes for why "Completed" is always 0.
4. **Current view.** `currentData` (line 715) concatenates the three arrays for the active view.
5. **Filtering and sorting.** `filteredData` (line 728) applies, in order: free-text search over number, project, user, subject and description; project; department (matches `department` or `deptAbbr`); status (only in the All view); type (IR, CPR, TR compare `requestType`; REV keeps revisions; SD keeps shop drawings); then sorts by date, number, project or user.
6. **Rendering.** `DcGroupedTables` receives `filteredData`, the column names and `renderItemRow`, and splits the records into one table per type, department and project. It also receives `copyAll` and `requestArchive` from `useGroupActions`, so the group buttons act only on records that share type, department and project (the cross-cutting rule in `CLAUDE.md`).
7. **Row actions.** Every handler follows the same pattern: optional `window.confirm`, `setSaving(true)`, a `POST`, a toast, then `loadAllData()` to reload everything. The collection is derived from the record: `isRevision` means `revs`, `sdNo` means `shopdrawings`, otherwise `irs`.
8. **Word download.** `handleDownloadWord` posts the whole record to `/api/generate-word` (or the SD endpoint), saves the returned blob as `{documentFileBase(item)}.docx`, and then, if the record is still pending, calls `handleApprove`, which asks a second confirmation and marks it done.
9. **Serial number change.** The Update IR Number dialog takes a new serial, validates that it is a positive safe integer, and posts it to `/api/irs/update-ir-number`. The server enforces the serial rules (no duplicates in scope, counter raised, never lowered); a refusal is shown with the server's own message, and a `duplicateSerialRequests` warning is shown as an amber toast.
10. **Drawing references.** The paper-clip button opens a textarea with one reference per line. Saving splits on new lines, commas and semicolons and posts the list to `/api/dc/documents/:id/references`; the server normalises and limits it.
11. **Dialogs and focus.** Two effects (lines 1016 and 1049) trap Tab and Shift+Tab inside the open dialog, close it on Escape, focus the first control on open and return focus to the trigger on close.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/irs`, `/api/revs`, `/api/shopdrawings` | `loadPendingData` | active records | none | pending lists (filtered again client-side) |
| `GET /api/irs/all`, `/api/revs/all`, `/api/shopdrawings/all` | `loadArchiveData`, `loadAllIRsData` | every record including archived | none | archive lists and all lists |
| `GET /api/projects` | `loadProjects` | project names for the filter | none | `Object.keys(data.projects)` |
| `POST /api/{irs,revs,shopdrawings}/mark-done` | `handleApprove` | mark a record done | `uniqueId`, `downloadedBy` | status only, then reload |
| `POST /api/archive` | `handleArchive` | archive one record | `uniqueId`, `collection` | status only, then reload |
| `POST /api/unarchive` | `handleUnarchive` | restore one record | `uniqueId`, `collection` | status only, then reload |
| `POST /api/{irs,revs,shopdrawings}/delete` | `handleDelete` | permanent delete | `uniqueId` | status only, then reload |
| `POST /api/generate-word` | `handleDownloadWord` | build the Word file | the record plus `requestType`, `downloadedBy` (and CPR fields) | `.docx` blob |
| `POST /api/shopdrawings/generate-word` | `handleDownloadWord` | Word file for a shop drawing | `uniqueId`, `downloadedBy` | `.docx` blob |
| `POST /api/dc/documents/:id/references` | `handleSaveReferences` | save drawing references | `refDrawings` array | error message or success, then reload |
| `POST /api/update-action` | `handleUpdateAction` | set consultant action A to D | `uniqueId`, `collection`, `action`, `updatedBy` | status only; action C also makes the server create a revision |
| `POST /api/irs/update-ir-number` | `handleUpdateIRNumber` | change the serial | `uniqueId`, `irNo`, `newSerial`, `project`, `department`, `requestType` | `duplicateSerialRequests` warning or error text |
| group copy / archive endpoints | `useGroupActions` (`copyAll`, `requestArchive`) | Copy All / Archive All for one table | built in `src/archiveService.js` | toast, reload through `onArchived` |

## Files

| File | Lines | Role |
|---|---|---|
| `src/components/admin/DCModeTab.jsx` | 1,811 | Constants (lines 15-45), three helpers (50-77), three unused memo components (82-485), and the `DCModeTab` component with all state, loaders, handlers, render helper and dialogs (495-1810). |

## Functions reference {.page-break}

#### src/components/admin/DCModeTab.jsx

The file starts with four constant tables: `DEPARTMENTS` (value, label, emoji icon and Tailwind colour per discipline: `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`), `STATUS_OPTIONS`, `TYPE_OPTIONS` (All, IR, CPR, TR, REV; SD is commented out "per request") and `SORT_OPTIONS`.

| Function | Line | What it does |
|---|---|---|
| `getDeptInfo(dept)` | 50 | Looks up a discipline in `DEPARTMENTS`; unknown values get a grey badge whose label is the raw value. |
| `getStatusInfo(item)` | 57 | Returns label, colour and icon: Archived if `isArchived`, Completed if `isDone`, otherwise Pending. Archived wins over Completed. |
| `formatDate(dateString)` | 63 | Formats a date as `dd Mon yyyy, hh:mm` with `Intl.DateTimeFormat("en-GB")`; returns an em dash for empty input. The `catch` is mostly unreachable: an invalid date makes `format` throw a `RangeError`, which is caught and the raw string returned. |

### `RevisionChip({ rev, onMarkDone, onArchive })`
`src/components/admin/DCModeTab.jsx:82` · `memo` component · not exported · **not rendered anywhere**

A card for one revision: type badge (CPR REV in green or IR REV in amber), the display number `REV-IR-{n}` or `REV-CPR-{n}` built from `revisionOf(rev)` (the engineer's IR revision number, never the serial), project, department, user, note, time, and Mark Done / Archive buttons. It is only used by `ProjectSection`, which itself is never rendered, so this is dead code.

| Prop | Type | Meaning |
|---|---|---|
| `rev` | object | revision record from `/api/revs` |
| `onMarkDone` | function | called with `rev` by Mark Done |
| `onArchive` | function | called with `rev` by Archive |

**Inner functions of `RevisionChip`**

| Function | Line | What it does |
|---|---|---|
| `getRevDisplayNumber` | 84 | Builds `REV-CPR-` or `REV-IR-` plus `revisionOf(rev)`. |
| `getRevTypeClass` | 90 | Green classes for CPR revisions (`revisionType === "CPR_REVISION"` or `isCPRRevision`), amber otherwise. |
| `getRevTypeText` | 98 | "CPR REV" or "IR REV" with the same test. |

### `AdminTableRow({ item, onApprove, onArchive, onDelete, onDownloadWord, onUpdateIRNumber, onUpdateAction, isSaving })`
`src/components/admin/DCModeTab.jsx:163` · `memo` component · not exported · **not rendered anywhere**

An older table row: coloured by type (CPR green, PPIR orange, TR cyan, IR blue), number, description with location and floor, department badge and user, date, status, and action buttons. Its Restore button calls `onArchive` instead of an unarchive handler (an inline comment at line 259 admits this). It has no inner functions. It is used only by `ProjectSection`, so it is dead code; `renderItemRow` replaced it.

### `ProjectSection({ project, depts, ...handlers, onMarkRevDone, isSaving })`
`src/components/admin/DCModeTab.jsx:299` · `memo` component · not exported · **not rendered anywhere**

An older per-project layout: a dark header with counts (IR, CPR, REV, pending), a grid of `RevisionChip` cards, then one table per department for CPRs and one for IR/TR, each made of `AdminTableRow`. `depts` is an object of department to records. It has no inner functions. `DcGroupedTables` now does this grouping, so the component, together with `RevisionChip` and `AdminTableRow` (about 400 lines), can be deleted.

### `DCModeTab({ user })`
`src/components/admin/DCModeTab.jsx:495` · React component · default export · many endpoints (see API calls)

The whole tab. It owns the loading, saving and toast state, nine record arrays, seven filter and sort values, three dialogs and their refs, and the project list.

| Prop | Type | Meaning |
|---|---|---|
| `user` | object, optional | the signed-in user; only `user.username` is read (for `downloadedBy`, `updatedBy` and the header badge). `SuperAdminPanel` never passes it, so the fallback `"admin"` is always used. |

**Returns:** JSX: spinner, or the full screen with dialogs.
**Side effects:** many network calls, downloads, `window.confirm` prompts, a document-level `keydown` listener while a dialog is open, and a toast timer cleared on unmount.
**Calls:** `useGroupActions`, `DcGroupedTables`, `DocumentReferences`, `documentFileBase`, `revisionLabel`, `revisionNumberName`, `isCompletedDocument`, `displayedDescription`.

```jsx src/components/admin/DCModeTab.jsx:1135-1160
const handleUpdateIRNumber = async () => {
  const { uniqueId, irNo, newSerial } = updatingIRNumber;
  if (!uniqueId || !irNo || !/^\d+$/.test(String(newSerial).trim()) || !Number.isSafeInteger(Number(newSerial)) || Number(newSerial) < 1) {
    showToast("Please enter a valid IR number and serial", "error");
    return;
  }
  setSaving(true);
  try {
    const item = currentData.find((item) => (item.uniqueId || item.id) === uniqueId);
    ...
    const res = await fetch(`${API_URL}/irs/update-ir-number`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uniqueId: item.uniqueId || item.id, irNo,
        newSerial: parseInt(newSerial), project: item.project,
        department: item.department, requestType: item.requestType || "IR" }),
    });
```

The client only checks the shape of the number; uniqueness and the counter rule ("next = MAX(counter, highest serial) + 1", never lowered) are enforced on the server, which is why the error branch shows `data.error` from the response.

**Inner functions of `DCModeTab`**

| Function | Line | What it does |
|---|---|---|
| `closeIrNumberDialog` | 542 | Resets `updatingIRNumber` to empty and hides the serial dialog. |
| `closeDetailsDialog` | 543 | Hides the details dialog. |
| `showToast` | 552 | `useCallback`; shows a toast and hides it after 3 s (6 s for errors), cancelling any earlier timer. |
| `loadAllData` | 575 | Sets `loading`, runs the four loaders with `Promise.all`, and shows an error toast if one throws (they catch their own errors, so this rarely fires). |
| `loadPendingData` | 587 | Fetches `/irs`, `/revs`, `/shopdrawings` and keeps records that are not done and not archived. |
| `loadArchiveData` | 612 | Fetches the three `/all` endpoints and keeps archived records. |
| `loadAllIRsData` | 637 | Fetches the same three `/all` endpoints again and keeps everything. |
| `loadProjects` | 662 | Fetches `/projects` and stores the project names for the filter. |
| `handleApprove` | 813 | Confirms, picks `revs`, `shopdrawings` or `irs`, posts `mark-done` with `downloadedBy`, then reloads. |
| `handleArchive` | 847 | Guards against double clicks with the `archiveOperation` ref, confirms, posts `/archive` with the collection, then reloads. |
| `handleUnarchive` | 880 | Confirms and posts `/unarchive`; the server clears the archive fields and keeps `isDone`. |
| `handleDelete` | 910 | Confirms "cannot be undone", posts `{collection}/delete`, then reloads. |
| `handleDownloadWord` | 946 | Posts to `generate-word` (or the SD variant), downloads the blob as `.docx`, revokes the object URL after 60 s, then calls `handleApprove` for pending records. |
| `openReferencesEditor` | 1003 | Remembers the focused element, loads `refDrawings` (or legacy `refSD` / `SDAttatch`) into the textarea, one per line, and closes the details dialog. |
| `closeReferencesEditor` | 1011 | Clears the record being edited and the draft text. |
| `onKeyDown` (references dialog) | 1020 | Escape closes the references dialog; Tab and Shift+Tab wrap focus between its textarea and buttons. |
| `focusFirst` | 1054 | Focuses the element marked `data-dialog-initial-focus`, or the first enabled control, in the serial or details dialog. |
| `onKeyDown` (serial and details dialogs) | 1056 | Escape closes whichever of the two dialogs is open; Tab wraps focus inside it. |
| `handleSaveReferences` | 1082 | Splits the draft on new lines, commas and semicolons, posts it, closes the dialog, reloads and confirms that Word can now be downloaded. |
| `handleUpdateAction` | 1104 | Ignores anything but A to D, posts `/update-action` with no confirmation, then reloads. On the server, action C on an IR or CPR also creates a revision. |
| `handleUpdateIRNumber` | 1135 | Validates the new serial, finds the record in `currentData`, posts `/irs/update-ir-number`, and shows a success, duplicate warning or server error toast. |
| `renderItemRow` | 1187 | Renders one `<tr>`: number and type, revision label, description with `DocumentReferences`, type icon and location type, project, department badge, user, date, status, and the action buttons. Completed IR/CPR/TR rows get the `row-done` class (from `completed-rows.css`). |

The component also has three memoised values that are not functions but carry the logic: `stats` (line 677), `currentData` (line 715) and `filteredData` (line 728), described in "How it works".

## Notes and gotchas

- **The `user` prop is never passed.** `SuperAdminPanel.jsx:127` renders `<ActiveComponent />`. So `downloadedBy` and `updatedBy` are always the string `"admin"` and are stored on the record (`server.js` mark-done and update-action use `req.body` first and the session user only as a fallback). The header badge always reads "admin • DC".
- **The Completed card is always 0.** `stats` counts only the pending arrays (never done) and the archive arrays (status "archived"), so no record ever counts as "completed". For the same reason the "All (N)" tab label leaves out completed records that are not archived, while the All view itself shows them.
- **Downloading Word approves.** For a pending record the download is followed by a second confirm asking to approve it; declining leaves it pending.
- **Action C is not just a label.** Choosing C on an IR or CPR row makes the server create a correction revision. There is no confirmation in this tab.
- **Edit references is offered on CPR rows,** but the server refuses CPR (`CPR requests do not use drawing references`, `server.js:2160`); the error appears as a toast.
- **The Status filter only applies in the All view,** yet its chip stays visible in the Pending and Archive views after switching.
- **Shop drawings are hidden but still loaded:** the SD type option and statistic card are commented out, but every refresh still fetches the three shop-drawing endpoints.
- **PPIR records** are excluded by the server lists (`isPpirRecord`), so they do not appear here even though the dead `AdminTableRow` has a PPIR colour.
- **Styling** is the older Tailwind grey and blue look with emoji icons, not the direction C tokens used by the rest of the admin shell.
- A leftover placeholder comment at lines 487-490 ("... the rest of the code ...") can be removed.
