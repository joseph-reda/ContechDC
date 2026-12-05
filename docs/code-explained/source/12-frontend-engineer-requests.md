---
title: Engineer Request Screen
kind: frontend
project: ContechDC
summary: How an engineer raises a new inspection request (IR) or concrete pouring request (CPR), creates a revision, and how the two form controls used on that screen work.
files: [src/pages/EngineerPage.jsx, src/components/SearchableInput.jsx, src/components/ReferenceDrawingsInput.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/engineer`, `/engineer?type=ir`, `/engineer?type=cpr`, and `/` or `*` when the signed-in user is an engineer or head | roles `engineer` and `head` | `src/pages/EngineerPage.jsx` | 1,459 | `GET /api/projects`, `GET /api/irs/next-number`, `GET /api/locations`, `GET /api/general-descriptions`, `GET /api/checklists/options`, `POST /api/irs`, `POST /api/revs` (plus the hidden shop-drawing calls listed under API calls) |

The screen is the engineer's "new request" page. It is mounted by `src/App.jsx` inside `ProtectedRoute allowedRoles={["engineer", "head"]}`, always without props, so the `fixedRequestType` prop of `EngineerPage` is never set in the current routing (see Notes and gotchas).

Terms used below:

- **IR**: inspection request. **CPR**: concrete pouring request (Civil engineers only). **PPIR** and **TR**: post-pour inspection report and test report; the page still contains code for them, but it no longer offers them (they fall back to IR).
- **SD**: shop drawing. The SD form is still in the file but hidden "per request": `?type=sd` falls back to IR and the SD tab is commented out.
- **Serial / document number**: the server allocates the next number per project and discipline. The page shows a preview of it and sends it back on submit, so the server can refuse the request if somebody else took that number in between.

## What the user sees and does

1. A header (`AppHeader current="new"`), a title such as "Inspection request", and a line "Raised by *user* · *department* discipline".
2. A tab bar with **IR** and, for Civil engineers whose account allows it, **CPR**. Next to it are **Reports** (goes to `/engineer/reports`) and **Create revision** (opens a dialog).
3. The **details** card: Project, Location, Work Description (CPR: Pouring Element), and Floor. Surveyors get an extra Survey Level field. When a project is chosen, a blue box shows "Next number will be: …", the number the server will assign.
4. The **Attachments & References** card: free-text IR attachment chips, an optional Word checklist (when the office has the checklist feature), drawing references (not for CPR), and a Reference Method text field (not for CPR).
5. The **Final description** card: a sentence built automatically from the chosen fields, which the engineer may edit by hand.
6. A large submit button, disabled until every required field is set and the number preview has loaded.

Screen states:

- **No allowed type**: if the office switched off every type the account may create, the page shows only "No request type is available".
- **Loading**: spinners inside the inputs (projects, descriptions, checklists) and a "Calculating the authoritative next number…" box.
- **Error**: the number preview shows a red alert; a failed catalog load shows an amber notice and built-in fallback options; save errors appear as toasts from `useNotifications`.
- **Success**: a toast with the new document number (or a warning when the serial is shared with another request), and the form is reset.

## Diagrams

```mermaid Component tree of the engineer request screen
flowchart TD
  app["App.jsx route /engineer"] --> guard["ProtectedRoute (engineer, head)"]
  guard --> page["EngineerPage"]
  page --> header["AppHeader"]
  page --> si["SearchableInput (project, location, description, floor, survey level)"]
  page --> refs["ReferenceDrawingsInput"]
  page --> preview["NextNumberPreview (inner component)"]
  page --> revdlg["Create revision dialog (inline JSX)"]
  revdlg --> si2["SearchableInput (revision project)"]
  page --> feedback["LoadingIndicator and useNotifications"]
  page --> ctx["useFeature and useInstanceConfig"]
```

```mermaid Submitting a new IR or CPR
sequenceDiagram
  actor Eng as Engineer
  participant Page as EngineerPage
  participant API as Node API
  Eng->>Page: choose project
  Page->>API: GET /api/irs/next-number
  API-->>Page: preview with irNo
  Page->>API: GET /api/locations and GET /api/general-descriptions
  API-->>Page: locations, descriptions, floors
  Eng->>Page: choose location and description, click Submit
  Page->>Page: handleSave validates fields
  Page->>API: POST /api/irs with expectedIrNo
  alt number still free
    API-->>Page: 200 item with irNo
    Page->>Page: toast, resetForm, loadProjects, refresh preview
  else number changed
    API-->>Page: 409 with new preview
    Page->>Page: show new preview and error toast
  end
```

```mermaid How the final description is produced
stateDiagram-v2
  [*] --> Generated
  Generated --> Generated: field changes rebuild the text
  Generated --> Editing: Edit clicked
  Editing --> Generated: Cancel (never edited before)
  Editing --> Locked: Save
  Locked --> Editing: Edit clicked
  Locked --> Generated: resetForm or project change
```

## How it works

1. **Deciding the request type** (`EngineerPage.jsx:47-71`). The type comes from `fixedRequestType` or the `?type=` query string, defaulting to `ir`. `ppir`, `tr` and `sd` are mapped back to `ir`. `allowedTypes` is the account's `allowedRequestTypes` (read from browser storage with `readStoredUser`), minus `ppir`, `tr` and `sd`, and minus any type the office switched off (`documentTypes` from `useInstanceConfig`). An effect rewrites the URL to the first allowed type when the current one is not allowed.
2. **Department** (`:57-59`). The stored department is normalised with `normalizeChecklistDepartment`; anything recognised as structural (`ST`) is sent to the server as `Civil`. `isCivilEngineer` gates the CPR tab and CPR revisions.
3. **Loading data on mount and on project change**:
   - projects and their counters, once on mount (`loadProjects`, `:204-226`);
   - the authoritative next number for the chosen project, type and department, with an `AbortController` so a quick change of project does not show a stale number (`:228-263`);
   - locations and the `types_map` that adds a location type to the description (`:266-294`);
   - descriptions and floors from the project catalog, with built-in fallbacks `FALLBACK_DESCRIPTIONS` and `FALLBACK_FLOORS` (`loadDescriptions`, `:373-418`);
   - checklist options for the main form (`:307-342`) and, separately, for the revision dialog's own project (`:346-370`).
   A separate effect clears location, description, floor and final description whenever the project or type changes (`:296-305`).
4. **Building the final description** (`:603-631`). Unless the engineer is editing or has saved a manual edit, an effect rebuilds the text. For IR it is `description + " For floor" + survey level + " (location type)" + " At location"`; for CPR it is `Concrete Pouring Request For element For floor At location`.
5. **Submitting** (`handleSave`, `:634-775`). A `useRef` lock (`saveLock`) blocks double submission. The function validates the fields, refuses to submit until the number preview is loaded, then posts to `/api/irs`. The payload carries `expectedIrNo`; the server compares it with its own next number and answers 409 with a fresh `preview` when they differ. On success the page warns if the serial is shared with other requests (`duplicateSerialRequests`), resets the form, reloads projects and bumps `numberPreviewRefresh` to fetch the next number.
6. **Creating a revision** (`openRevisionDialog`, `handleSaveRev`, `:777-862`). The dialog asks for a project, a revision number (a whole number, checked with `parseRevision`), an optional checklist and a note. Choosing the parent request is switched off by the constant `REV_PARENT_SELECTION_ENABLED = false`, so the revision is posted to `/api/revs` with only the project, type (`IR_REVISION` or `CPR_REVISION`) and number.

## API calls

| Method + path | Called from | Purpose | Request body / query | Response used for |
|---|---|---|---|---|
| `GET /api/projects` | `loadProjects` | project list and counters | none | `projects` dropdown, `projectCounters` (SD preview only) |
| `GET /api/irs/next-number` | `loadNumberPreview` | next document number | `project`, `requestType`, `department` | `numberPreview.irNo`, shown and sent back as `expectedIrNo` |
| `GET /api/locations` | `loadLocations` | locations of the project | `project` | Location options, `typesMap` |
| `GET /api/general-descriptions` | `loadDescriptions` | catalog of work descriptions | `project`, `dept`, `requestType` | `base`, `floors`, `levels` (survey) |
| `GET /api/checklists/options` | `fetchChecklistOptions` | Word checklists for the department | `requestType`, `department`, `project` | checklist `<select>` in the form and the revision dialog |
| `POST /api/irs` | `handleSave` | create IR or CPR | project, location, `desc`, `category`, `tags`, `refDrawings`, `refMethod`, floor, `expectedIrNo`, `checklistId` | toast with `item.irNo`; on 409 the new `preview` |
| `POST /api/revs` | `handleSaveRev` | create IR or CPR revision | project, `revText`, `revNote`, `revisionType`, `parentRequestType`, `checklistId` | success toast |
| `GET /api/irs` | `openRevisionDialog` | parent list for the revision | none | not reached while `REV_PARENT_SELECTION_ENABLED` is false |
| `GET /api/subject-titles/:dept`, `GET /api/sheet-titles/:dept` | `loadSdData` | SD subjects and sheet titles | department name | hidden SD form only |
| `GET /api/sd-types` | `fetchTypes` | SD proto-types for a project | `project` | hidden SD form only |
| `POST /api/shopdrawings` | `handleSave` (SD branch) | create a shop drawing | subject, proto-types, sheets | hidden SD form only |

## Files

| File | Lines | Role |
|---|---|---|
| `src/pages/EngineerPage.jsx` | 1,459 | the whole screen: state, data loading, validation, submit, revision dialog, hidden SD form |
| `src/components/SearchableInput.jsx` | 170 | accessible type-to-filter dropdown used for every list field; also used by the DC request form |
| `src/components/ReferenceDrawingsInput.jsx` | 71 | chip list editor for drawing references (`refDrawings`) |

## Functions reference {.page-break}

#### src/pages/EngineerPage.jsx

### `fetchChecklistOptions({ requestType, department, project })`
`src/pages/EngineerPage.jsx:32` · async function · not exported · calls `GET /api/checklists/options`

Loads the Word checklists an engineer may attach. Checklists can be limited to some projects, so the project is part of the query when one is chosen.

| Parameter | Type | Meaning |
|---|---|---|
| `requestType` | string | `ir` or `cpr`; upper-cased for the query |
| `department` | string | checklist department key (`ARCH`, `ST`, `MEP`, `ELEC`) |
| `project` | string | optional project name |

**Returns:** `Promise<Array>` of `{ id, number, name }` options; an empty array when the server sends no `options` array.
**Side effects:** network call. Throws an `Error` with the server's message when the response is not OK.
**Called by:** the checklist effect (`:321`) and the revision-checklist effect (`:352`).

### `EngineerPage({ fixedRequestType })`
`src/pages/EngineerPage.jsx:41` · React component · default export · calls the endpoints in the API calls table

The engineer request screen. It holds about 60 pieces of `useState` for the IR/CPR form, the hidden SD form, the catalogs, the number preview and the revision dialog, and renders one of three views: "No request type is available", a TR-not-enabled card (only reachable with `fixedRequestType`), or the form.

| Prop | Type | Meaning |
|---|---|---|
| `fixedRequestType` | string, default `""` | forces a request type instead of reading `?type=`; no route passes it today |

**Returns:** JSX.
**Side effects:** reads the stored user, fetches catalogs, posts requests and revisions, rewrites the `type` query parameter, shows toasts.
**Calls:** `fetchChecklistOptions`, `parseRevision`, `normalizeChecklistDepartment`, `checklistDepartmentDiagnostic`, `readStoredUser`, `useFeature`, `useInstanceConfig`, `useRouteTransition`, `useNotifications`.

```jsx src/pages/EngineerPage.jsx:719-742
if (!numberPreview?.irNo || loadingNumberPreview) {
  showToastMessage("Wait until the server confirms the next request number", "error");
  return;
}
saveLock.current = true;
setSaving(true);
const payload = {
  project: selectedProject,
  location: selectedLocation,
  desc: descriptionToSubmit,
  ...
  expectedIrNo: numberPreview.irNo,
  ...(checklistEnabled && selectedChecklistId ? { checklistId: selectedChecklistId } : {}),
};
```

The page never invents a number itself: it waits for the server's preview and sends it back as `expectedIrNo`. If another engineer submitted first, the server answers 409 with the new preview, which the page shows (`:764`), so the engineer sees which number they will really get before trying again.

**Inner functions of `EngineerPage`**

| Function | Line | What it does |
|---|---|---|
| `getDepartmentAbbr` | 160 | Maps a department name to `ARCH`, `ST`, `ELECT`, `MECH` or `SURV`; unknown or empty gives `ST`. Used only by the SD number builders. |
| `getInitialsFromTitle` | 172 | Two-letter abbreviation of a sheet title: first two letters of one word, or first letters of the first two words; `XX` when empty. |
| `generateSheetNumber` | 183 | Builds an SD sheet number `BA-CON-{PROJECT}-SD-{DEPT}-{type}-{level}-{abbr}-{NNN}`; an effect at line 194 refreshes all sheet numbers when their inputs change. |
| `loadProjects` | 208 | `GET /api/projects`; stores sorted project names and each project's `counters`. On failure it falls back to four placeholder names. |
| `loadNumberPreview` | 236 | Inside an effect: `GET /api/irs/next-number` with an abort signal; sets `numberPreview` or `numberPreviewError`. |
| `loadLocations` | 276 | Inside an effect: `GET /api/locations?project=`; sets `locations` and `typesMap`, or a single "No locations configured" entry on error. |
| `loadChecklists` | 321 | Inside an effect: calls `fetchChecklistOptions` for the main form and keeps the current choice only if it is still offered. |
| `loadDescriptions` | 373 | `useCallback`: `GET /api/general-descriptions`; fills base descriptions, floors and survey levels, falling back to the built-in lists and showing a notice on error. |
| `loadSdData` | 423 | Inside an effect (SD only): loads subject titles and sheet titles with their abbreviations for the department. |
| `fetchTypes` | 488 | Inside an effect (SD only): `GET /api/sd-types?project=` for the proto-type buttons. |
| `handleAddProtoType` | 509 | Adds an SD proto-type with an empty level list, ignoring duplicates. |
| `handleAddLevel` | 516 | Appends a level to one proto-type. |
| `handleRemoveLevel` | 525 | Removes a level from one proto-type. |
| `handleRemoveProtoType` | 533 | Removes a proto-type. |
| `handleAddSheet` | 538 | Appends an empty SD sheet row with revision `0`. |
| `handleRemoveSheet` | 542 | Removes a sheet row, keeping at least one. |
| `handleSheetChange` | 546 | Sets one field of a sheet row; for `sheetTitle` it also fills `sheetAbbr` from `sheetTitleAbbrMap` or `getInitialsFromTitle`. |
| `handleSheetTypeChange` | 556 | Sets a sheet's type and clears its level. |
| `handleAddIrTag` | 562 | Adds the trimmed attachment text as a chip in `irTags`. |
| `handleKeyPress` | 568 | Enter in the attachment field adds the chip instead of submitting. |
| `removeTag` | 574 | Removes a chip by index through the given setter. |
| `resetForm` | 578 | Clears every IR/CPR and SD field (project is cleared separately by the callers). |
| `handleSave` | 634 | Validates and submits: `POST /api/shopdrawings` for SD, otherwise `POST /api/irs`; handles the 409 preview and duplicate-serial warning. |
| `handleSaveRev` | 777 | Validates the revision dialog and posts `POST /api/revs` with `IR_REVISION` or `CPR_REVISION`; CPR revisions are refused for non-Civil engineers. |
| `openRevisionDialog` | 840 | Opens the dialog and clears its choices; would load parent requests from `GET /api/irs` if `REV_PARENT_SELECTION_ENABLED` were true. |
| `switchRequestType` | 864 | Tab click: refuses CPR for non-Civil engineers, changes `?type=`, resets the form and project. |
| `getNextNumberPreview` | 875 | For IR/CPR returns the server preview `numberPreview.irNo`; for SD builds a local estimate from the SD counter. |
| `NextNumberPreview` | 892 | Inner component that renders the loading box, the error alert or the "Next number will be" box. |

Inline handlers in the JSX (not named functions) also start editing the final description (`:1364`), save the manual edit and set `hasEditedFinalDesc` (`:1367`), and close the revision dialog (`:1404`).

#### src/components/SearchableInput.jsx

### `normalizeSearchText(value)`
`src/components/SearchableInput.jsx:3` · function · not exported

Makes search tolerant of case and of Arabic spelling variants: lower-cases, applies Unicode NFKD, removes Arabic diacritics (U+064B to U+065F and U+0670), and folds the alef, yeh, teh marbuta and hamza variants to one form. Both the query and each option go through it.

| Parameter | Type | Meaning |
|---|---|---|
| `value` | any | text to normalise; `null` and `undefined` become `""` |

**Returns:** the normalised string.

### `SearchableInput({ label, options, value, onChange, placeholder, disabled, loading, noOptionsMessage })`
`src/components/SearchableInput.jsx:12` · React component · default export

A combobox: a text input that opens a list of options, filters it as the user types, and is fully keyboard driven (Arrow keys, Home, End, Enter, Escape, Tab). It follows the ARIA combobox pattern (`role="combobox"`, `aria-activedescendant`, a polite live region announcing the number of options). The user can only pick a value from `options`: typed text is used for filtering and is cleared when the menu closes.

| Prop | Type | Meaning |
|---|---|---|
| `label` | string | visible label, also used in ARIA labels |
| `options` | string array | values to choose from |
| `value` | string | the selected value (controlled) |
| `onChange` | function | called with the chosen option |
| `placeholder` | string | default `"Select…"` |
| `disabled`, `loading` | boolean | disable the field; `loading` shows a spinner instead of the toggle button |
| `noOptionsMessage` | string | text shown when nothing matches |

**Returns:** JSX.
**Side effects:** a document-level `pointerdown` listener that closes the menu on outside clicks.

> **Warning:** `EngineerPage` passes `creatable`, `className` and `dropdownClassName` to this component, but it does not read them. In particular "creatable" fields such as Survey Level ("Select or type level…") cannot accept a value that is not in the list.

**Inner functions of `SearchableInput`**

| Function | Line | What it does |
|---|---|---|
| `closeMenu` | 36 | Closes the list, clears the query and the active option. |
| `openMenu` | 42 | Opens the list (unless disabled or loading) with an optional starting index. |
| `handlePointerDown` | 57 | Document listener: closes the menu when the pointer goes down outside the wrapper. |
| `selectOption` | 64 | Calls `onChange`, closes the menu and returns focus to the input. |
| `handleKeyDown` | 70 | Keyboard navigation and selection on the input. |

#### src/components/ReferenceDrawingsInput.jsx

### `normalizeReferences(values)`
`src/components/ReferenceDrawingsInput.jsx:6` · function · not exported

Turns any value into a clean list: strings, trimmed, empty ones dropped, duplicates removed, at most `MAX_REFERENCES` (20).

| Parameter | Type | Meaning |
|---|---|---|
| `values` | any | usually the `refDrawings` array; non-arrays become `[]` |

**Returns:** `string[]`.

### `ReferenceDrawingsInput({ value, onChange, disabled })`
`src/components/ReferenceDrawingsInput.jsx:18` · React component · default export

The one control for drawing and SD references on the engineer form. The engineer types a reference (up to 250 characters) and presses Enter or "Add reference"; each reference becomes a removable chip and a counter shows `n/20`. The value is stored on the record as `refDrawings`, which the Word export prints as `refSD`.

| Prop | Type | Meaning |
|---|---|---|
| `value` | string array | current references (controlled), default `[]` |
| `onChange` | function | receives the new array |
| `disabled` | boolean | disables input, add and remove |

**Returns:** JSX.

**Inner functions of `ReferenceDrawingsInput`**

| Function | Line | What it does |
|---|---|---|
| `addReference` | 24 | Adds the trimmed draft unless it is empty, already present, or the list is full; clears the draft. |
| `removeReference` | 31 | Calls `onChange` without the given reference. |

## Notes and gotchas

- **Who the user is.** The page reads the user from browser storage (`readStoredUser`), not from the server. The server still checks the session and the allowed types on every call (`/api/irs/next-number` answers 403 when the type is not allowed).
- **Department sent to the server.** A structural department is sent as `Civil`; CPR is only offered when `normalizeChecklistDepartment` returns `ST`.
- **Surveyors and checklists.** The checklist department list has no survey alias, so for a `SURV` engineer (when the checklist feature is on) the checklist field shows the "Unrecognized checklist department" diagnostic instead of the usual empty message.
- **Hidden features.** SD (shop drawings), PPIR and TR are still coded in this file but not reachable. The SD code builds numbers with a hard-coded `BA-CON-` prefix rather than the instance's `DOC_PREFIX`; review it before switching SD back on.
- **Dead branch.** `fixedRequestType` is never passed by `App.jsx` (`/engineer/tr` redirects to `/engineer-records`), so the "TR creation is not enabled" card and the `navigate` branch of `switchRequestType` are not reachable.
- **Global style.** The page injects a `<style>` element that sets `td { position: relative }` and forces `.overflow-x-auto` to `overflow: visible`; while the page is mounted this applies to the whole document.
- **Revision dialog.** It is a plain overlay: no `role="dialog"`, no focus trap and no Escape key handling.
- **Double submit.** Both submit paths use a ref lock (`saveLock`, `revisionSaveLock`) in addition to the `saving` state, so a fast double click cannot post twice.
