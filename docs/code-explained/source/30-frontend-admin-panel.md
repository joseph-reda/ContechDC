---
title: Admin Panel, Dashboard and Office Settings
kind: frontend
project: ContechDC
summary: The administrator's single-page panel at /admin: the tab shell, the dashboard with the read-only office summary, and the Settings tab that edits the office name, prefixes, logo, feature switches and document types.
files: [src/pages/SuperAdminPanel.jsx, src/components/admin/DashboardTab.jsx, src/components/admin/InstancePanel.jsx, src/components/admin/OfficeSettingsTab.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/admin` (and `/` for an admin), tab chosen by the URL hash `#dashboard`, `#users`, `#projects`, `#data`, `#settings`, `#dc` | `admin` only | `src/pages/SuperAdminPanel.jsx` | 132 | `GET /api/admin/system-info`, `POST /api/logout` |
| `#dashboard` | admin | `src/components/admin/DashboardTab.jsx`, `src/components/admin/InstancePanel.jsx` | 193, 75 | `GET /api/users`, `GET /api/projects`, `GET /api/irs`, `GET /api/revs`, `GET /api/shopdrawings` |
| `#settings` | admin | `src/components/admin/OfficeSettingsTab.jsx` | 383 | `GET /api/admin/office-settings`, `PUT /api/admin/office-settings`, `PUT /api/admin/office-settings/logo`, `DELETE /api/admin/office-settings/logo` |

The other tabs (Users, Projects, Data Setup, DC Workspace) are explained in their own PDFs; this document covers the shell they live in.

**Office settings** are the values that make one deployment "this office's site": the office name, the document number prefix (`DOC_PREFIX`, the first part of every cover name such as `BADYA-CON-A7-IR-ARCH-0001-0`), the drawing reference prefix, the logo, the `FEATURE_*` switches (today: checklists) and the IR/CPR/TR document-type switches. They are copied from the environment file into the `settings` table on the server's first start, and from then on edited here (`backend/office-settings.js`). Deployment values (port, cookie name, data folders, database file) stay in the environment file and are shown read-only.

## What the user sees and does

- **Shell.** A header whose navigation items are the six tabs, plus a **DC view** button (opens `/dc/all`) and **Log out**. Under it, the active tab's title and description, and a status line with the server version, environment and database ("v2.0.0 · production · SQLite"). Errors loading the system information appear as a toast.
- **Dashboard.** First the **This office** panel (name, prefixes, cookie, environment file, data folders, Word export order, and On/Off chips for each feature and document type). Then **Control overview**: a "Needs attention" list of pending IR-collection requests and revisions linking to the DC tab, three metric tiles (open requests, open revisions, projects), the six most recent documents, and account counts per role. The dashboard refreshes every 2 minutes while the tab is visible and when the browser tab becomes visible again.
- **Settings.** A form with three sections (Identity, Features, Document types) and a save bar showing **Unsaved changes**, **Discard** and **Save changes**. Under the form: Logo upload/replace/remove, read-only server values, and the change history. Risky changes open a confirmation dialog listing their consequences.

## Diagrams

```mermaid Component tree of the admin panel
flowchart TD
  panel["SuperAdminPanel"] --> toast["Toast"]
  panel --> header["AppHeader (tabs as items)"]
  panel --> instance["InstancePanel (dashboard only)"]
  panel --> active["Active tab component"]
  active --> dash["DashboardTab"]
  active --> users["UsersManagementTab"]
  active --> projects["ProjectsManagementTab"]
  active --> data["DataManagementTab"]
  active --> settings["OfficeSettingsTab"]
  active --> dcmode["DCModeTab"]
  settings --> sw["Switch, History, ChangeValue, Paths"]
  settings --> dlg["Dialog (TemplateDialogs)"]
  instance --> cfg["useInstanceConfig"]
```

```mermaid Saving office settings
sequenceDiagram
  actor Admin
  participant Tab as OfficeSettingsTab
  participant API as Server
  participant Cfg as InstanceConfigProvider
  Admin->>Tab: edit fields, click Save changes
  Tab->>Tab: changedFields builds the patch
  alt prefix changed or something turned off
    Tab-->>Admin: dialog listing consequences
    Admin->>Tab: confirm
  end
  Tab->>API: PUT /api/admin/office-settings (patch)
  API-->>Tab: settings, config, deployment, history, changes
  Tab->>Cfg: reloadConfig()
  Cfg->>API: GET /api/config
  Cfg-->>Tab: header, title, cover prefix and nav update
```

```mermaid Settings form states
stateDiagram-v2
  [*] --> Loading
  Loading --> LoadError: request fails
  LoadError --> Loading: Try again
  Loading --> Clean: settings loaded
  Clean --> Dirty: a field differs
  Dirty --> Clean: Discard
  Dirty --> Confirming: risky patch submitted
  Dirty --> Saving: safe patch submitted
  Confirming --> Saving: confirm
  Confirming --> Dirty: cancel
  Saving --> Clean: saved
  Saving --> Dirty: error shown
```

## How it works

1. **Tab selection by hash.** `SuperAdminPanel` reads `location.hash` and picks the matching entry of `TABS`, defaulting to the dashboard. Clicking a tab calls `navigate({ pathname: "/admin", hash })`, so tabs are linkable and the Back button works. Links elsewhere use plain hashes too (`#dc`, `#users`, `#settings`).
2. **Guard and system info.** Although the route is already wrapped in `ProtectedRoute allowedRoles={["admin"]}`, the panel checks the stored user again and redirects a non-admin to `/dc/all` or `/engineer`. It then loads `GET /api/admin/system-info` once; a 401 clears the stored user and goes to the login page. While this runs the whole panel shows `AppLoading`.
3. **Dashboard data.** `DashboardTab` requests five collections in parallel with `Promise.allSettled`, each with an 8-second timeout (`requestJson`). A failed request keeps the section empty and shows "Some dashboard data could not be refreshed". All counts are computed in the browser (`model` memo). An `AbortController` in a ref cancels the previous load when a new one starts and on unmount.
4. **Office summary.** `InstancePanel` combines two sources: the live instance config from `useInstanceConfig()` (name, prefixes, features, document types, reloaded after a Settings save) and the `instance` part of the system information (cookie, environment file, folders, export order, feature labels), which is read once.
5. **Settings load.** `OfficeSettingsTab` loads `GET /api/admin/office-settings`, which returns `settings`, `config` (public instance config, for the logo URL), `deployment` (server values) and `history` (last 50 audit entries). `formFrom` copies the editable part into `form`.
6. **Editing.** Every keystroke updates `form`; `changedFields` compares it with the saved settings to produce a minimal `patch` (trimmed name, trimmed upper-case prefixes, only switches that changed). `dirty` is true when the patch has keys. The document-number prefix is validated live: `previewCoverName` shows the cover name the prefix would produce, or an error hint when the prefix is not letters/digits separated by single dashes.
7. **Saving.** `onSubmit` refuses when nothing changed or every document type is off. A patch that changes the prefix or turns anything *off* needs confirmation (`needsConfirmation`); `consequences` writes one sentence per change. `save` sends `PUT /api/admin/office-settings` with the patch only, applies the returned state, and reloads the instance config so the header, page title, navigation and cover-name prefix change at once. If that reload fails, the message tells the admin to reload the page.
8. **Logo.** Choosing a file checks its size against `settings.maxLogoBytes` in the browser, then sends the raw bytes with `PUT /api/admin/office-settings/logo` (`sendFile`, name in `X-File-Name`). Removal asks `window.confirm` and calls `DELETE`. Both go through `afterSave`, so the header logo updates too.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/admin/system-info` | `SuperAdminPanel` effect | Version, environment, database, instance details | none | header status line, `InstancePanel` `info` |
| `POST /api/logout` | `handleLogout` (when no `onLogout` prop) | End the session | none | ignored |
| `GET /api/users` | `DashboardTab` | Accounts | none | role counts, account total |
| `GET /api/projects` | `DashboardTab` | Projects | none | project count |
| `GET /api/irs`, `GET /api/revs`, `GET /api/shopdrawings` | `DashboardTab` | Active documents | none | pending counts, recent activity |
| `GET /api/admin/office-settings` | `OfficeSettingsTab` load effect | Current settings and context | none | form, logo, server values, history |
| `PUT /api/admin/office-settings` | `save` | Save changed settings | patch of `instanceName`, `docPrefix`, `sdReferencePrefix`, `features`, `documentTypes` | new state and `changes` labels |
| `PUT /api/admin/office-settings/logo` | `uploadLogo` | Upload or replace the logo | raw image bytes | new state |
| `DELETE /api/admin/office-settings/logo` | `removeLogo` | Remove the logo | none | new state |

## Files

| File | Lines | Role |
|---|---|---|
| `src/pages/SuperAdminPanel.jsx` | 132 | Admin shell: tabs, guard, system info, logout, toast |
| `src/components/admin/DashboardTab.jsx` | 193 | Overview of pending work, metrics, recent activity, accounts |
| `src/components/admin/InstancePanel.jsx` | 75 | Read-only summary of this office's configuration on the dashboard |
| `src/components/admin/OfficeSettingsTab.jsx` | 383 | Edit office identity, switches and logo; show server values and history |

## Functions reference {.page-break}

#### src/pages/SuperAdminPanel.jsx

`TABS` (line 20) lists each tab's `id`, `label`, `description` and `component`. Adding a tab means adding one entry here.

### `Toast({ toast, onClose })`
`src/pages/SuperAdminPanel.jsx:29` · component · not exported

A dismissible notification. Errors use `role="alert"` with `aria-live="assertive"`, others `role="status"` and polite. Renders nothing when `toast.show` is false.

| Prop | Type | Meaning |
|---|---|---|
| `toast` | object | `{ show, message, type }`, type `error`, `warning` or success |
| `onClose` | function | Hides the toast |

### `SuperAdminPanel({ onLogout })`
`src/pages/SuperAdminPanel.jsx:46` · component · exported (default) · calls `GET /api/admin/system-info`

The admin shell. Derives `activeTab` from the URL hash, loads the system information once, and renders the header, the dashboard-only `InstancePanel`, and the active tab's component inside a labelled section.

| Prop | Type | Meaning |
|---|---|---|
| `onLogout` | function | Optional; the app shell's logout (clears the session and stored user). When absent the panel logs out itself. |

**Side effects:** redirects for missing or non-admin users, clears the stored user on 401.

**Inner functions of `SuperAdminPanel`**

| Function | Line | What it does |
|---|---|---|
| `selectTab` | 85 | Navigates to `/admin#<tabId>`. |
| `handleLogout` | 87 | Confirms, calls `onLogout` or posts `/logout` and removes the stored user, then goes to `/login`. |

#### src/components/admin/DashboardTab.jsx

### `requestJson(path, signal)`
`src/components/admin/DashboardTab.jsx:5` · async function · not exported

Fetches `API_URL + path` with credentials, racing it against an 8-second timer that rejects with "Timed out loading <path>". Throws on a non-OK response; always clears the timer.

### `countByRole(users)`
`src/components/admin/DashboardTab.jsx:22` · function · not exported

Returns an object of role to count, for example `{ engineer: 12, dc: 2, admin: 1 }`.

### `DashboardTab()`
`src/components/admin/DashboardTab.jsx:27` · component · exported (default) · calls `GET /api/users`, `/api/projects`, `/api/irs`, `/api/revs`, `/api/shopdrawings`

Loads the five lists, computes a `model` (active and pending IR-collection records, pending revisions and shop drawings, role counts, the six latest documents by `sentAt`/`createdAt`/`updatedAt`, and the metric tiles), and renders the overview. SD tiles and attention items are commented out ("SD hidden per request").

**State:** `data`, `loading`, `error`, `lastUpdated`; ref `controllerRef`.
**Side effects:** a 120-second interval and a `visibilitychange` listener that reload only when the page is visible; both are removed on unmount.

**Inner functions of `DashboardTab`**

| Function | Line | What it does |
|---|---|---|
| `loadDashboardData` | 34 | Aborts the previous load, fetches the five lists with `Promise.allSettled`, stores what succeeded, sets a partial or full error message. |
| `valueAt` | 49 | Returns the value of a fulfilled request or a fallback. |
| `handleVisibility` | 77 | Reloads when the browser tab becomes visible. |

#### src/components/admin/InstancePanel.jsx

### `Row({ label, children })`
`src/components/admin/InstancePanel.jsx:4` · component · not exported

One `<dt>`/`<dd>` pair; shows a dash when `children` is null or undefined.

### `Paths({ values })`
`src/components/admin/InstancePanel.jsx:13` · component · not exported

Lists folders in search order ("A", "then B"), removing duplicates (the same folder can appear twice when `WORD_TEMPLATE_DIR` points at the repository's `Files/`). Accepts a single value or an array. An identical copy lives in `OfficeSettingsTab.jsx:135`.

### `InstancePanel({ info })`
`src/components/admin/InstancePanel.jsx:25` · component · exported (default)

Read-only "This office" summary on the dashboard, with a link to `#settings`. Identity, features and document types come from `useInstanceConfig()` (always current); deployment values and feature labels come from `info`.

| Prop | Type | Meaning |
|---|---|---|
| `info` | object | `systemInfo.instance` from `GET /api/admin/system-info`: `sessionCookieName`, `environmentFile`, `strictPaths`, `wordTemplateDirectories`, `checklistTemplateDirectory`, `excelDirectories`, `exportSectionOrder`, `featureDefinitions` |

#### src/components/admin/OfficeSettingsTab.jsx

Constants: `TYPE_LABELS` (long names of IR, CPR, TR), `LOGO_TYPES` (PNG, JPEG, WebP for the file picker).

| Function | Line | What it does |
|---|---|---|
| `formFrom(settings)` | 24 | Copies the editable fields (name, prefixes, feature and type switches) into a fresh form object. |
| `derivedSdPrefix(docPrefix)` | 34 | The default drawing prefix: inserts `SD` after the first part, `BADYA-CON` becomes `BADYA-SD-CON`. Shown as placeholder and help text. |
| `needsConfirmation(patch)` | 80 | True when the prefix changes or any feature or document type is turned off. |

### `previewCoverName(prefix)`
`src/components/admin/OfficeSettingsTab.jsx:39` · function · not exported

Upper-cases and validates the prefix (`^[A-Z0-9]+(?:-[A-Z0-9]+)*$`), then builds a sample cover name with the shared `coverName` rule for IR, project `PROJECT`, department ARCH, serial 1, revision 0. Returns an empty string for an invalid prefix, which also disables Save.

### `changedFields(form, settings)`
`src/components/admin/OfficeSettingsTab.jsx:46` · function · not exported

Builds the minimal patch: the name trimmed, the two prefixes trimmed and upper-cased, and only the feature and document-type switches whose value differs from the saved one. Sending only changes keeps the server's audit history precise (one entry per real change).

### `consequences(patch, settings)`
`src/components/admin/OfficeSettingsTab.jsx:60` · function · not exported

One plain sentence per change for the confirmation dialog: a prefix change affects every future Word export and file name (stored numbers do not change); a name change shows in header, sign-in page and tab; turning checklists off hides them and exports the cover twice without deleting data; turning a type off stops creation but keeps its records visible.

### `Switch({ id, label, help, checked, onChange, disabled })`
`src/components/admin/OfficeSettingsTab.jsx:86` · component · not exported

A checkbox with `role="switch"`, a visible On/Off state and optional help text linked by `aria-describedby`. `onChange` receives the new boolean.

### `ChangeValue({ value })`
`src/components/admin/OfficeSettingsTab.jsx:99` · component · not exported

Renders one before/after value of the history: On/Off chips for booleans, "(none)" for empty values, otherwise the value in `<code>`.

### `History({ entries })`
`src/components/admin/OfficeSettingsTab.jsx:106` · component · not exported

The change history: each audit entry's summary, date, actor and, when present, the list of field changes with before and after values. Shows "No change recorded yet." when empty.

### `Paths({ values })`
`src/components/admin/OfficeSettingsTab.jsx:135` · component · not exported

Same as `Paths` in `InstancePanel.jsx`: de-duplicated folder list in search order.

### `OfficeSettingsTab()`
`src/components/admin/OfficeSettingsTab.jsx:142` · component · exported (default) · calls `/api/admin/office-settings` and its logo endpoints

The Settings tab. **State:** `data` (last server response), `loadError`, `form`, `reloadKey`, `saving`, `confirming` (list of consequence sentences, or `null`), `message` (`{ tone, text }`), `logoBusy`; ref `fileInput`. Derived: `patch`, `dirty`, `allTypesOff`, `preview`, `logoUrl` (`logoSource`).

**Side effects:** network calls, instance-config reload through `useReloadInstanceConfig`, `window.confirm` before removing the logo.
**Calls:** `getJson`, `sendJson`, `sendFile`, `formatDate`, `formatSize` (from `templateApi.js`), `Dialog` (from `TemplateDialogs.jsx`), `coverName`, `logoSource`.

```jsx src/components/admin/OfficeSettingsTab.jsx:195-200
const onSubmit = (event) => {
  event.preventDefault();
  if (!dirty || allTypesOff) return;
  if (needsConfirmation(patch)) setConfirming(consequences(patch, settings));
  else save();
};
```

Turning something *on* or renaming the office saves directly; anything that removes capability or changes every document name asks first. The rule "at least one document type must stay on" is enforced here and by the disabled Save button.

**Inner functions of `OfficeSettingsTab`**

| Function | Line | What it does |
|---|---|---|
| `applyResponse` | 154 | Stores a server response and resets the form from it. |
| `afterSave` | 173 | Applies the response, shows a success message, reloads the instance config (warning if that fails). |
| `save` | 180 | Sends the patch with `PUT`, closes the dialog, reports "Saved: <labels>." or the error. |
| `onSubmit` | 195 | Validates and either opens the confirmation or saves (see excerpt). |
| `uploadLogo` | 202 | Checks the file size, uploads the raw file, reports "Logo uploaded" or "replaced". Clears the input so the same file can be chosen again. |
| `removeLogo` | 222 | Confirms and deletes the logo; the built-in mark is shown again. |
| `set` | 249 | Returns an `onChange` handler for a text field. |
| `setSwitch` | 250 | Returns an `onChange` handler for one switch of `features` or `documentTypes`. |

## Notes and gotchas

- **Two layers of admin checks.** `ProtectedRoute` and the panel itself check the role in the browser; the server's `requireAdmin` on every `/api/admin/*` route is the real protection.
- **`InstancePanel` mixes live and stale data**: identity and switches refresh after a save, but folders and feature labels come from the system information loaded once when the panel opened.
- **Dashboard counts are computed in the browser** from full collections. "Open requests" and "Inspection requests" count the whole `irs` collection, so CPR and TR records are included.
- **Prefix change does not renumber.** Existing records keep their stored numbers; only cover names and file names built from now on use the new prefix (the confirmation says so).
- **Tests** that change office settings go through `PUT /api/admin/office-settings`, because the environment values are only first-start defaults.
