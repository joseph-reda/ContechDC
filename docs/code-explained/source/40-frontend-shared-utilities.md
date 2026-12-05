---
title: Shared Document Utilities (frontend and backend)
kind: shared
project: ContechDC
summary: The plain-ESM helpers that both the React app and the Node server import - document cover names, serial ordering, revision and completion display, checklist department aliases and the template-name response header.
files: [src/utils/documentNumber.js, src/utils/serialOrdering.js, src/utils/documentDisplay.js, src/utils/checklistDepartments.js, src/utils/templateHeader.js]
---

## At a glance

| File | Lines | Responsibility | Imported by the backend | Imported by the frontend |
|---|---|---|---|---|
| `src/utils/documentNumber.js` | 105 | cover name / document number, revision parsing, file names | `backend/instance.js:5`, `backend/server.js:76`, `backend/word.js:9` | `InstanceConfigProvider`, `DCModeTab`, `OfficeSettingsTab`, `DcRequestForm`, `DcWorkspacePage`, `EngineerPage`, `records-workspace.jsx`, `dcGroups.js`, `documentDisplay.js` |
| `src/utils/serialOrdering.js` | 100 | the one order of IR/CPR/TR records by serial | `backend/db.js:6`, `backend/server.js:75`, `backend/word.js:10` | `records-workspace.jsx`, `dcGroups.js`, `dcSections.js`, `documentNumber.js` |
| `src/utils/documentDisplay.js` | 68 | revision label, completed rows, references, Cairo time stamps | none (tests only) | `DCModeTab`, `DcWorkspacePage`, `DocumentReferences`, `DCShopDrawingsPage`, `records-workspace.jsx`, `reports-page.jsx` |
| `src/utils/checklistDepartments.js` | 49 | checklist department aliases (ARCH, ST, MEP, ELEC) | `backend/checklists.js:6-10`, `backend/word-templates.js:29` | `ChecklistManagementSection`, `EngineerPage` |
| `src/utils/templateHeader.js` | 30 | encode/decode the `X-Contech-Template` header | `backend/server.js:77` | `DcWorkspacePage`, `records-workspace.jsx` |

## Responsibilities

These files hold the rules that must give **the same answer in the browser and on the
server**: what a document is called, in what order records are listed, which revision
a row shows, which department a checklist belongs to. Writing them once and importing
them from both sides removes a whole class of "the preview says one number, the Word
file says another" bugs.

Because the backend and `node --test` import them directly from `src/utils/`, they must
stay **plain Node-compatible ESM**: no JSX, no `import.meta.env`, no CSS or Vite-only
imports, and relative imports with the `.js` extension (see `documentNumber.js:1`).

They do **not** talk to the network, the database or the DOM. The only state is the
active cover prefix in `documentNumber.js`, set once per process (server) or per page
load (browser).

Tests that pin their behaviour: `backend/test/cover-name.test.js`,
`instance-config.test.js`, `serial-ordering.test.js`, `record-sort-order.test.js`,
`document-display.test.js`, `checklist-workflow.test.js`,
`instance-frontend.test.js`, `word-templates.test.js`.

## Diagrams

```mermaid Who imports the shared utilities
flowchart LR
  subgraph shared["src/utils (plain ESM)"]
    docNum["documentNumber.js"]
    serial["serialOrdering.js"]
    display["documentDisplay.js"]
    checklist["checklistDepartments.js"]
    header["templateHeader.js"]
  end
  docNum --> serial
  display --> docNum
  backendDb["backend/db.js"] --> serial
  backendServer["backend/server.js"] --> serial
  backendServer --> docNum
  backendServer --> header
  backendWord["backend/word.js"] --> docNum
  backendWord --> serial
  backendInstance["backend/instance.js"] --> docNum
  backendChecklists["backend/checklists.js and word-templates.js"] --> checklist
  ui["React screens"] --> display
  ui --> docNum
  ui --> header
  ui --> checklist
```

```mermaid How coverName builds a document number
flowchart TD
  start["coverName(item, revision, prefix)"] --> ordered{"isSerialOrderedRecord?<br/>IR, CPR or TR, not a revision, not SD"}
  ordered -- no --> empty["return empty string"]
  ordered -- yes --> serial["serialOf: serialNumber, else trailing digits of irNo"]
  serial --> valid{"whole number 0 or more?"}
  valid -- no --> empty
  valid -- yes --> parts["prefix, PROJECT, TYPE, DEPT, NNNN, revision"]
  parts --> join["join with -"]
```

```mermaid compareSerialRecords: the order of IR, CPR and TR rows
flowchart TD
  a["compare two records"] --> project{"same project text?"}
  project -- no --> byProject["order by project"]
  project -- yes --> type{"same type rank?<br/>IR, CPR, TR, others"}
  type -- no --> byType["order by type rank"]
  type -- yes --> serialCmp{"same serial?<br/>missing serial goes last"}
  serialCmp -- no --> bySerial["order by serial"]
  serialCmp -- yes --> prio{"one has serialOrderPriority?"}
  prio -- yes --> byPrio["prioritised record first"]
  prio -- no --> created{"same createdAt?"}
  created -- no --> byCreated["older first"]
  created -- yes --> byId["order by id text"]
```

## How it works

### Cover names (`documentNumber.js`)

The exported Word cover and the downloaded file name use
`{PREFIX}-{PROJECT}-{IR|CPR|TR}-{DEPT}-{NNNN}-{REVISION}`, for example
`BADYA-CON-TOWER-B-IR-ST-0007-1`:

- **PREFIX** is the office's `DOC_PREFIX`. The module keeps it in
  `activeCoverPrefix` (default `BADYA-CON`). The backend sets it in
  `backend/instance.js:134` when the instance (and its Admin overrides) is applied; the
  browser sets it in `InstanceConfigProvider` from `GET /api/config`. Both then build
  identical names.
- **PROJECT** and **DEPT** are made safe for file names and upper-cased. Civil,
  structural and ST all become `ST`.
- **NNNN** is the serial, zero-padded to four digits and never truncated.
- **REVISION** is the number the engineer typed ("IR Revision Number"), not padded, and
  `0` when absent. It is never derived from the serial.

Shop drawings, revision submissions and PPIR records do not use this format;
`coverName` returns `""` for them and callers fall back to the stored number
(`documentFileBase`).

### Serial ordering (`serialOrdering.js`)

`backend/db.js:163` sorts every `irs` listing with `sortSerialRecords`, after marking
each record's `serialOrderPriority` from the `serial_order_priorities` setting. That
setting records which record was most recently given a serial by the DC's "edit serial"
action (`backend/server.js:2047-2052`), so when two records share a serial, the one a
person deliberately renumbered comes first. The UI groups (`dcGroups.js`,
`dcSections.js`) use `compareSerialWithinScope` inside each table, and the "Oldest
first / Newest first" switch uses `comparatorForSortOrder` (also on the server for
`GET /api/engineer/records/page`, `backend/server.js:2370`).

### Display helpers (`documentDisplay.js`)

Small rules for table rows: which revision to show, whether a row is painted green as
complete, the label of the revision field, the de-duplicated attachment references
(merging several legacy field spellings), and date/time in the Cairo time zone.

### Checklist departments (`checklistDepartments.js`)

Checklist templates are filed under four keys: `ARCH`, `ST`, `MEP`, `ELEC`. People and
old data spell departments many ways ("Civil / Structure", "M.E.P.", "ELECT"). This file
maps every known spelling to a key, and produces one clear error message for anything
else. The admin checklist editor, the engineer form and the backend validators all use
it, so a value accepted in the browser is accepted by the server.

### Template header (`templateHeader.js`)

A Word download tells the browser which template was used in the
`X-Contech-Template` header. HTTP header values may only hold Latin-1, and an admin may
name a template in Arabic, so the server percent-encodes every non-printable-ASCII
character (and `%` itself) as UTF-8, and the browser decodes it.

## Functions reference {.page-break}

#### src/utils/documentNumber.js

Constants: `DEFAULT_COVER_PREFIX = "BADYA-CON"`; `COVER_PREFIX` (deprecated alias of the
default); `REVISION = 0`; `SERIAL_DIGITS = 4`; `ILLEGAL_FILE_CHARACTERS` (Windows/macOS
illegal file-name characters and control characters).

### `setCoverPrefix(prefix)`
`src/utils/documentNumber.js:15` · function · exported · used by `backend/instance.js:134`, `InstanceConfigProvider`

Trims and upper-cases the value and accepts only `A-Z0-9` groups joined by single
hyphens (`BADYA-CON`, `SODIC`). Anything else throws `Invalid document prefix`. Sets
the module-level `activeCoverPrefix`.

| Parameter | Type | Meaning |
|---|---|---|
| `prefix` | string | the office's `DOC_PREFIX` |

**Side effects:** changes the prefix every later `coverName` call uses in this process
or page.

### `coverPrefix()`
`src/utils/documentNumber.js:21` · function · exported

Returns the active prefix.

### `parseRevision(value)`
`src/utils/documentNumber.js:32` · function · exported · used by `backend/server.js`, `EngineerPage`

Returns the revision as a whole number 0 or more, or `null`. Numbers must be safe
integers; strings must be 1–9 digits after trimming (`"01"` gives 1, `"1.0"`, `"-1"` and
`""` give `null`).

### `revisionOf(item)`
`src/utils/documentNumber.js:39` · function · exported

`parseRevision(item.revision)`, or `REVISION` (0) when missing or invalid.

### `sanitizeNamePart(value, fallback)`
`src/utils/documentNumber.js:49` · function · exported

Makes one part of a file name safe: removes illegal characters, trims, turns whitespace
runs into `-`, collapses repeated hyphens, strips leading and trailing `-` or `.`, and
upper-cases. Returns `fallback` when nothing is left.

### `departmentNameForCover(value)`
`src/utils/documentNumber.js:60` · function · exported

`ST` for empty, `st`, `civil`, `structural` or `structure` (any case); otherwise the
sanitised value (`ARCH`, `ELECT`, `MECH`, `SURV`).

### `formatSerialNumber(serial)`
`src/utils/documentNumber.js:67` · function · exported

Zero-pads a non-negative safe integer to four digits (`7` gives `0007`, `12345` stays
`12345`); `""` for anything else.

### `serialOf(item)`
`src/utils/documentNumber.js:73` · function · not exported

`item.serialNumber` when it is an integer 1 or more; otherwise the last number in
`irNo`, ignoring a trailing `-n` group (`…-IR-ST-007` gives 7); `NaN` when neither exists.

### `coverName(item, revision, prefix)`
`src/utils/documentNumber.js:86` · function · exported · used by `backend/word.js:106`, `DcRequestForm`, `OfficeSettingsTab`

| Parameter | Type | Meaning |
|---|---|---|
| `item` | object | an `irs` record |
| `revision` | number | defaults to `revisionOf(item)` |
| `prefix` | string | defaults to the active prefix; `OfficeSettingsTab` passes a draft prefix to preview it |

Builds the cover name described above, or `""` when the record does not use the format.

```js src/utils/documentNumber.js:86-99
export function coverName(item, revision = revisionOf(item), prefix = activeCoverPrefix) {
  if (!item || !isSerialOrderedRecord(item)) return "";
  const type = serialRequestType(item);
  const serial = formatSerialNumber(serialOf(item));
  if (!serial) return "";
  return [
    prefix,
    sanitizeNamePart(item.project, "PROJECT"),
    type,
    departmentNameForCover(item.department),
    serial,
    String(revision), // the entered number: 0, 1, 2 … (not zero-padded)
  ].join("-");
}
```

**Called by:** `backend/word.js` (the `{{irno}}` placeholder), `documentFileBase`,
the DC request form and the office-settings preview.

### `documentFileBase(item)`
`src/utils/documentNumber.js:102` · function · exported · used by `backend/server.js:2091`, `2131`, `DcWorkspacePage`, `DCModeTab`, `records-workspace.jsx`

The base name of a downloaded `.docx`: `coverName(item)` when available, otherwise the
stored `irNo`, `revNo` or `sdNo` with illegal characters replaced by `-`. The server
uses it for `Content-Disposition`; the browser uses it as the fallback save name.

#### src/utils/serialOrdering.js

Constants: `SERIAL_REQUEST_TYPES` (`IR`, `CPR`, `TR`, in rank order), `SORT_OLDEST`,
`SORT_NEWEST`, `DEFAULT_SORT_ORDER` (oldest).

| Function | Line | What it does |
|---|---|---|
| `compareText(left, right)` | 3 | Not exported. Plain code-unit string comparison (not locale-aware), so the order is the same in Node and every browser. |
| `timestampValue(value, missingValue)` | 9 | Not exported. `Date.parse` result, or `missingValue` when unparseable. |
| `serialRequestType(item)` | 14 | Upper-case `requestType`, else `CPR` when `isCPR`, else `IR`. Used by `backend/server.js` for the serial-edit route. |
| `isSerialOrderedRecord(item)` | 18 | True for IR, CPR and TR records that are not revisions and have no `sdNo`. Decides the Word section order in `backend/word.js:23`. |
| `serialPriorityScopeKey(item)` | 22 | JSON key `[project, type, serialNumber]` used for the `serial_order_priorities` setting (`backend/db.js:165`, `backend/server.js:2051`). |
| `normalizeSortOrder(value)` | 48 | `"newest"` stays, anything else becomes `"oldest"`. |
| `compareSerialRecordsHead(left, right)` | 82 | Not exported. Orders by project text, then by type rank (IR, CPR, TR, then unknown types alphabetically). |
| `compareSerialRecords(left, right)` | 94 | Head order, then `compareSerialWithinScope`. |
| `sortSerialRecords(records)` | 98 | Returns a sorted copy with `compareSerialRecords`. Used by `backend/db.js:163` for every `irs` listing. |

### `compareSerialWithinScope(left, right)`
`src/utils/serialOrdering.js:26` · function · exported · used by `dcGroups.js`, `dcSections.js`, `compareByCreation`

The order of two records that already share project and type: serial ascending
(records without a valid serial last), then the record with `serialOrderPriority`, then
older `createdAt`, then `id` (or `uniqueId`) text.

```js src/utils/serialOrdering.js:26-31
export function compareSerialWithinScope(left, right) {
  const leftSerial = Number(left?.serialNumber);
  const rightSerial = Number(right?.serialNumber);
  const serialOrder = (Number.isSafeInteger(leftSerial) && leftSerial >= 1 ? leftSerial : Number.POSITIVE_INFINITY)
    - (Number.isSafeInteger(rightSerial) && rightSerial >= 1 ? rightSerial : Number.POSITIVE_INFINITY);
  if (serialOrder) return serialOrder;
```

When both serials are missing, `Infinity - Infinity` is `NaN`, which is falsy, so the
comparison correctly falls through to the next rule. The same trick handles two missing
`createdAt` values.

### `compareByCreation(left, right)`
`src/utils/serialOrdering.js:56` · function · exported

Oldest-first by `createdAt`. Records with no usable date come **before** dated ones
(legacy records are older than anything stamped); ties fall back to
`compareSerialWithinScope`, so equal rows never swap between loads.

### `comparatorForSortOrder(order)`
`src/utils/serialOrdering.js:67` · function · exported · used by `dcGroups.js`

`compareByCreation` for oldest-first, or the same comparator with its arguments
swapped for newest-first (an exact reverse).

### `compareSerialRecordsByOrder(order)`
`src/utils/serialOrdering.js:77` · function · exported · used by `backend/server.js:2370`

Keeps project and type in their usual order and applies `order` only inside each
project + type run. Used by the flat "My records" list.

#### src/utils/documentDisplay.js

| Function | Line | What it does |
|---|---|---|
| `uniqueValues(...sources)` | 1 | Not exported. Flattens arrays and single values, trims, drops empties and case-insensitive duplicates, keeping the first spelling. |
| `revisionLabel(item)` | 21 | Shop drawings (`sdNo` or a `sheets` array): the distinct sheet revisions joined with ` · `, or `—`. Others: `String(revisionOf(item))`. Never the serial. |
| `isCompletedDocument(item)` | 33 | True when `isDone` and the base type (`baseType`, or the parent type for a revision, or `requestType`/`isCPR`) is IR, CPR or TR. Shop drawings are never "completed" here. Drives the green `row-done` rows. |
| `revisionNumberName(item)` | 44 | `"Sheet revision"` for shop drawings; otherwise `"IR Revision Number"`, `"CPR Revision Number"` or `"TR Revision Number"`, following the parent type for revisions. Used as a column tooltip. |
| `documentReferences(item)` | 50 | `{ irAttach, refSD, refMethod }`: IR attachments from `tags.engineer`, `irAttach` and the misspelt legacy `irAttatch`; drawing references from `refDrawings` and five legacy spellings plus `tags.sd`; and the method reference. Rendered by `DocumentReferences`. |
| `displayTimestamp(value)` | 58 | `{ date, time }` formatted `en-GB` in the `Africa/Cairo` time zone. A date-only string gets no time; an unparseable value is returned as the date unchanged; empty gives `{ date: "—", time: "" }`. |

```js src/utils/documentDisplay.js:50-56
export function documentReferences(item) {
  return {
    irAttach: uniqueValues(item.tags?.engineer, item.irAttach, item.irAttatch),
    refSD: uniqueValues(item.refDrawings, item.refSD, item.SDAttatch, item.sdAttachment, item.SDattach, item.sdAttach, item.tags?.sd),
    refMethod: String(item.refMethod || item.RefMethod || "").trim(),
  };
}
```

The list of spellings is the history of the data: records imported from older versions
stored the same thing under different keys, and this one function reads them all.

#### src/utils/checklistDepartments.js

`CHECKLIST_DEPARTMENT_KEYS` is `["ARCH", "ST", "MEP", "ELEC"]`.
`CHECKLIST_DEPARTMENT_ALIASES` lists the accepted spellings of each key; a `Map` built at
load time (`checklistDepartmentAliasMap`) indexes them by normalised token.

| Function | Line | What it does |
|---|---|---|
| `checklistDepartmentToken(value)` | 23 | Trims, collapses whitespace to one space, upper-cases. |
| `normalizeChecklistDepartment(value)` | 32 | The key for a known spelling (`"Civil / Structure"` gives `ST`, `"MECH"` gives `MEP`), or `""`. Re-exported by `backend/checklists.js:28` as `checklistWorkflowDepartment`. |
| `checklistDepartmentDiagnostic(value)` | 36 | The user-facing error: `Unrecognized checklist department "…". Supported values are ARCH, ST/Civil, MEP/MECH, and ELEC/ELECT.` |
| `normalizeChecklistDepartmentList(values)` | 41 | Requires an array, normalises each entry, throws the diagnostic on the first unknown one, and returns the distinct keys. Used by the backend when saving a checklist configuration and a template upload. |

#### src/utils/templateHeader.js

`TEMPLATE_HEADER` is the header name `"X-Contech-Template"`.

### `encodeTemplateHeader(name)`
`src/utils/templateHeader.js:13` · function · exported · used by `backend/server.js:1260`, `2096`, `2133`, `2151`

Percent-encodes every character outside printable ASCII, and `%`, as UTF-8; plain ASCII
names pass unchanged. A lone surrogate (which `encodeURIComponent` rejects) becomes the
encoded replacement character `%EF%BF%BD`.

```js src/utils/templateHeader.js:13-21
export function encodeTemplateHeader(name) {
  return String(name ?? "").replace(/[^\x20-\x7E]|%/gu, (character) => {
    try {
      return encodeURIComponent(character);
    } catch {
      return "%EF%BF%BD"; // a lone surrogate: send the replacement character
    }
  });
}
```

The `u` flag makes the regular expression match a whole code point, so an emoji or other
astral character is encoded as one four-byte sequence rather than two broken halves.

### `decodeTemplateHeader(value)`
`src/utils/templateHeader.js:23` · function · exported · used by `DcWorkspacePage`, `records-workspace.jsx`

`decodeURIComponent(value)`; returns `""` for an empty value and the raw value when it
is not valid percent-encoding (for example a header from an older server).

## Notes and gotchas

- **Keep these files Node-safe.** A JSX line, a CSS import or `import.meta.env` here
  breaks the server start and `npm test`, not just the build.
- **The prefix is process state.** `setCoverPrefix` changes a module variable. On the
  server every request shares it; in tests, set it explicitly or pass `prefix` to
  `coverName`.
- **Two document numbers exist.** The stored `irNo` is built by the server
  (`inspectionDocumentNumber`, `backend/server.js:1462`, 3-digit padding) while the
  cover name here uses 4 digits and the revision. Tables show `irNo`; Word covers and
  file names use `coverName`.
- **Priority key has no department.** `serialPriorityScopeKey` is
  `[project, type, serial]`, while IR and TR serials are counted per discipline
  (`inspectionCounterKey`, `backend/server.js:1454`). Two disciplines can therefore
  share one priority slot.
- **Checklist keys differ from project departments.** Projects use `ARCH`, `Civil`,
  `ELECT`, `MECH`, `SURV`; checklists use `ARCH`, `ST`, `MEP`, `ELEC`. `SURV` has no
  checklist alias, so a surveying engineer appears to get the "Unrecognized checklist
  department" message when checklists are on (`src/pages/EngineerPage.jsx:370`).
- **Fixed time zone.** `displayTimestamp` always uses `Africa/Cairo`, whatever office
  runs the instance.
- **Unused exports:** `COVER_PREFIX`, `CHECKLIST_DEPARTMENT_KEYS` and `TEMPLATE_HEADER`
  are not imported anywhere in `src/` or `backend/`.
