# Multi-instance deployment

One code base runs as several **instances**, one per office (for example Badya
and Sodic). Each instance has its own environment file, database, Word
templates, Excel files, users, projects, document prefix and identity. Some
features exist in one instance only (feature flags).

Each office runs on its own server, far from the others and not connected to
them, so offices never share data: every server has its own database and
folders.

The code never names an instance. Everything that differs is a value in the
instance's environment file or data in its own database. With no new variables
set, an instance behaves exactly like the original Badya deployment.

## Office settings live in the database (Admin → Settings)

The office's name, document number prefix, drawing reference prefix, logo,
feature switches (Word checklists) and document types (IR, CPR, TR) are
**office settings**. On the server's first start they are copied from the
environment file (`INSTANCE_NAME`, `DOC_PREFIX`, `SD_REF_PREFIX`,
`BRAND_LOGO_PATH`, `FEATURE_*`; all document types on), and the start-up log
says so. From then on the administrator changes them in **Admin → Settings**,
the change applies at once (no restart), and each change is written to the
audit log with its old and new value. The environment file is not read for
them again; if they are still set there, the start-up log names them as ignored.

- A new prefix applies to every later Word export and file name, also for
  existing records. Numbers already stored on records do not change.
- A document type turned off cannot be created (the API answers 403,
  `DOCUMENT_TYPE_DISABLED`, also for its revisions and for action C). Its
  existing records stay in the Document Control pages, the Archive and Reports,
  and can still be exported and archived. At least one type stays on.
- Word checklists turned off: the checklist pages and choices are hidden, the
  checklist routes answer 404, and Word exports contain the cover twice. No
  checklist data is deleted.
- The logo is a PNG, JPEG or WebP of at most 512 KB, stored in the database.

Server values stay in the environment file and need a restart: port, host,
cookie name, CORS origins, database file, template, checklist and Excel
folders, and strict paths. The Settings page shows them read-only.

## What goes in each environment file

Start every new instance from `.env.example`. The full list, with defaults:

| Variable | Default (original instance) | Purpose |
|---|---|---|
| `ENV_FILE` | `.env` | Process variable, not set in the file: which environment file to load. A named file that does not exist stops the start. |
| `INSTANCE_NAME` | `Badya` | First start only, then Admin → Settings. Shown in the navbar badge, the login page and the browser tab. |
| `DOC_PREFIX` | `BADYA-CON` | First start only, then Admin → Settings. Start of every document number and Word cover name: `{DOC_PREFIX}-{PROJECT}-{IR\|CPR\|TR}-{DEPT}-{NNNN}-{REV}`. |
| `SD_REF_PREFIX` | `DOC_PREFIX` with `SD` after its first part (`BADYA-SD-CON`) | First start only, then Admin → Settings. Prefix of drawing references written on the Word cover. |
| `BRAND_LOGO_PATH` | empty (built-in Contech mark) | First start only (the file is copied into the database), then Admin → Settings. Optional `.png`, `.jpg`, `.svg` or `.webp` logo. |
| `SESSION_COOKIE_NAME` | `contech_session` | Session cookie name, and the namespace of browser-storage keys. |
| `HOST` / `PORT` | `127.0.0.1` / `5055` | Where the API listens (the production script sets the port). |
| `CORS_ORIGIN` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins. |
| `DATABASE_FILE` | `backend/data/contech.sqlite` | The instance's SQLite database. |
| `WORD_TEMPLATE_DIR` | empty | The instance's Word templates. |
| `CHECKLIST_TEMPLATE_DIR` | `Files/CheachList` (or `WORD_TEMPLATE_DIR/CheachList` when strict) | Checklist templates. |
| `EXCEL_FILES_DIR` | empty | Excel registers shown to Document Control. |
| `STRICT_INSTANCE_PATHS` | `false` | `true`: only the folders above are used (see below). **Every new instance sets `true`.** |
| `FEATURE_CHECKLIST` | `true` | First start only, then Admin → Settings. Word checklists. |
| `INITIAL_ADMIN_USERNAME` / `_PASSWORD` / `_FULLNAME` | `admin` / `Admin@12345` / `System Administrator` | First administrator, created only while the users table is empty. Production requires the password. |
| `NODE_ENV` | `development` | `production` on a server (the start script sets it). |

Values are checked once at start. An invalid value (for example
`FEATURE_CHECKLIST=yes` or a `DOC_PREFIX` with spaces) stops the server with a
message naming the variable, before any database file is opened.

### Why `STRICT_INSTANCE_PATHS=true` for every new instance

Without it the server keeps the original search order: `WORD_TEMPLATE_DIR`,
then the repository's `Files/`, then `../Files`, then the built-in
`backend/templates`. Those repository copies are **the Badya templates** (Badya
name and logo). With strict paths an instance reads only its own folders, and
a missing template is an error ("Word template not found: CPR.docx. Searched:
…") instead of a Badya-branded document. Strict also makes `DATABASE_FILE`,
`WORD_TEMPLATE_DIR` and `EXCEL_FILES_DIR` required.

## What must differ per instance

| Item | Must differ | Why |
|---|---|---|
| Environment file | yes | `.env` for the original, `.env.<office>` for the others. |
| `PORT` (or host name) | yes | Two processes cannot share a port. |
| `SESSION_COOKIE_NAME` | yes | Browsers keep one cookie jar per host and ignore the port. |
| `DATABASE_FILE` | yes | Users, projects, records and serial counters live there. |
| `WORD_TEMPLATE_DIR`, `CHECKLIST_TEMPLATE_DIR`, `EXCEL_FILES_DIR` | yes | Office documents carry the office's identity. |
| `DOC_PREFIX`, `INSTANCE_NAME`, `BRAND_LOGO_PATH` | yes | Identity. |
| Scheduled task name and log file | yes | `install-server-task.ps1 -TaskName`; logs are `logs\site-<office>.log`. |
| Code, `node_modules`, `dist` | no | One build serves every instance; it reads `GET /api/config` at run time. |

Projects, departments' description catalogs, location rules and serial
counters are data: each administrator manages them in their own instance's
Admin page.

### Never commit

- Any environment file (`.env`, `.env.*`; only `.env.example` is tracked).
- Databases (`backend/data/`, any `*.sqlite`).
- An office's templates or Excel files. Keep them outside the repository (for
  example `D:\ContechInstances\sodic\`) or under `instances\`, which is ignored.
- `backend/generated/`, `logs/`, `work/`, `dist/`.

## Create a new instance on a new server

The example creates Sodic beside the original instance, on port 5174. Run as
an administrator in PowerShell.

1. Get the code and build it once (skip on a server that already runs another instance):

   ```powershell
   git clone <repository-url> D:\ContechDC
   ```

   ```powershell
   Set-Location D:\ContechDC; npm ci; npm run build
   ```

2. Create the instance's folders outside the repository and copy in the
   office's own templates (`ARCH.docx`, `ST.docx`, `ELECT.docx`, `MECH.docx`,
   `SURV.docx`, `DEFAULT.docx`, `CPR.docx`, `TR.docx`, `SD*.docx`) and, if the
   checklist feature is on, its `CheachList` folder:

   ```powershell
   New-Item -ItemType Directory -Force D:\ContechInstances\sodic\data, D:\ContechInstances\sodic\templates, D:\ContechInstances\sodic\excel
   ```

3. Create the environment file from the example:

   ```powershell
   Copy-Item D:\ContechDC\.env.example D:\ContechDC\.env.sodic
   ```

   Edit `D:\ContechDC\.env.sodic`:

   ```ini
   INSTANCE_NAME=Sodic
   DOC_PREFIX=SODIC-CON
   SESSION_COOKIE_NAME=sodic_session
   STRICT_INSTANCE_PATHS=true
   DATABASE_FILE=D:\ContechInstances\sodic\data\sodic.sqlite
   WORD_TEMPLATE_DIR=D:\ContechInstances\sodic\templates
   EXCEL_FILES_DIR=D:\ContechInstances\sodic\excel
   CORS_ORIGIN=http://<server-address>:5174
   FEATURE_CHECKLIST=false
   INITIAL_ADMIN_USERNAME=admin
   INITIAL_ADMIN_PASSWORD=<a strong one-time password>
   NODE_ENV=production
   ```

4. Copy the bundled Node runtime if the server has none (`runtime\node.exe`,
   as for the original instance), then register and start the instance's task:

   ```powershell
   D:\ContechDC\install-server-task.ps1 -EnvFile .env.sodic -Port 5174 -TaskName ContecDC-Sodic
   ```

   The script waits for `/api/health` and prints the instance name read from
   `/api/config`.

5. Sign in at `http://<server-address>:5174/` with the first administrator.
   The navbar badge and the tab title must say **Sodic**. Change the password
   in **Admin → Users**, then remove `INITIAL_ADMIN_PASSWORD` from the file (it
   is used only while the users table is empty). Create the projects, users and
   location rules in the Admin page. Check the name, prefixes, logo, feature
   switches and document types in **Admin → Settings**; from now on they are
   changed there, not in the environment file. The **Dashboard → This office**
   panel shows the values the server is running with.

The original instance keeps its existing task: `install-server-task.ps1` with
no arguments is still `.env`, port 5173 and task `ContecDC`.

## Update every instance after a code change

Code and data are separate, so an update never touches databases, templates or
environment files.

```powershell
Set-Location D:\ContechDC; git pull; npm ci; npm run build
```

```powershell
npm test
```

```powershell
Get-ScheduledTask -TaskName "ContecDC*" | ForEach-Object { Stop-ScheduledTask -TaskName $_.TaskName; Start-ScheduledTask -TaskName $_.TaskName }
```

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/config; Invoke-RestMethod http://127.0.0.1:5174/api/config
```

Each restart stops only that instance's previous process (`server-start.ps1`
marks each process with its environment file).

Before an update, back up each database while its instance is stopped, or copy
the `.sqlite`, `-wal` and `-shm` files together.

## Add a feature flag

Three steps:

1. Add one line to `FEATURE_DEFINITIONS` in `backend/features.js`:

   ```js
   shopDrawings: { env: "FEATURE_SHOP_DRAWINGS", default: true, label: "Shop drawings" },
   ```

2. Add one line, with a comment, to `.env.example` (the value an office gets on
   its first start):

   ```ini
   FEATURE_SHOP_DRAWINGS=true
   ```

3. Wrap the feature:
   - Backend routes: `api.get("/route", requireFeature("shopDrawings"), handler)`
     answers 404 with `code: "FEATURE_DISABLED"` while the flag is off. Inside
     shared code use `isFeatureEnabled("shopDrawings")`.
   - Frontend: `const enabled = useFeature("shopDrawings");` (from
     `src/components/instanceContext.js`) and render nothing when it is off.

The flag then appears in `GET /api/config`, as a switch in **Admin → Settings**,
in the Admin **This office** panel, and in the start-up log line `Features: …`.
An office that already started keeps its saved switches; a new flag it has not
saved yet takes the value from its environment file. Turning a flag off never
deletes data; turning it on again restores the feature as it was.

Default a new flag to the original instance's current behaviour, so existing
instances do not change.

## Local check with two instances

```powershell
$env:ENV_FILE = ".env.badya-local"; $env:PORT = "5063"; $env:NODE_ENV = "production"; node backend/server.js
```

```powershell
$env:ENV_FILE = ".env.sodic-local"; $env:PORT = "5062"; $env:NODE_ENV = "production"; node backend/server.js
```

Run each in its own terminal after `npm run build`, with two environment files
that name different databases, template folders and cookie names.

Pick ports that browsers accept. Chrome and Edge refuse some ports outright
(`ERR_UNSAFE_PORT`), among them 5060 and 5061, so an instance on one of them
looks dead in the browser while `/api/health` still answers from PowerShell. For the
Vite dev server against the second API:

```powershell
$env:API_PROXY_TARGET = "http://127.0.0.1:5062"; npm run dev -- --port 5174
```
