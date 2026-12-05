---
title: "Admin: Data Management Tab"
kind: frontend
project: ContechDC
summary: How the administrator's "Data Setup" tab edits the catalogs that feed request forms and Word files - location rules, request descriptions and floors, shop-drawing subjects and sheet titles - and hosts the Word template and checklist sections.
files: [src/components/admin/DataManagementTab.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/admin#data` (tab "Data Setup" of `SuperAdminPanel`) | `admin` only | `src/components/admin/DataManagementTab.jsx` | 1,548 | `GET /api/projects`, `GET/POST /api/location-rules`, `GET/POST /api/admin/general-descriptions`, `DELETE /api/admin/general-descriptions/:department`, `POST /api/admin/general-descriptions-sd`, `DELETE /api/admin/general-descriptions-sd/:department`, `GET/POST /api/admin/sheet-titles`, `DELETE /api/admin/sheet-titles/:department`, `GET/POST /api/admin/subject-titles`, `DELETE /api/admin/subject-titles/:department` |

**Where it is shown.** `src/App.jsx:126-133` mounts `SuperAdminPanel` at `/admin` behind `ProtectedRoute allowedRoles={["admin"]}` (admins also get the panel at `/` and on unknown paths, `src/App.jsx:284-319`). The panel's `TABS` array lists this component as `{ id: "data", label: "Data Setup", description: "Locations, templates, and drawing data", component: DataManagementTab }` (`src/pages/SuperAdminPanel.jsx:24`), and the active tab is read from the URL hash, so the tab lives at `/admin#data`. It is rendered with no props (`SuperAdminPanel.jsx:127`).

Every catalog edited here is stored as a JSON value in the `settings` table (keys `location_rules`, `general_descriptions`, `general_descriptions_cpr`, `general_descriptions_ppir`, `general_descriptions_tr`, `general_descriptions_sd`, `sheet_titles`, `subject_titles`). The engineer request form reads them back through public endpoints such as `GET /api/general-descriptions`, `GET /api/locations`, `GET /api/sheet-titles/:department` and `GET /api/subject-titles/:department`.

## What the user sees and does

A heading "Data setup" and a row of section tabs (internal ids in brackets):

| Tab label | Section id | What it edits |
|---|---|---|
| Request locations | `location_rules` | per-project location rules: pattern, location type and floors |
| Word templates | `templates` | delegated to `WordTemplatesSection` (explained in the templates and checklists PDF) |
| Word checklists | `checklists` | delegated to `ChecklistManagementSection`; the tab exists only when the `checklist` feature is on |
| Request descriptions | `descriptions` | IR, CPR and TR description lists and floor lists per department |
| Shop drawing subjects | `subjects` | subject titles per department |
| Drawing lists | `sheets` | sheet titles with abbreviations per department |

Each catalog editor follows the same pattern: pick a department (or a project for location rules), edit a **local draft** list (add, edit in place, remove), then press **Save** to send the whole list, or **Delete All** to remove the department's entry. The one exception is floors: "Add & Save Floor" saves immediately. A spinner covers the whole tab during the first load; toasts report every step (even selecting a department shows an "info" toast).

## Diagrams

```mermaid Component tree of the Data Setup tab
flowchart TD
  panel["SuperAdminPanel (/admin#data)"] --> tab["DataManagementTab"]
  tab --> nav["Section tabs"]
  tab --> loc["Request locations editor"]
  tab --> tpl["WordTemplatesSection"]
  tab --> chk["ChecklistManagementSection (feature checklist)"]
  tab --> desc["Request descriptions editor (IR, CPR, TR)"]
  desc -.-> sd["SD descriptions editor (unreachable)"]
  tab --> subj["Shop drawing subjects editor"]
  tab --> sheets["Drawing lists editor"]
  chk -.-> feature["useFeature('checklist')"]
```

```mermaid Draft-then-save flow of a catalog editor (descriptions shown)
sequenceDiagram
  actor Admin
  participant UI as Descriptions editor
  participant Tab as DataManagementTab state
  participant API as Node API
  participant DB as settings table
  Admin->>UI: choose department and type
  UI->>Tab: handleSelectDepartment copies catalog into editingDescriptions
  Admin->>UI: add, edit or remove lines
  UI->>Tab: update local draft only
  Admin->>UI: click Save
  UI->>Tab: handleSaveDescriptions
  Tab->>API: POST /api/admin/general-descriptions with department, type, base, floors
  API->>DB: replace values for that department
  API-->>Tab: success
  Tab->>API: GET /api/admin/general-descriptions
  API-->>Tab: all five catalogs
  Tab-->>Admin: toast and refreshed lists
```

```mermaid Settings keys written by each editor
flowchart LR
  loc["Request locations"] --> k1["location_rules"]
  desc["Request descriptions"] --> k2["general_descriptions (IR)"]
  desc --> k3["general_descriptions_cpr (Civil only)"]
  desc --> k4["general_descriptions_tr"]
  sdEd["SD descriptions (unreachable)"] --> k5["general_descriptions_sd"]
  subj["Shop drawing subjects"] --> k6["subject_titles"]
  sheets["Drawing lists"] --> k7["sheet_titles"]
```

## How it works

1. **Mount.** `useEffect` at line 105 calls `loadAllData()`, which runs five loaders in parallel: projects, location rules, all description catalogs (one call returns all five), sheet titles and subject titles. Until they all finish, the whole tab (including the template and checklist sections) shows a spinner.
2. **Normalising sheet titles.** `loadAllSheetTitles` accepts both old string entries and `{ title, abbr }` objects, fills missing abbreviations with `getInitialsFromTitle`, and drops blank titles.
3. **Keeping the selection after a save.** `loadAllDescriptions` re-selects the department and type that were active, so the editor does not jump back to Architectural after every save. CPR always uses the `Civil` entry.
4. **Location rules.** The project cards list every project with its rule count. Editing copies that project's rules into `editingProjectRules`; new rules are appended locally; Save posts the full list to `POST /api/location-rules`. "Delete all rules" posts an empty list for the project. The server requires a non-blank pattern, type and floor names, unique patterns and at most 200 rules (`server.js:889-911`).
5. **Descriptions.** The type buttons switch between IR, CPR and TR. For IR and TR the admin picks one of five departments (keys are full names such as `Architectural`, which is what `GET /api/general-descriptions` maps the abbreviations to). Base descriptions are draft-then-save; floors are added from a list of common floors or typed in, are checked for duplicates without regard to case, and are saved straight away through `persistDescriptions`.
6. **Subjects and sheets.** Simple per-department string lists (subjects) or `{ title, abbr }` lists (sheets), draft-then-save, with Delete All per department.
7. **Delete All** in every editor asks `window.confirm` and calls the matching `DELETE` endpoint, which removes the department key from the stored object.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/projects` | `loadProjects` | project cards | none | `data.projects` object |
| `GET /api/location-rules` | `loadLocationRules` | all rules | none | `data.location_rules` |
| `POST /api/location-rules` | `handleSaveProjectRules`, `handleDeleteProjectRules` | replace one project's rules | `project`, `rules` | status only, then reload |
| `GET /api/admin/general-descriptions` | `loadAllDescriptions` | IR, CPR, PPIR, TR and SD catalogs | none | five state objects plus the active draft |
| `POST /api/admin/general-descriptions` | `persistDescriptions` | replace one department's list | `department`, `type`, `descriptions.base`, `descriptions.floors` | error text or success, then reload |
| `DELETE /api/admin/general-descriptions/:department?type=` | `handleDeleteDepartmentDescriptions` | remove a department entry | none | status, then reload |
| `POST /api/admin/general-descriptions-sd` | `handleSaveSDDescriptions` | replace SD base and elements | `department`, `descriptions.base`, `descriptions.elements` | status, then reload |
| `DELETE /api/admin/general-descriptions-sd/:department` | `handleDeleteSDDepartment` | remove SD entry | none | status, then reload |
| `GET /api/admin/sheet-titles` | `loadAllSheetTitles` | all sheet titles | none | normalised `{ title, abbr }` lists |
| `POST /api/admin/sheet-titles` | `handleSaveSheets` | replace one department | `department`, `sheets` | status, then reload |
| `DELETE /api/admin/sheet-titles/:department` | `handleDeleteDepartmentSheets` | remove department | none | status, then reload |
| `GET /api/admin/subject-titles` | `loadAllSubjectTitles` | all subject titles | none | lists per department |
| `POST /api/admin/subject-titles` | `handleSaveSubjects` | replace one department | `department`, `subjects` | status, then reload |
| `DELETE /api/admin/subject-titles/:department` | `handleDeleteDepartmentSubjects` | remove department | none | status, then reload |

## Files

| File | Lines | Role |
|---|---|---|
| `src/components/admin/DataManagementTab.jsx` | 1,548 | Constants (`DEPARTMENTS` with full names, `COMMON_FLOORS`), the `getInitialsFromTitle` helper, and the `DataManagementTab` component: state (lines 38-86), loaders (105-249), four groups of handlers (254-801), and one large render with five inline editors (823-1546). |

## Functions reference {.page-break}

#### src/components/admin/DataManagementTab.jsx

### `getInitialsFromTitle(title)`
`src/components/admin/DataManagementTab.jsx:27` · function · not exported

Makes a fallback abbreviation for a sheet title: `"XX"` for an empty title, the first two letters of a one-word title, otherwise the first letters of the first two words, upper-cased. `"SUNSCREEN ELEVATION 1"` becomes `"SE"`.

| Parameter | Type | Meaning |
|---|---|---|
| `title` | string | sheet title |

**Returns:** a two-letter string. **Called by:** `loadAllSheetTitles`, `handleAddSheet`, `handleSaveSheets`.

### `DataManagementTab()`
`src/components/admin/DataManagementTab.jsx:37` · React component · default export · catalog endpoints listed above

The whole tab. It has no props. It keeps one block of state per editor: location rules (`locationRules`, `projects`, `editingProjectRules`, `newRule`), descriptions (five catalog objects, `selectedDepartment`, `descriptionType`, `editingDescriptions`, `editingSDDescriptions`, `newDescription`, `customFloor`), sheets (`sheetTitles`, `selectedSheetDept`, `editingSheets`, `newSheet`) and subjects (`subjectTitles`, `selectedSubjectDept`, `editingSubjects`, `newSubject`), plus `loading`, `saving`, `toast` and `activeSection`. `useFeature("checklist")` decides whether the Word checklists tab is listed. A small `stats` memo (line 804) counts projects with rules and departments per catalog; only `projectsWithRules` is displayed.

**Returns:** JSX: spinner during the first load, then the section tabs and the active editor.
**Side effects:** network calls, `window.confirm` prompts, toast timer cleared on unmount.
**Calls:** `WordTemplatesSection`, `ChecklistManagementSection` (both receive `showToast`), `useFeature`, `getInitialsFromTitle`.

```jsx src/components/admin/DataManagementTab.jsx:432-451
const persistDescriptions = async (descriptions, successMessage) => {
  if (!descriptions.department) { showToast("Department is required", "error"); return false; }
  setSaving(true);
  try {
    const requestData = {
      department: descriptions.department,
      descriptions: {
        base: descriptions.base.filter(item => item.trim() !== ""),
        floors: descriptions.floors.filter(item => item.trim() !== ""),
      },
      type: descriptions.type,
    };
    const res = await fetch(`${API_URL}/admin/general-descriptions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestData),
    });
```

Only `base` and `floors` are sent. The server stores `base`, `floors` **and `levels`** (`server.js:1301`), so a missing `levels` is saved as an empty list. The default Survey catalog has levels (`FFL`, `SSL`, `TOS`, `TOC`, `server.js:148`) that the engineer form uses, so saving the Survey IR or TR descriptions from this tab erases them. See the Notes.

**Inner functions of `DataManagementTab`**

Loading and toast:

| Function | Line | What it does |
|---|---|---|
| `showToast` | 92 | `useCallback`; shows a toast for 3 s (6 s for errors), replacing any earlier one. Only `error` and `warning` get their own colour; `info` looks like success. |
| `loadAllData` | 109 | Sets `loading` and runs the five loaders with `Promise.all`. |
| `loadProjects` | 127 | Fetches `/projects` into `projects`. |
| `loadLocationRules` | 139 | Fetches `/location-rules` into `locationRules`. |
| `loadAllDescriptions` | 152 | Fetches all description catalogs, stores the five objects, rebuilds `editingDescriptions` for the active department and type (CPR forces `Civil`), and resets the SD draft. |
| `loadAllSheetTitles` | 198 | Fetches sheet titles, normalises them to `{ title, abbr }`, and opens the first department (Architectural). |
| `loadAllSubjectTitles` | 230 | Fetches subject titles and opens the first department. |

Location rules:

| Function | Line | What it does |
|---|---|---|
| `handleEditProjectRules` | 254 | Copies one project's rules into the editor draft. |
| `handleAddNewRule` | 260 | Requires a pattern, appends `newRule` to the draft and clears the inputs (type may be blank here, the server will refuse it on save). |
| `handleRemoveRule` | 273 | Removes a rule from the draft by index. |
| `handleUpdateRule` | 281 | Sets one field (`pattern`, `type` or `floors`) of a draft rule. |
| `handleSaveProjectRules` | 289 | Posts the draft rules for the project, then reloads rules and projects. On failure it shows a generic message, not the server's reason. |
| `handleDeleteProjectRules` | 318 | Confirms, posts an empty rule list for the project, reloads, and closes the editor if it showed that project. |

Request descriptions (IR, CPR, TR):

| Function | Line | What it does |
|---|---|---|
| `handleSelectDepartment` | 348 | Sets department and type and copies the matching catalog entry (CPR always `Civil`, PPIR and TR per department) into the draft. |
| `handleAddDescription` | 371 | For a base description, appends it to the draft. For a floor, takes the typed or selected floor, refuses duplicates, appends it and saves at once through `persistDescriptions`. |
| `handleRemoveBaseDescription` | 400 | Removes a base description from the draft. |
| `handleRemoveFloor` | 408 | Removes a floor from the draft (saved only on Save). |
| `handleUpdateBaseDescription` | 416 | Edits a base description in place. |
| `handleUpdateFloor` | 424 | Edits a floor name in place. |
| `persistDescriptions` | 432 | Posts the department's base and floors with the type, reloads the catalogs, and returns `true` or `false`. |
| `handleSaveDescriptions` | 468 | Saves the current draft through `persistDescriptions`. |
| `handleDeleteDepartmentDescriptions` | 470 | Confirms and deletes the department entry for the current type, then reloads. |

Shop drawing descriptions (the editor exists, but no button sets `descriptionType` to `"sd"`, so these handlers cannot be reached from the UI):

| Function | Line | What it does |
|---|---|---|
| `handleSelectSDDepartment` | 496 | Loads one department's SD base and elements into the SD draft. |
| `handleAddSDDescription` | 509 | Appends the typed text as a base description or an element. |
| `handleRemoveSDBase` | 526 | Removes an SD base description by index. |
| `handleRemoveSDElement` | 534 | Removes an SD element by index. |
| `handleUpdateSDBase` | 542 | Edits an SD base description in place. |
| `handleUpdateSDElement` | 550 | Edits an SD element in place. |
| `handleSaveSDDescriptions` | 558 | Posts base and elements to `/admin/general-descriptions-sd`, then reloads. |
| `handleDeleteSDDepartment` | 592 | Confirms and deletes the department's SD entry. |

Drawing lists (sheet titles):

| Function | Line | What it does |
|---|---|---|
| `handleSelectSheetDept` | 618 | Copies one department's sheets into the draft. |
| `handleAddSheet` | 624 | Appends `{ title, abbr }`, generating the abbreviation when it is empty. |
| `handleRemoveSheet` | 638 | Removes a sheet from the draft. |
| `handleUpdateSheetTitle` | 646 | Edits a sheet title in place. |
| `handleUpdateSheetAbbr` | 654 | Edits a sheet abbreviation in place. |
| `handleSaveSheets` | 662 | Drops blank titles, fills missing abbreviations, posts the list, then reloads. |
| `handleDeleteDepartmentSheets` | 693 | Confirms and deletes the department's sheets. |

Shop drawing subjects:

| Function | Line | What it does |
|---|---|---|
| `handleSelectSubjectDept` | 717 | Copies one department's subjects into the draft. |
| `handleAddSubject` | 723 | Appends the trimmed subject. |
| `handleRemoveSubject` | 736 | Removes a subject from the draft. |
| `handleUpdateSubject` | 744 | Edits a subject in place. |
| `handleSaveSubjects` | 752 | Drops blanks, posts the list, then reloads. |
| `handleDeleteDepartmentSubjects` | 782 | Confirms and deletes the department's subjects. |

## Notes and gotchas

- **Saving Survey descriptions erases its levels.** The draft has no `levels` field and the server overwrites the whole department entry (see the excerpt above). This also applies to TR.
- **Floor names in location rules cannot contain spaces when typed.** The floors input (line 992-996) is controlled through `value.split(",").map(f => f.trim())`; a space typed at the end of a word is trimmed away before the next key, so "1st Floor" becomes "1stFloor" unless pasted. A trailing comma creates a blank floor, which the server refuses ("Location floor cannot be blank").
- **Unsaved drafts are dropped silently** when another department, type or project is selected; there is no "unsaved changes" warning.
- **Adding a floor saves the whole draft,** including base descriptions that were edited but not yet saved.
- **Unreachable editors.** The SD description editor (lines 1117-1149 and the eight SD handlers) and the PPIR catalog (loaded into `ppirDescriptions`) have no button that opens them. The "Shop drawing subjects" and "Drawing lists" tabs stay visible although shop drawings are hidden elsewhere "per request".
- **Department keys are full names** (`Architectural`, `Electrical`, ...), unlike the abbreviations (`ARCH`, `ELECT`) used for records. The public `GET /api/general-descriptions` maps between them; for subjects and sheets the engineer form calls `/api/{subject,sheet}-titles/:department` with its own department name (`EngineerPage.jsx:435-444`), not verified here to use the same spelling.
- **Errors:** several handlers call `res.json()` on a failed response without a `catch` (lines 453, 581, 682, 703, 771, 792), so a non-JSON error replaces the real message; location-rule and subject saves ignore the server's message entirely.
- `DELETE` URLs put the department name in the path without `encodeURIComponent` (lines 474, 596, 697, 786). The fixed department list makes this harmless today.
- Like the DC tab, this screen uses the older Tailwind and emoji look rather than direction C, and draws its own toast instead of using the panel's.
