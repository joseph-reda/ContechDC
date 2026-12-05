---
title: Reports, Excel Files and Engineer Records
kind: backend
project: ContechDC
summary: The report endpoints (paged list, summary, CSV and Excel export), the read-only Excel register browser, and the engineer records endpoints, with the discipline scoping that keeps each engineer inside their own department.
files: [backend/report-excel.js, backend/excel-files.js, backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Report access, filters and `/reports/*` routes | `backend/server.js` | 2177–2302 | `allDocuments`, `filterDocuments`, `summarizeDocuments`, `filterOptions` (documents workflow PDF), `word.js` | `src/records/reports-page.jsx` |
| Excel register generation | `backend/report-excel.js` | 1–89 | `office-zip.js`, `backend/templates/report-register.xlsx` | `GET /reports/export.xlsx` |
| Excel file browser (list, preview, download) | `backend/excel-files.js`, `backend/server.js` | 1–178, 2304–2327 | `office-zip.js`, `instance.js` (`excelDirectories`) | DC Excel viewer |
| Engineer records | `backend/server.js` | 2329–2384 | `allDocuments`, `withRecordAttribution`, `serialOrdering.js` | `src/records/records-workspace.jsx` (engineer mode) |

## Responsibilities

This module answers the question "which documents exist, and how do I get them out as a list?". It owns:

- who may run reports, and which records each role may see in them;
- filter validation for dates;
- the four report outputs: a paged JSON list, a summary with counts, a CSV file and a styled Excel register;
- a read-only browser for `.xlsx` files that the office keeps in a configured folder (`EXCEL_FILES_DIR`);
- the engineer's record list (all records of their discipline, paged and filtered).

It does not own the filtering rules themselves (`filterDocuments`, `summarizeDocuments`, `filterOptions` and `allDocuments` live earlier in `server.js` and are explained in the documents workflow PDF), and it never writes records. Both Excel paths read and write `.xlsx` files directly as ZIP archives through `backend/office-zip.js`, with no spreadsheet library.

## Diagrams

```mermaid Report request flow (shared by the four report routes)
sequenceDiagram
participant UI as Reports page
participant R as Report route
participant G as requireReportsAccess and validateReportFilters
participant S as scopedReportSource
participant F as filterDocuments
participant X as createReportWorkbook
UI->>R: GET /api/reports/export.xlsx with filters
R->>G: role check, date check
G-->>R: next or 403 or 400
R->>S: records by scope and by the user's discipline
S-->>R: source records
R->>F: apply query filters
F-->>R: matching records
R->>X: build the workbook from the template
X-->>R: xlsx bytes
R-->>UI: file download plus X-Contech-Record-Count
```

```mermaid Who sees which records in reports and engineer views
flowchart TD
req["Request with req.user"] --> role{"role?"}
role -- "admin or dc" --> all["all records in the chosen scope"]
role -- "engineer or head" --> dept{"user has a department?"}
dept -- yes --> same["records whose canonical department matches"]
dept -- no --> own["only records the user raised"]
role -- other --> deny["403"]
```

```mermaid Excel register layout produced by createReportWorkbook
flowchart LR
tpl["report-register.xlsx template"] --> hdr["rows 1 to 8 kept: title, totals, filters, column headers"]
tpl --> sty["row 9 and 10 styles read as zebra styles"]
hdr --> body["rows 9 and on: one row per record, 21 columns A to U"]
sty --> body
body --> extra["placeholders filled, frozen pane, autofilter, A3 landscape print area"]
extra --> zip["writeZipEntries"]
```

## Endpoints

All routes are under `/api` and behind the global `requireAuth`.

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/reports/records` | admin, dc, engineer, head | Paged, filtered list sorted newest first | 400 for bad dates or `page`/`pageSize` (1–100) |
| GET | `/reports/summary` | admin, dc, engineer, head | Counts for active, archived and filtered sets, filter options, the 10 most recent records, Word template folder info | 400 for bad dates |
| GET | `/reports/export.csv` | admin, dc, engineer, head | CSV download (UTF-8 with BOM) of the filtered records | 400 for bad dates |
| GET | `/reports/export.xlsx` | admin, dc, engineer, head | Styled Excel register of the filtered records | 400 for bad dates |
| GET | `/excel-files` | admin, dc | Lists the `.xlsx` files in the Excel folder with their sheets | none |
| GET | `/excel-files/:id/preview` | admin, dc | Returns a window of rows of one sheet | 404 when the file is not found, 400 otherwise |
| GET | `/excel-files/:id/download` | admin, dc | Sends the workbook file | 404 for a bad id or missing file |
| GET | `/engineer/filter-options` | engineer, head | Filter choices built from the engineer's visible records | 403 for other roles |
| GET | `/engineer/records/page` | engineer, head | Paged, filtered records of the engineer's discipline with a summary | 403 for other roles |

## How it works

1. **Access.** `requireReportsAccess` allows the four known roles. `scopedReportSource` then narrows the data: admins and document controllers see everything; engineers and heads see their canonical department only (`Civil` and ST aliases match through `canonicalDepartment`). A user with no department sees only the records they raised. The `scope` query (`active`, `archived`, anything else = all) picks the base set from `allDocuments`.
2. **Filters.** `validateReportFilters` checks `dateFrom` and `dateTo` are real calendar dates (it round-trips them through `Date`, so `2025-02-30` is refused) and in order. The other filters (`type`, `project`, `department`, `action`, `status`, `location`, `description`, …) are applied by `filterDocuments`.
3. **Paged list.** `/reports/records` sorts by `reportDate` descending and then by id, and slices the requested page.
4. **Summary.** `/reports/summary` returns `summarizeDocuments` for active, archived and filtered sets, `filterOptions` built from **all** records in the user's scope (so filter dropdowns do not shrink as filters are applied), a text label of the applied filters, the ten newest records, and `getWordTemplateInfo()` from `word.js`.
5. **CSV.** Eleven columns built by `reportRows`. Every cell is quoted; a value that starts with `=`, `+`, `@` or `-` (after spaces) gets a leading apostrophe so spreadsheet programs do not run it as a formula (CSV injection). A BOM makes Excel read the file as UTF-8, so Arabic text survives.
6. **Excel register.** `createReportWorkbook` opens `backend/templates/report-register.xlsx`, keeps rows 1–8 (title, totals, filters, headers), reads the two body styles from rows 9 and 10, writes one row per record with an estimated height, fills the `{{PROJECT}}`, `{{TOTAL}}`, `{{GENERATED}}` and `{{FILTERS}}` placeholders, and adds a frozen pane, an autofilter, an A3 landscape page setup and print titles. All text cells are inline strings, never formulas.
7. **Excel browser.** Files are identified by the base64url of their base name. `resolveWorkbook` refuses anything that is not a plain `.xlsx` base name inside the folder, so ids cannot walk out of it. Preview reads the sheet XML directly, resolves shared strings, and returns at most 100 rows and 30 columns.
8. **Engineer records.** `visibleEngineerRecords` returns every non-archived record of the engineer's department (archived ones too with `includeArchived=true`). `/engineer/records/page` supports both page numbers and a JSON offset cursor, an optional "today only" filter, and orders rows with `compareSerialRecordsByOrder`, which keeps project and type grouping and only sorts inside each group by date (`sort=newest|oldest`).

## Functions reference {.page-break}

#### backend/report-excel.js

Module constants: `templatePath` (URL of `templates/report-register.xlsx`), `columns` (`A`…`U`, 21 letters), `widths` (character widths used only to estimate row heights).

| Function | Line | What it does |
|---|---|---|
| `excelDate(value)` | 8 | Converts a `YYYY-MM-DD…` value to an Excel serial day number (days since 1899-12-30, UTC); returns other values unchanged as text and empty values as `""`. |
| `numeric(value)` | 17 | Returns `""` for empty, a number when the value parses as one, else the text. Used for revision columns. |
| `cell(reference, value, style)` | 47 | Writes one `<x:c>`: a numeric `<x:v>` for finite numbers, otherwise an XML-escaped inline string with `xml:space="preserve"`. |

### `reportValues(item)`
`backend/report-excel.js:21` · function · exported

Maps one record to the 21 register columns in template order: document number (`irNo`, `revNo` or `sdNo`), revision, hyperlink, latest revision, category, description, location, prototype, floor, received date, return date, action, status (`Completed` or `Pending`), remarks, soft copy, FileNet, project, discipline, type, submitted by, archived (`Yes`/`No`). The type falls back to `SD`, `REVISION`, `CPR` or `IR` from the record's flags when `requestType` is missing.

**Returns:** an array of 21 strings or numbers.

### `createReportWorkbook(items, { generatedAt, filters, project })`
`backend/report-excel.js:54` · function · exported · reads `templates/report-register.xlsx`

Builds the Excel register for the given records.

| Parameter | Type | Meaning |
|---|---|---|
| `items` | array | the filtered records, already in output order |
| `generatedAt` | string | ISO time printed in the header (`T` replaced by a space, `UTC` added) |
| `filters` | string | the applied-filters label from `filterLabel` |
| `project` | string | the project name shown in the header, or `All projects` |

**Returns:** a `Buffer` with the `.xlsx` file.
**Errors:** throws "The report template is missing body styles" when row 9 or 10 of the template lacks a styled cell for every column.

```js backend/report-excel.js:65-70
const rows = items.map((item, index) => {
  const values = reportValues(item);
  const lines = Math.max(...values.map((value, col) => String(value).split("\n").reduce((total, part) => total + Math.max(1, Math.ceil(part.length / Math.max(8, widths[col] - 4))), 0)));
  const height = Math.min(409, Math.max(41, lines * 15 + 8));
  return '<x:row r="' + (index + 9) + '" ht="' + height + '" customHeight="1">' + values.map((value, col) => cell(columns[col] + (index + 9), value, styles[index % 2][col])).join("") + "</x:row>";
}).join("");
```

Excel does not compute row heights for generated files, so the code estimates the number of wrapped lines per cell from the column width and sets an explicit height between 41 and 409 points (Excel's maximum). Rows alternate between the style of template row 9 and row 10.

#### backend/templates/report-register.xlsx

The template is produced by `backend/templates/create-report-template.mjs` (explained in the Word export PDF). Its body styles use the general number format, so the serial dates written by `excelDate` appear as plain numbers unless the template is edited to give columns J and K a date format (see the notes).

#### backend/excel-files.js

`candidateDirectories` is `excelDirectories` from `instance.js`: `EXCEL_FILES_DIR`, plus the original `Files/ExcelFiles` folders on non-strict instances.

| Function | Line | What it does |
|---|---|---|
| `getExcelDirectory()` | 10 | The first candidate folder that exists, else the first candidate. Exported; also returned by `GET /excel-files`. |
| `workbookFiles()` | 15 | Absolute paths of the `.xlsx` files in that folder, skipping `~$` lock files and subfolders. |
| `encodeId(filename)` | 23 | Base64url of the base name: the public id of a file. |
| `decodeId(id)` | 27 | Reverses `encodeId`; returns `""` on failure. |
| `attributes(text)` | 44 | Parses `name="value"` pairs of an XML start tag into an object, decoding XML entities. |
| `columnFromReference(reference)` | 86 | Zero-based column index from a cell reference (`A1` gives 0, `AA3` gives 26). |
| `rowFromReference(reference)` | 93 | One-based row number from a cell reference, at least 1. |
| `sharedStrings(byName)` | 97 | Reads `xl/sharedStrings.xml` into an array, joining rich-text runs of each string. |

### `resolveWorkbook(id)`
`backend/excel-files.js:31` · function · exported

Turns a public id into an absolute path, safely. The decoded name must equal its own `path.basename` (no folders), end in `.xlsx`, resolve inside the Excel folder, and exist as a file.

**Returns:** the absolute path. **Errors:** "Invalid Excel file identifier" or "Excel file not found".
**Called by:** `previewExcelFile`, `GET /excel-files/:id/download`.

### `workbookPackage(filename)`
`backend/excel-files.js:52` · function · internal · calls `readZipEntries`

Opens a workbook and describes its sheets. It maps relationship ids from `xl/_rels/workbook.xml.rels` to part paths, then reads each `<sheet>` of `xl/workbook.xml` (with or without a namespace prefix) and the sheet's `<dimension>` to get its size.

**Returns:** `{ byName (Map of entry name to Buffer), sheets: [{ name, state, path, dimension, rows, columns }] }`.
**Errors:** "Invalid Excel workbook structure" when the workbook or its relationships part is missing.

### `cellValue(cellXml, attrs, strings)`
`backend/excel-files.js:105` · function · internal

Returns the display value of one cell: a formula as `=…` (the formula text, not its result), inline strings, shared strings (`t="s"`), booleans (`t="b"`), strings and errors (`t="str"`, `t="e"`), and numbers. Dates stay as Excel serial numbers because number formats are not read.

### `listExcelFiles()`
`backend/excel-files.js:120` · function · exported

Lists every workbook with id, name, size, modification time and its sheets (without internal paths). A workbook that fails to open is still listed, with `error` set and no sheets. Sorted by name.

### `previewExcelFile(id, sheetName, startRow, pageSize)`
`backend/excel-files.js:141` · function · exported

Returns a window of rows from one sheet (the named one, else the first).

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string | public file id |
| `sheetName` | string | sheet name; unknown names fall back to the first sheet |
| `startRow` | number | first row, at least 1 (default 1) |
| `pageSize` | number | rows to return, clamped to 1–100 (default 40) |

**Returns:** `{ file, sheet, startRow, endRow, pageSize, maxPreviewColumns, rows: [{ rowNumber, values }], hasMore }`. At most 30 columns are returned per row; missing cells are `""`.

#### backend/server.js (lines 2177–2384)

### `requireReportsAccess(req, res, next)`
`backend/server.js:2177` · middleware · internal

Lets `admin`, `dc`, `engineer` and `head` through; anything else gets 403.

### `scopedReportSource(req, scopeOverride)`
`backend/server.js:2188` · function · internal · calls `allDocuments`, `canonicalDepartment`

The records a report may use. `scope` (`active`, `archived`, else all) chooses the base set; engineers and heads are limited to their canonical department, or to their own records when they have no department. This is the security boundary of every report route.

| Parameter | Type | Meaning |
|---|---|---|
| `req` | request | supplies `req.user` and `req.query.scope` |
| `scopeOverride` | string | forces a scope (the summary uses `"all"` for filter options) |

| Function | Line | What it does |
|---|---|---|
| `reportDocuments(query, source)` | 2202 | `filterDocuments(source or allDocuments(), query)`. |
| `reportRows(items)` | 2206 | The 11 CSV columns per record: number, `documentType`, project, department, description, location, engineer, status, action, `reportDate`, archived. |
| `filterLabel(query)` | 2222 | Human-readable list of the applied filters, for example `Project: X; Status: pending`; `none` action prints as "No action". |

### `validateReportFilters(req, res, next)`
`backend/server.js:2230` · middleware · internal

Refuses `dateFrom` or `dateTo` that are not valid `YYYY-MM-DD` calendar dates, and a `dateFrom` later than `dateTo`, with 400.

### `GET /reports/records`
`backend/server.js:2243` · route · `requireReportsAccess`, `validateReportFilters`

Validates `page` (at least 1) and `pageSize` (1–100, default 25), filters, sorts newest first, and returns `{ items, total, page, pageSize, totalPages }`.

### `GET /reports/summary`
`backend/server.js:2251` · route · `requireReportsAccess`, `validateReportFilters` · calls `getWordTemplateInfo`

Returns `generatedAt`, `active`, `archived`, `all` and `filtered` summaries (note that `all` and `filtered` are both computed from the filtered set), `filters` from the whole scope, `appliedFilters`, `recent` (ten newest by `documentDate`) and `wordTemplates` (`{ directory, templates }`).

### `GET /reports/export.csv`
`backend/server.js:2272` · route · `requireReportsAccess`, `validateReportFilters`

Writes the CSV described above, named `contech-document-report-YYYY-MM-DD.csv`.

**Inner functions of `GET /reports/export.csv`**

| Function | Line | What it does |
|---|---|---|
| `escape` | 2273 | Quotes a value, doubles inner quotes, and prefixes `'` when the text starts with `=`, `+`, `@` or `-` to block formula injection. |

### `GET /reports/export.xlsx`
`backend/server.js:2288` · route · `requireReportsAccess`, `validateReportFilters` · calls `createReportWorkbook`

Builds the register and sends it as `contech-filtered-report-YYYY-MM-DD.xlsx`, with `Content-Length` and `X-Contech-Record-Count` (the number of records, which the frontend can show without opening the file).

### `GET /excel-files`
`backend/server.js:2304` · route · `requireDocumentControl`

Returns `{ directory, files }` from `getExcelDirectory()` and `listExcelFiles()`.

### `GET /excel-files/:id/preview`
`backend/server.js:2308` · route · `requireDocumentControl`

Passes `sheet`, `startRow` and `pageSize` from the query to `previewExcelFile`. Errors whose message contains "not found" become 404, all others 400.

### `GET /excel-files/:id/download`
`backend/server.js:2316` · route · `requireDocumentControl`

Resolves the id and sends the file with an RFC 5987 UTF-8 file name. Any resolution error is a 404.

### `visibleEngineerRecords(req, { includeArchived })`
`backend/server.js:2334` · function · internal

Every record of the engineer's canonical department, not only those they raised. A record with no department falls back to its owner, so nothing disappears just because the department is missing. Archived records are excluded unless `includeArchived` is true.

### `requireEngineerRecords(req, res, next)`
`backend/server.js:2345` · middleware · internal

Allows only `engineer` and `head`; other roles get 403 (admins and document controllers use the DC views instead).

### `GET /engineer/filter-options`
`backend/server.js:2352` · route · `requireAuth`, `requireEngineerRecords`

Returns `filterOptions` built from the engineer's visible records (with `withRecordAttribution`, which adds display names).

### `GET /engineer/records/page`
`backend/server.js:2357` · route · `requireAuth`, `requireEngineerRecords`

Returns one page of the engineer's records.

| Query | Meaning |
|---|---|
| `pageSize` | 1–200, default 50 |
| `page` | page number; when absent, `cursors` is used |
| `cursors` | JSON such as `{"offset":50}` from the previous response |
| `includeArchived` | `"true"` to include archived records |
| `todayOnly` | `"true"` to keep records sent or created today (UTC date) |
| `sort` | `newest` or `oldest` inside each project and type group |
| other filters | passed to `filterDocuments` |

The response holds `records`, `cursors`, `hasMore`, `page`, `pageSize`, `total`, `totalPages`, `summary` of the filtered set, `filters` of the whole visible set, and `scope` (department and record count).

## Notes and gotchas

- **Discipline boundary.** `scopedReportSource` and `visibleEngineerRecords` are the only things stopping an engineer from reading another discipline's records. Any new report or engineer route must go through one of them.
- **Dates in the Excel register.** `excelDate` writes serial numbers, but the template's body styles use the general format, so received and return dates show as numbers such as `45632` in Excel.
- **`todayOnly` uses the UTC date**, while `filterDocuments` treats received dates as business dates. Around midnight in Cairo the two can disagree.
- **Excel browser cost.** `listExcelFiles` opens and inflates every workbook in the folder on each call, and preview inflates the whole file to read one sheet; very large registers make these calls slow.
- **`requireAuth` runs twice** on the engineer routes (global `api.use(requireAuth)` plus the route's own), costing an extra session lookup.
- **Formula safety.** The CSV export and the Excel register both prevent formula execution: the CSV with an apostrophe prefix, the register by writing inline strings only.
