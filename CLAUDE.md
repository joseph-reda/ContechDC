# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Requires Node.js >= 22.5 (the backend uses the built-in `node:sqlite`). First run: `npm install`, then `Copy-Item .env.example .env`.

```powershell
npm run dev:all        # API (127.0.0.1:5055) + Vite (5173) together; Vite proxies /api to the API
npm run dev            # frontend only
npm run dev:api        # API only, with --watch
npm run build          # vite build -> dist/
npm start              # production: Node serves dist/ and the API from one port (set NODE_ENV=production)
npm test               # node --test backend/test/*.test.js
node --test backend/test/cover-name.test.js          # a single test file
node --test --test-name-pattern="cover name" backend/test/cover-name.test.js
npx eslint .           # no lint script exists; eslint.config.js is present
```

- `npm test` also covers frontend logic: tests import helpers from `src/utils/*` directly, so those files must stay plain Node-compatible ESM (no JSX, no Vite-only imports).
- `backend/test/integration.test.js` boots the real app against a throwaway SQLite file (`DATABASE_FILE`) and a temp template dir; copy its setup for new API tests.
- Local admin is seeded only when the `users` table is empty (`INITIAL_ADMIN_*` in `.env`; production requires `INITIAL_ADMIN_PASSWORD`).

## Architecture

React 19 + Vite + React Router 7 + Tailwind 4 frontend (`src/`), and a Node backend (`backend/`) with **no Express**: `backend/http-app.js` is a small self-built router/response layer (`Router`, `res.json`, cookies, static serving), and `backend/server.js` (~2000 lines) holds essentially every route, validation rule and workflow. `app` is exported from `server.js` so tests can call it without a socket.

### Data model (SQLite via `backend/db.js`)

Tables: `users`, `sessions` (cookie `SESSION_COOKIE_NAME`, default `contech_session`, hashed token), `projects`, `settings`, `items`. Documents are **JSON blobs** in `items.data`, in one of three collections: `irs`, `revs`, `shopdrawings`.

- `irs` holds IR, CPR, PPIR and TR records together; the type is derived (`documentType`, `baseType` in `server.js`), not a column.
- Revisions live in `revs` and point at a parent document.
- Archiving is a flag on the record, not a separate table.
- Project config (locations, description catalogs, **serial counters**) is a JSON blob in `projects`.

Roles: `admin`, `dc` (document controller), `engineer`, `head`. Per-user `allowedRequestTypes` (`ir`, `cpr`, `sd`) gate what an engineer can submit. Departments: `ARCH`, `Civil`, `ELECT`, `MECH`, `SURV`; `Civil` is the canonical name for ST/structural aliases (`canonicalDepartment`).

### Serial numbers and cover names (cross-cutting rules)

- A serial sequence is scoped by project + counter key (IR and TR per discipline, CPR per project; see `inspectionCounterKey`). The next number is always `MAX(stored counter, highest existing serial incl. archived) + 1`. Editing a serial upward raises the counter (`raiseCounter`); nothing ever lowers it; duplicates in scope are rejected.
- Document number format is `{DOC_PREFIX}-{PROJECT}-{IR|CPR|TR}-{DEPT}-{NNNN}-{REVISION}`: uppercase, 4-digit zero-padded serial, revision = the entered IR revision number. Built only in `src/utils/documentNumber.js` (`coverName`) and shared by frontend and backend. Civil displays as `ST`.
- Word export (`backend/word.js`, section order in `EXPORT_SECTION_ORDER`) is cover, cover (duplicate), checklist for serial-ordered records. Records not serial-ordered use `SINGLE_COVER_SECTION_ORDER`.
- Ordering of records by serial is shared in `src/utils/serialOrdering.js`, imported by both `db.js` and the UI.

### Instances and feature flags

One code base runs as several office instances (see `docs/multi-instance-deployment.md`). `backend/env.js` loads `.env` or `ENV_FILE`; `backend/instance.js` holds every per-office value (name, `DOC_PREFIX`, cookie name, data folders, `STRICT_INSTANCE_PATHS`) with defaults equal to the original Badya deployment; `backend/features.js` holds the `FEATURE_*` flags. Never test for an instance name in code.

Office settings (name, `DOC_PREFIX`, SD reference prefix, logo, `FEATURE_*` switches, and the IR/CPR/TR document-type switches) are copied from the environment into the `settings` table on the server's first start only (`backend/office-settings.js`); after that they are edited in Admin → Settings and applied as overrides in `instance.js` / `features.js`, so tests that change them go through `PUT /api/admin/office-settings`. A switched-off document type refuses creation with 403 `DOCUMENT_TYPE_DISABLED` (`assertDocumentTypeEnabled`) but its records stay listed and exportable. Deployment values (port, cookie, folders, database file) stay in the environment file. The frontend reads these once from `GET /api/config` through `InstanceConfigProvider` / `useInstanceConfig()` / `useFeature()`; browser-storage keys go through `src/utils/storage.js` (namespaced per instance).

### Documents and templates

- Word templates are read from `WORD_TEMPLATE_DIR` (default `../Files`, then falls back to the `Files/` copy in the repo); built-in fallbacks are in `backend/templates/`. `backend/office-zip.js` reads and writes `.docx`/`.xlsx` zips directly, with no office library; `word.js` substitutes `{{placeholders}}` in `word/document.xml`.
- Checklists (`backend/checklists.js`, admin `ChecklistManagementSection.jsx`) are configurable per project and discipline.
- Excel: `backend/excel-files.js` lists/previews `.xlsx` from `EXCEL_FILES_DIR`; `report-excel.js` generates the report register.

### Frontend layout

- `src/App.jsx`: lazy-loaded routes behind `ProtectedRoute allowedRoles={[...]}`. Live routes: `/admin` (`SuperAdminPanel` with `src/components/admin/*` tabs), `/engineer`, `/engineer-records`, `/dc` and `/dc/{cpr,tr,reports}`, `/dc-archive`. `/design/*` routes are design-exploration variants (login A to D, admin concepts A to C, engineer B/C) kept for reference; do not treat them as production.
- DC pages (`DcIrPage`, `DcCprPage`, `DcTrPage`, `DcAllPage`, `DcArchive`, `DCShopDrawingsPage`) are thin wrappers over `src/components/dc/DcWorkspacePage.jsx`. Records are grouped type > department > project (`src/utils/dcGroups.js`, `DcGroupedTables.jsx`) and the Copy All / Archive All actions (`useGroupActions.jsx`, backend `groupActionScope`) must act only on records sharing the same type, department and project. Navigation items come from `src/utils/dcNav.js` and `dcSections.js`.
- `src/records/` is the direction-C records workspace (mine/queue/archive modes) and reports page.
- Offline-first: fonts are bundled (`@fontsource*`); do not add CDN or external-service dependencies (see `OFFLINE_RUNTIME_AUDIT.md`).

### Design system

Read `DESIGN.md` and `PRODUCT.md` before UI work. The merged **direction C** (forest `#24382c`, sand/paper, ochre; Newsreader headings, Karla text) is the live look for admin, DC and records screens. Tokens: shared `--ui-*` in `src/main.css`, re-pointed by `--dwc-*` in `src/components/dc/dc-workspace-c.css` and by `src/pages/admin-c.css`. Where DESIGN.md's older navy/cyan guidance conflicts with the direction-C section, direction C wins. Red is reserved for destructive actions.

## Notes

- `README.md`, `PROJECT-STATUS-AR.md` and `IMPECCABLE-COMMANDS-AR.md` are written in Arabic.
- `backend/data/`, `backend/generated/`, `work/`, `logs/`, `dist/` and `.env` are gitignored; never commit the SQLite database.
- Production on the office server: `install-server-task.ps1` registers a startup task running `server-start.ps1` on port 5173; health check at `/api/health`.
