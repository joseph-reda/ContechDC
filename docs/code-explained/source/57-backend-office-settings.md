---
title: Office Settings
kind: backend
project: ContechDC
summary: How the office's name, prefixes, logo, feature switches and document types are seeded from the environment file on the first start, stored in SQLite, applied as overrides, and edited from Admin → Settings.
files: [backend/office-settings.js, backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Office identity, logo, feature and document-type switches | `backend/office-settings.js` | 1–409 | `audit.js`, `features.js`, `instance.js`, the `settings` table | `server.js` start-up, document creation guards, `/api/config` |
| Admin HTTP routes for the settings | `backend/server.js` | 989–1047 | `office-settings.js`, `instance.js`, `audit.js`, `http-app.js` (`rawBodyMiddleware`) | `src/components/admin/OfficeSettingsTab.jsx` |

One code base runs as several office instances. Each office has its own server and its own SQLite database, so this module holds **exactly one** set of settings per database.

## Responsibilities

This module owns the values that make a server "one office's site":

- the office name (`instanceName`), shown in the header and on the login page;
- the document number prefix (`docPrefix`), the first part of every cover name, for example `BADYA-CON-…`;
- the drawing (shop drawing) reference prefix (`sdReferencePrefix`), and a hidden history of the earlier ones;
- the office logo (PNG, JPEG or WebP, at most 512 KB);
- the feature switches from `FEATURE_DEFINITIONS` in `backend/features.js` (today only `checklist`, "Word checklists");
- the document-type switches for `IR`, `CPR` and `TR` (`OFFICE_DOCUMENT_TYPES`).

It explicitly does **not** own deployment values: port, session cookie name, database file and data folders stay in the environment file because they belong to the server, not to the office. The admin page shows them read-only (`deploymentValues()` in `server.js`).

## Diagrams

```mermaid Seeding on the first start, then overrides on every start
flowchart TD
start["Server start: configureOfficeSettings(db)"] --> read{"settings row office_settings exists?"}
read -- no --> logo["logoFromEnvironment() reads BRAND_LOGO_PATH"]
logo --> seed["settingsFromEnvironment() copies INSTANCE_NAME, DOC_PREFIX, SD_REF_PREFIX, FEATURE_*"]
seed --> write["writeSetting office_settings and office_logo"]
write --> audit["writeAudit office.seed"]
read -- yes --> warn["log: these env variables are now ignored"]
audit --> complete["complete(stored) fills missing keys"]
warn --> complete
complete --> apply["apply(): setIdentityOverride + setFeatureOverrides"]
apply --> mem["instanceConfig() and isFeatureEnabled() now return database values"]
```

```mermaid Saving a change from Admin, Settings
sequenceDiagram
participant UI as OfficeSettingsTab
participant API as server.js route
participant OS as office-settings.js
participant DB as SQLite settings
participant INST as instance.js and features.js
UI->>API: PUT /api/admin/office-settings with changed fields only
API->>OS: updateOfficeSettings(body, username)
OS->>OS: validate fields, build next, compute changes
alt no change
OS-->>API: settings and empty changes
else changed
OS->>DB: writeSetting office_settings
OS->>DB: writeAudit office.update
OS->>INST: apply(complete(saved))
OS-->>API: settings and changes
end
API-->>UI: settings, config, deployment, history, changes
```

```mermaid Rows this module reads and writes
erDiagram
settings {
  string key PK
  json data
  string updated_at
}
audit_log {
  int id PK
  string actor
  string action
  string target_type
  string target_id
  string summary
  json details
}
settings ||--o{ audit_log : "every change is audited"
```

The `settings` table is a generic key/value store (it also holds description catalogs). This module uses two keys: `office_settings` (the JSON settings) and `office_logo` (file name, content type, base64 data). The audit table's exact column names live in `backend/audit.js`; the diagram shows the fields this module passes to `writeAudit`.

## Endpoints

All routes are mounted under `/api` and run after the global `requireAuth` (`server.js:801`).

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/admin/office-settings` | admin | Returns `{ settings, config, deployment, history }` | 403 for non-admins |
| PUT | `/admin/office-settings` | admin | Saves the changed fields and returns the same shape plus `changes` | 400 `INVALID_SETTING` (unknown key, bad prefix, bad name), 400 `LAST_DOCUMENT_TYPE` |
| PUT | `/admin/office-settings/logo` | admin | Stores the raw image body as the logo | 415 `LOGO_BODY` when the body is not `application/octet-stream`, 413 `LOGO_TOO_LARGE`, 400 `LOGO_TYPE` |
| DELETE | `/admin/office-settings/logo` | admin | Removes the uploaded logo; the site falls back to the built-in mark | none (a missing logo is a no-op) |

The public side of these values is served elsewhere: `GET /api/config` and `GET /api/config/logo` (`server.js:764-780`, explained in the server foundation PDF) read `publicInstanceConfig()` and `officeLogo()`.

## How it works

1. **First start (seeding).** `server.js:202` calls `configureOfficeSettings(db)` right after the audit log is configured. When the `office_settings` key is missing, the module reads the logo file first (`logoFromEnvironment`), so a `BRAND_LOGO_PATH` that does not exist throws **before** anything is written, and the next start seeds again. It then writes the environment values with `updatedBy: "system"` and an `office.seed` audit entry.
2. **Every later start.** The stored value wins. The module only logs which of `INSTANCE_NAME`, `DOC_PREFIX`, `SD_REF_PREFIX`, `BRAND_LOGO_PATH` and `FEATURE_*` are still set in the environment file, to tell the operator they are ignored now.
3. **Completing old rows.** `complete()` fills in any feature added after the office was set up (from the environment default) and any missing document type (`true`). This is how a new `FEATURE_*` flag reaches existing offices without a migration.
4. **Applying.** `apply()` pushes the identity values into `instance.js` (`setIdentityOverride`) and the switches into `features.js` (`setFeatureOverrides`). Every other module keeps calling `instanceConfig()` or `isFeatureEnabled()` and gets the database values, without knowing where they came from. `setIdentityOverride` also calls `setCoverPrefix`, so cover names change immediately.
5. **Editing.** `updateOfficeSettings` accepts only the keys in `EDITABLE_FIELDS`, validates each one, refuses to switch off the last document type, builds a list of `{ field, label, before, after }` changes, and returns early when nothing changed. When the effective drawing-reference prefix changes, the old one is pushed onto `previousSdReferencePrefixes` (at most 20), so references stored with the old prefix are still recognised during Word export (`knownSdReferencePrefixes()` in `instance.js`, used by `refSdText` in `word.js`).
6. **Document-type switches.** `assertDocumentTypeEnabled(type)` throws a 403 `DOCUMENT_TYPE_DISABLED` error; record-creation routes call it. A switched-off type keeps its existing records listed and exportable. `SD` and `PPIR` are never managed here: `isDocumentTypeEnabled` returns `true` for them.
7. **Logo.** Uploads are sniffed from their first bytes (`sniffLogoType`); the declared file name is only a label. The logo lives base64-encoded in `settings` and is cached in memory (`currentLogo`). An SVG can only arrive by seeding from `BRAND_LOGO_PATH`; `GET /api/config/logo` serves it with a sandboxing Content-Security-Policy.

## Functions reference {.page-break}

#### backend/office-settings.js

Module constants: `OFFICE_SETTINGS_KEY` (`"office_settings"`), `OFFICE_LOGO_KEY` (`"office_logo"`), `OFFICE_AUDIT_TARGET`, `OFFICE_DOCUMENT_TYPES` (`IR`, `CPR`, `TR`), `MAX_LOGO_BYTES` (512 KB), `FIELD_LABELS`, `LOGO_EXTENSION_TYPES`, `MAX_PREFIX_HISTORY` (20) and `EDITABLE_FIELDS`. Module state: `database`, `current` (the applied settings) and `currentLogo`.

**Small helpers**

| Function | Line | What it does |
|---|---|---|
| `settingsError(message, code)` | 48 | Builds an `Error` with `statusCode: 400` and a code (default `INVALID_SETTING`). |
| `readSetting(key)` | 52 | Reads one `settings` row and parses its JSON; returns `null` when missing or unparsable. |
| `writeSetting(key, value)` | 58 | Upserts a `settings` row (`INSERT … ON CONFLICT DO UPDATE`) with the current timestamp. |
| `deleteSetting(key)` | 64 | Deletes one `settings` row. |
| `cleanPrefixHistory(value)` | 83 | Upper-cases, validates against `DOC_PREFIX_PATTERN`, de-duplicates and keeps at most 20 earlier prefixes. |
| `effectiveSdReferencePrefix(settings)` | 89 | The stored drawing prefix, or the one derived from `docPrefix` when it is empty. |
| `logoMeta(logo)` | 146 | The logo without its bytes: file name, type, size, who and when. |
| `loadLogo()` | 157 | Reads `office_logo` and decodes the base64 data into a `Buffer`. |
| `officeSettings()` | 219 | The applied settings, or `complete(null)` (environment values) before the database is opened, as in unit tests. |
| `enabledDocumentTypes()` | 229 | A copy of the `{ IR, CPR, TR }` switches. |
| `assertDocumentTypeEnabled(type)` | 243 | Throws `documentTypeDisabledError(type)` when the type is off. |
| `officeLogo()` | 247 | The cached logo (with data) or `null`. |

### `settingsFromEnvironment()`
`backend/office-settings.js:69` · function · exported · reads `environmentInstanceConfig()` and `environmentFeatureFlags()`

Returns what the first start copies into the database: `instanceName`, `docPrefix`, `sdReferencePrefix`, `features` and `documentTypes` (all three on). The drawing prefix is stored empty unless `SD_REF_PREFIX` is set explicitly, which means "derive it from the document prefix". That keeps the derivation alive if the administrator later changes `docPrefix`.

**Returns:** a plain settings object. **Called by:** `complete`, `configureOfficeSettings`.

### `complete(stored)`
`backend/office-settings.js:94` · function · internal

Normalises a stored settings object so the rest of the code can rely on every key. Features take the stored boolean, else the environment default; document types take the stored boolean, else `true`. Prefixes are upper-cased and the prefix history is cleaned.

| Parameter | Type | Meaning |
|---|---|---|
| `stored` | object or null | the parsed `office_settings` row |

**Returns:** a complete settings object, including `updatedAt` and `updatedBy`.

### `apply(settings)`
`backend/office-settings.js:116` · function · internal · calls `setIdentityOverride`, `setFeatureOverrides`

Makes `settings` the active values: stores them in `current`, then overrides the instance identity (name, document prefix, drawing prefix, prefix history) and the feature flags. This is the single bridge between the database and the in-memory configuration in `instance.js` and `features.js`.

### `sniffLogoType(buffer)`
`backend/office-settings.js:138` · function · exported

Detects the image type from magic bytes: PNG signature, JPEG `FF D8 FF`, or a `RIFF…WEBP` header. Anything else, or a buffer shorter than 12 bytes, returns `""`. SVG is deliberately not recognised, so it cannot be uploaded.

**Returns:** `"image/png"`, `"image/jpeg"`, `"image/webp"` or `""`.

### `logoFromEnvironment()`
`backend/office-settings.js:165` · function · internal · reads the file at `BRAND_LOGO_PATH`

Reads the logo configured in the environment file, for the first start only. `brandLogo()` throws when the path is set but missing. The content type comes from the extension table, which includes `.svg`.

**Returns:** `{ fileName, contentType, data (base64), updatedAt, updatedBy: "system" }` or `null`.

### `configureOfficeSettings(db, { log })`
`backend/office-settings.js:184` · function · exported · writes `settings`, `audit_log`

Start-up entry point, called once from `server.js:202`. It seeds on the first start, or logs ignored environment variables on later starts, then applies the completed settings and loads the logo.

| Parameter | Type | Meaning |
|---|---|---|
| `db` | `DatabaseSync` | the open SQLite database |
| `log` | function | logger, `console.log` by default (tests pass their own) |

**Returns:** the applied settings (`current`).
**Side effects:** may write two `settings` rows and one audit entry; changes `instanceConfig()` and `featureFlags()` for the whole process.

```js backend/office-settings.js:186-193
const stored = readSetting(OFFICE_SETTINGS_KEY);
if (!stored) {
  // Read the logo first: a BRAND_LOGO_PATH that does not exist stops the first
  // start before anything is saved, so the next start seeds again.
  const logo = logoFromEnvironment();
  const seeded = { ...settingsFromEnvironment(), updatedAt: new Date().toISOString(), updatedBy: "system" };
  writeSetting(OFFICE_SETTINGS_KEY, seeded);
  if (logo && !readSetting(OFFICE_LOGO_KEY)) writeSetting(OFFICE_LOGO_KEY, logo);
```

The order matters: a failure while reading the logo leaves the database untouched, so fixing the path and restarting seeds cleanly.

### `isDocumentTypeEnabled(type)`
`backend/office-settings.js:223` · function · exported

Returns `false` only for `IR`, `CPR` or `TR` when that switch is off. Every other type, including `SD`, `PPIR` and unknown values, is treated as enabled.

### `documentTypeDisabledError(type)`
`backend/office-settings.js:234` · function · exported

Builds the refusal for creating a document of a switched-off type: status 403, code `DOCUMENT_TYPE_DISABLED`, `documentType` set, and a message telling the user an administrator can turn it on in Admin → Settings.

### `publicOfficeSettings()`
`backend/office-settings.js:252` · function · exported

Everything the Admin Settings page shows: name, both prefixes plus the effective drawing prefix, feature values with their labels, document-type switches and their list, logo metadata (no bytes), `maxLogoBytes`, and who changed the settings last. The prefix history is not exposed.

### `cleanName(value)`
`backend/office-settings.js:273` · function · internal

Trims the office name and requires 1–40 printable characters (no control characters).

### `cleanPrefix(value, label, { optional })`
`backend/office-settings.js:281` · function · internal

Upper-cases a prefix and checks it against `DOC_PREFIX_PATTERN` (letters and digits in groups separated by single dashes), at most 40 characters. With `optional: true` an empty value is allowed and means "derive".

### `cleanSwitches(value, names, label)`
`backend/office-settings.js:291` · function · internal

Validates a switch object such as `{ checklist: false }`: it must be a plain object, each key must be in `names`, and each value must be a real boolean. Partial objects are allowed; the caller merges them into the current values.

### `updateOfficeSettings(input, actor)`
`backend/office-settings.js:308` · function · exported · writes `settings`, `audit_log`

Validates and saves a partial change from the Admin page.

| Parameter | Type | Meaning |
|---|---|---|
| `input` | object | only the fields being changed (`instanceName`, `docPrefix`, `sdReferencePrefix`, `features`, `documentTypes`) |
| `actor` | string | username recorded as `updatedBy` and in the audit log |

**Returns:** `{ settings: publicOfficeSettings(), changes }`.
**Errors:** 500 when the database is not configured; 400 for an unknown key or invalid value; 400 `LAST_DOCUMENT_TYPE` when every document type would be off.
**Side effects:** writes `office_settings`, writes an `office.update` audit entry, re-applies the overrides.

```js backend/office-settings.js:343-348
const oldSdPrefix = effectiveSdReferencePrefix(before);
const newSdPrefix = effectiveSdReferencePrefix(next);
if (oldSdPrefix !== newSdPrefix) {
  next.previousSdReferencePrefixes = cleanPrefixHistory([oldSdPrefix, ...before.previousSdReferencePrefixes])
    .filter((prefix) => prefix !== newSdPrefix);
}
```

This runs when either `docPrefix` or `sdReferencePrefix` changes the *effective* drawing prefix. Without the history, a reference stored as `OLD-PROJ-ARCH-001` would be exported with a second prefix in front of it.

### `setOfficeLogo(buffer, fileName, actor)`
`backend/office-settings.js:365` · function · exported · writes `settings`, `audit_log`

Validates and stores an uploaded logo. The size limit is checked again here (413 `LOGO_TOO_LARGE`) even though the route's body reader already enforces it. The type is sniffed (400 `LOGO_TYPE`). The file name is reduced to its base name and safe characters (at most 120). The audit summary says whether the logo was uploaded or replaced.

**Returns:** `publicOfficeSettings()`.

### `removeOfficeLogo(actor)`
`backend/office-settings.js:394` · function · exported · writes `settings`, `audit_log`

Deletes the `office_logo` row and clears the cache. It does nothing (and writes no audit entry) when there is no logo. Note that a logo seeded from `BRAND_LOGO_PATH` is not re-seeded after removal, because seeding only happens when `office_settings` is missing.

#### backend/server.js (lines 989–1047)

### `deploymentValues()`
`backend/server.js:989` · function · internal

The server-owned values that stay in the environment file, shown read-only on the Settings page: environment file path, session cookie name, database file, strict-path mode, Word template folders, managed template folder, checklist folder and Excel folders. These are absolute server paths, which is why only `/admin/office-settings` (admin only) returns them.

### `sendSettingsError(res, error)`
`backend/server.js:1003` · function · internal

Error responder for the settings routes. A status below 500 sends the error message and code; a 500 is logged and answered with the generic "Office settings could not be saved".

### `officeSettingsResponse(extra)`
`backend/server.js:1009` · function · internal · calls `publicOfficeSettings`, `publicInstanceConfig`, `deploymentValues`, `listAudit`

Builds the single response shape every settings route returns: `settings`, `config` (what `/api/config` would return now, so the frontend can refresh its instance context without a second call), `deployment`, and `history` (the last 50 audit entries with target `office_settings`), plus any `extra` such as `changes`.

### `GET /admin/office-settings`
`backend/server.js:1019` · route · `requireAdmin`

Returns `officeSettingsResponse()`.

### `PUT /admin/office-settings`
`backend/server.js:1021` · route · `requireAdmin` · calls `updateOfficeSettings`

Saves the JSON body and returns the response with `changes`. Errors go through `sendSettingsError`.

### `PUT /admin/office-settings/logo`
`backend/server.js:1034` · route · `requireAdmin`, `logoBody` · calls `setOfficeLogo`

`logoBody` (`server.js:1028`) is a `rawBodyMiddleware` limited to `MAX_LOGO_BYTES`; it answers 413 `LOGO_TOO_LARGE` itself. It runs after `requireAdmin`, so an anonymous or non-admin upload is never read. The route requires `req.rawBody` (the image sent as `application/octet-stream`, else 415 `LOGO_BODY`) and takes the original file name from the `X-File-Name` header through `uploadFileName(req)` (explained in the Word export PDF).

### `DELETE /admin/office-settings/logo`
`backend/server.js:1042` · route · `requireAdmin` · calls `removeOfficeLogo`

Removes the logo and returns the full settings response.

## Notes and gotchas

- **The environment file only seeds.** After the first start, editing `INSTANCE_NAME`, `DOC_PREFIX`, `SD_REF_PREFIX`, `BRAND_LOGO_PATH` or `FEATURE_*` has no effect; the server says so in its start-up log. Tests that need other values must call `PUT /api/admin/office-settings`.
- **Changing `docPrefix` relabels existing records.** Cover names are computed when needed (`coverName` with the active prefix), not stored, so every later export and every list shows the new prefix for old records too. Only the drawing-reference prefix keeps a history.
- **Single process state.** The settings are cached in module variables. Two server processes on the same database would not see each other's changes until restart; the deployment model is one process per office.
- **Writes are not in one transaction.** `writeSetting` and `writeAudit` are separate statements; a failure between them would save a change without its audit entry.
- **No document type can be left on its own.** At least one of IR, CPR, TR must stay on (`LAST_DOCUMENT_TYPE`).
