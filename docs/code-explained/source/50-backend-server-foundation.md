---
title: Server Foundation: HTTP Layer, Instances and Feature Flags
kind: backend
project: ContechDC
summary: How the Node backend starts, routes requests without Express, loads one office's environment file, and exposes per-office values and feature flags.
files: [backend/http-app.js, backend/env.js, backend/dev.js, backend/instance.js, backend/features.js, backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Router, request/response helpers, body parsing, cookies, CORS, static files | `backend/http-app.js` | 318 | `node:http`, `node:fs`, `node:path` | `backend/server.js` |
| Load the instance's `.env` / `ENV_FILE` once | `backend/env.js` | 46 | `node:fs` | `instance.js`, `features.js` |
| Run API and Vite together in development | `backend/dev.js` | 34 | `node:child_process` | `npm run dev:all` |
| Per-office values and data folders | `backend/instance.js` | 259 | `env.js`, `src/utils/documentNumber.js` | almost every backend module |
| Feature flags (`FEATURE_*`) | `backend/features.js` | 90 | `env.js` | `server.js`, `office-settings.js`, `word.js` |
| Imports, department helpers, middleware set-up, dates | `backend/server.js` | 1–144, 215–226 | all of the above, `db.js` | the whole API |
| Public config endpoints, system info, start-up | `backend/server.js` | 742–781, 2380–2444 | `office-settings.js`, `features.js` | the frontend (`InstanceConfigProvider`), Admin panel |

`backend/server.js` is about 2,400 lines and is split over several PDFs. This one covers only the ranges listed above. Authentication is in *51 Authentication, Sessions and Users*, the database in *52 Database*, and the business routes in sections 53 to 57.

## Responsibilities

This module owns the plumbing every request goes through:

- **A tiny web framework.** The project does not use Express. `backend/http-app.js` gives an Express-like API (`app.use`, `api.get`, `res.json`, `res.cookie`, `req.params`) in about 300 lines. The API looks familiar, but it is not Express. Behaviour differs in small ways, listed in the notes.
- **Instance configuration.** One code base runs as several office instances. `env.js` loads the right environment file. `instance.js` validates the per-office values (name, document prefix, session cookie name, data folders). `features.js` does the same for feature flags.
- **Start-up order.** Configuration is validated before the database opens. Then the database, audit log, office settings and template registry are configured, the middleware is mounted, the API router is mounted under `/api`, the built frontend is served, and finally the server listens.
- **Public configuration.** `GET /api/config` gives the frontend everything it needs to brand itself and switch features, without secrets.

It does **not** own login, users, documents, templates or reports.

## Diagrams

```mermaid Start-up order when node backend/server.js runs
flowchart TD
envjs["env.js<br/>load .env or ENV_FILE"] --> instjs["instance.js<br/>validate office values"]
instjs --> featjs["features.js<br/>validate FEATURE_* flags"]
featjs --> dbjs["db.js<br/>open SQLite, create tables,<br/>seed admin, migrate"]
dbjs --> cat["ensureDefaultDescriptionCatalogs"]
cat --> conf["configureAudit, configureOfficeSettings,<br/>configureTemplateRegistry"]
conf --> mw["app.use: CORS, JSON body, cookies"]
mw --> routes["api routes, then app.use('/api', api)"]
routes --> spa["dist/ static files + index.html fallback"]
spa --> errs["404 handler, error handler"]
errs --> listen{"run directly?"}
listen -- "yes" --> port["app.listen(PORT, HOST)"]
listen -- "no, imported by tests" --> exported["export app only"]
```

```mermaid How one request travels through http-app.js
sequenceDiagram
participant B as Browser
participant N as node:http server
participant R as app router
participant M as middleware layers
participant A as api router
participant H as route handler
B->>N: GET /api/config
N->>N: prepareRequest and prepareResponse
N->>R: router.handle(req, res, done)
R->>M: corsMiddleware, jsonMiddleware, cookieParser
M->>R: next()
R->>A: path starts with /api, strip prefix
A->>H: regex matches /config
H-->>B: res.json(publicInstanceConfig())
Note over R,H: no match anywhere gives 404 JSON, a thrown error gives the error handler
```

```mermaid Where each office value comes from
flowchart LR
envfile[".env or ENV_FILE"] --> envInst["environmentInstance<br/>(loadInstanceConfig)"]
envfile --> envFlags["environmentFlags<br/>(parseFeatureFlags)"]
settings["settings table<br/>(Admin, Settings)"] --> idOverride["setIdentityOverride"]
settings --> flagOverride["setFeatureOverrides"]
envInst --> active["instanceConfig()"]
idOverride --> active
envFlags --> flags["featureFlags()"]
flagOverride --> flags
active --> cfg["GET /api/config"]
flags --> cfg
```

## Endpoints

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| GET | `/api/health` (`/health` in the router) | public | Liveness check: status, database type, number of users, server time. | none |
| GET | `/api/config` (`/config`) | public | Returns `publicInstanceConfig()`: office name, prefixes, storage namespace, logo URL, feature flags, enabled document types. Sent with `Cache-Control: no-store`. | none |
| GET | `/api/config/logo` (`/config/logo`) | public | Returns the office logo bytes stored in the database. | 404 when the office uses the built-in logo |
| GET | `/api/admin/system-info` (`/admin/system-info`) | admin | Version, database path, environment, uptime, record counts per collection, and the full instance and folder configuration. | 401 without a session, 403 for non-admins |

Paths are registered on the `api` router without the `/api` prefix; `app.use("/api", api)` at `server.js:2412` adds it.

## How it works

1. **Environment.** `server.js:8` imports `./instance.js` first, and `instance.js` imports `./env.js`. `env.js` runs `loadEnvironmentFile()` at import time. It reads `ENV_FILE` (or `.env`) and copies every key that is not already set into `process.env`. Real environment variables always win. A named `ENV_FILE` that does not exist stops the start, so an office can never run on another office's defaults by mistake.
2. **Validation.** `instance.js` calls `loadInstanceConfig()` at import time. `features.js` calls `parseFeatureFlags()` at import time. An invalid value (a bad `DOC_PREFIX`, `FEATURE_CHECKLIST=yes`, a missing folder with `STRICT_INSTANCE_PATHS=true`) throws, and the process exits before the database is touched.
3. **Database and registries.** Importing `db.js` opens SQLite (see PDF 52). Lines 194–204 then seed default description catalogs, set up the audit log, copy office settings from the environment on the first start (`configureOfficeSettings`), and register Word templates.
4. **Middleware.** `server.js:206–213` creates the app and mounts CORS (origins from `CORS_ORIGIN`, default `http://localhost:5173,http://127.0.0.1:5173`), the JSON body parser and the cookie parser, in that order.
5. **Routes.** Every API route is registered on `api`. Public routes come first. `api.use(requireAuth)` at line 801 protects every route after it (see PDF 51).
6. **Frontend.** When `dist/` exists (after `npm run build`), `staticMiddleware` serves the files. Any other `GET` outside `/api` gets `index.html` with `Cache-Control: no-store`, so React Router can handle deep links and Back after logout cannot show a cached page.
7. **Errors.** Unmatched requests get `404 {"error":"Route not found"}`. Errors passed to `next(error)` reach the last handler. It logs the error and answers with `error.statusCode` or 500. In production, messages of 5xx errors are hidden.
8. **Listening.** `app.listen` runs only when `server.js` is the main module. Tests import `app` and call it without opening a port.

## Functions reference {.page-break}

#### backend/http-app.js

The router keeps an ordered list of **layers**. A layer is one of three kinds:

- `route`: a method, a compiled path and handlers;
- `middleware`: a path prefix and one function, which is an error handler when it takes four arguments;
- `router`: a nested router mounted on a prefix.

`dispatch` walks the list in order, like Express does.

### `compileRoute(routePath)`
`backend/http-app.js:21` · function · internal

Turns a route path such as `/users/:username` into a regular expression and a list of parameter names. A `:name` segment becomes `([^/]+)`. Every other segment is regex-escaped. The final regex is anchored and allows one optional trailing slash.

| Parameter | Type | Meaning |
|---|---|---|
| `routePath` | string | Express-style path, e.g. `/dc/documents/:id/word` |

**Returns:** `{ regex, names }`. **Called by:** `addRoute`.

### `prepareRequest(req)`
`backend/http-app.js:33` · function · internal

Adds Express-like fields to the raw Node request:

- `req.path`, the URL-decoded pathname;
- `req.query`, the query string as a plain object (the last value wins for repeated keys);
- `req.params = {}`;
- `req.get(name)`, which reads a header without caring about case.

**Called by:** the request listener in `listen`.

> **Danger:** `decodeURIComponent` throws a `URIError` on a malformed URL such as `/%E0`. The call runs outside any `try`, so the exception is uncaught and the whole server process exits. This was reproduced against `http-app.js`. See the improvement notes.

### `prepareResponse(res)`
`backend/http-app.js:41` · function · internal

Attaches helper methods to the Node response. Every helper returns `res`, so calls can be chained (`res.status(404).json(...)`).

**Inner functions of `prepareResponse`**

| Function | Line | What it does |
|---|---|---|
| `res.status(code)` | 42 | Sets `statusCode`. |
| `res.set(headers)` | 43 | Sets several headers from an object. |
| `res.json(value)` | 44 | Serialises to JSON and sets `Content-Type` and `Content-Length`. Does nothing if the response has already ended. |
| `res.send(value)` | 52 | Sends a Buffer or a string. The default content type is `text/plain`. |
| `res.cookie(name, value, options)` | 60 | Builds a `Set-Cookie` header with `Path`, `HttpOnly`, `SameSite`, `Secure` and `Expires`, and appends it to any cookies already set. The value is URL-encoded. |
| `res.clearCookie(name, options)` | 71 | Sets the cookie empty with an expiry date in 1970. |
| `res.sendFile(filename)` | 72 | Reads the whole file synchronously and sends it with a MIME type from the `mimeTypes` table (line 5). Answers 404 JSON when the file cannot be read. |

### `createRouter()` (exported as `createApp` and `Router`)
`backend/http-app.js:83` · function · exported (line 181–182)

Creates a router object. The same function makes the top-level `app` and the `api` sub-router.

| Method | Line | What it does |
|---|---|---|
| `disable()` | 86 | No-op, kept so `app.disable("x-powered-by")` from the Express days still works. No `X-Powered-By` header is ever sent. |
| `use(path?, handler)` | 87 | Adds a middleware layer, or a nested router when the handler has a `handle` method. A four-argument function becomes an error handler. |
| `get` / `post` / `put` / `delete` | 97–100 | Add a route layer through `addRoute`. Several handlers may be given (guards first). |
| `listen(port, host, callback)` | 101 | Creates the `node:http` server. Each request is prepared, then handled. The final `done` answers 500 with the error message or 404 `Route not found`. |
| `handle(req, res, done)` | 113 | Runs the layer list through `dispatch`. |

**Inner functions of `createRouter`**

| Function | Line | What it does |
|---|---|---|
| `dispatch(error)` | 115 | Takes the next layer. A route layer runs when there is no error, the method matches and the regex matches. It then decodes the captured params and calls `runHandlers`. A router layer strips its prefix from `req.path` and restores it afterwards. A middleware layer runs when its prefix matches and its kind (normal or error) fits the current state. Thrown errors and rejected promises are passed on as errors. |
| `addRoute(method, routePath, handlers)` | 157 | Compiles the path and pushes a route layer. |

```js backend/http-app.js:121-126
if (layer.type === "route") {
  if (error || req.method !== layer.method) return dispatch(error);
  const match = layer.regex.exec(requestPath);
  if (!match) return dispatch();
  req.params = Object.fromEntries(layer.names.map((name, position) => [name, decodeURIComponent(match[position + 1])]));
  return runHandlers(layer.handlers, req, res, dispatch);
}
```

Notice two things:

- A path that matches but has the wrong method falls through to 404. There is no 405 response.
- `requestPath` was already decoded by `prepareRequest`, so params are decoded a second time. `/users/%2541` gives the param `A`, and `/users/%25` throws (the client gets a 500).

### `runHandlers(handlers, req, res, done)`
`backend/http-app.js:165` · function · internal

Runs a route's handlers one after another. Each handler gets a `next` that moves to the following handler. `next(error)` jumps to `done(error)`. Synchronous throws and rejected promises from `async` handlers are forwarded to `done`. When the last handler calls `next()`, nothing more happens: a route that calls `next()` without answering leaves the request hanging. This differs from Express, which would continue to the next matching route.

**Inner functions of `runHandlers`**

| Function | Line | What it does |
|---|---|---|
| `next(error)` | 167 | Calls the next handler, or `done(error)` on error. |

### Body-parsing helpers

| Function | Line | What it does |
|---|---|---|
| `requestContentType(req)` | 199 | The media type of `Content-Type`, lower-case, without parameters. |
| `sizeLabel(bytes)` | 203 | `"5 MB"` for whole megabytes, otherwise `"512 KB"`. Used in the 413 message. |

### `rawBodyMiddleware({ limit, error, code })`
`backend/http-app.js:215` · function · exported

Builds a middleware that reads a binary upload into `req.rawBody`. Only `application/octet-stream` and the `.docx` MIME type count as raw (`RAW_CONTENT_TYPES`, line 189). Other content types pass through untouched.

The global JSON parser never reads these bodies. Each upload route mounts this middleware **after** its permission check. So an anonymous client cannot make the server buffer a large file.

| Parameter | Type | Meaning |
|---|---|---|
| `limit` | number | Maximum bytes. Must be positive, or the factory throws. |
| `error` | string | Optional message for the 413 response. |
| `code` | string | Error code in the 413 body, default `UPLOAD_TOO_LARGE`. |

**Returns:** a middleware.

**Side effects:** answers `413 { error, code }` as soon as the body is known to be too large. It knows this from `Content-Length`, or while streaming. It then keeps reading and dropping up to 16 MB (`RAW_DRAIN_BYTES`), so the browser can read the 413 answer. Past that, it destroys the socket.

**Used by:** the office-logo upload (`server.js:1028`) and the Word-template uploads (`server.js:1091`).

**Inner functions of `rawBodyMiddleware`**

| Function | Line | What it does |
|---|---|---|
| `refuse` | 223 | Stops collecting, drains the rest of the body (up to the drain cap) and sends 413. |
| `onData` | 235 | Adds the chunk size. Refuses past `limit`, otherwise keeps the chunk. |
| `onEnd` | 240 | Joins the chunks into `req.rawBody` and calls `next()`. |

### `jsonMiddleware({ limit })`
`backend/http-app.js:253` · function · exported

Parses JSON bodies for `POST`, `PUT`, `PATCH` and `DELETE`, with a default limit of 2 MB. Other methods, and raw upload content types, get `req.body = {}`. An empty body becomes `{}`. Invalid JSON gets `400 Invalid JSON body`.

The parser does not check `Content-Type`, so a `text/plain` body is parsed as JSON too. A body over the limit destroys the request with an error, which reaches the error handler as a 500, not a 413.

### `cookieParser(req, res, next)`
`backend/http-app.js:278` · function · exported

Splits the `Cookie` header into `req.cookies`. Values are URL-decoded. A malformed percent sequence in **any** cookie throws, and that request fails with 500. Since cookies ignore the port, another app on the same host could set such a cookie.

### `corsMiddleware(origins)`
`backend/http-app.js:288` · function · exported

For a request whose `Origin` is in the allow-list, it echoes the origin, allows credentials and sends `Vary: Origin`. It also exposes the `X-Contech-Template` and `Content-Disposition` headers, so the frontend can read which template a Word download used.

Every `OPTIONS` request is answered `204` with the allowed headers and methods. That includes requests from origins that are not allowed, but a browser still blocks those, because no `Access-Control-Allow-Origin` is sent.

### `staticMiddleware(directory)`
`backend/http-app.js:309` · function · exported

Serves files from `directory` for `GET` requests. The path is resolved with `path.resolve`, and anything that does not stay inside `root + path.sep` is skipped. This blocks `..` traversal. Missing files and folders fall through to the next layer, which is the SPA fallback in `server.js`. Files are read synchronously and whole.

#### backend/env.js

| Function / export | Line | What it does |
|---|---|---|
| `projectDirectory` | 14 | The repository root (one level above `backend/`). |
| `resolveProjectPath(value)` | 16 | Absolute paths are kept as given. Relative paths are resolved from the repository root, not from the current working directory. |
| `parseEnvironmentFile(filename)` | 20 | Minimal `.env` parser. Skips blank lines and `#` comments. Splits on the first `=`. Trims, and strips one pair of matching quotes. No `export` prefix, inline comments, escapes or multi-line values. |
| `loadEnvironmentFile()` | 33 | Chooses `ENV_FILE` or `.env`. Throws if a named file is missing. Returns `null` if `.env` is missing. Copies only the keys not already in `process.env`. |
| `environmentFile` | 46 | The loaded file's path (or `null`). Evaluating this export is what loads the file, once per process. |

#### backend/dev.js

`npm run dev:all` runs this script. It spawns two children with inherited output:

- `node --watch backend/server.js`, which restarts the API when a backend file changes;
- Vite, through `node_modules/vite/bin/vite.js`.

It also sets `CHOKIDAR_USEPOLLING=1`, because SMB shares on Windows do not report file changes reliably.

### `stop(exitCode)`
`backend/dev.js:14` · function · internal

Stops both children once: a `stopping` flag guards against running twice. It sends `SIGTERM` to every child still alive, then exits the parent 100 ms later. It is called when either child exits (with that child's code), when a child fails to spawn (code 1), or on `SIGINT`/`SIGTERM` (code 0). So when one server dies, the other is stopped too.

#### backend/instance.js

Everything that differs between two offices is a **value** here. Code must never test for an instance name. The defaults (`INSTANCE_DEFAULTS`, line 16) equal the original Badya deployment:

- name `Badya`;
- the document prefix from `DEFAULT_COVER_PREFIX`;
- cookie `contech_session`;
- database `backend/data/contech.sqlite`.

So an office with no new variables behaves exactly as before.

| Function | Line | What it does |
|---|---|---|
| `configError(message)` | 31 | An `Error` prefixed with `Instance configuration:`. |
| `text(env, name)` | 35 | `env[name]` as a trimmed string (`""` when unset). |
| `parseBoolean(env, name, fallback)` | 39 | `true`/`false` (any case). Empty gives `fallback`. Anything else throws. |
| `parsePrefix(raw, name)` | 50 | Upper-cases the value and checks it against `DOC_PREFIX_PATTERN` (letters and digits in parts joined by single dashes) and the 40-character limit. Throws otherwise. |
| `deriveSdReferencePrefix(docPrefix)` | 62 | Puts `SD` after the first part: `BADYA-CON` gives `BADYA-SD-CON`, and `X` gives `X-SD`. Exported. |
| `instanceConfig()` | 139 | The active, frozen configuration: environment values merged with the identity saved from Admin, Settings. Exported. |
| `environmentInstanceConfig()` | 144 | The values from the environment file only. `office-settings.js` copies them into the database on the first start. |
| `reloadInstanceConfig(env)` | 187 | Re-reads the environment values. For tests. |
| `configuredDirectory(name)` | 206 | A folder variable resolved against the project, or `""`. Read at call time, so tests can change it. |
| `databaseFile()` | 211 | `DATABASE_FILE`, or the default database path. Called once by `db.js`. |
| `templateStorageDirectory()` | 236 | `<WORD_TEMPLATE_DIR or repo Files>/managed-templates`, where templates uploaded from the Admin page are stored. |
| `checklistTemplateDirectory()` | 242 | `CHECKLIST_TEMPLATE_DIR`, else `CheachList` inside the instance folder (strict) or the repository `Files` folder. |

### `loadInstanceConfig(env = process.env)`
`backend/instance.js:68` · function · exported

Reads and validates every office value. It throws a clear `Instance configuration:` error on the first invalid one.

| Variable | Rule |
|---|---|
| `INSTANCE_NAME` | At most 40 characters, no control characters. Default `Badya`. |
| `DOC_PREFIX` | `parsePrefix`. Default `DEFAULT_COVER_PREFIX`. |
| `SD_REF_PREFIX` | `parsePrefix` when set, otherwise `deriveSdReferencePrefix(docPrefix)`. |
| `SESSION_COOKIE_NAME` | 1–64 letters, digits, `-` or `_`. Default `contech_session`. |
| `BRAND_LOGO_PATH` | Resolved against the project. Only the extension is checked here (`.png`, `.jpg`, `.jpeg`, `.svg`, `.webp`). The file is read only on the first start. |
| `STRICT_INSTANCE_PATHS` | When `true`: `DATABASE_FILE`, `WORD_TEMPLATE_DIR` and `EXCEL_FILES_DIR` are required, and the template folder must exist. |

**Returns:** a frozen object `{ instanceName, docPrefix, sdReferencePrefix, sessionCookieName, brandLogoPath, strictPaths, environmentFile }`. It runs at module load (line 126), so a bad value stops the start.

### `recompute()` (instance)
`backend/instance.js:132` · function · internal

Builds `activeInstance` by merging the environment values with `identityOverride`. It then calls `setCoverPrefix(docPrefix)` in `src/utils/documentNumber.js`, so the shared `coverName` builder uses the current prefix on both the frontend and the backend.

### `setIdentityOverride(identity)`
`backend/instance.js:152` · function · exported · used by `office-settings.js`

Applies the identity saved in the database: `{ instanceName, docPrefix, sdReferencePrefix, previousSdReferencePrefixes }`.

- Prefixes are upper-cased.
- An empty drawing prefix is derived from the document prefix.
- Passing `null` clears the override and the prefix history.

**Returns:** the new active configuration.

### `knownSdReferencePrefixes()`
`backend/instance.js:176` · function · exported · used by `word.js:70`

Lists every drawing-reference prefix this office has used, without duplicates and longest first:

- the current prefix;
- the earlier prefixes saved by office settings;
- the environment file's prefix;
- the original default.

The Word export uses it to replace an old prefix on a stored reference, instead of putting the new prefix in front of the old one. Longest first, so `BADYA-SD-CON` is matched before `BADYA-SD`.

### `brandLogo()`
`backend/instance.js:193` · function · exported · used by `office-settings.js:166`

Returns `{ filename, contentType }` for `BRAND_LOGO_PATH`, or `null` when it is not set. Throws if the file is missing. Only the first start's copy into the database calls it.

### `wordTemplateDirectories()` and `excelDirectories()`
`backend/instance.js:220`, `:251` · functions · exported

These give the folders searched, in order:

- **Strict instances:** only the configured folder.
- **Word templates, otherwise:** `WORD_TEMPLATE_DIR`, the repository `Files/`, `../Files`, then the built-in `backend/templates`.
- **Excel registers, otherwise:** `EXCEL_FILES_DIR`, `../Files/ExcelFiles`, then the repository `Files/ExcelFiles`.

Empty entries are removed.

#### backend/features.js

`FEATURE_DEFINITIONS` (line 19) currently holds one flag, `checklist` (`FEATURE_CHECKLIST`, default `true`, label "Word checklists"). Adding a flag takes three steps:

1. Add a definition line here.
2. Add a line to `.env.example`.
3. Wrap the feature with `isFeatureEnabled` or `requireFeature` in the backend, or `useFeature` in the frontend.

| Function | Line | What it does |
|---|---|---|
| `parseBoolean(raw, variable)` | 23 | Accepts exactly `true` or `false` (any case). Throws with a fix-it message otherwise. |
| `parseFeatureFlags(env)` | 31 | Reads every defined flag. Unset or empty gives the default. Returns a frozen object. Runs at module load (line 40). |
| `recompute()` (features) | 46 | `activeFlags` = environment flags merged with the database overrides. |
| `featureFlags()` | 51 | The active flags. Sent to the browser in `/api/config`. |
| `environmentFeatureFlags()` | 56 | The environment values only. Copied into the database on the first start. |
| `isFeatureEnabled(name)` | 60 | `true` or `false`. Throws on an unknown flag name, so typos fail loudly. |
| `setFeatureOverrides(values)` | 66 | Applies the switches saved from Admin, Settings. Keeps only known names with boolean values. `null` clears the overrides. |
| `reloadFeatureFlags(env)` | 74 | Re-reads the environment. For tests. |

### `requireFeature(name)`
`backend/features.js:80` · function · exported

A route guard factory. When the feature is off, the route answers `404 { error: "<label> are turned off for this office", code: "FEATURE_DISABLED", feature }`, as if it did not exist. The check runs on every request, so switching a feature in Admin, Settings takes effect without a restart.

**Used by:**

- `GET /checklists/options`;
- `GET /admin/checklists` and `PUT /admin/checklists`;
- `POST /dc/documents/:id/checklist`.

#### backend/server.js (lines 1–144, 215–226, 742–781, 2380–end)

Lines 1–89 import Node built-ins, the backend modules and shared helpers from `src/utils/`. Importing `./instance.js` and `./features.js` first (lines 8–9) is deliberate: invalid configuration stops the start before `db.js` opens the database.

Lines 91–119 define constants used across the API:

| Constant | Value / meaning |
|---|---|
| `allowedCollections` | `irs`, `revs`, `shopdrawings` |
| `allowedRoles`, `creatableRoles` | `admin`, `dc`, `engineer`, `head` |
| `allowedDepartments` | `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV` |
| `allowedRequestTypes` | `ir`, `cpr`, `sd` (per-engineer permissions) |
| `inspectionRequestTypes` / `creatableInspectionRequestTypes` | `IR CPR PPIR TR` / `IR CPR TR` (PPIR records can still exist but cannot be created) |
| `REV_PARENT_SELECTION_REQUIRED` | `false`: a temporary switch that lets revisions be created without a linked parent |
| `projectArchiveRequestTypes` | `IR`, `CPR`, `TR` |
| `bulkDisciplineAliases` | Maps codes and long names (`ST`, `CIVIL`, `ELEC`, `MEP`, `SUR`, `ELECTRICAL` ...) to the canonical department |

### `canonicalDepartment(value)`
`backend/server.js:121` · function · internal

Normalises a department name. `st`, `civil`, `structural` and `structure` (any case) become `Civil`. Everything else is trimmed and upper-cased. `Civil` is the stored name for the structural discipline. An identical function is exported from `db.js:67`, so the two copies must stay in step.

### `documentDepartmentCode(value)`
`backend/server.js:127` · function · internal

The code printed in document numbers: `Civil` is shown as `ST`, and every other department as its canonical name. **Called by:** `inspectionDocumentNumber` (line 1464) and shop-drawing numbering in `createWorkItem` (line 1759).

### `canonicalBulkDepartment(value)`
`backend/server.js:132` · function · internal

Like `canonicalDepartment`, but it first looks the value up in `bulkDisciplineAliases`, so `ELEC`, `MEP` or `ELECTRICAL` match the department the Document Control tables group by (`src/utils/dcSections.js`). **Called by:** the group-action helpers `groupActionScope`, `resolveGroupRequest` and `eligibleProjectRequestArchiveItems` (lines 376, 404, 433, documented in PDF 54).

### `sessionCookieName()`
`backend/server.js:138` · arrow function · internal

Returns `instanceConfig().sessionCookieName`. It is a function, not a constant, so tests that reload the instance get the new name. Cookies ignore the port, so two instances on one host need different names, or they would overwrite each other's sessions.

| Function | Line | What it does |
|---|---|---|
| `timestamp()` | 215 | The current time as an ISO 8601 UTC string. Used for every `created_at`, `updated_at` and `expires_at` comparison. |
| `cairoDate(value)` | 219 | The calendar date `YYYY-MM-DD` in the `Africa/Cairo` time zone, built with `Intl.DateTimeFormat.formatToParts`. Used for a TR's `receivedDate` (line 1695), so a request sent after midnight Cairo time gets the local date, not the UTC one. |

**Inner functions of `cairoDate`**

| Function | Line | What it does |
|---|---|---|
| `part(name)` | 223 | Finds the `year`, `month` or `day` part in the formatted parts. |

### `GET /health`
`backend/server.js:742` · route · public

Counts the users and returns `{ status: "ok", database: "sqlite", users, time }`. The office server's health check (`/api/health`) uses it. Note that it shows the number of accounts to anyone.

### `publicInstanceConfig()`
`backend/server.js:749` · function · exported

Builds the office values the browser may see. It includes no paths, no cookie value and no credentials:

| Field | Source |
|---|---|
| `instanceName`, `docPrefix`, `sdReferencePrefix` | `instanceConfig()` (environment plus database identity) |
| `storageNamespace` | the session cookie name. The frontend namespaces `localStorage` keys with it (`src/utils/storage.js`). |
| `logoUrl` | `/api/config/logo?v=<updatedAt>` when a custom logo exists, otherwise `null`. The version changes when the logo is replaced, which defeats the browser cache. |
| `features` | `featureFlags()` |
| `documentTypes` | `enabledDocumentTypes()` (IR/CPR/TR switches) |

**Called by:** `GET /config`, `officeSettingsResponse` (line 1012) and `GET /admin/system-info`.

### `GET /config`
`backend/server.js:764` · route · public

Sends `publicInstanceConfig()` with `Cache-Control: no-store`, so a settings change shows up on the next page load. `InstanceConfigProvider` reads it once when the app starts.

### `GET /config/logo`
`backend/server.js:769` · route · public

Sends the logo bytes stored in the database with its content type, plus these headers:

- `X-Content-Type-Options: nosniff`;
- a sandboxing `Content-Security-Policy` (`default-src 'none'; style-src 'unsafe-inline'; sandbox`), so an uploaded SVG cannot run script, even when opened directly;
- `Cache-Control: no-cache`.

Answers 404 when there is no custom logo.

### `GET /admin/system-info`
`backend/server.js:2386` · route · admin only

Returns the facts shown on the Admin dashboard: the fixed `version: "2.0.0"`, `databasePath`, `NODE_ENV`, uptime in seconds, item counts for each collection, and an `instance` block. That block holds `publicInstanceConfig()` plus deployment values:

- the cookie name, environment file and strict-paths switch;
- the template, checklist and Excel folders;
- the export section order for a sample IR;
- the feature definitions.

The checklist folder is `null` when the checklist feature is off. Counting loads every item of every collection (`listItems`), so the call gets slower as data grows.

### Start-up (`server.js:2412-2444`)

| Step | Line | What it does |
|---|---|---|
| `app.use("/api", api)` | 2412 | Mounts the API router. |
| static + SPA fallback | 2414–2424 | Only when `dist/` exists. Static files first, then `index.html` for any other non-API `GET`, with `Cache-Control: no-store`. |
| 404 handler | 2426 | `Route not found` JSON for anything left. |
| error handler | 2427 | Logs the error. The status is `error.statusCode` or 500. For 5xx in production the message is replaced by `Internal server error`. |
| `isMainModule` | 2433 | True only when `server.js` is the script Node was started with. Then `app.listen(PORT or 5055, HOST or 127.0.0.1)` runs and four lines go to the log (API URL, office and prefix, database path, features and document types). |

```js backend/server.js:2427-2431
app.use((error, _req, res, _next) => {
  console.error(error);
  const status = Number(error.statusCode) || 500;
  res.status(status).json({ error: status < 500 || process.env.NODE_ENV !== "production" ? error.message : "Internal server error" });
});
```

## Notes and gotchas

- **Not Express.** There is no `res.redirect`, `res.download`, `req.ip`, `app.set`, 405 handling or automatic `HEAD`. A route that matches but calls `next()` without answering leaves the request hanging (`runHandlers` simply stops).
- **Order matters.** `api.use(requireAuth)` at `server.js:801` protects only the routes registered after it. A new public route must be added above that line; a new private route anywhere below.
- **Malformed URLs.** `prepareRequest` can crash the process on a malformed percent-encoding (reproduced). Params are decoded twice. Fixes are listed in the improvement notes.
- **Configuration is read once.** The environment file is read once per process. Identity and feature switches can change at runtime (from Admin, Settings, through the override setters). Port, host, cookie name, folders and database file need a restart.
- **The development port is not the production port.** The API listens on `127.0.0.1:5055` by default. In production, `server-start.ps1` sets `NODE_ENV=production` and serves both the API and `dist/` on port 5173.
- **CORS.** `CORS_ORIGIN` matters only when the frontend is served from another origin. In development, Vite proxies `/api`, so requests are same-origin.
