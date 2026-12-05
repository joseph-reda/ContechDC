---
title: Libraries & Frameworks
kind: libraries
project: ContechDC
summary: Every library, framework and Node built-in the project relies on, how the Vite and ESLint configurations work, and a short list of libraries worth adding.
files: [vite.config.js, eslint.config.js]
---

## The stack at a glance

| Layer | Technology | Version (installed) | Role in this project |
|---|---|---|---|
| UI library | `react` | 19.2.4 | All screens are React function components with hooks. |
| DOM renderer | `react-dom` | 19.2.4 | `createRoot` in `src/main.jsx` mounts the app into `#root`. |
| Client routing | `react-router-dom` | 7.13.1 | `BrowserRouter` plus `<Routes>` in `src/App.jsx`, role guards through `ProtectedRoute`. |
| Styling | `tailwindcss` (v4) + plain CSS files | 4.3.3 | Utility classes in older screens, hand-written CSS with `--ui-*` tokens for the direction-C screens. |
| Fonts | `@fontsource*` packages | 5.3.0 | Self-hosted web fonts, bundled by Vite, so nothing is fetched from a CDN. |
| Build and dev server | Vite (pulled in as a peer, see below) | 7.3.1 | Dev server with hot reload and `/api` proxy; production build into `dist/`. |
| Lint | `eslint` (flat config) | 10.16.0 | Run by hand with `npx eslint .`; there is no lint script. |
| HTTP server | `node:http` + `backend/http-app.js` | Node 22.21 | Small self-built router, no Express. |
| Database | `node:sqlite` (`DatabaseSync`) | Node 22.21 | One SQLite file per office instance. |
| Office files | `node:zlib` + `backend/office-zip.js` | Node 22.21 | Reads and writes `.docx` and `.xlsx` zip packages without an Office library. |
| Tests | `node:test` | Node 22.21 | `npm test` runs `backend/test/*.test.js`. |

ContechDC is a React single-page app served by a small Node server that has no web
framework at all. The server stores documents as JSON in SQLite through Node's own
`node:sqlite` module and builds Word and Excel files by editing their zip packages
directly. As a result the project has only **8 runtime packages**, and 5 of them are
font files. The other 9 packages are development tools. Node 22.5 or newer is
required (`"engines": { "node": ">=22.5" }` in `package.json`) because `node:sqlite`
first shipped in that release.

Two project rules shape every choice in this document (see `CLAUDE.md` and
`OFFLINE_RUNTIME_AUDIT.md`):

- **Offline first.** The office server may have no internet. Fonts are bundled, and no
  CDN or external service may be added.
- **Few dependencies.** Problems are solved with Node built-ins and small local modules
  before a package is considered.

## Stack diagram

```mermaid Runtime stack: what runs where, and the main library on each layer
flowchart TD
  browser["Browser"]
  react["React 19 + react-dom"]
  router["react-router-dom 7<br/>lazy routes, ProtectedRoute"]
  styles["Tailwind CSS 4 + CSS tokens<br/>@fontsource fonts"]
  vite["Vite dev server :5173<br/>or built files in dist/"]
  http["node:http + backend/http-app.js<br/>Router, cookies, static files"]
  server["backend/server.js<br/>routes, validation, workflows"]
  sqlite[("node:sqlite<br/>one .sqlite file per office")]
  zip["backend/office-zip.js<br/>node:zlib"]
  files["Word templates and Excel files<br/>on disk"]

  browser --> react
  react --> router
  react --> styles
  browser -- "fetch /api (cookie)" --> vite
  vite -- "proxy /api in dev" --> http
  http --> server
  server --> sqlite
  server --> zip
  zip --> files
```

In development the browser talks to Vite on port 5173 and Vite forwards `/api` to the
Node API on port 5055. In production there is no Vite: `npm start` runs
`backend/server.js`, which serves both `dist/` and `/api` from one port.

## Frameworks

### React 19 (`react`, `react-dom`)

React renders every screen. The app uses function components and hooks only; there
are no class components. A quick count over `src/` shows `useCallback` (54 uses),
`useMemo` (51), `useRef` (51), `createContext`/`useContext` (7 each), `useId` (6) and
`lazy` (20). None of the newer React 19 APIs (`useActionState`, `useOptimistic`,
`use`) are used yet, so the code would run on React 18 with few changes.

How it is wired:

- `src/main.jsx` calls `createRoot(container).render(...)` inside `React.StrictMode`,
  so effects run twice in development. Loaders that fetch data must therefore be
  safe to run twice.
- `src/App.jsx` loads every page with `lazy(() => import(...))` behind one
  `<Suspense fallback={<AppLoading />}>`. Each screen becomes its own chunk in `dist/`.
- Shared state lives in a few small contexts: instance configuration
  (`InstanceConfigProvider`, `src/components/instanceContext.js`), notifications
  (`FeedbackProvider` in `src/components/Feedback.jsx`) and route transitions
  (`RouteTransitionProvider`). There is no global store such as Redux.

> **Note:** There is no error boundary anywhere in `src/`. When a lazy chunk fails
> to load (for example after a new build has replaced the hashed files), the whole
> tree unmounts and the user sees an empty page. See "Suggested new libraries".

### React Router 7 (`react-router-dom`)

Version 7 is used in its classic "library" mode: `<BrowserRouter>` in
`src/main.jsx`, `<Routes>`/`<Route>` in `src/App.jsx`, and hooks such as
`useNavigate` (8 files), `useLocation` (4) and `useSearchParams` (2). The data APIs of
v7 (loaders, actions, `createBrowserRouter`) are not used; each page fetches its own
data in effects.

Points worth knowing:

- `BrowserRouter` gets `basename={BASE || undefined}`, where `BASE` comes from
  `src/utils/basePath.js` and follows Vite's `BASE_URL`. A build made with
  `vite build --base /contechdc/` (the public demo) therefore works under a sub-path.
- Role checks are done by wrapping a route element in
  `<ProtectedRoute allowedRoles={[...]}>`. This is a convenience for the user
  interface only; the API checks the role again on every request.
- `Navigate` is used for redirects such as `/dc` to `/dc/all`.

### Tailwind CSS 4 (`tailwindcss`, `@tailwindcss/vite`)

Tailwind 4 needs no `tailwind.config.js` and no PostCSS file. `src/main.css` starts
with `@import "tailwindcss";`, and the `@tailwindcss/vite` plugin scans the source
for class names at build time. Older screens (for example
`src/components/ProtectedRoute.jsx`) use utility classes such as
`min-h-screen flex items-center`. The newer direction-C screens (admin, DC,
records) mostly use hand-written CSS files (`src/pages/admin-c.css`,
`src/records/records-workspace.css`, `src/components/dc/dc-workspace-c.css` and
others) built on shared `--ui-*` custom properties in `src/main.css`. Read
`DESIGN.md` before changing either.

### Vite

Vite is the development server and the production bundler. The configuration is
short and explained in full below. Vite is **not listed** in `package.json`: npm
installs it only because `@vitejs/plugin-react` and `@tailwindcss/vite` declare it
as a peer dependency (`package-lock.json` marks `node_modules/vite` with
`"peer": true`). The installed version is 7.3.1. See the note under "Development and
build tooling".

### The backend has no framework

`backend/http-app.js` (319 lines) recreates the small part of Express the server
needs: a `Router` with `get`/`post`/`put`/`delete`/`use`, path parameters such as
`/users/:username`, error middleware with four arguments, `res.json`, `res.cookie`,
`res.sendFile`, a JSON body parser with a 2 MB limit, a raw-upload parser with a
per-route limit, CORS and static file serving. `backend/server.js` uses it the same
way one would use Express (`app.use("/api", api)`). The README still says
"Node.js + Express"; that is out of date. The backend PDFs explain this layer.

## Runtime dependencies

These ship to the browser (fonts and React) and are listed under `dependencies`.

| Package | Version (spec / installed) | Used for | Where (main files) |
|---|---|---|---|
| `react` | ^19.1.1 / 19.2.4 | Components and hooks | every `.jsx` file; `src/App.jsx` |
| `react-dom` | ^19.1.1 / 19.2.4 | Mounting the app | `src/main.jsx` |
| `react-router-dom` | ^7.9.4 / 7.13.1 | Client routing | `src/main.jsx`, `src/App.jsx`, `src/components/ProtectedRoute.jsx`, `src/components/RouteTransition.jsx` |
| `@fontsource-variable/newsreader` | ^5.3.0 / 5.3.0 | Direction-C headings (Newsreader) | `src/components/AppLoading.jsx`, `src/components/AppHeader.jsx`, `src/components/dc/DcWorkspacePage.jsx`, `src/records/*.jsx` |
| `@fontsource-variable/karla` | ^5.3.0 / 5.3.0 | Direction-C body text (Karla) | same files as Newsreader |
| `@fontsource-variable/archivo` | ^5.3.0 / 5.3.0 | Fonts of the sign-in design variants | `src/pages/login-variants/LoginDesignIndex.jsx`, `LoginVariantA/B/D.jsx` |
| `@fontsource/gloock` | ^5.3.0 / 5.3.0 | Display font of design variant A | `src/pages/login-variants/LoginVariantA.jsx` |
| `@fontsource/ibm-plex-mono` | ^5.3.0 / 5.3.0 | Monospace font of design variants | `src/pages/login-variants/LoginDesignIndex.jsx`, `LoginVariantB/D.jsx` |

**react, react-dom, react-router-dom.** Covered under Frameworks above.

**The five font packages.** Fontsource packages contain the font files plus a CSS
file with `@font-face` rules. A component imports the CSS, for example
`import "@fontsource-variable/newsreader/opsz.css";`, and Vite copies the
`.woff2` files into `dist/assets`. This is how the project keeps fonts working
without internet. `-variable` packages hold one variable font file instead of one
file per weight: `opsz.css` selects the optical-size axis of Newsreader and
`wght.css` the weight axis of Karla.

Only Newsreader and Karla are used by production screens (including the live
sign-in page, `LoginVariantC.jsx`, which is mounted on `/login`). `archivo`,
`gloock` and `ibm-plex-mono` are imported only by the `/design/*` exploration pages.
Because those pages are lazy chunks, the fonts do not slow the production screens
down, but they are still built into `dist/` and installed on every server.

## Development and build tooling

| Package | Version (spec / installed) | Used for | Where |
|---|---|---|---|
| `@vitejs/plugin-react` | ^5.0.4 / 5.1.4 | JSX transform and React Fast Refresh in Vite | `vite.config.js` |
| `@tailwindcss/vite` | ^4.3.3 / 4.3.3 | Tailwind 4 compiler as a Vite plugin | `vite.config.js` |
| `tailwindcss` | ^4.3.3 / 4.3.3 | Tailwind engine and the `@import "tailwindcss"` stylesheet | `src/main.css` |
| `autoprefixer` | ^10.4.22 / 10.4.27 | Vendor prefixes for CSS (not wired in) | nowhere: there is no PostCSS configuration |
| `eslint` | ^10.16.0 / 10.16.0 | Linter | `eslint.config.js` |
| `@eslint/js` | ^10.0.1 / 10.0.1 | ESLint's recommended core rules | `eslint.config.js` |
| `eslint-plugin-react-hooks` | ^7.1.1 / 7.1.1 | Rules of Hooks and the React Compiler-based checks | `eslint.config.js` |
| `eslint-plugin-react-refresh` | ^0.5.8 / 0.5.8 | Warns when a file breaks Fast Refresh | `eslint.config.js` |
| `globals` | ^17.14.0 / 17.14.0 | Lists of browser and Node global names for ESLint | `eslint.config.js` |
| Vite (not declared) | none / 7.3.1 | Dev server and bundler | `vite.config.js`, scripts `dev`, `build`, `preview`, `backend/dev.js` |

**`@vitejs/plugin-react`** compiles JSX with esbuild and injects React Fast Refresh, so
editing a component keeps its state in the browser.

**`@tailwindcss/vite` and `tailwindcss`.** Tailwind 4 ships its own CSS pipeline
(based on Lightning CSS), which also adds vendor prefixes. That is why
**`autoprefixer`** is not used: Tailwind 3 needed it through PostCSS, Tailwind 4 does
not, and the repository has no `postcss.config.*` file. It is a leftover that can be
removed.

**`eslint`, `@eslint/js`, `globals`, `eslint-plugin-react-hooks`,
`eslint-plugin-react-refresh`** are only used by `eslint.config.js` (explained below).
Version 7 of the hooks plugin includes rules from the React Compiler, such as
`react-hooks/set-state-in-effect` and `react-hooks/immutability`, which are stricter
than the classic two rules.

> **Warning:** Vite itself is not in `devDependencies`. It is installed only because
> npm 7+ installs missing peer dependencies automatically. Installing with
> `--legacy-peer-deps`, or a plugin update that widens its peer range, can remove Vite
> or change its major version without any change in `package.json`. Add
> `"vite": "^7.3.1"` to `devDependencies` so the version is pinned by the project.

### `vite.config.js`

```js vite.config.js:9-30
const apiProxyTarget = process.env.API_PROXY_TARGET || "http://127.0.0.1:5055";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    watch: {
      usePolling: true,
      interval: 1000
    },
    historyApiFallback: true,
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: "dist"
  }
});
```

What each part does:

| Setting | Effect | Why it is here |
|---|---|---|
| `plugins: [react(), tailwindcss()]` | JSX and Fast Refresh; Tailwind compiled from `src/main.css` | Required by the stack. |
| `server.host: true` | Listens on all network interfaces | Other machines in the office can open the dev server. |
| `server.watch.usePolling` with `interval: 1000` | Checks files for changes once a second instead of using OS events | The repository is often on an SMB share where Windows does not send change events (`backend/dev.js` sets `CHOKIDAR_USEPOLLING` for the same reason). |
| `server.historyApiFallback: true` | Not a Vite option | Vite already serves `index.html` for unknown paths in a single-page app, so this line has no effect and can be removed. |
| `server.proxy["/api"]` | Forwards `/api/*` to the Node API | The browser sees one origin, so the session cookie works without CORS in development. |
| `API_PROXY_TARGET` | Changes the proxy target | Lets a second office instance run its own API on another port, for example `API_PROXY_TARGET=http://127.0.0.1:5056 npm run dev -- --port 5174`. |
| `build.outDir: "dist"` | Output folder of `npm run build` | `backend/server.js` serves this folder in production when it exists. |

`process` is imported from `node:process` because the config file is an ES module and
ESLint treats it with browser globals (see below). There is no `base` option: the
default is `/`, and the demo build passes `--base` on the command line, which
`src/utils/basePath.js` then reads from `import.meta.env.BASE_URL`.

### `eslint.config.js`

```js eslint.config.js:7-35
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['backend/**/*.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    },
  },
])
```

This is ESLint's "flat config" format (one exported array; each object applies to the
files its `files` pattern matches, and later objects are merged over earlier ones).

1. `globalIgnores(['dist'])` skips the build output.
2. Files under `backend/` get Node's global names (`process`, `Buffer`, and so on).
3. Every `.js` and `.jsx` file, backend included, gets the recommended core rules, the
   React Hooks rules, the Fast Refresh rule and browser globals. The backend therefore
   ends up with both browser and Node globals, which is harmless but means ESLint
   will not catch `window` used by mistake in server code.
4. `no-unused-vars` ignores variables whose name starts with a capital letter or an
   underscore (`varsIgnorePattern: '^[A-Z_]'`), so imported components like `App` and
   deliberately unused `_name` variables are allowed.

`languageOptions.ecmaVersion: 2020` and `parserOptions.ecmaVersion: 'latest'`
disagree; the code already uses newer syntax (for example `??=` in `backend/dev.js`)
and parses fine, so only the `'latest'` value should be kept.

Running `npx eslint .` today reports 62 problems (52 errors, 10 warnings) in 23
files. The largest groups are `no-unused-vars` (18), `react-hooks/set-state-in-effect`
(17) and `react-hooks/exhaustive-deps` (10). Many `no-unused-vars` errors come from a
deliberate pattern: removing keys from an object by destructuring, as in
`backend/server.js:1521-1525`. Adding `ignoreRestSiblings: true` and
`argsIgnorePattern: '^_'` to the rule would silence those without hiding real
mistakes, and a `"lint": "eslint ."` script would make the check part of the routine.

## Platform built-ins doing framework work

The small dependency list is possible because Node 22 provides most of what a
framework would otherwise bring.

| Built-in | Replaces | Where | What it does here |
|---|---|---|---|
| `node:sqlite` | `better-sqlite3`, an ORM | `backend/db.js` | `DatabaseSync` opens the database, runs `CREATE TABLE IF NOT EXISTS`, prepared statements and `BEGIN IMMEDIATE` transactions (`withTransaction`). |
| `node:http` | Express, Fastify | `backend/http-app.js` | `http.createServer` drives the self-built router. |
| `node:test` | Jest, Vitest, Mocha | `backend/test/*.test.js` (17 files) | Test runner and `assert`; `npm test` runs `node --test`. The tests also import frontend helpers from `src/utils/*`, which is why those files must stay plain ESM without JSX. |
| `node:zlib` | `jszip`, `adm-zip` | `backend/office-zip.js` | Inflates and deflates the entries of `.docx` and `.xlsx` packages; together with a hand-written CRC-32 and zip directory parser it replaces both a zip library and an Office library. |
| `node:buffer` | none | `backend/office-zip.js` | `kMaxLength` guards against zip entries larger than a Buffer can hold. |
| `node:crypto` | `bcrypt`, `uuid` | `backend/db.js`, `backend/server.js`, `backend/word-templates.js` | `scryptSync` password hashes with `timingSafeEqual`, random session tokens stored as SHA-256 hashes, `randomUUID` record ids, SHA-256 of uploaded templates. |
| `node:fs`, `node:path`, `node:url` | none | 14, 12 and 4 files | Template and Excel folders, static files, `fileURLToPath(import.meta.url)` to find the project folder. |
| `node:child_process` | `concurrently`, `npm-run-all` | `backend/dev.js` | `npm run dev:all` starts the API (`node --watch`) and Vite as two child processes and stops both together. |
| `node:process` | none | `vite.config.js` | Explicit import of `process` in the Vite config. |
| `node --watch` | `nodemon` | `dev:api` script, `backend/dev.js` | Restarts the API when a backend file changes. |
| `backend/env.js` (own code) | `dotenv` | `backend/env.js` | Reads `.env` or the file named by `ENV_FILE`; values already in the environment win. |

## Suggested new libraries {.page-break}

Each suggestion below respects the project's constraints: it is installed from npm
once, works with no internet afterwards, adds no CDN or remote service, and is small.
Where a few lines of local code would do the same job, that is said too.

| Library | Problem it solves here | Where it would help | Effort | Risk |
|---|---|---|---|---|
| `valibot` | Request validation spread over hand-written checks and string matching | `backend/server.js` create, user and project routes | M | Low |
| `react-error-boundary` (or a 25-line local class) | A failed lazy chunk or render error blanks the whole app | `src/App.jsx` around `<Suspense>` | S | Very low |
| `eslint-plugin-jsx-a11y` | No automated accessibility checks on forms, dialogs and tables | `eslint.config.js` | S | None at runtime |
| `@playwright/test` (dev only) | No end-to-end check of the main flows in a real browser | new `e2e/` folder | M | None at runtime |
| `@tanstack/react-query` (optional) | Each screen re-implements loading, error and refresh state for its fetches | `src/components/admin/*`, `src/records/*`, DC pages | L | Medium |

### `valibot`: one schema per request body

**Current pain.** Validation is written by hand in every route, and some routes decide
whether an error is a 400 by comparing the message text with a hard-coded list. In
`backend/server.js:1860` the `POST /api/{collection}` handler lists 17 exact error
messages; a new validation message that is not added to that list turns a user
mistake into a 500 response. Similar hand-written checks are in `validateAccount`
(`backend/server.js:689`) and `normalizeProjectPayload` (`backend/server.js:587`).

**What it adds.** Valibot is a schema library made of small functions, so only the
validators used end up in memory (a few kB). A schema describes the body once and
returns typed issues instead of thrown strings:

```js sketch (not in the code base)
import * as v from "valibot";
const TrRequest = v.object({
  project: v.pipe(v.string(), v.trim(), v.minLength(1, "Project is required")),
  location: v.pipe(v.string(), v.trim(), v.minLength(1, "Location is required")),
  testAge: v.picklist(["7 Days", "28 Days"], "Test Age must be 7 Days or 28 Days"),
});
const result = v.safeParse(TrRequest, req.body);
if (!result.success) return res.status(400).json({ error: result.issues[0].message });
```

**Costs.** One backend-only dependency, no bundle impact unless the frontend reuses
the schemas. Migration can be route by route.

**When not to.** If the team prefers zero dependencies, the same benefit comes from a
local `class ValidationError extends Error { statusCode = 400 }` thrown by all
validators, which removes the message list at `server.js:1860`. That fix is worth
doing either way.

### `react-error-boundary`: keep a broken screen from blanking the app

**Current pain.** `src/App.jsx:94` wraps all lazy routes in one `<Suspense>` with no
error boundary, and none exists elsewhere in `src/`. After the office server is
updated (`npm run build` replaces the hashed chunk files), a user with the old page
open who navigates to a screen not loaded yet gets a failed dynamic import; React then
unmounts the whole tree and shows an empty page with no message.

**What it adds.** An `<ErrorBoundary fallbackRender={...}>` around the `<Suspense>`
that shows "This page could not load. Reload" and a button calling
`window.location.reload()`. The package is about 1 kB.

**When not to.** React's error boundary is a class component; writing it locally
(`componentDidCatch` plus `getDerivedStateFromError`, about 25 lines) avoids the
dependency entirely and fits the project's minimal-dependency rule just as well.

### `eslint-plugin-jsx-a11y`: catch accessibility slips while linting

**Current pain.** The app has many custom dialogs, comboboxes and icon buttons
(`src/records/combobox.jsx`, `src/components/SearchableInput.jsx`,
`src/components/admin/TemplateDialogs.jsx`). Their keyboard and label behaviour is
checked by hand only.

**What it adds.** Rules such as `label-has-associated-control`,
`no-static-element-interactions` and `click-events-have-key-events`, enabled with one
more entry in the `extends` list of `eslint.config.js`. Development only; nothing
ships to the browser.

**When not to.** If the team does not plan to fix the existing 62 lint problems
first, adding more rules only adds noise. Clean the current output, then add this.

### `@playwright/test`: a few end-to-end smoke tests

**Current pain.** `backend/test/integration.test.js` tests the API well, but nothing
checks that the screens still work together: sign in, create an IR, see it in the DC
queue, download the Word file. These flows break across the frontend and backend at
once (for example the serial-number preview conflict, `server.js:1733-1740`).

**What it adds.** A test runner that drives Chromium against `npm start` with a
throwaway `DATABASE_FILE`, the same pattern the integration test already uses.

**Costs.** A large development download (the browser binaries, around 150 MB),
installed once; it runs offline afterwards. Tests in a real browser are slower, so
keep them to five or six smoke flows.

**When not to.** On a machine where the browsers cannot be installed, or if no one
will run the tests before a release.

### `@tanstack/react-query` (optional): shared loading and caching of API data

**Current pain.** 18 production files call `fetch` directly, each with its own
loading, error and refresh state. There are at least three slightly different JSON
helpers: `readJson` in `src/components/admin/templateApi.js:4`, another `readJson` in
`src/components/dc/DcRequestForm.jsx:14`, and `requestJson` with an 8-second timeout
in `src/components/admin/DashboardTab.jsx:5`. Under `React.StrictMode` every loader
runs twice in development.

**What it adds.** `useQuery(["dc-queue", filters], fetcher)` gives caching,
de-duplication, background refresh and one place for error handling. About 13 kB
gzipped.

**Costs.** A new mental model for the team and a migration of every screen to get the
full benefit. **When not to.** If the goal is only consistency, a single local
`apiFetch(path, options)` helper in `src/` that every screen uses solves most of the
duplication with no dependency. Start there; adopt React Query only if caching
between screens becomes a real need.

### Considered and not recommended

| Library | Why not here |
|---|---|
| Express or Fastify | `backend/http-app.js` already covers the needed features in about 300 lines with explicit body-size limits; a framework would add many dependencies for little gain. |
| An ORM (Prisma, Drizzle, Kysely) | Documents are JSON blobs in one `items` table; an ORM adds a build step and native binaries (Prisma) without matching the data model. |
| `docxtemplater`, `docx`, `exceljs`, SheetJS | `backend/office-zip.js` and `backend/word.js` already handle the templates, including merging checklist documents; a library would mean rewriting working, tested export code. SheetJS's npm package (`xlsx`) is also no longer updated there. |
| `dotenv` | `backend/env.js` does the same and adds the per-instance `ENV_FILE` rule. |
| Vitest or Jest | `node:test` already runs all 17 test files with no configuration. |
| A UI component kit (MUI, Chakra) | Conflicts with the custom direction-C design system and adds a large bundle. |
| Any hosted service (Sentry, analytics, Google Fonts) | Breaks the offline-first rule. |
