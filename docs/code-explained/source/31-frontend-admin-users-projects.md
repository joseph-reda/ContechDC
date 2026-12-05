---
title: "Admin: Users and Projects"
kind: frontend
project: ContechDC
summary: How the Users and Projects tabs of the admin panel create, edit and delete accounts and projects, and how they edit the per-project serial counters.
files: [src/components/admin/UsersManagementTab.jsx, src/components/admin/ProjectsManagementTab.jsx]
---

## At a glance

| Screen | Route | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|---|
| Users tab | `/admin` (tab `users`) | `admin` | `src/components/admin/UsersManagementTab.jsx` | 691 | `GET /api/users`, `POST /api/users`, `DELETE /api/users/:username` |
| Projects tab | `/admin` (tab `projects`) | `admin` | `src/components/admin/ProjectsManagementTab.jsx` | 648 | `GET /api/projects`, `POST /api/projects`, `DELETE /api/projects/:name` |

Both components are tabs of `SuperAdminPanel` (`src/pages/SuperAdminPanel.jsx:22-23`), which is mounted on `/admin` behind `ProtectedRoute allowedRoles={["admin"]}`. Each tab is self-contained: it owns its state, calls `fetch` directly with `API_URL` from `src/config.js` (`/api` unless `VITE_API_URL` is set), and shows its own toast. They do not use the shared helpers in `templateApi.js` that the newer admin sections use.

The backend routes are in `backend/server.js:803-885`. All of them except `GET /api/projects` require the `admin` role (`requireAdmin`); `GET /api/projects` only requires a signed-in user because engineers and document controllers need the project list too.

## What the user sees and does

**Users tab.** A two-column layout: on the left a sticky form ("Add New User" or "Edit User"), on the right a search box, two filters (role, department), the users table and four role counters.

- The form starts with **Account Role**, because the role decides the rest of the form. Only the `engineer` role shows the **Department** select and the **Allowed Request Types** checkboxes (`ir`, `cpr`, `sd`). For other roles the department is not applicable and the request types are empty.
- **Username** is locked while editing (it is the account's key). **Password** is required for a new user and optional when editing ("leave blank to keep current"); **Confirm Password** appears only once a password is typed.
- Each table row has **Edit** (loads the user into the form), **Reset Password** (asks for a new password in a browser prompt) and **Delete** (after a browser confirm).
- States: a spinner while the first load runs; a "No users found" row when filters match nothing; a green or red toast after each action (errors stay 6 s, others 3 s).

**Projects tab.** A header with **Refresh** and **Add New Project**, an optional form, a search box, one card per project and a statistics strip.

- The form has **Project Name** (locked while editing), **Description** (max 2000 characters) and three groups of numeric counters: IR/CPR counters (`ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`, `CPR`), Shop Drawing counters (`SD_ARCH` … `SD_SURV`) and TR counters (`TR_ARCH` … `TR_SURV`).
- Each project card shows the description, the sum of all counters and the last update date. **View Counters** expands the card into three grids of live counter editors: every change in a number box, and every **+1** click, is saved to the server immediately.
- **Edit** opens the form with the project's values; **Delete** removes the project after a confirm. The server refuses to delete a project that still has records.
- States: a full-tab spinner while loading (also on every refresh), an empty state ("No projects") with an Add button, and a "No results" state for a search with no match.

> **Note:** The counters are the "last used serial" per scope. The backend computes the next serial as `MAX(stored counter, highest existing serial) + 1` (see the serial-number rules in `CLAUDE.md`), so a counter edited here sets a floor for new numbers. Counter keys match `inspectionCounterKey` in `backend/server.js:1454-1460`: the department name for IR, `CPR` for CPR, and `TYPE_DEPARTMENT` (for example `TR_Civil`) for other types.

## Diagrams

```mermaid Component tree of the two admin tabs
flowchart TD
  panel["SuperAdminPanel (/admin)"] --> users["UsersManagementTab"]
  panel --> projects["ProjectsManagementTab"]
  users --> uform["User form (role first)"]
  users --> ufilters["Search and role / department filters"]
  users --> utable["Users table (Edit, Reset Password, Delete)"]
  users --> ustats["Role statistics"]
  projects --> pform["Project form (name, description, counters)"]
  projects --> psearch["Project search"]
  projects --> pcards["Project cards"]
  pcards --> pcounters["Live counter editors (IR/CPR, TR, SD)"]
  projects --> pstats["Project statistics"]
```

```mermaid Saving a user from the form
sequenceDiagram
  actor Admin
  participant Form as UsersManagementTab
  participant API as "POST /api/users"
  participant DB as "SQLite users"
  Admin->>Form: submit the form
  Form->>Form: validateForm()
  Form->>API: username, phone, role, department, allowedRequestTypes, password
  API->>DB: UPDATE when the username exists, otherwise INSERT
  DB-->>API: saved row
  API-->>Form: 200 or 201 with the public user
  Form->>Form: showToast, loadUsers(), resetForm()
```

```mermaid Editing a live counter in an expanded project card
sequenceDiagram
  actor Admin
  participant Card as "Project card"
  participant Tab as ProjectsManagementTab
  participant API as "POST /api/projects"
  Admin->>Card: types in a counter box or clicks +1
  Card->>Tab: handleUpdateCounter(project, key, value)
  Tab->>API: whole project with the new counters and allowUpdate true
  API-->>Tab: 200 with the saved project
  Tab->>Tab: patch projects state and showToast
```

```mermaid How the role controls the user form
flowchart LR
  role{"Role selected"} -->|engineer| eng["Department required<br/>at least one request type"]
  role -->|"head, dc, admin"| other["Department cleared<br/>request types emptied"]
  eng --> save["handleSaveUser"]
  other --> save
```

## How it works

### Users tab

1. **Mount.** An effect calls `loadUsers()` (`UsersManagementTab.jsx:61-63`), which fetches `GET /api/users` and stores `data.users`. The server returns users sorted by name and already normalized by `publicUser` (department `ST` becomes `Civil`, `ppir` and `tr` are removed from the request types).
2. **Filtering** is done in the browser with `useMemo` (`:265-281`): a free-text search over username, phone, department, role and request types, plus exact role and department filters. `roleStats` (`:284-289`) counts users per role for the four tiles.
3. **Changing the role** goes through `handleInputChange` (`:107-120`). Choosing `engineer` keeps or defaults the department to `Civil` and the request types to `["ir"]`; any other role clears both. This keeps the form consistent with the server, which stores `N/A` as the department of non-engineers.
4. **Saving** (`handleSaveUser`, `:166-203`) validates the form, lower-cases and trims the username, sends the password only when one was typed, and posts to `POST /api/users`. The same endpoint creates and updates: the server checks whether the username exists (`backend/server.js:810-842`). After success it reloads the list and resets the form.
5. **Editing** (`startEditUser`, `:206-219`) copies the user into the form, maps a legacy `ST` department to `Civil`, drops `ppir` from the request types, scrolls to the top and shows an info toast.
6. **Reset password** (`handleResetPassword`, `:241-262`) asks for the new password with `window.prompt` and posts only `{ username, password }`; the server merges the rest from the stored user.
7. **Delete** (`handleDeleteUser`, `:222-238`) confirms with `window.confirm`, calls `DELETE /api/users/:username` and reloads. The server refuses to delete the signed-in admin's own account (400).

### Projects tab

1. **Mount.** `loadProjects()` (`ProjectsManagementTab.jsx:59-75`) fetches `GET /api/projects`. The response is an object keyed by project name (`listProjects` in `backend/db.js:135-141`), so the component keeps `projects` as an object and iterates with `Object.entries`.
2. **Create or edit.** The form state `newProject` holds name, description and every counter key. `handleSaveProject` (`:150-180`) validates, then posts `{ name, description, counters, allowUpdate }`. `allowUpdate` is `true` only while editing; without it the server answers 409 when the name exists (`backend/server.js:863-865`).
3. **Live counters.** In an expanded card each counter input and **+1** button calls `handleUpdateCounter` (`:205-246`), which posts the whole project with one counter changed and then patches the local state without a reload.
4. **Delete.** `handleDeleteProject` (`:248-271`) confirms, calls `DELETE /api/projects/:name` (URL-encoded) and removes the project from the local state. The server returns 409 when records still reference the project, and also removes the project's location rules (`backend/server.js:872-885`).
5. **Statistics.** The bottom strip computes project count, total of all counters, number of projects with at least one non-zero counter, and the average total per project, all from the loaded `projects` object.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/users` | `loadUsers` | List all accounts | none | `users` array for the table and statistics |
| `POST /api/users` | `handleSaveUser` | Create a user, or update it when the username exists | `username`, `phone`, `role`, `department` (engineers), `allowedRequestTypes`, optional `password` | only `ok` and `error`; the list is reloaded |
| `POST /api/users` | `handleResetPassword` | Set a new password | `{ username, password }` | only `ok` and `error` |
| `DELETE /api/users/:username` | `handleDeleteUser` | Delete an account | none | only `ok` and `error`; the list is reloaded |
| `GET /api/projects` | `loadProjects` | List projects with counters | none | `projects` object keyed by name |
| `POST /api/projects` | `handleSaveProject` | Create or update a project | `name`, `description`, `counters`, `allowUpdate` | only `ok` and `error`; the list is reloaded |
| `POST /api/projects` | `handleUpdateCounter` | Save one changed counter | the stored project spread, new `counters`, `allowUpdate: true` | only `ok`; local state is patched |
| `DELETE /api/projects/:name` | `handleDeleteProject` | Delete a project with no records | none | only `ok`; local state is patched |

The server keeps only `name`, `description` and `counters` from a project payload (`normalizeProjectPayload`, `backend/server.js:587-605`) and rejects counter values that are not whole numbers from 0 to 1,000,000.

## Files

| File | Lines | Role |
|---|---|---|
| `src/components/admin/UsersManagementTab.jsx` | 691 | Account list, account form, password reset and delete |
| `src/components/admin/ProjectsManagementTab.jsx` | 648 | Project list, project form, live serial-counter editors and statistics |

## Functions reference {.page-break}

#### src/components/admin/UsersManagementTab.jsx

The file starts with three constant tables: `DEPARTMENTS` (`:11-17`, value, label, colour, icon for `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`), `ROLES` (`:19-24`, `engineer`, `head`, `dc`, `admin`) and `REQUEST_TYPE_OPTIONS` (`:26-30`, `ir`, `cpr`, `sd`). A module-level `toastTimer` (`:6`) holds the id of the pending toast timeout, so a new toast cancels the previous one.

| Function | Line | What it does |
|---|---|---|
| `getRoleInfo(role)` | 35 | Returns the `ROLES` entry for a role value, or a grey fallback that shows the raw value. |
| `getDeptInfo(dept)` | 36 | Returns the `DEPARTMENTS` entry for a department value, or a grey fallback with the raw value. |

### `UsersManagementTab()`
`src/components/admin/UsersManagementTab.jsx:41` · React component · default export · calls `GET/POST /api/users`, `DELETE /api/users/:username`

The admin's account manager. It loads every user once on mount, filters them in memory, and uses one form for both creating and editing. No props.

State: `users`, `loading`, `searchTerm`, `roleFilter`, `deptFilter`, `toast`, `editingUser` (the user being edited, or `null`) and `userForm` (`username`, `phone`, `password`, `confirmPassword`, `department`, `role`, `allowedRequestTypes`). Derived values: `filteredUsers` and `roleStats` (both `useMemo`).

**Returns:** a spinner while the first load runs (`loading && users.length === 0`), otherwise the full tab.
**Side effects:** network calls, `window.confirm`, `window.prompt`, `window.scrollTo`, timers for the toast (cleared on unmount, `:74`).

```jsx src/components/admin/UsersManagementTab.jsx:107-120
const handleInputChange = (e) => {
  const { name, value } = e.target;
  setUserForm((prev) => {
    if (name !== "role") return { ...prev, [name]: value };
    return {
      ...prev,
      role: value,
      department: value === "engineer" ? (prev.department || "Civil") : "",
      allowedRequestTypes: value === "engineer"
        ? (prev.allowedRequestTypes.length ? prev.allowedRequestTypes : ["ir"])
        : [],
    };
  });
};
```

The role change is the only field with side rules: switching away from `engineer` clears the engineer-only fields, so a `dc` or `admin` account is never saved with a department or request permissions.

**Inner functions of `UsersManagementTab`**

| Function | Line | What it does |
|---|---|---|
| `showToast` | 66 | Shows a toast and hides it after 6 s for errors, 3 s otherwise; cancels the previous timer. |
| `loadUsers` | 77 | Fetches `GET /api/users` into `users`; shows an error toast on failure. |
| `resetForm` | 93 | Restores the empty form (department `Civil`, request types `["ir"]`, no role) and leaves edit mode. |
| `handleInputChange` | 107 | Updates one form field; a role change also sets or clears department and request types (excerpt above). |
| `handleAllowedTypeChange` | 123 | Adds or removes one request type from `allowedRequestTypes`. |
| `validateForm` | 133 | Checks role, username, password (required for new users, at least 6 characters, matches the confirmation) and, for engineers, department and at least one request type. Shows the first problem as a toast. |
| `handleSaveUser` | 166 | Builds the payload (username lower-cased, password only when typed) and posts it to `POST /api/users`; reloads and resets on success. |
| `startEditUser` | 206 | Fills the form from a table row (legacy `ST` becomes `Civil`, `ppir` dropped), scrolls up and shows an info toast. |
| `handleDeleteUser` | 222 | Confirms, calls `DELETE /api/users/:username`, reloads the list. |
| `handleResetPassword` | 241 | Asks for a password with `window.prompt`, rejects fewer than 6 characters, posts `{ username, password }`. |
| `renderAllowedTypes` | 292 | Renders a user's request types as small badges (first word of the label), hiding `ppir`; "None" when empty. |

#### src/components/admin/ProjectsManagementTab.jsx

### `ProjectsManagementTab()`
`src/components/admin/ProjectsManagementTab.jsx:5` · React component · default export · calls `GET/POST /api/projects`, `DELETE /api/projects/:name`

The admin's project manager: create, edit, delete projects and edit their serial counters. No props.

State: `projects` (object keyed by name), `loading`, `searchTerm`, `toast`, `editingProject` (name or `null`), `showForm`, `expandedProject` (name of the card whose counters are open) and `newProject` (form values). Three local lists describe the counters: `departments` (`:33-40`, IR departments plus `CPR`), `sdDepartments` (`:43-49`, `SD_*` keys) and `reportCounters` (`:51-53`, built from `departments` without `CPR` as `TR_*` keys). `filteredProjects` (`:287-289`) is the name search, recomputed on every render.

**Returns:** a full-tab spinner while `loading` is true, otherwise the tab.
**Side effects:** network calls, `window.confirm`, toast timer kept in a ref (`toastTimer`, cleared on unmount at `:86`).

```jsx src/components/admin/ProjectsManagementTab.jsx:205-228
const handleUpdateCounter = async (projectName, dept, value) => {
  if (isNaN(value) || value < 0) {
    showToast('Value must be a positive number', 'error');
    return;
  }
  try {
    const projectData = projects[projectName] || {};
    const updatedCounters = {
      ...projectData.counters,
      [dept]: parseInt(value)
    };
    const response = await fetch(`${API_URL}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: projectName,
        ...projectData,
        counters: updatedCounters,
        allowUpdate: true,
```

This handler is wired to `onChange` of the counter inputs, so every keystroke is a save. An empty input passes the `isNaN("")` check, `parseInt("")` is `NaN`, `JSON.stringify` sends it as `null`, and the server's `Number(null)` stores `0` (see Notes).

**Inner functions of `ProjectsManagementTab`**

| Function | Line | What it does |
|---|---|---|
| `loadProjects` | 59 | Fetches `GET /api/projects` into `projects`; error toast on failure. |
| `showToast` | 78 | Shows a toast for 6 s (errors) or 3 s, cancelling the previous timer kept in `toastTimer`. |
| `resetForm` | 88 | Restores the empty form with every counter at 0, leaves edit mode and hides the form. |
| `handleInputChange` | 110 | Updates `name` or `description` in `newProject`. |
| `handleCounterChange` | 115 | Updates one counter in the form; ignores negative or non-numeric values. |
| `validateProject` | 126 | Checks name presence and length (3 to 100), description length (at most 2000) and, when creating, that the name is not already loaded. |
| `handleSaveProject` | 150 | Posts `{ name, description, counters, allowUpdate }`; on success resets the form and reloads. |
| `startEditProject` | 182 | Fills the form from a project, mapping legacy `ST` and `SD_ST` counters to `Civil` and `SD_Civil`, and opens the form. |
| `handleUpdateCounter` | 205 | Saves one counter immediately by posting the whole project (excerpt above), then patches local state. |
| `handleDeleteProject` | 248 | Confirms, calls `DELETE /api/projects/:name`, removes the project from local state. |
| `getDeptName` | 273 | Looks up a display name for a counter key in `departments` or `sdDepartments`. Not used by the JSX. |
| `getDeptColor` | 278 | Looks up the badge colour for a counter key. Not used by the JSX. |
| `getTotalCounters` | 283 | Sums all counter values of a project (used by the card header and the statistics). |

## Notes and gotchas

- **`POST /api/users` is an upsert.** The tab has no separate create endpoint: if an admin "creates" a user whose username already exists, the server updates that account instead (role, phone, department, request types and, when given, password) and the UI reports "User created successfully". See `backend/server.js:810-842`.
- **Counter edits are saved per keystroke.** In the expanded card, typing `125` saves 1, 12 and 125; clearing the box saves 0. Because the next serial is `MAX(counter, highest existing serial) + 1`, a lowered counter cannot duplicate an existing serial, but serials of deleted records can be issued again.
- **Stale counters on Edit.** The project form sends the counters it loaded when the form opened. If engineers created documents in the meantime (which raises counters through `raiseCounter`, `backend/server.js:1441-1448`), saving the form writes the older, lower values back.
- **Delete errors lose the server message.** `handleDeleteProject` throws with the server's error text but its `catch` shows the fixed "Failed to delete project", so the 409 "This project has linked document records" reason is hidden.
- **Password reset uses `window.prompt`**, which shows the typed password in clear text and has no confirmation field.
- **Departments.** User departments are `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`; `Civil` is the canonical form of `ST`. The server stores the upper-cased department and `publicUser` turns `CIVIL` and `ST` back into `Civil`, so the `Civil` filter works.
- **Cookies.** These tabs call `fetch` without `credentials`, which defaults to same-origin. That is fine for the normal `/api` setup but would not send the session cookie if `VITE_API_URL` pointed at another origin; `templateApi.js` passes `credentials: "include"`.
- **Loading flashes.** `loadProjects` sets `loading`, and the Projects tab replaces itself with the spinner on every refresh, including after each save from the form.
