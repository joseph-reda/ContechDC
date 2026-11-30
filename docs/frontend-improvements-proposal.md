# Frontend review and improvement proposal

Scope: Admin page (`SuperAdminPanel` and its five tabs) and the Document Control (DC) pages.
Method: read-only code review. Nothing was run, built, edited or committed. Every statement below comes from the code as it is today. Where a behavior is inferred from reading rather than observed in a browser, it is marked **(inferred)**.

## Read this first

- The repository is on `master`, not `design/direction-c`. Pull request 1 (direction C) is already merged, so the review covers the merged direction-C code.
- **Direction C in the code is the forest / sand / ochre palette** (`--dwc-*` tokens in `src/components/dc/dc-workspace-c.css`, Newsreader + Karla type). `DESIGN.md` still describes a navy / cyan direction. The proposal follows the code. Updating `DESIGN.md` is listed under quick wins.
- **Three DC files in scope are not routed.** `src/pages/DcArchive.jsx`, `src/pages/DcReportsPage.jsx` and `src/pages/DcAllPage.jsx` are imported with `lazy()` in `src/App.jsx` but no `<Route>` renders them. The live pages are:
  - `/dc/all`, `/dc/revision`, `/dc-archive` → `RecordsWorkspace` (`src/records/records-workspace.jsx`, modes `queue`, `revision`, `archive`)
  - `/dc/reports` → `ReportsPage` (`src/records/reports-page.jsx`)
  - `/dc/ir`, `/dc/cpr`, `/dc/tr` → `DcWorkspacePage` (through `DcIrPage`, `DcCprPage`, `DcTrPage`)
  - `/dc/shopdrawings` → `DCShopDrawingsPage`

  Suggestions below target the live files. The dead files appear only in the structural section.
- **Bulk-action scope is a fixed rule and every suggestion keeps it.** `groupActionPayload` in `src/archiveService.js` sends `table.items` ids plus type, kind, department and project. So Copy All and Archive All act on the rows shown in that one table, after any active filter. Any change that hides, collapses or truncates rows must keep `table.items` complete. Those cases are flagged.

---

## Section 1 — Admin page

Ranked by value divided by effort, most valuable first.

### A1. Show load failures as an error state, not an empty table
- **Where:** `src/components/admin/UsersManagementTab.jsx` (`loadUsers`, empty row at line 598), `ProjectsManagementTab.jsx` (`loadProjects`, empty state at line 443), `DataManagementTab.jsx` (`loadProjects`, `loadLocationRules` swallow errors), `DCModeTab.jsx` (`loadPendingData`, `loadArchiveData`).
- **Current behavior:** A failed request shows a toast for 3 seconds and leaves the list empty. The table then reads "No users found" or "No projects. Add your first project". The Dashboard already does this better with an inline alert and a "Try again" button (`DashboardTab.jsx` lines 141-146).
- **Proposed improvement:** Each tab keeps an `error` string. When set, render the Dashboard-style inline alert with a Retry button instead of the empty state. Keep stale rows on screen when a refresh fails.
- **Why it helps:** An admin who sees "No projects" after a dropped connection may re-create projects that exist.
- **Effort:** S
- **Risk:** low. Display only.

### A2. Admin DC tab: remove the inert Sort control and the duplicate fetches
- **Where:** `src/components/admin/DCModeTab.jsx` (sort state lines 520-521, sort code lines 771-797, `loadArchiveData` line 604, `loadAllIRsData` line 629), `src/utils/dcGroups.js` (`compareWithinTable`).
- **Current behavior:**
  - The Sort By dropdown and direction button sort `filteredData`, but `DcGroupedTables` regroups the rows and `groupByTypeProjectDepartment` re-sorts each table by serial number. So the sort control cannot change row order **(inferred)**.
  - `loadArchiveData` and `loadAllIRsData` both request `/irs/all`, `/revs/all` and `/shopdrawings/all`. With the three pending requests and `/projects`, one load sends 10 requests. Every single-row action (approve, archive, restore, delete, action change) calls `loadAllData()` and repeats all 10.
  - The row Action `<select>` uses `defaultValue=""` (line 1311). It never shows the action already saved on the record.
  - Downloading Word calls `handleApprove`, which opens a second `window.confirm` after the file has already downloaded (lines 982-984).
- **Proposed improvement:**
  1. Remove the Sort By control (serial order inside each table is a rule, so the control should not exist rather than be made to work).
  2. Fetch the `/all` endpoints once and derive pending, archive and all views in memory.
  3. Make the Action select controlled (`value={item.action || ""}`).
  4. After a Word download, mark the record complete without a second confirmation, as `DcWorkspacePage` and `DCShopDrawingsPage` already do.
- **Why it helps:** A control that does nothing erodes trust in the rest. One third of the requests and no double prompt make the tab faster and calmer.
- **Effort:** S
- **Risk:** low. Check the removed sort is not relied on for the "Date" order inside a table (it is not, per `compareWithinTable`).

### A3. Data Setup: report failed deletes and guard unsaved edits
- **Where:** `src/components/admin/DataManagementTab.jsx` (`handleDeleteProjectRules` line 307, `handleDeleteDepartmentDescriptions` line 456, `handleDeleteSDDepartment` line 575, department switchers at lines 334, 479, 598, 697).
- **Current behavior:**
  - The three delete handlers have `if (res.ok) { ... }` with no `else`. A server refusal produces no message at all.
  - Clicking another department replaces the editing arrays (`setEditingDescriptions`, `setEditingSheets`, `setEditingSubjects`) with the saved data. Unsaved edits are lost with only an info toast "Loaded X for Y".
  - Adding a floor saves immediately (`persistDescriptions`), while adding a base description only changes local state until Save. The two "Add" buttons behave differently.
- **Proposed improvement:** Add the missing `else` with the server's `error` text. Track a `dirty` flag per editor. When dirty, switching department or section asks "Discard unsaved changes?" Show an "Unsaved changes" label next to Save. Rename "Add & Save Floor" consistently so every add action says whether it saves.
- **Why it helps:** Silent failure and silent loss are the two worst outcomes for a catalog that drives every future request form.
- **Effort:** S for the `else` branches, M for the dirty guard
- **Risk:** low. The guard only prevents accidental navigation.

### A4. Projects: counters should save on commit, not on every keystroke
- **Where:** `src/components/admin/ProjectsManagementTab.jsx` (counter inputs and `+1` at lines 519-531, 551-563, 584-596; `handleUpdateCounter` line 199).
- **Current behavior:** The number input's `onChange` calls `handleUpdateCounter`, which sends a POST on each change. Typing "12" sends 1 then 12. Clearing the field sends `parseInt("")`, which is `NaN`. There is no confirmation when a counter is lowered.
- **Proposed improvement:** Keep the draft value in local state. Save on blur or Enter with a visible "Save" and "Revert" for that card. Ask for confirmation when the new value is lower than the current one ("Lowering this counter can reuse serial numbers that already exist").
- **Why it helps:** Counters feed document serial numbers. One stray keystroke should not reach the server.
- **Effort:** S to M
- **Risk:** medium. UI only, but it sits next to serial logic. **Separate backend concern (not proposed here):** the server could also reject a value below the highest serial already issued.

### A5. Replace `window.confirm` and `prompt` with one shared dialog
- **Where:** 17 calls in routed admin and DC files: `UsersManagementTab.jsx` (lines 215, 234), `ProjectsManagementTab.jsx` (243), `DataManagementTab.jsx` (5), `DCModeTab.jsx` (4), `SuperAdminPanel.jsx` (85), `DcWorkspacePage.jsx` (203), `DCShopDrawingsPage.jsx` (3).
- **Current behavior:** Native browser dialogs. The password reset uses `prompt()` (`UsersManagementTab.jsx:234`), which shows the new password in clear text and offers no confirm field. Delete messages do not say what else will be affected.
- **Proposed improvement:** One `ConfirmDialog` component modelled on `ArchiveGroupDialog` in `src/components/dc/useGroupActions.jsx` (it already has `alertdialog`, `aria-labelledby`, `aria-describedby`, Escape and a default-focused Cancel). Destructive confirmations use the reserved red button and state the object and the effect. Password reset becomes a small form with a masked field, a confirm field and the 6-character rule.
- **Why it helps:** Consistent, readable confirmations, and a password that is not shown on screen.
- **Effort:** M
- **Risk:** low. Add focus trap and return-focus to the shared dialog (see accessibility section).

### A6. One notification system for the admin tabs
- **Where:** Local toast code in `UsersManagementTab.jsx` (line 63, inline, in page flow), `ProjectsManagementTab.jsx` (77), `DataManagementTab.jsx` (86, fixed top right), `DCModeTab.jsx` (549, fixed top right), plus `Toast` in `SuperAdminPanel.jsx` (used only for the system-info error). `FeedbackProvider` / `useNotifications` in `src/components/Feedback.jsx` already wraps the app.
- **Current behavior:** Five implementations. Every one hides after 3 seconds, errors included. The timer is never cleared, so a new toast can be cut short by the previous timer. `showToast("Editing user ...", "info")` renders with the green success style and a check mark (`UsersManagementTab.jsx:210`). `Feedback.jsx` keeps errors for 10 seconds and success for 7.
- **Proposed improvement:** Use `useNotifications()` in all tabs and delete the local state and markup. Drop info toasts that only confirm a click ("Loaded X for Y", "Rule added").
- **Why it helps:** Same placement, same duration and the same screen-reader behavior everywhere. Errors stay long enough to read.
- **Effort:** S to M
- **Risk:** low. The admin page sits inside `FeedbackProvider` (see `App.jsx`), so the hook is available.

### A7. Dashboard: deep links, age of the oldest pending item, one request fewer
- **Where:** `src/components/admin/DashboardTab.jsx` (attention items lines 120-124, `loadDashboardData` lines 41-48), `DCModeTab.jsx` (filters are local state).
- **Current behavior:** All three "Needs attention" cards link to `#dc`, which opens the DC tab with no filter. The dashboard fetches `/archive/dc` on every refresh (line 46), but `model` never reads `data.archive` **(inferred from lines 91-118)**. Counts come from six full-list requests every two minutes.
- **Proposed improvement:** Each attention card links to `#dc` with a query (`?type=IR&view=pending`) that `DCModeTab` reads once for its initial filters. Add "oldest pending: 12 days" to each card from the `sentAt` or `createdAt` the dashboard already holds. Remove the unused archive request.
- **Why it helps:** "Review" should land on the work, not on the whole list. Age is the signal an administrator acts on.
- **Effort:** S to M
- **Risk:** low. The tab is chosen from `location.hash` and `selectTab` navigates to `{ pathname, hash }`, so the query is dropped on tab clicks and the hash logic is unchanged. **Separate backend concern:** a counts-only endpoint would replace the six list requests. The DC queue endpoint already returns a `summary`, but its definitions may differ from the dashboard's, so check before reuse.

### A8. Users: make the table work harder
- **Where:** `src/components/admin/UsersManagementTab.jsx` (filters 538-581, table 584-661, role cards 664-672, delete 214).
- **Current behavior:** Search plus two selects. No sort, no clear-filters button, and the empty state "No users found" has no action (Projects has one). The role count cards at the bottom are display only. Row buttons read "Edit", "Reset Password", "Delete" with no user name. Delete is offered on every row, including the signed-in administrator's own row.
- **Proposed improvement:**
  - Make the role cards clickable filters (click Engineers to filter to engineers).
  - Add sortable Username and Role headers, a Clear filters button and "Clear filters" in the empty state.
  - Name row buttons: `aria-label="Delete user ada"`.
  - Disable Delete on the signed-in user's row, with a tooltip explaining why.
- **Why it helps:** Fewer clicks to find a user and one fewer way to lock yourself out.
- **Effort:** S to M
- **Risk:** low. **Separate backend concern:** the server should refuse deleting the last administrator regardless of the UI.

### A9. Data Setup: one `EditableList` component, with search
- **Where:** `src/components/admin/DataManagementTab.jsx`. The same "numbered row, text input, trash button" block appears six times: base descriptions (1240), floors (1267), SD base (1296), SD elements (1323), subjects (1404), sheets (1493), plus rules (947).
- **Current behavior:** About 350 lines of near-identical markup. Items are keyed by array index. There is no way to search a long list. Floors for location rules are typed as one comma-separated string (line 973).
- **Proposed improvement:** An `EditableList` that takes `items`, `onChange`, `columns` and renders add row, filter box, rows with labelled inputs and remove buttons. Use the existing chip pattern of `src/components/ReferenceDrawingsInput.jsx` for the floors-per-rule field.
- **Why it helps:** Smaller file, one place to fix accessibility, and a long catalog becomes searchable.
- **Effort:** M
- **Risk:** low to medium. Keep the save payloads byte-identical (`persistDescriptions`, `handleSaveSheets`, `handleSaveSubjects`).

### A10. Shared admin helpers: `adminFetch` and department constants
- **Where:** Every admin tab has its own `fetch` calls. Only `DashboardTab.jsx` and `SuperAdminPanel.jsx` set `credentials: "include"` and handle 401. `DEPARTMENTS` is defined in `UsersManagementTab`, `DataManagementTab`, `DCModeTab`, `ChecklistManagementSection` and `DCShopDrawingsPage`, and `ProjectsManagementTab` has `departments`.
- **Current behavior:** `API_URL` defaults to `/api` (same origin), so cookies are sent today. If `VITE_API_URL` ever points to another origin, Users, Projects, Data Setup and DC tab requests would stop sending the session cookie, and an expired session shows only "Failed to load". The value sets also differ: Data Setup stores `"Architectural"`, the others store `"ARCH"`.
- **Proposed improvement:** `src/utils/adminApi.js` with `adminFetch(path, options)` that sets credentials, parses JSON errors into `Error.message` and redirects to `/login` on 401. A single `src/utils/departments.js` exporting both value sets with an explicit mapping.
- **Why it helps:** One place for session expiry and error text. No drift between department lists.
- **Effort:** M
- **Risk:** medium. It touches every tab, so do it tab by tab. Do not change the stored department values.

---

## Section 2 — DC pages

### D1. A failed row action hides the whole table (`RecordsWorkspace`)
- **Where:** `src/records/records-workspace.jsx` (`updateAction` line 242, `restore` line 261; render branch at lines 795-810).
- **Current behavior:** Both handlers call `setError(...)` on failure. The render is `authError ? ... : error ? <notice> : tables`, so one failed action change replaces the entire list with "Try again". The page also keeps its own toast (line 281) with `role="status"` even for errors, while other DC pages use `useNotifications`.
- **Proposed improvement:** Report these failures through `notify(message, "error")` and leave `error` for load failures only. Use `role="alert"` for error toasts or switch the page to `useNotifications`.
- **Why it helps:** Changing an action on one record should never make 200 records disappear.
- **Effort:** S
- **Risk:** low.

### D2. Status breakdown in group headers
- **Where:** `src/components/dc/DcGroupedTables.jsx` (type header line 66, project header line 77, table header line 96); `src/utils/dcGroups.js` (`groupByTypeProjectDepartment` already returns every item).
- **Current behavior:** Headers show only "12 records". To learn how many are pending the reader has to scan the status column of each table.
- **Proposed improvement:** Show "12 records · 5 pending · 7 completed" in the project and table headers, computed from `table.items` (`isDone`, `isArchived`). Pending is amber with text, never color alone (as `DESIGN.md` requires).
- **Why it helps:** Document controllers triage by "what is waiting". This answers it without scrolling.
- **Effort:** S
- **Risk:** low. Display only. No change to ids or payloads.

### D3. Make the bulk-action scope visible
- **Where:** `src/components/dc/DcGroupedTables.jsx` (buttons at lines 99-120), `src/components/dc/useGroupActions.jsx` (`ArchiveGroupDialog`).
- **Current behavior:** The buttons read "Copy All" and "Archive All". The count lives only in `aria-label`. Because the request sends the ids of the rows shown, an active filter silently narrows what "All" means. Archive All does confirm the count in its dialog; Copy All does not.
- **Proposed improvement:** Button text "Copy all 12" and "Archive all 12". When any filter is active, add a short line in the table header: "Filtered view — actions apply to these 12 rows". Pass an `isFiltered` prop from the page. Keep the existing `aria-label`.
- **Why it helps:** The user sees the exact scope before clicking, which matters most for the destructive action.
- **Effort:** S
- **Risk:** low. Text only. The payload and server checks do not change. The visible label must stay contained in the accessible name (it does today).

### D4. Archive view: the Status column says "Archived" on every row
- **Where:** `src/records/records-workspace.jsx` (`statusOf` line 104, status cell line 518, archive mode config line 70).
- **Current behavior:** `statusOf` returns "Archived" first, so in `mode="archive"` the whole Status column holds the same word. The retired `DcArchive.jsx` showed "Completed" or "Pending" for archived records, so the data exists.
- **Proposed improvement:** In archive mode show the state at archive time: "Completed" or "Pending", with the archived date already in the Archived column. Use a neutral pill and keep the amber and green meanings.
- **Why it helps:** Auditors ask whether an archived item was ever completed.
- **Effort:** S
- **Risk:** low. Confirm `isDone` is preserved on archive (the old page relied on it).

### D5. The same IR has different actions on different pages
- **Where:** `src/components/dc/DcWorkspacePage.jsx` (row actions line 303: Copy, Edit Ref Drawings, Word, Archive, Edit serial at line 297) versus `src/records/records-workspace.jsx` (queue rows lines 610-633: Copy, Word, Complete, Archive).
- **Current behavior:** `/dc/ir`, `/dc/cpr` and `/dc/tr` can edit drawing references and the serial. `/dc/all` and `/dc/revision` cannot. DC users learn this by trial.
- **Proposed improvement:** Smallest change: add an "Open in IR register" link on queue rows that lands on the matching page with the project filter set (depends on D9). Fuller change: add Edit Ref Drawings and Edit serial to the queue rows through the shared row component (see structural notes).
- **Why it helps:** Predictable actions per record type, wherever the record is listed.
- **Effort:** M
- **Risk:** medium. Serial editing posts to `/irs/update-ir-number`, a serial-sensitive endpoint, so reuse the existing handler and its duplicate-serial warning without change. If the queue is not meant to offer it, the link option avoids the question.

### D6. Permanent Delete next to Archive on active Shop Drawing rows
- **Where:** `src/pages/DCShopDrawingsPage.jsx` (row buttons lines 272-277, `deleteOne` line 233).
- **Current behavior:** Every Shop Drawing row, active or archived, shows Delete in red beside Archive and Word. It is guarded by a native confirm. IR, CPR and TR rows on `DcWorkspacePage` have no Delete.
- **Proposed improvement:** Show Delete only when the status filter is "Archived", or move it into a "More" menu. Use the shared confirm dialog from A5 that names the document.
- **Why it helps:** One mis-click away from irreversible loss on the most-used page.
- **Effort:** S
- **Risk:** low. **Separate backend question:** whether the `dc` role should be able to permanently delete at all.

### D7. Show when the list was loaded, and refresh when the tab regains focus
- **Where:** `DcWorkspacePage.jsx` (load effect lines 82-111), `DCShopDrawingsPage.jsx` (`loadAll`), `records-workspace.jsx` (`load`).
- **Current behavior:** DC lists load once and on manual Refresh. `DashboardTab.jsx` already refreshes on `visibilitychange`. With several controllers working the same queue, a list can be stale while someone copies or archives from it.
- **Proposed improvement:** A small "Updated 10:42" text beside Refresh, and a reload when the document becomes visible after more than a minute. Skip the reload while a dialog or an inline edit is open.
- **Why it helps:** Less stale data before bulk actions.
- **Effort:** S
- **Risk:** low. Do not reload during `busyKey` or open edit state. Server-side checks (preview count, id validation) remain the safety net.

### D8. Density toggle and a pinned first column
- **Where:** `src/main.css` (`.dc-table-scroll`, line 8-14), `DcWorkspacePage.jsx` (`px-4 py-4` cells, `min-w-[1000px]`), `DCShopDrawingsPage.jsx` (`min-w-[1100px]`), `DCModeTab.jsx` (`min-w-[1180px]`), `records-workspace.css`.
- **Current behavior:** Rows use 16px vertical padding. The action cell can wrap to several lines (`.dc-row-actions` allows 280px). Tables need 1000 to 1180px, so laptop screens scroll sideways and lose the document number.
- **Proposed improvement:** A "Compact rows" toggle that sets a class on `.dgt` and stores the choice in `localStorage`. Make the document-number column `position: sticky; left: 0` inside the scroll container.
- **Why it helps:** More rows per screen for heavy users, and the key identifier stays visible while scrolling.
- **Effort:** S to M
- **Risk:** low. CSS only. Check sticky cells against the revision-row tint and the zebra rows.

### D9. Collapsible groups with a jump list
- **Where:** `src/components/dc/DcGroupedTables.jsx`, `dc-groups.css` (gap 2.25rem between type sections).
- **Current behavior:** Every type, project and department table renders open. With many projects the page is very long and there is no way to jump to one.
- **Proposed improvement:** Make type and project sections collapsible (`<details>` or a button with `aria-expanded`), add "Collapse all / Expand all", and a sticky "Jump to project" list. Remember the state in `sessionStorage`.
- **Why it helps:** Navigation inside a long register, while keeping the Type > Project > Department order.
- **Effort:** M
- **Risk:** medium. A collapsed table must still keep its full `table.items`, so Copy All and Archive All stay correct if they remain reachable. Safest: keep the table header with its buttons visible and collapse only the rows, and show the count in the header.

### D10. One filter bar with applied-filter chips and URL state
- **Where:** `DcWorkspacePage.jsx` (11 controls, lines 339-365), `DCShopDrawingsPage.jsx` (4 controls), `records-workspace.jsx` (`Combobox` filters, lines 764-792), `DCModeTab.jsx` (chips already exist, lines 1549-1595).
- **Current behavior:** Four different filter implementations. `DcWorkspacePage` always shows all 11 controls with no chips. State is in `useState`, so a refresh or a move between IR and CPR resets it. `records-workspace.jsx` imports `useSearchParams` nowhere.
- **Proposed improvement:** A shared `FilterBar`: primary row (search, project, status), a "More filters" disclosure (location, description, dates), applied-filter chips with remove buttons, and the result count. Mirror filters into the URL query so pages can be shared and Back works.
- **Why it helps:** Faster narrowing, and the state survives refresh.
- **Effort:** M
- **Risk:** medium. Routes stay the same; only the query string is added. Keep the exact parameter names the `/dc/queue` and `/archive/dc` requests use today.

---

## Structural observations

| File | Lines | Observation | Shared component would help? |
|---|---|---|---|
| `src/components/admin/DCModeTab.jsx` | 1793 | Own filters, three data sets, four dialogs, row renderer, 72 emoji-bearing lines. Re-implements most of `DcWorkspacePage`. | Yes. Split into a data hook, `FilterBar`, row component and dialogs. |
| `src/components/admin/DataManagementTab.jsx` | 1525 | Five sections and about 20 `useState` calls in one component. Seven near-identical list editors. | Yes. `EditableList` (A9) plus one component per section. |
| `src/pages/EngineerPage.jsx` | 1454 | Outside scope; noted for size only. | n/a |
| `src/records/records-workspace.css` | 1125 | Largest stylesheet. Four modes share one file. | Partly. Row styles could be shared with `dc-groups.css`. |
| `src/records/records-workspace.jsx` | 911 | Four modes, two table paths (grouped and plain), local toast. | Yes. Extract the row, the toast and the header. |
| `src/components/admin/UsersManagementTab.jsx` | 679 | Form, filters, table, stats in one component. | Partly. |
| `src/pages/admin-c.css` | 667 | Re-maps Tailwind color utilities (`bg-blue-600`, `text-gray-400`, ...) to the direction-C palette instead of using direction-C classes. Its own header says this is deliberate and temporary. | Yes. Replacing the utility classes with `dwc` component classes would let most of the file go. |
| `src/components/admin/ProjectsManagementTab.jsx` | 641 | The counter card markup is repeated three times (IR/CPR, TR, SD). | Yes. A `CounterCard` removes about 90 lines. |
| `src/components/dc/DcWorkspacePage.jsx` | 396 | Row cells and actions are single lines of about 1,500 characters (lines 296-303). Hard to review. | Yes. A `RecordRow` component. |
| `src/pages/DCShopDrawingsPage.jsx` | 381 | Own filter bar, own stat strip, own status pill. | Yes. |

Repeated logic worth sharing:

- **Status pill / status text:** `getStatusInfo` (`DCModeTab.jsx`), `Pill` (`DcWorkspacePage.jsx`), `statusOf` (`records-workspace.jsx`, `DCShopDrawingsPage.jsx`). One `StatusPill`.
- **`numberFor(item)`** is defined in `DcWorkspacePage.jsx`, `records-workspace.jsx` and the two dead pages. Move it next to `documentFileBase` in `src/utils/documentNumber.js`.
- **Blob download code** (create URL, click an anchor, revoke) appears in `DCModeTab.jsx`, `DcWorkspacePage.jsx` (twice), `records-workspace.jsx`, `DCShopDrawingsPage.jsx` and `reports-page.jsx`. One `downloadBlob` helper.
- **`item.uniqueId || item.id`** appears dozens of times. One `idOf` helper (exists locally in `DCShopDrawingsPage.jsx`).
- **Toasts:** five local copies plus `Feedback.jsx` (A6).
- **`DEPARTMENTS`:** six definitions with two value sets (A10).

Dead or unreachable code (the five unrouted pages were removed together with the quick wins; the remaining items are still open):

- `src/pages/DcArchive.jsx` (121 lines), `src/pages/DcReportsPage.jsx` (138), `src/pages/DcAllPage.jsx` (5), `src/pages/EngineerRecords.jsx` (149), `src/pages/EngineerReportsPage.jsx` (204). All are imported in `src/App.jsx` and never rendered.
- `src/utils/dcSections.js` is still used by `dcGroups.js` (for `canonicalDiscipline` and `disciplineLabel`) but `groupDcSections` is used only by the dead pages.
- `src/utils/reportCharts.js` (93 lines) is used by `DcReportsPage.jsx` only. The live `reports-page.jsx` draws its own charts with a cream and forest fill. `DESIGN.md` says report charts use one shared palette, so choose one chart implementation.

Palette note: `.dc-table-scroll th` in `src/main.css` is navy (`#172b4d`) while the group headers in `dc-groups.css` use forest and sand. Confirm in a browser which table header wins on each page, then pick one.

---

## Accessibility gaps

1. **Icon-only buttons without an accessible name.** In `DCModeTab.jsx` the Approve, Archive, Restore and Delete buttons (lines 1267-1307) have only `title`. View, Download and Serial have `aria-label`, so the set is inconsistent. In `DataManagementTab.jsx` the edit and trash buttons (lines 876-887, 964, 1249, 1276, 1305, 1332, 1413, 1512) have only `title` or nothing. The rule-delete button at line 964 has no label at all.
2. **Tab-like controls are plain buttons.** Data Setup sections (`DataManagementTab.jsx:823-841`) and the DC view switch (`DCModeTab.jsx:1392-1409`) do not expose `role="tablist"`, `role="tab"`, `aria-selected` or `aria-current`. The main admin nav does set `aria-current` (`SuperAdminPanel.jsx:115`).
3. **Fields with only a placeholder.** Users search and two filters (`UsersManagementTab.jsx:541-573`), Projects search (`ProjectsManagementTab.jsx:428`), Projects counter inputs in the expanded card (lines 519-525), location rule inputs (`DataManagementTab.jsx:918-962`), description, subject and sheet inputs (lines 1243, 1407, 1497-1510), and the row Action select in `DCModeTab.jsx:1311`. A placeholder is not a label.
4. **Dialogs.** `DcWorkspacePage.jsx:385` has `role="dialog"` and `aria-label` but no Escape handling, no initial focus and no focus trap. `ArchiveGroupDialog` (`useGroupActions.jsx:11-17`) handles Escape and focuses Cancel but does not trap Tab or return focus. `DCModeTab.jsx` dialogs (lines 1008-1072) do all of this correctly and are a good model to copy.
5. **Notification timing and role.** Admin toasts hide after 3 seconds (A6), which is short for an error someone has to read. `records-workspace.jsx:655` uses `role="status"` for error messages, so they are announced politely.
6. **Table semantics.** The Users table headers have no `scope` (`UsersManagementTab.jsx:589-594`). Repeated "Edit" and "Delete" buttons are not tied to a user name. Tables rendered through `DcGroupedTables` do set `scope="col"`, but the dead `DcArchive.jsx` and `EngineerRecords.jsx` tables do not.
7. **Emoji as icons.** About 150 lines in the admin tabs contain emoji (72 lines in `DCModeTab.jsx`, 48 in `DataManagementTab.jsx`, 21 in `UsersManagementTab.jsx`). Screen readers read them aloud ("hourglass not done Pending"). They also sit outside the typographic direction-C look. Replace with text or small inline SVG marked `aria-hidden`.
8. **Focus styling is overridden with `!important`** in `dc-workspace-c.css` (lines 313-325: `outline: none !important` on `:focus`, then an ochre outline on `:focus-visible`). It works, but any later rule must also use `!important`. Prefer one token (`--ui-control-focus-ring`) as `DESIGN.md` asks.
9. **Small uppercase labels.** `.dgt__eyebrow` is 0.68rem, 800 weight, uppercase. The ochre text on paper measures about 5.6:1 by calculation, so it passes, but it is close to the limit for very small text. Keep at least 0.72rem if it is touched.
10. **Duplicate headings.** The admin shell renders an `h1` with the tab name and each tab renders its own `h2` (for example "Dashboard" then "Control overview"). Not a failure, but one of the two can go.

---

## Quick wins under one hour each

1. Add the missing `else` branches to the three delete handlers in `DataManagementTab.jsx` (A3).
2. Remove the unused `/archive/dc` request from `DashboardTab.jsx` (A7).
3. In `SuperAdminPanel.jsx:148`, show "Unavailable" instead of the invented fallback `v2.0.0 · development · SQLite` when `/admin/system-info` fails.
4. Make the Action select in `DCModeTab.jsx:1311` controlled so it shows the saved action (A2).
5. In `records-workspace.jsx`, send `updateAction` and `restore` failures to `notify` (D1).
6. Add `aria-label` with the document number to the Approve, Archive, Restore and Delete buttons in `DCModeTab.jsx` (a11y 1).
7. Add `scope="col"` and per-user button names to the Users table (a11y 6).
8. Add visible counts to the Copy All and Archive All button text (D3).
9. Add the status breakdown text to group headers (D2).
10. Delete the unrouted lazy imports and the dead pages listed above (done).
11. Update `DESIGN.md` so its palette section matches the forest, sand and ochre tokens in the code.
12. Clear the toast timer on unmount and on each new toast in the four admin tabs, as a stop-gap before A6.

---

## Out of scope and flagged for the backend

These came up during the review. They are not part of this frontend proposal.

- Reject a project counter lower than the highest serial already issued (A4).
- Refuse deletion of the last administrator (A8).
- Decide whether the `dc` role may permanently delete Shop Drawings (D6).
- A counts-only endpoint for the dashboard (A7).
