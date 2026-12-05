---
title: Word Export and Template Management
kind: backend
project: ContechDC
summary: How a record becomes a .docx file (template choice, ZIP reading, placeholder substitution, checklist merge, response headers) and how administrators manage cover and checklist templates with versions and an archive.
files: [backend/word.js, backend/office-zip.js, backend/word-templates.js, backend/templates/create-ppir-template.mjs, backend/templates/create-report-template.mjs, backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Rendering and merging Word documents | `backend/word.js` | 1–681 | `office-zip.js`, `word-templates.js`, `checklists.js`, `instance.js`, `features.js`, `src/utils/documentNumber.js`, `src/utils/serialOrdering.js` | export routes, template sample route, `/reports/summary` |
| Reading and writing ZIP (Office) files | `backend/office-zip.js` | 1–162 | `node:zlib` only | Word export, Excel register and browser, checklists, template validation |
| Template registry (which file each export uses, versions, archive) | `backend/word-templates.js` | 1–793 | SQLite, `audit.js`, `checklists.js`, `instance.js` | `server.js`, `word.js`, `checklists.js` (catalog provider) |
| Built-in template generators | `backend/templates/create-ppir-template.mjs`, `create-report-template.mjs` | 1–17, 1–33 | `office-zip.js` | run by hand to produce `PPIR.docx` and `report-register.xlsx` |
| Template admin routes | `backend/server.js` | 1055–1264 | all of the above | `src/components/admin/WordTemplatesSection.jsx`, `templateApi.js` |
| Download routes | `backend/server.js` | 2074–2175 | `word.js`, `documentNumber.js`, `templateHeader.js` | DC workspace, engineer screens, shop drawings |

## Responsibilities

This module turns a stored record into the Word file the office prints and signs. It owns:

- choosing the cover template for a record (type, department, project, with a four-step fallback);
- replacing `{{Placeholders}}` in the template with record values, even when Word has split a placeholder across several text runs;
- appending the selected checklist document after the covers, merging its styles, numbering, headers, footers and images so Word opens the result without repair;
- the page order of an export (`EXPORT_SECTION_ORDER`: cover, cover, checklist for IR/CPR/TR);
- the template registry: uploading, replacing, archiving and restoring templates, with numbered versions and an audit trail;
- the HTTP routes that download documents and manage templates.

It does not own the checklist catalog and its per-project configuration (`backend/checklists.js`, projects and checklists PDF), nor the document number format (`coverName` in `src/utils/documentNumber.js`, shared utilities PDF). No Office library is used: `.docx` and `.xlsx` files are ZIP archives of XML, read and written by `office-zip.js` and edited with regular expressions.

## Diagrams

```mermaid The .docx generation pipeline: template, ZIP, placeholders, response
flowchart TD
route["POST /dc/documents/:id/word"] --> create["createWordDocument(item)"]
create --> resolve["resolveTemplateForItem: registry slot and fallback"]
resolve --> read["readZipEntries(template file)"]
read --> render["renderTemplateEntries: every word/*.xml part"]
render --> ctx["contextFor(item): placeholder values"]
ctx --> subst["replaceParagraphPlaceholders per paragraph"]
subst --> calibri["applyCalibri, remove REF paragraphs for CPR and TR"]
calibri --> order{"checklist selected and feature on?"}
order -- yes --> merge["mergeChecklistDocument: styles, numbering, headers, body"]
order -- no --> repeat["repeatCoverDocument: cover twice"]
merge --> write["writeZipEntries: new ZIP buffer"]
repeat --> write
write --> resp["route sets Content-Disposition and X-Contech-Template, sends bytes"]
```

```mermaid Download request for a DC document
sequenceDiagram
participant B as Browser
participant S as server.js route
participant W as word.js
participant T as word-templates.js
participant Z as office-zip.js
participant DB as SQLite items
B->>S: POST /api/dc/documents/ID/word
S->>DB: findItem in irs, revs, shopdrawings
S->>W: createWordDocument(item)
W->>T: resolveTemplateForItem(item)
T-->>W: path, name, directory
W->>Z: readZipEntries, then writeZipEntries
Z-->>W: docx buffer
W-->>S: buffer with templateName
S->>DB: saveItem with isDone and wordDownloads
S-->>B: docx file with X-Contech-Template header
```

```mermaid Cover template fallback for a record of type T, department D, project P
flowchart TD
s1["1. active template T + D + P"] -- none --> s2["2. active template T + D, all projects"]
s2 -- "never registered" --> l2["legacy file, for example ST.docx"]
s2 -- none --> s3["3. general template T + P"]
s3 -- none --> s4["4. general template T, all projects"]
s4 -- "never registered" --> l4["legacy file, for example DEFAULT.docx or CPR.docx"]
s4 -- none --> err["500 TEMPLATE_NOT_FOUND"]
```

```mermaid Template registry tables
erDiagram
word_templates {
  string id PK
  string part
  string doc_type
  string department
  string project
  string checklist_id
  string checklist_number
  string label
  json allowed_departments
  string active_version_id
  int archived
  string updated_at
}
word_template_versions {
  string id PK
  string template_id FK
  int number
  string storage
  string file_name
  string original_name
  int size
  string sha256
  string uploaded_at
}
word_templates ||--o{ word_template_versions : "has versions"
```

## Endpoints

All routes are under `/api` and behind the global `requireAuth`.

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/admin/word-templates` | admin | Lists templates with usage counts, plus the choices the admin form needs | checklist rows hidden when the checklist feature is off |
| POST | `/admin/word-templates/inspect` | admin | Checks an uploaded file without saving: placeholders, unknown ones, required ones missing, ones the current file has that this lacks | 400/413/415 upload errors, 404 when checklists are off |
| POST | `/admin/word-templates` | admin | Creates a template for an empty slot (cover or checklist) | 409 `TEMPLATE_EXISTS`, 400 invalid slot |
| POST | `/admin/word-templates/:id/replace` | admin | Uploads a new version and makes it active | 404, 409 `TEMPLATE_ARCHIVED` |
| GET | `/admin/word-templates/:id/impact` | admin | What archiving would change: records affected and their fallbacks | 404 |
| DELETE | `/admin/word-templates/:id` | admin | Archives the template | 409 `TEMPLATE_LAST` with `impact`, 409 `TEMPLATE_ARCHIVED` |
| POST | `/admin/word-templates/:id/restore` | admin | Restores an archived template | 409 `TEMPLATE_EXISTS`, 409 `TEMPLATE_ACTIVE` |
| GET | `/admin/word-templates/:id/history` | admin | Versions and audit entries of one template | 404 |
| GET | `/admin/word-templates/versions/:versionId/download` | admin | Downloads the file of one version | 404 `TEMPLATE_FILE_MISSING` |
| POST | `/admin/word-templates/versions/:versionId/sample` | admin | Test export of one version with sample data, nothing saved | as above, plus generation errors |
| POST | `/generate-word` | any signed-in user | Generates a document from a stored record id, or from the posted record | 410 for PPIR, 400 when a checklist needs a stored record, 422 on generation failure |
| POST | `/dc/documents/:id/word` | admin, dc | Generates the document and marks the record done and downloaded | 404, 410 PPIR, 400 for `part` other than `main` |
| POST | `/dc/documents/:id/checklist` | admin, dc | Generates the checklist document of a revision on its own | 404 when the feature is off or the revision is missing, 400 without a checklist |
| POST | `/dc/documents/:id/references` | admin, dc | Saves the drawing references of an IR or TR | 404, 400 for CPR or invalid references |
| POST | `/shopdrawings/generate-word` | any signed-in user | Generates the Word file of a shop drawing | 404, 422 on generation failure |

## How it works

### Template choice

`coverSlotForItem` reduces a record to a slot: document type (`SD` for shop drawings, else `CPR`, `TR`, `PPIR` or `IR`), template department (`ARCH`, `ST`, `ELECT`, `MECH`, `SURV`; Civil and ST become `ST`) and project. `resolveCoverTemplate` walks the four candidate keys from `candidateKeys`. At each key an active (not archived) registered template wins. When a key has **never** been registered, the original file name is looked up in the template folders (`LEGACY_FILE_NAMES`), so an office behaves as it did before the registry existed. An archived template does not revive its folder file. Folders come from `wordTemplateDirectories()`: `WORD_TEMPLATE_DIR`, then (non-strict instances) `Files/`, `../Files` and `backend/templates/`.

### Registry start-up

`server.js:203` calls `configureTemplateRegistry(db)`, which creates the two tables and runs `syncFolderTemplates()`. Every legacy cover file found in the folders and every checklist file in the checklist folder becomes a row with a "folder" version 1, uploaded by `(template folder)`. Slots already registered are never touched. Uploaded files are "managed" versions stored under a random, safe name in `templateStorageDirectory()` (`…/Files/managed-templates`); the administrator's file name is only a label. The checklist folder is re-scanned on each catalog read when its file list changed (`refreshChecklistFolder`), so files added by hand appear without a restart.

### Placeholder substitution

Word often splits typed text into several runs, so `{{IRNo}}` may be stored as `{{IR` and `No}}` in two `<w:t>` elements. `replaceParagraphPlaceholders` joins all text of a paragraph, finds placeholders in the joined text, and writes each replacement back into the run where the placeholder started, emptying the runs it spanned. Keys are normalised (letters and digits, lower case), so `{{ Received Date }}` and `{{ReceivedDate}}` both match `receiveddate`. A legacy single opening brace (`{ ReceivedDate}}`) is accepted. Unknown placeholders become empty text. Every Word XML part is processed, including headers and footers.

### Page order and checklist merge

`exportSectionOrder(item)` gives `cover, cover, checklist` for serial-ordered records (IR, CPR, TR) and `cover, checklist` for others (shop drawings, revisions); the `checklist` entry is dropped when the feature is off. When the record has a checklist, `mergeChecklistDocument` appends it: checklist styles are renamed with a namespace prefix, numbering ids are shifted past the cover's, header and footer parts (and their images) are copied under new names, and the body sections are joined with "next page" section breaks. Repeated sections get new drawing ids and bookmark names (`renumberRepeatedSection`) so Word does not report a damaged file. A record keeps the checklist file version it was created with (`checklistFileForRecord`).

### Downloads

`attachmentHeader` gives an ASCII fallback plus an RFC 5987 UTF-8 file name, so Arabic project names survive. The file name equals the cover name (`documentFileBase`). The template used travels in `X-Contech-Template`, percent-encoded by `encodeTemplateHeader` because headers are Latin-1 only.

## Functions reference {.page-break}

#### backend/office-zip.js

A minimal ZIP reader and writer, enough for Office files: stored (method 0) and deflated (method 8) entries, no ZIP64, no encryption.

| Function | Line | What it does |
|---|---|---|
| `crc32(buffer)` | 12 | Standard CRC-32 using the precomputed `crcTable`; needed in ZIP headers. |
| `findEndOfCentralDirectory(buffer)` | 18 | Scans backwards (at most 65,557 bytes, the largest possible comment) for the end-of-central-directory signature `0x06054b50`; throws when not found. |
| `decodeXml(value)` | 146 | Exported. Turns the five XML entities back into characters (`&amp;` last, so `&amp;lt;` stays `&lt;`). |
| `encodeXml(value)` | 155 | Exported. Escapes `&`, `<`, `>`, `"` and `'` for XML text and attributes. |

### `readZipEntries(buffer, { maxUncompressedBytes })`
`backend/office-zip.js:33` · function · exported · uses `zlib.inflateRawSync`

Reads every entry of a ZIP file from its central directory.

| Parameter | Type | Meaning |
|---|---|---|
| `buffer` | Buffer | the whole file |
| `maxUncompressedBytes` | number | optional limit on the total declared size (default unlimited) |

**Returns:** `[{ name, data (Buffer), flags }]` in directory order.
**Errors:** "Invalid Office file…" for a corrupt directory, entry or size mismatch; "Office file expands beyond the allowed size"; "Unsupported ZIP compression method".

```js backend/office-zip.js:74-86
else if (method === 8) {
  try {
    data = zlib.inflateRawSync(compressed, { maxOutputLength: Math.min(uncompressedSize + 1, kMaxLength) });
  } catch (error) {
    if (error?.code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) {
      throw new Error(`Invalid Office file: size mismatch in ${name}`, { cause: error });
    }
    throw error;
  }
}
else throw new Error(`Unsupported ZIP compression method ${method} in ${name}`);
if (data.length !== uncompressedSize) {
```

This is the ZIP-bomb guard. The declared sizes are summed first (when a limit is given), and each entry is then inflated to at most its declared size plus one byte. A file that lies about its sizes fails instead of filling memory.

### `writeZipEntries(entries)`
`backend/office-zip.js:95` · function · exported · uses `zlib.deflateRawSync`

Writes entries as a new ZIP: deflate level 6 (stored for directories and empty files), UTF-8 name flag `0x0800`, local headers, central directory and end record. **Returns:** a `Buffer`. Callers attach `templateName` and `templateDirectory` properties to it.

#### backend/word.js

Constants: `EXPORT_SECTION_ORDER` (`["cover", "cover", "checklist"]`), `SINGLE_COVER_SECTION_ORDER` (`["cover", "checklist"]`), `requestTitles` (titles printed for IR, CPR, PPIR, TR), `KNOWN_PLACEHOLDERS` (the sorted keys of `contextFor({}, "")`), `calibriFonts`, and the aliases `configuredTemplateDirectories` and `normalizeDepartment`.

**Small helpers**

| Function | Line | What it does |
|---|---|---|
| `normalizedKey(value)` | 38 | Keeps letters and digits, lower-cased: the placeholder matching key. |
| `referenceText(value)` | 42 | Joins an array of references with `, `, or trims a single value. |
| `requiredPlaceholders(part, docType)` | 198 | Exported. `["irno"]` for checklists and non-SD covers, `["sdno"]` for SD covers. |
| `renderXml(xml, context)` | 248 | Runs `replaceParagraphPlaceholders` on every `<w:p>` of one XML part. |
| `removeReferenceParagraphs(xml)` | 252 | Deletes paragraphs whose text starts with `REF. Drawings:` or `REF. Method:` (used for CPR and TR). |
| `escapeRegExp(value)` | 277 | Escapes a string for use inside a `RegExp`. |
| `xmlAttribute(fragment, name)` | 281 | Reads one attribute value from an XML fragment, or `""`. |
| `replaceXmlAttribute(fragment, name, value)` | 285 | Replaces an attribute value, or adds it before `/>` when absent. |
| `replaceMappedElementValues(xml, elementNames, mapping)` | 313 | Rewrites `w:val` of the named elements (for example `pStyle`) from old ids to new ids. |
| `replaceStyleReferences(xml, styleMap)` | 340 | Applies the style id map to every element that can reference a style. |
| `numericIds(xml, attribute)` | 344 | All numeric values of an attribute, for finding the next free id. |
| `parseRelationships(xml)` | 378 | Parses `<Relationship>` elements into `{ xml, id, type, target, targetMode }`. |
| `replaceRelationshipId(xml, from, to)` | 388 | Rewrites `r:id`, `r:embed` and `r:link` references. |
| `relationshipPartName(partName)` | 392 | The `_rels/….rels` path for a part, for example `word/_rels/header1.xml.rels`. |
| `setEntry(entries, name, data)` | 396 | Replaces an entry's data or appends a new entry. |
| `entryXml(entries, name)` | 402 | An entry's data as UTF-8 text, or `""`. |
| `addContentTypeOverride(xml, partName, contentType)` | 406 | Adds an `<Override>` to `[Content_Types].xml` unless one exists. |
| `extractBody(xml)` | 459 | The inner XML of `<w:body>`; throws when missing. |
| `removeFinalSectionProperties(body)` | 465 | Splits the last `<w:sectPr>` off a body: `{ content, section }`; throws when missing. |
| `nextPageSection(sectionXml)` | 487 | Forces `<w:type w:val="nextPage"/>` in a section so the next part starts on a new page. |

### `exportSectionOrder(item, { checklist })`
`backend/word.js:22` · function · exported · reads `isFeatureEnabled("checklist")`

The page order for one record: `EXPORT_SECTION_ORDER` for serial-ordered records (IR, CPR, TR, not revisions or shop drawings), else `SINGLE_COVER_SECTION_ORDER`, without `checklist` when the feature is off. **Called by:** `createWordDocument`, `GET /admin/system-info`.

### `formatWordDate(value)`
`backend/word.js:47` · function · exported

Formats a date as `DD/MM/YYYY`. A value already in that form is kept; a `YYYY-MM-DD…` business date is rearranged without time-zone conversion; anything else is parsed as a `Date` (local time) or becomes `""` when invalid. Defaults to now.

### `refSdText(item)`
`backend/word.js:61` · function · internal · reads `instanceConfig().sdReferencePrefix`, `knownSdReferencePrefixes()`

Builds the drawing references line. It gathers references from `refDrawings` and several legacy fields, splits on new lines, commas and semicolons, and writes each as `{SD prefix}-{PROJECT}-{DEPT}-{reference}`. A reference already carrying a current or earlier office prefix keeps only its own last part, so it is never prefixed twice. Duplicates (case-insensitive) are removed.

### `contextFor(item, title)`
`backend/word.js:89` · function · internal · calls `coverName`, `formatWordDate`, `checklistLocationCode`, `refSdText`

Builds the placeholder dictionary for one record. Several aliases point at the same value so old templates keep working: for example `irno` (the cover name), `irnoshort` (three-digit serial), `projectname`/`project`, `description`/`desc`, `receiveddate`/`date`/`currentdate`/`todaydate`, `refsd`/`rsd`/`sdattatch`/`sdattachment`, `refmethod`/`rm`, `level` (checklist location code), `requesttype` (full title), `concretegrade`, `pouringelement`, `floor`, `type`, `sheettitlesno`, `downloadedby`.

**Returns:** an object whose keys are normalised placeholder names. References are empty for CPR and TR. The description is exported exactly as stored; the floor is never appended again.

### `replaceParagraphPlaceholders(paragraphXml, context)`
`backend/word.js:140` · function · internal · core algorithm

Replaces placeholders inside one paragraph even when they span runs.

| Parameter | Type | Meaning |
|---|---|---|
| `paragraphXml` | string | one `<w:p>…</w:p>` |
| `context` | object | from `contextFor` |

```js backend/word.js:163-178
for (const placeholder of placeholders.reverse()) {
  const start = placeholder.index;
  const end = start + placeholder[0].length;
  const startNode = boundaries.findIndex((range) => start >= range.start && start < range.end);
  const endNode = boundaries.findIndex((range) => end > range.start && end <= range.end);
  if (startNode < 0 || endNode < 0) continue;
  const replacement = String(context[normalizedKey(placeholder[1])] ?? "");
  const startOffset = start - boundaries[startNode].start;
  const endOffset = end - boundaries[endNode].start;
  if (startNode === endNode) {
    nodeTexts[startNode] = `${nodeTexts[startNode].slice(0, startOffset)}${replacement}${nodeTexts[startNode].slice(endOffset)}`;
  } else {
    nodeTexts[startNode] = `${nodeTexts[startNode].slice(0, startOffset)}${replacement}`;
    for (let index = startNode + 1; index < endNode; index += 1) nodeTexts[index] = "";
    nodeTexts[endNode] = nodeTexts[endNode].slice(endOffset);
  }
}
```

Placeholders are processed from last to first so earlier offsets stay valid. The replacement keeps the formatting of the run where the placeholder started. Each `<w:t>` is then rewritten with `xml:space="preserve"` so spaces are kept.

### `templatePlaceholders(entries)`
`backend/word.js:207` · function · exported

Lists the placeholders found in a template's `word/*.xml` parts, read per paragraph across runs exactly as the export reads them. **Returns:** `[{ key, written, known }]` sorted by key, where `known` says whether the export fills it. **Called by:** `POST /admin/word-templates/inspect`, `placeholderKeysOf`.

### `sampleItemFor({ part, docType, department, project })`
`backend/word.js:225` · function · exported

A clearly marked sample record (`SAMPLE DATA - template test export`) for a test export. Shop drawing covers get `sdNo`, sheets and prototypes; other parts get a `requestType`. Department codes such as `ST` or `MEP` are mapped to record departments.

### `applyCalibri(xml, name)`
`backend/word.js:262` · function · internal

Forces Calibri: in `word/styles.xml` it sets (or creates) the default run fonts, and in every part it replaces every `<w:rFonts>` with Calibri. This makes exports look the same whatever font the template author used.

### `mergeRootNamespaces(baseXml, sourceXml, rootName)`
`backend/word.js:292` · function · internal

Copies `xmlns:*` declarations from the checklist's root element into the cover's root, and unions their `mc:Ignorable` lists. Without this, merged checklist XML could use prefixes the cover document never declared.

### `mergeStyles(baseXml, checklistXml, namespace)`
`backend/word.js:322` · function · internal

Appends every checklist style to the cover's `styles.xml` under a new id `{namespace}_{styleId}` (at most 250 characters), removes `w:default` flags so the cover's defaults stay, and rewrites style links inside the copied styles. **Returns:** `{ xml, styleMap }`.

### `mergeNumbering(baseXml, checklistXml, checklistBody, styleMap)`
`backend/word.js:348` · function · internal

When the checklist body uses list numbering, copies its `abstractNum` and `num` definitions with ids above the cover's highest ids (or into an empty copy of the checklist numbering part when the cover has none) and rewrites `numId` references in the checklist body. **Returns:** `{ xml, body }`.

### `copyChecklistHeaderFooterParts({ … })`
`backend/word.js:411` · function · internal

Copies each header and footer referenced by the checklist into the output under a namespaced name, with a fresh relationship id, its style references remapped, and its images copied into `word/media`. It adds the content-type overrides and rewrites the ids in the checklist body. Only image relationships are supported inside headers and footers; anything else, or an external link, throws a clear "Checklist merge does not support…" error. **Returns:** the updated `documentRels`, `contentTypes` and `checklistBody`.

### `validateChecklistBodyRelationships(checklistEntries, checklistBody)`
`backend/word.js:475` · function · internal

Throws when the checklist body references any relationship other than a header or footer (for example an image or hyperlink in the body), because the merge cannot copy those yet.

### `renumberRepeatedSection(content, occurrence)`
`backend/word.js:494` · function · internal

Leaves the first copy of a section unchanged; later copies add `occurrence × 100000` to drawing ids (`wp:docPr`) and bookmark ids, and suffix bookmark names with `_{occurrence}`. Duplicate ids make Word "repair" the file.

### `assembleSections(order, sources)`
`backend/word.js:506` · function · internal

Joins the body parts in the requested order. Each part except the last ends with a paragraph holding its own section properties forced to "next page"; the last part's properties stay at body level, as Word requires. Throws for an unknown section name.

### `repeatCoverDocument(baseEntries, sectionOrder)`
`backend/word.js:520` · function · internal

Used when there is no checklist: copies the entries and rebuilds the body as the cover repeated (for IR, CPR and TR, twice).

### `mergeChecklistDocument(baseEntries, checklistEntries, namespace, sectionOrder)`
`backend/word.js:529` · function · internal · calls the merge helpers above

Merges a rendered checklist into rendered cover entries: validates body relationships, merges styles and numbering (adding a numbering relationship and content type when the cover had none), copies headers and footers, merges root namespaces, assembles the body in `sectionOrder`, and turns on `evenAndOddHeaders` when the checklist uses it. Requires `styles.xml`, document relationships and content types in both files. **Returns:** new entries; the inputs are not modified.

### `getWordTemplateInfo()`
`backend/word.js:604` · function · exported

The first existing template folder and the `.docx` names in it. **Called by:** `GET /reports/summary`.

### `renderTemplateEntries(filename, context, omitReferences)`
`backend/word.js:613` · function · internal

Reads a template file, renders placeholders in every `word/*.xml` part, removes the reference paragraphs when asked, and applies Calibri. Other parts (images, relationships) pass through unchanged.

### `createWordDocument(item, title, part, { templateOverride })`
`backend/word.js:628` · async function · exported

Builds the Word file of a record.

| Parameter | Type | Meaning |
|---|---|---|
| `item` | object | the record |
| `title` | string | fallback for the `requesttype` placeholder |
| `part` | string | must be `"main"`; separate checklist downloads were removed |
| `templateOverride` | object | `{ path, name, directory }` to render with a given cover (template test export) |

**Returns:** a `Buffer` with `templateName` (for example `ARCH.docx + 03-Concrete.docx`) and `templateDirectory`.
**Errors:** template not found (500 `TEMPLATE_NOT_FOUND`), checklist validation errors, merge errors.
**Called by:** `sendWord`, `POST /dc/documents/:id/word`, the sample route.

The function is `async` but does all its work synchronously (file reads and zlib).

### `createChecklistDocument(item)`
`backend/word.js:662` · async function · exported

Renders only the checklist of a revision (using `parentRequestType` when present). Throws 404 when the checklist feature is off and an error when the revision has no checklist. **Returns:** a `Buffer` with `templateName` and `templateDirectory`.

#### backend/word-templates.js

Constants: `TEMPLATE_DOC_TYPES`, `TEMPLATE_DEPARTMENTS`, `CHECKLIST_DEPARTMENTS`, `MAX_TEMPLATE_BYTES` (10 MB), `MAX_TEMPLATE_UNCOMPRESSED_BYTES` (80 MB), `WORD_MAIN_CONTENT_TYPE`, `FOLDER_UPLOADER`, `LEGACY_FILE_NAMES`, `SAFE_STORED_NAME`. State: `registryDb` and `checklistFolderListing`.

**Small helpers**

| Function | Line | What it does |
|---|---|---|
| `templateError(message, statusCode, code)` | 49 | Error with status (default 400) and code (default `TEMPLATE_INVALID`). |
| `isTemplateRegistryConfigured()` | 55 | Exported. Whether `configureTemplateRegistry` has run. |
| `sameText(left, right)` | 129 | Case-insensitive comparison, used for project names. |
| `candidateKeys(slot)` | 133 | The fallback keys in order: department then general, each with project then all projects. |
| `now()` | 145 | Current ISO time. |
| `allRows()` | 149 | Every `word_templates` row, oldest first (empty before configuration). |
| `rowById(id)` | 154 | One template row or `null`. |
| `versionById(id)` | 158 | One version row or `null`. |
| `versionsOf(templateId)` | 162 | All versions of a template, newest first. |
| `searchTemplateFolders(fileName)` | 166 | First template folder holding that file: `{ path, directory }` or `null`. |
| `managedPath(fileName)` | 176 | Absolute path of a managed file, only for safe generated names inside the storage folder; else `null`. |
| `sha256(buffer)` | 198 | Hex SHA-256 of a file, stored with each version. |
| `insertTemplateRow(row, version)` | 202 | Inserts a template row and its first version. |
| `insertVersion(version)` | 213 | Inserts one version row. |
| `inTransaction(work)` | 221 | Runs `work` inside `BEGIN IMMEDIATE … COMMIT`, rolling back on error. |
| `checklistFolderNames()` | 283 | Sorted `.docx` names in the checklist folder joined into one string, used to detect changes. |
| `legacyFileName(key)` | 358 | The original file name for a key without a project, else `""`. |
| `resolveTemplateForItem(item)` | 394 | Exported. `resolveCoverTemplate(coverSlotForItem(item))`. |
| `displayName(originalName)` | 522 | The uploaded file's base name without control characters, at most 150 characters; a label only, never a path. |
| `describeRow(row)` | 650 | Exported. Human label such as `IR · ARCH · all projects cover` or `checklist 03 (Concrete)`. |
| `getTemplate(id)` | 696 | Exported. `publicTemplate(rowById(id))`. |

### `configureTemplateRegistry(db)`
`backend/word-templates.js:60` · function · exported

Stores the database, creates `word_templates`, `word_template_versions` and their index if needed, and calls `syncFolderTemplates()`. Called once at start (`server.js:203`).

### `templateDepartment(value)`
`backend/word-templates.js:104` · function · exported

Maps a record department to a template department: checklist codes first (`ARCH`, `ST`, `MEP` to `MECH`, `ELEC` to `ELECT`), then substring matches (`ARCH`, `ELECT`, `MECH`/`MEP`, `SURV`), and `ST` for anything else, including Civil and empty values.

### `coverSlotForItem(item)`
`backend/word-templates.js:119` · function · exported

`{ docType, department, project }` of a record. A record with `sdNo` or a `sheets` array is a shop drawing (`SD`).

### `versionFile(version, part)`
`backend/word-templates.js:184` · function · exported

Where a version's file is now: managed files in the storage folder, checklist folder files in the checklist folder, cover folder files in the template folders. Returns `{ path, directory }` or `null` when the file is missing.

### `registerFolderFile(row, found, fileName)`
`backend/word-templates.js:233` · function · internal

Registers a file found in a folder as a new template with a "folder" version 1 (size, hash and modification time of the file) and writes a `template.register` audit entry.

### `followRenamedChecklistFile(row, template)`
`backend/word-templates.js:259` · function · internal

When a folder checklist's registered file has disappeared and another file in the folder carries the same checklist number, that file becomes the next version (audited as `template.folder-change`). An uploaded (managed) active version always wins over the folder. **Returns:** whether a version was added.

### `syncChecklistFolder(rows)`
`backend/word-templates.js:291` · function · internal · calls `scanChecklistFolder`

Remembers the current folder listing, registers checklist files with no row, and follows renamed files of non-archived rows. **Returns:** the number of changes.

### `syncFolderTemplates()`
`backend/word-templates.js:318` · function · exported

In one transaction, registers each legacy cover file whose general slot (`project` empty) has no row yet, then syncs the checklist folder. Never touches a slot an administrator changed or archived. **Returns:** `{ registered }`.

### `refreshChecklistFolder()`
`backend/word-templates.js:344` · function · internal

Re-syncs the checklist folder when its file list changed since the last sync. It skips the work while another transaction is open (`registryDb.isTransaction`) and retries on the next read after a failure.

### `resolveCoverTemplate(slot, { excludeId, rows })`
`backend/word-templates.js:367` · function · exported

The single place an export's cover template is chosen (see the fallback diagram). `excludeId` resolves as if that template were archived, for the delete preview.

**Returns:** `{ path, directory, name, templateId, versionId, step, key }`; `templateId` is empty for a legacy folder file.
**Errors:** 500 `TEMPLATE_NOT_FOUND` naming the first file tried and the folders searched.

```js backend/word-templates.js:371-387
const keyRows = coverRows.filter((row) => row.department === key.department && sameText(row.project, key.project));
const active = keyRows.find((row) => !row.archived && row.id !== excludeId);
if (active) {
  const version = versionById(active.active_version_id);
  const found = versionFile(version, "cover");
  if (found) {
    return { ...found, name: version.original_name, templateId: active.id, versionId: version.id, step: index + 1, key };
  }
  tried.push(version?.original_name || active.id);
  continue;
}
const fileName = keyRows.length === 0 ? legacyFileName(key) : "";
if (fileName) {
  const found = searchTemplateFolders(fileName);
  if (found) return { ...found, name: fileName, templateId: "", versionId: "", step: index + 1, key };
  tried.push(fileName);
}
```

`keyRows.length === 0` is what keeps an archived slot from reviving its folder file: once any row exists for the key, the legacy name is no longer used.

### `resolvedRowId(slot, coverRows, excludeId)`
`backend/word-templates.js:399` · function · internal

Like `resolveCoverTemplate` but without touching the disk: returns the row id (or `folder:{name}` for a legacy file) a slot would use. Used for usage counts.

### `registryChecklistCatalog()`
`backend/word-templates.js:414` · function · exported

The checklist catalog from the registry, in the shape `checklists.js` expects (`{ directory, templates, invalidTemplates }`), sorted by checklist number. Checklists whose file is missing are listed in `invalidTemplates`. Registered at start as the catalog provider (`setChecklistCatalogProvider`).

### `checklistVersionFile(versionId)`
`backend/word-templates.js:445` · function · exported

The file of a pinned checklist version: `{ path, name }` or `null`.

### `checklistFileForRecord(item)`
`backend/word-templates.js:461` · function · exported

The checklist file a record's export uses. A record with `checklistTemplateVersionId` uses that version. An older record without a pin uses the checklist's first version while it is a folder file that still exists, so replacing a checklist never changes old documents. Otherwise `null`, meaning "use the active file".

### `validateTemplateUpload(buffer, originalName)`
`backend/word-templates.js:482` · function · exported · calls `readZipEntries`

Accepts only real `.docx` documents: non-empty, not `.docm`/`.dotm`, at most 10 MB, expanding to at most 80 MB, containing `[Content_Types].xml` and `word/document.xml`, with no VBA project or macro content type, and with the main document content type (so `.dotx` templates are refused). **Returns:** the ZIP entries. **Errors:** 400, 413 `TEMPLATE_TOO_LARGE`, 415 `TEMPLATE_MACRO` or `TEMPLATE_TYPE`.

### `writeManagedFile(templateId, number, buffer)`
`backend/word-templates.js:512` · function · internal

Writes an upload to the storage folder as `{first 8 of id}-v{number}-{random}.docx`, with the `wx` flag so an existing file is never overwritten. **Returns:** the stored file name.

### `normalizeCoverSlotInput(input)`
`backend/word-templates.js:528` · function · exported

Validates `docType` (one of IR, CPR, TR, PPIR, SD), `department` (one of the five codes, or empty for the general template) and `project` (at most 100 characters).

### `normalizeChecklistInput(input)`
`backend/word-templates.js:541` · function · internal

Validates a new checklist: number 1–99 (stored as two digits, id `checklist-NN`), name 1–150 characters, at least one valid department.

### `createTemplate({ part, input, buffer, originalName, actor })`
`backend/word-templates.js:558` · function · exported

Adds a template to an empty slot. Refuses (409 `TEMPLATE_EXISTS`) when a checklist with that number exists (archived or not) or a cover slot already has an active template. Writes the file, inserts row and version 1 in a transaction, and audits `template.upload`. **Returns:** `publicTemplate`.

### `replaceTemplate({ id, buffer, originalName, actor })`
`backend/word-templates.js:593` · function · exported

Uploads a new managed version (number = highest + 1) and makes it active; the previous file stays as an older version. Refuses archived templates. Audits `template.replace`.

### `archiveTemplate({ id, actor, items })`
`backend/word-templates.js:614` · function · exported

Archives a template unless `archiveImpact` says it is blocked (409 `TEMPLATE_LAST`, with the impact attached). Audits `template.archive` with the affected record count and fallbacks.

### `restoreTemplate({ id, actor })`
`backend/word-templates.js:628` · function · exported

Un-archives a template. A cover is refused when another active template now holds the same slot. Audits `template.restore`.

### `publicVersion(version, part)`
`backend/word-templates.js:657` · function · internal

A version as the API shows it: number, storage, file name, size, uploader, and whether the file is still available and where.

### `publicTemplate(row)`
`backend/word-templates.js:672` · function · exported

A template as the API shows it, including scope (`checklist`, `specific` or `general`), archive state, version count and active version.

### `templateVersions(id)`
`backend/word-templates.js:700` · function · exported

All versions of a template, newest first, each marked `active` or not.

### `versionDownload(versionId)`
`backend/word-templates.js:707` · function · exported

The file of a version for download or test export: `{ path, fileName, version, row }`. 404 `TEMPLATE_FILE_MISSING` when the file is gone.

### `recordsUsingRows(items, rows)`
`backend/word-templates.js:716` · function · internal

Counts, per template row, how many records use it now (their cover slot, plus their checklist).

### `listTemplates(items)`
`backend/word-templates.js:731` · function · exported

Refreshes the checklist folder, then returns every template with a `records` count.

### `fallbackFor(slot, excludeId, rows)`
`backend/word-templates.js:739` · function · internal

The template a slot would use if `excludeId` were archived, as `{ templateId, fileName, label }`, or `null` when none is usable.

### `archiveImpact(id, items)`
`backend/word-templates.js:757` · function · exported

What archiving a template would change. For a checklist: only a record count, never blocked (records keep their version). For a cover: the records that resolve to it, grouped by the template they would fall back to (with project names), and `blocked` when the template's own slot or any affected record would be left without a template.

#### backend/templates/create-ppir-template.mjs

A one-off script (`node backend/templates/create-ppir-template.mjs`) that writes `backend/templates/PPIR.docx`: a minimal Word package with a bold title and one line per placeholder (`IRNo`, `ProjectName`, `Department`, `Location`, `Floor`, `ReceivedDate`, `Description`) on an A4 page.

| Function | Line | What it does |
|---|---|---|
| `paragraph(label, placeholder)` | 8 | One `<w:p>` with the label in one run and `{{placeholder}}` in a second run. |

#### backend/templates/create-report-template.mjs

A one-off script that writes `backend/templates/report-register.xlsx`, the template used by `createReportWorkbook` (reports PDF): one sheet named `Contech Report`, 21 columns, header rows with the `{{PROJECT}}`, `{{GENERATED}}`, `{{TOTAL}}` and `{{FILTERS}}` placeholders, the column titles in row 8, two styles (plain and light blue fill), and a frozen pane below row 8.

| Function | Line | What it does |
|---|---|---|
| `cell(ref, value, style)` | 10 | One inline-string cell `<x:c>` with a style index. |
| `row(number, values, style)` | 11 | One `<x:row>` with a cell for each of the 21 columns. |

#### backend/server.js (lines 1055–1264, template admin)

`TEMPLATE_FALLBACK_ORDER` (line 1097) holds the four fallback steps as text for the admin page. `templateBody` (line 1091) is a `rawBodyMiddleware` limited to `MAX_TEMPLATE_BYTES` (413 `TEMPLATE_TOO_LARGE`); it runs after `requireAdmin`, so uploads are read only after the permission check. Uploads send the raw `.docx` as `application/octet-stream` and the file name in `X-File-Name`.

| Function | Line | What it does |
|---|---|---|
| `templateRecords()` | 1055 | Every record in every collection except PPIR, for usage counts and impact. |
| `uploadFileName(req)` | 1085 | The `X-File-Name` header, URI-decoded; `""` when it cannot be decoded. Also used by the logo upload route. |
| `placeholderKeysOf(filename)` | 1093 | The placeholder keys of a template file on disk. |

### `sendTemplateError(res, error)`
`backend/server.js:1059` · function · internal

Sends the error's status (default 500) with its message (hidden behind "Internal server error" for 500s in production), its `code`, and the archive `impact` when present. 500s are logged.

### `templatePart(value)`
`backend/server.js:1069` · function · internal

Validates `cover` or `checklist` (default `cover`). A `checklist` request while the checklist feature is off throws 404 `FEATURE_DISABLED`, so checklist templates disappear from the API along with the feature.

### `existingTemplate(id)`
`backend/server.js:1078` · function · internal

Loads a template or throws 404, then applies `templatePart` to its part, so the feature switch also guards routes addressed by id.

### `GET /admin/word-templates`
`backend/server.js:1104` · route · `requireAdmin`

Returns `templates` (with usage counts), `docTypes`, `departments`, `checklistDepartments`, `projects`, `knownPlaceholders`, `maxBytes`, `storageDirectory`, `fallbackOrder` and `checklistEnabled`.

### `POST /admin/word-templates/inspect`
`backend/server.js:1124` · route · `requireAdmin`, `templateBody`

Validates the uploaded file and reports its placeholders, the unknown ones, the required ones missing (`requiredPlaceholders`), and the placeholders of the file it would replace that it lacks (`missingFromCurrent`). With `templateId` it compares with that template's active version; otherwise it resolves the slot given by `part`, `docType`, `department` and `project`. Nothing is stored.

### `POST /admin/word-templates`
`backend/server.js:1164` · route · `requireAdmin`, `templateBody` · calls `createTemplate`

Creates a template from the body and query (`part`, slot fields, or `checklistNumber`, `label` and comma-separated `departments`). Answers 201 with `{ template }`.

### `POST /admin/word-templates/:id/replace`
`backend/server.js:1173` · route · `requireAdmin`, `templateBody` · calls `replaceTemplate`

Uploads a new version of an existing template.

### `GET /admin/word-templates/:id/impact`
`backend/server.js:1181` · route · `requireAdmin` · calls `archiveImpact`

Returns `{ template, impact }`. For a checklist it also adds `assignments`: the departments and projects the checklist is configured for (from `currentChecklistConfiguration`).

### `DELETE /admin/word-templates/:id`
`backend/server.js:1194` · route · `requireAdmin` · calls `archiveTemplate`

Archives (does not delete) the template. Files and versions are kept.

### `POST /admin/word-templates/:id/restore`
`backend/server.js:1202` · route · `requireAdmin` · calls `restoreTemplate`

### `GET /admin/word-templates/:id/history`
`backend/server.js:1209` · route · `requireAdmin`

Returns the template, its versions and its audit entries.

### `GET /admin/word-templates/versions/:versionId/download`
`backend/server.js:1216` · route · `requireAdmin`

Sends the version's file with the Word content type and `attachmentHeader(file.fileName)`.

### `POST /admin/word-templates/versions/:versionId/sample`
`backend/server.js:1232` · async route · `requireAdmin` · calls `createChecklistDocument` or `createWordDocument`

Renders the version with `sampleItemFor` data. A checklist is rendered through its pinned version id and the first allowed department; a cover is rendered through `templateOverride`. The download is named `TEST-{name}.docx`.

#### backend/server.js (lines 2074–2175, downloads)

### `attachmentHeader(filename)`
`backend/server.js:2074` · function · internal

Builds `attachment; filename="ascii"; filename*=UTF-8''encoded`. Non-ASCII characters, quotes and backslashes become `_` in the fallback; `'`, `(`, `)` and `*` are additionally percent-encoded, as RFC 5987 requires.

### `sendWord(res, item, title)`
`backend/server.js:2081` · async function · internal · calls `createWordDocument`

Generates the document and sends it with the Word content type, the cover-name file name, `Content-Length` and `X-Contech-Template`. A generation failure becomes a 422 error "Word document generation failed: …", passed to the global error handler by the caller.

### `POST /generate-word`
`backend/server.js:2101` · async route · any signed-in user

Finds a stored record by `uniqueId` or `id` in any collection. With the checklist feature on and a checklist involved, the stored record is used; otherwise the posted body is rendered as the record. PPIR answers 410; a checklist without a stored record answers 400.

### `POST /dc/documents/:id/word`
`backend/server.js:2118` · async route · `requireDocumentControl`

Generates the document of a stored record, then saves the record with `isDone: true`, `downloadedAt`, `downloadedBy` and `wordDownloads.document`. Downloading is what marks a DC queue item done. PPIR answers 410; a `part` other than `main` answers 400.

### `POST /dc/documents/:id/checklist`
`backend/server.js:2138` · async route · `requireDocumentControl`, `requireFeature("checklist")`

For revisions only: renders the revision's checklist, records `wordDownloads.checklist`, and sends `{revision number}-checklist.docx` (characters outside `a-z 0-9 . _ -` replaced by `-`).

### `POST /dc/documents/:id/references`
`backend/server.js:2157` · route · `requireDocumentControl`

Normalises `refDrawings` with `normalizeRefDrawings` and saves them on an `irs` record. CPR records are refused because they do not print drawing references.

### `POST /shopdrawings/generate-word`
`backend/server.js:2169` · async route · any signed-in user

Generates the Word file of a stored shop drawing with `sendWord(res, item, "Shop Drawing")`.

## Notes and gotchas

- **Placeholders are case- and space-insensitive** and unknown ones print as empty text, so a typo in a template silently produces a blank. Use the inspect route before uploading.
- **Cover numbers come from the current prefix.** `irno` is `coverName(item)`, computed at export time with the office's current document prefix.
- **`/generate-word` renders client-supplied data** when no checklist is involved (and always when the checklist feature is off), even if a stored record exists.
- **Synchronous work.** Rendering, merging and zlib run synchronously on the request thread; large templates block the server while they are built.
- **The checklist merge has limits.** Images, hyperlinks or other relationships in a checklist body, and non-image relationships in its headers or footers, are refused with a clear error rather than producing a broken file.
- **Archiving is soft.** Archived templates keep their files and versions; the last usable template of a type cannot be archived.
- **Folder files are live.** A "folder" version points at a file in the template folders; editing that file by hand changes exports without a new version (the stored hash is not checked).
