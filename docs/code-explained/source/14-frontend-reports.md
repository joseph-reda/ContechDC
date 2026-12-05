---
title: Reports Screen
kind: frontend
project: ContechDC
summary: The Reports page shared by document control and engineers - filters, summary counters, four bar charts with PNG and SVG export, a paged records table and Excel and CSV downloads.
files: [src/records/reports-page.jsx]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/dc/reports` | dc, admin | `src/records/reports-page.jsx` | 426 | `GET /api/session` |
| `/engineer/reports` | engineer, head | same | | `GET /api/reports/summary` |
| `/design/c/reports` (design preview) | dc, admin, engineer, head | same | | `GET /api/reports/records` |
| | | | | `GET /api/reports/export.xlsx`, `GET /api/reports/export.csv` (download links) |

One component serves both audiences. The server decides what each person may see: a
document controller or admin sees every record; an engineer or head of department sees
only records of their own discipline (`scopedReportSource`, `backend/server.js:2188`).

## What the user sees and does

From top to bottom:

1. **Header** (`AppHeader`) with the DC or engineer navigation, "Report"/"Reports"
   marked current.
2. **Intro** "Reports", with a subtitle that names the engineer's discipline.
3. **Six counters:** Records, Active, Archived, Pending, Completed, Downloaded. All six
   follow the current filters.
4. **Filters:** Records (Active / Archived / both), Document type (IR, CPR, PPIR, TR,
   REVISION), Project, Discipline, Location (pick or "Contains" free text), Description
   (pick or "Contains"), Action (A–D), Status (Pending / Completed), From date, To date.
   Project, discipline, location and description options come from the server.
   **Reset filters** is enabled when any filter is set.
5. **Downloads:** "Excel (.xlsx)" and "CSV" links carry the current filters.
6. **Four bar charts:** documents by project, by type, by consultant action, and records
   by date (the eight most recent dates). Each has **PNG** and **SVG** buttons.
7. **Records table** (11 columns), 20 rows per page, with Previous / Next.

States:

| State | What is shown |
|---|---|
| first load | "Loading…" count and four skeleton rows |
| reloading | previous rows stay; count shows "Loading…"; pager buttons disabled |
| empty | "No records match these filters" under the table; charts say "No records for this filter." |
| 401 or 403 | "Reports need a signed-in session with the right role." with a Sign in link; charts and table hidden |
| other error | the message with **Try again** |

Completed IR, CPR and TR rows are painted light green (`row-done`, from
`isCompletedDocument`).

## Diagrams

```mermaid Component tree of the Reports page
flowchart TD
  page["ReportsPage"] --> header["AppHeader"]
  page --> stats["Six counters"]
  page --> filters["Filters"]
  filters --> combo["Combobox x8 (src/records/combobox.jsx)"]
  filters --> dates["Two date inputs"]
  filters --> exports["Excel and CSV links"]
  page --> charts["BarChart x4"]
  page --> table["Records table"]
  table --> refs["DocumentReferences"]
  table --> pager["Pager"]
```

```mermaid Changing a filter
sequenceDiagram
  participant U as User
  participant P as ReportsPage
  participant S as Server
  U->>P: pick a filter value
  P->>P: setFilter sets value and page 1
  P->>P: queryString recomputed, load recreated
  P->>P: effect waits 260 ms (debounce)
  P->>P: load aborts the previous request
  par
    P->>S: GET /api/reports/summary?filters
  and
    P->>S: GET /api/reports/records?filters and page and pageSize=20
  end
  S-->>P: summary with filtered counts and filter options
  S-->>P: items, total, totalPages
  P->>P: setSummary, setOptions, setRows, setMeta
```

```mermaid Exporting a chart as PNG
flowchart LR
  svg["svg element in the page"] --> ser["serializeSvg adds xmlns"]
  ser --> uri["base64 data URI"]
  uri --> img["Image onload"]
  img --> canvas["canvas at 2x with paper background"]
  canvas --> blob["toBlob image/png"]
  blob --> dl["downloadBlob filename.png"]
```

## How it works

1. **Mount.** The page fetches `GET /api/session` once, only to learn the role and
   department for the header key and subtitle. Errors are ignored.
2. **Query string.** `queryString` (memoised) contains every non-empty, trimmed filter.
   The "Records" combobox shows "Active"/"Archived" but stores `active`/`archived`.
3. **Debounced loading.** `load` is a `useCallback` on `page` and `queryString`. An
   effect schedules it 260 ms after the last change and cancels the timer on the next
   change, so typing in a "Contains" filter sends one request, not one per key. The first
   load is delayed by the same 260 ms.
4. **Cancellation.** Each `load` aborts the previous pair of requests through an
   `AbortController` kept in `abortRef`; an `AbortError` is ignored.
5. **Two requests in parallel.** The summary gives the counters, the chart maps and the
   filter options; the records request gives one page of rows. A 401 or 403 on the
   summary switches to the sign-in notice. Any other non-2xx on either request shows the
   generic error.
6. **Charts.** `chartRows` turns a `{ label: count }` map into rows sorted by count;
   `BarChart` draws at most eight. The date chart is re-sorted by label and keeps the
   last eight dates.
7. **Table.** The document number is `irNo`, `revNo` or `sdNo`; the revision column uses
   `revisionLabel` with a tooltip from `revisionNumberName`; references come from
   `DocumentReferences` (not for revision rows). The date is the first of
   `receivedDate`, `sentAt`, `createdAt`, `archivedAt`, formatted by `shortDate`.
8. **Paging.** Changing a filter resets to page 1. Previous/Next change `page`, which
   recreates `load` and triggers the debounced effect.
9. **Downloads.** The Excel and CSV links are plain `<a download>` elements pointing at
   the API with the same query string. The browser sends the session cookie; the
   route-change interceptor ignores them because they have `download` and point under
   `/api`.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/session` | mount effect | role and department of the viewer | none | header key, subtitle |
| `GET /api/reports/summary?{filters}` | `load` | counters, chart data, filter options | none | `filtered.*` (total, pending, completed, downloaded, `byProject`, `byType`, `byAction`, `byDate`), `active.total`, `archived.total`, `filters.projects/departments/locations/descriptions` |
| `GET /api/reports/records?{filters}&page&pageSize=20` | `load` | one page of rows, newest report date first | none | `items`, `total`, `totalPages` |
| `GET /api/reports/export.xlsx?{filters}` | Excel link | workbook built by `createReportWorkbook` | none | browser download |
| `GET /api/reports/export.csv?{filters}` | CSV link | UTF-8 CSV with BOM, formula-injection safe | none | browser download |

All report routes require one of the roles admin, dc, engineer, head
(`requireReportsAccess`, `backend/server.js:2177`) and validate `dateFrom`/`dateTo` as
real `YYYY-MM-DD` dates with From not after To (`validateReportFilters`,
`backend/server.js:2230`). The records route accepts `pageSize` 1–100.

## Files

| File | Lines | Role |
|---|---|---|
| `src/records/reports-page.jsx` | 426 | The whole Reports screen: helpers, `BarChart`, `ReportsPage`. |

Shared pieces it uses, explained elsewhere: `Combobox` (`src/records/combobox.jsx`,
records workspace PDF), `DocumentReferences` (`src/components/dc/DocumentReferences.jsx`,
DC workspace PDF), `AppHeader` (app shell PDF), and `isCompletedDocument`,
`revisionLabel`, `revisionNumberName` (shared utilities PDF). Styles:
`src/records/records-workspace.css` (the `rc__*` classes),
`src/records/reports-page.css` (`rp__*`), `src/components/completed-rows.css`.

## Functions reference {.page-break}

#### src/records/reports-page.jsx

Module constants: `PAGE_SIZE = 20`; `EMPTY_FILTERS` (ten empty keys); `TYPE_OPTIONS`
(`IR`, `CPR`, `PPIR`, `TR`, `REVISION`; `SD` is commented out while shop drawings are
hidden); `STATUS_OPTIONS`; `ACTION_OPTIONS` (`A`–`D`); `ACTION_LABEL` (A Approved,
B Approved as noted, C Revise and resubmit, D Rejected).

| Function | Line | What it does |
|---|---|---|
| `shortDate(value)` | 35 | `"—"` for empty; the first ten characters for an unparseable value; otherwise an `en-GB` date such as `05 Dec 2026` in the browser's time zone. |
| `serializeSvg(svg)` | 42 | Clones an SVG element, adds the `xmlns` attribute (needed for a standalone file or data URI) and serialises it to a string. |
| `downloadBlob(blob, filename)` | 48 | Creates an object URL, clicks a temporary `<a download>`, removes it and revokes the URL a second later. |

### `BarChart({ title, rows, tone, filename })`
`src/records/reports-page.jsx:59` · React component · not exported

| Prop | Type | Meaning |
|---|---|---|
| `title` | string | heading and the SVG's accessible label |
| `rows` | `{ label, value }[]` | data, already sorted; only the first eight are drawn |
| `tone` | `"forest"` \| `"ochre"` \| `"muted"` | bar colour |
| `filename` | string | base name of the exported file, also used in the heading id |

Draws a horizontal bar chart as inline SVG: a 320-unit-wide view box, labels in the
first 132 units (truncated to 17 characters with an ellipsis), bars scaled to the
largest value with a 3-unit minimum, and the value after each bar. The height grows
with the number of rows (minimum 90). Colours and fonts are written as SVG attributes,
not CSS, so an exported file looks like the on-screen chart. Export buttons are
disabled when there is no data.

```jsx src/records/reports-page.jsx:76-92
const exportPng = () => {
  if (!svgRef.current) return;
  const source = serializeSvg(svgRef.current);
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    const scale = 2;
    canvas.width = chartWidth * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d");
    context.fillStyle = "#f7f0e1";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => blob && downloadBlob(blob, `${filename}.png`), "image/png");
  };
  image.src = `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(source)))}`;
};
```

The `unescape(encodeURIComponent(...))` pair turns the UTF-8 string into Latin-1 bytes
so `btoa` accepts labels with Arabic or other non-Latin characters. An SVG drawn through
an `<img>` cannot load the page's web fonts, so the PNG appears to fall back to a
generic sans-serif face (not verified).

**Inner functions of `BarChart`**

| Function | Line | What it does |
|---|---|---|
| `exportSvg` | 71 | Downloads the serialised SVG as `{filename}.svg`. |
| `exportPng` | 76 | Renders the SVG onto a 2x canvas with the paper background and downloads `{filename}.png`. |

### `ReportsPage()`
`src/records/reports-page.jsx:140` · React component · default export · calls `GET /api/session`, `GET /api/reports/summary`, `GET /api/reports/records`

The screen. State: `filters`, `page`, `summary`, `options` (filter choices), `rows`,
`meta` (`total`, `totalPages`), `loading`, `error`, `authError`, `user`; `abortRef`
holds the current `AbortController`.

```jsx src/records/reports-page.jsx:168-183
const load = useCallback(async () => {
  abortRef.current?.abort();
  const controller = new AbortController();
  abortRef.current = controller;
  setLoading(true);
  setError("");
  setAuthError(false);

  try {
    const [summaryResponse, recordsResponse] = await Promise.all([
      fetch(`${API_URL}/reports/summary?${queryString}`, { credentials: "include", signal: controller.signal }),
      fetch(`${API_URL}/reports/records?${queryString}&page=${page}&pageSize=${PAGE_SIZE}`, {
        credentials: "include",
        signal: controller.signal,
      }),
    ]);
```

Aborting before each new pair means a slow answer for an old filter can never
overwrite the rows of a newer one.

**Returns:** the page markup.
**Side effects:** network calls, timers, file downloads.
**Called by:** `App` routes `/dc/reports`, `/engineer/reports`, `/design/c/reports`.
**Calls:** `AppHeader`, `Combobox`, `BarChart`, `DocumentReferences`,
`isCompletedDocument`, `revisionLabel`, `revisionNumberName`, `shortDate`, `withBase`.

**Inner functions of `ReportsPage`**

| Function | Line | What it does |
|---|---|---|
| `load` | 168 | Aborts the previous request pair, fetches summary and one page of records in parallel, and sets data, auth or error state. Also the **Try again** handler. |
| `setFilter` | 211 | Curried setter: `setFilter(key)` returns a handler that sets that filter and resets the page to 1. |
| `chartRows` | 219 | Turns a `{ label: count }` map into rows sorted by count, largest first. |

Unnamed inline handlers: **Reset filters** (`src/records/reports-page.jsx:268`) sets page 1
and `EMPTY_FILTERS`; Previous and Next (lines 410, 413) change `page`; the date inputs
call `setFilter("dateFrom")` and `setFilter("dateTo")`.

## Notes and gotchas

- **Scope is server-side.** Engineers and heads cannot widen their view from the
  browser: the server filters by their canonical department (or, without one, by their
  own username) before applying the query filters.
- **Counters follow filters.** "Active" and "Archived" are counted within the filtered
  set, not across the whole register (`backend/server.js:2251-2265`).
- **Server error text is lost.** A 400 such as "From date must be on or before To date"
  shows only "The report could not be loaded."
- **Header key before the session answers.** Until `GET /api/session` returns, the page
  passes `current="report"` (the DC key), so an engineer's "Reports" tab is not
  highlighted for a moment.
- **Date chart labels** are `YYYY-MM-DD` strings, or `Unknown` for a record with no
  report date. `Unknown` sorts after the dates, so it stays among the "last eight".
- **`meta.page` is never set**, so the pager always shows the local `page`.
- **Unused payload.** The summary response also carries `all`, `recent`,
  `appliedFilters` and `wordTemplates`, which this page does not read.
- **Downloads and expired sessions.** Because exports are plain links, an expired
  session makes the browser save the JSON error body under the export's name rather than
  showing a message.
- **No browser-storage keys** are used by this page.
