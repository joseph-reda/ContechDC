---
title: App Shell, Routing and Session
kind: frontend
project: ContechDC
summary: How the React app starts, loads the office configuration, checks the session, guards routes by role, animates page changes, shows notifications and renders the shared header.
files: [src/main.jsx, src/App.jsx, src/config.js, src/components/ProtectedRoute.jsx, src/components/RouteTransition.jsx, src/components/AppLoading.jsx, src/components/InstanceConfigProvider.jsx, src/components/instanceContext.js, src/components/AppHeader.jsx, src/components/BrandMark.jsx, src/components/InstanceBadge.jsx, src/components/Feedback.jsx, src/utils/session.js, src/utils/storage.js, src/utils/basePath.js, src/utils/instanceConfig.js]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| every route (shell) | everyone | `src/App.jsx` | 328 | `GET /api/session` |
| (before any route) | everyone | `src/components/InstanceConfigProvider.jsx` | 60 | `GET /api/config`, `GET /api/config/logo` (as an image) |
| Logout button | every signed-in user | `src/utils/session.js` | 49 | `POST /api/logout` |

The shell is everything that wraps a screen: the entry point, the office (instance)
configuration, the session check, the route table and role guard, the route-change
loading screen, the notification stack and the sticky header that every signed-in page
renders. The screens themselves are explained in their own PDFs.

## What the user sees and does

- **First load.** A full-screen loading card ("Preparing the workspace") while the
  office configuration and, for a returning user, the session are checked.
- **Server down.** If `GET /api/config` fails on first load, a blocking panel says
  "The workspace server is not answering" with a **Try again** button. No page is
  shown, because the storage namespace and document prefix are still unknown.
- **Not signed in.** Any protected route redirects to `/login`.
- **Wrong role.** A user who opens a route not meant for their role is redirected to
  their own home (admin to `/admin`, document controller to `/dc/ir`, engineer and head
  to `/engineer`).
- **Moving between pages.** Clicking a link to another path shows a short (350 ms)
  version of the loading card, then the new page opens. Back and Forward are instant.
- **Notifications.** Pages call `notify()`; toasts stack in a corner and disappear after
  7 s (success, info) or 10 s (error, warning).
- **Header.** A sticky bar with the logo, the office name badge, the navigation for the
  user's role, the user's name and department, optional page actions and **Logout**.

## Diagrams

```mermaid Provider and component tree, from the DOM root to a page
flowchart TD
  main["main.jsx: installSessionGuards, createRoot"] --> strict["React.StrictMode"]
  strict --> router["BrowserRouter basename=BASE"]
  router --> icp["InstanceConfigProvider (GET /api/config)"]
  icp --> app["App (session check)"]
  app --> rtp["RouteTransitionProvider"]
  rtp --> fbp["FeedbackProvider"]
  fbp --> susp["Suspense fallback=AppLoading"]
  susp --> routes["Routes"]
  routes --> guard["ProtectedRoute allowedRoles"]
  guard --> page["Lazy page (EngineerPage, RecordsWorkspace, ...)"]
  page --> header["AppHeader"]
  header --> badge["InstanceBadge and BrandLogo"]
  badge --> mark["BrandMark (fallback logo)"]
```

```mermaid Start-up sequence for a returning user
sequenceDiagram
  participant B as Browser
  participant M as main.jsx
  participant P as InstanceConfigProvider
  participant A as App
  participant S as Server
  B->>M: load bundle
  M->>M: installSessionGuards()
  M->>P: render
  P->>S: GET /api/config
  S-->>P: instanceName, docPrefix, storageNamespace, features, documentTypes
  P->>P: setCoverPrefix, setStorageNamespace, document.title
  P->>A: render children
  A->>A: readStoredUser() from namespaced localStorage
  A->>S: GET /api/session (cookie)
  alt session valid
    S-->>A: user
    A->>A: storeUser, setUser
  else 401
    A->>A: removeStored user, setUser null
  end
  A->>B: render Routes
```

```mermaid ProtectedRoute decision on every render
flowchart TD
  start["ProtectedRoute renders"] --> first{"first render?"}
  first -- yes --> spin["show Checking authentication"]
  first -- no --> hasUser{"stored user?"}
  hasUser -- no --> login["Navigate to /login"]
  hasUser -- yes --> roleOk{"role in allowedRoles<br/>or list empty?"}
  roleOk -- no --> home["Navigate to role home<br/>or clear and /login"]
  roleOk -- yes --> idle{"last_activity older<br/>than 24 h?"}
  idle -- yes --> expire["clear user, Navigate to /login"]
  idle -- no --> touch["write last_activity, render children"]
```

```mermaid Route-change screen: a link click that changes the path
sequenceDiagram
  participant U as User
  participant D as document click listener
  participant G as go()
  participant R as React Router
  U->>D: click a href
  D->>D: skip modified clicks, new tabs, downloads, api links
  D->>G: go(path)
  G->>G: same path or reduced motion, navigate now
  G->>G: else setActive(true), start 350 ms timer
  G->>R: navigate(latest target) after 350 ms
  R-->>G: location changes, finish() hides the screen
```

## How it works

1. **Entry (`src/main.jsx`).** `installSessionGuards()` adds two window listeners, then
   React mounts `<App>` inside `StrictMode`, `BrowserRouter` (with `basename` set to the
   Vite base path so a demo build under `/contechdc/` works) and
   `InstanceConfigProvider`.
2. **Office configuration first.** `InstanceConfigProvider` fetches `GET /api/config`
   (`cache: "no-store"`), normalises it with `normalizeInstanceConfig`, and before
   rendering anything sets three module-level values: the document cover prefix
   (`setCoverPrefix`), the localStorage namespace (`setStorageNamespace`) and the tab
   title (`documentTitle`). Only then does it render `App`. This ordering matters: `App`
   reads the stored user, and the storage key depends on the namespace.
3. **Session check (`App`).** On mount `App` records `system_start_time` once, reads the
   stored user, and if there is one, confirms it with `GET /api/session`. A valid
   answer refreshes the stored user; any failure removes it. While this runs the whole
   app shows `AppLoading`.
4. **Routes.** Every page is `lazy()`-loaded, so each screen is its own chunk;
   `Suspense` shows `AppLoading` while a chunk downloads. Protected routes wrap the
   page in `ProtectedRoute allowedRoles={[...]}` (table below).
5. **Role guard.** `ProtectedRoute` reads the user from localStorage *on every render*,
   so a logout in another tab is respected immediately. It also enforces a 24-hour
   inactivity limit on the client using the `last_activity` key, which it refreshes on
   each render. The server still checks the session cookie on every API call; the
   client guard only decides what to show.
6. **Navigation.** `RouteTransitionProvider` intercepts same-origin link clicks in the
   capture phase and routes them through `go()`, which holds the short loading screen
   for `ROUTE_TRANSITION_MS` (350 ms) before calling `navigate`. Pages that navigate
   in code can call `useRouteTransition().go(to, options)`.
7. **Notifications.** `FeedbackProvider` keeps a small list of toasts and exposes
   `notify` and `dismiss` through `useNotifications()`.
8. **Header.** Each signed-in page renders `AppHeader` itself (it is not in `App`). The
   header picks the DC or engineer navigation from `src/utils/dcNav.js`, hides the
   pages of document types the office turned off, and offers Logout.
9. **Logout.** `logout()` clears the namespaced `user` and `last_activity`, posts
   `/api/logout` with `keepalive`, and replaces the history entry with `/login`, so
   Back cannot return to the protected page.

### Route table (`src/App.jsx:99-322`)

| Path | Roles | Renders |
|---|---|---|
| `/login` | public | `LoginVariantC`, the live direction-C sign-in (see the Login Screens PDF) |
| `/design`, `/design/a` … `/design/d`, `/design/b/engineer`, `/design/c/engineer`, `/design/admin/a` … `/c` | public | design-exploration variants (not production) |
| `/design/c/records`, `/design/c/queue`, `/design/c/archive`, `/design/c/reports` | as the live routes | `RecordsWorkspace` / `ReportsPage` previews |
| `/admin` | admin | `SuperAdminPanel` with `onLogout` |
| `/engineer` | engineer, head | `EngineerPage` |
| `/engineer/tr` | engineer, head | redirect to `/engineer-records` |
| `/engineer-records` | engineer, head | `RecordsWorkspace mode="mine"` |
| `/engineer/reports` | engineer, head | `ReportsPage` |
| `/dc` | dc, admin | redirect to `/dc/all` |
| `/dc/all` | dc, admin | `RecordsWorkspace mode="queue"` |
| `/dc/ir`, `/dc/cpr`, `/dc/tr` | dc, admin | `DcIrPage`, `DcCprPage`, `DcTrPage` |
| `/dc/revision` | dc, admin | `RecordsWorkspace mode="revision"` |
| `/dc/reports` | dc, admin | `ReportsPage` |
| `/dc-archive` | dc, admin | `RecordsWorkspace mode="archive"` |
| `/` and `*` | any signed-in user | admin: `SuperAdminPanel`; dc: redirect to `/dc/all`; engineer or head: `EngineerPage`; otherwise `LoginPage` |

The shop-drawings route `/dc/shopdrawings` and the old admin routes (`/admin-old/*`) are
commented out in the source (`src/App.jsx:139-175`, `228-237`).

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `GET /api/config` | `InstanceConfigProvider` `load` | office values, once per page load and after Admin saves settings | none | prefix, storage namespace, title, feature and document-type switches, logo URL |
| `GET /api/config/logo?v=…` | `BrandLogo` (as `<img src>`) | the office's uploaded logo | none | header logo |
| `GET /api/session` | `App` mount effect | confirm the stored user still has a valid cookie session | none | refresh stored user, or clear it |
| `POST /api/logout` | `logout()` in `src/utils/session.js` | delete the server session and clear the cookie | none | ignored |

## Files

| File | Lines | Role |
|---|---|---|
| `src/main.jsx` | 23 | Entry: session guards, router with base path, providers. |
| `src/App.jsx` | 328 | Session check, lazy pages, route table. |
| `src/config.js` | 3 | `API_URL`: `VITE_API_URL` or `/api`. |
| `src/components/ProtectedRoute.jsx` | 63 | Client-side role and inactivity guard. |
| `src/components/RouteTransition.jsx` | 113 | Route-change screen and link interception. |
| `src/components/AppLoading.jsx` | 28 | Full-screen loading card (also the `quick` variant). |
| `src/components/InstanceConfigProvider.jsx` | 60 | Loads `GET /api/config`, blocks rendering until known. |
| `src/components/instanceContext.js` | 29 | Contexts and hooks for reading the office configuration. |
| `src/components/AppHeader.jsx` | 89 | Shared sticky header and role navigation. |
| `src/components/BrandMark.jsx` | 26 | Built-in SVG logo with fixed direction-C colours. |
| `src/components/InstanceBadge.jsx` | 24 | Office-name badge and office logo (or built-in mark). |
| `src/components/Feedback.jsx` | 60 | Toast notifications and a small inline loading indicator. |
| `src/utils/session.js` | 49 | Logout and Back-button guards. |
| `src/utils/storage.js` | 64 | Namespaced localStorage helpers. |
| `src/utils/basePath.js` | 20 | Base-path helpers for builds served under a sub-path. |
| `src/utils/instanceConfig.js` | 52 | Normalising and reading the office configuration. |

## Functions reference {.page-break}

#### src/main.jsx

The module has no functions. At import time it calls `installSessionGuards()`
(`src/main.jsx:10`) and renders the provider tree (`src/main.jsx:15-23`).
`BrowserRouter` gets `basename={BASE || undefined}`, so the router ignores the
sub-path prefix of a demo build.

#### src/config.js

`API_URL` (`src/config.js:3`) is `import.meta.env.VITE_API_URL` or `"/api"`. In
development Vite proxies `/api` to the Node server; in production Node serves both.

#### src/App.jsx

### `App()`
`src/App.jsx:45` · React component · default export · calls `GET /api/session`

The root component under the instance provider. It owns a `user` state (`undefined`
until checked) and a `loading` flag, and renders the whole route table.

On mount (`src/App.jsx:49-72`) it stores `system_start_time` the first time the app ever
runs in this browser, then reads the stored user. With no stored user it finishes at
once with `user = null`. Otherwise it calls `GET /api/session`; a 2xx refreshes both the
stored copy and the state, anything else removes the stored user.

```jsx src/App.jsx:60-71
fetch(`${API_URL}/session`, { credentials: "include" })
    .then(async (response) => {
        if (!response.ok) throw new Error("Session expired");
        const data = await response.json();
        storeUser(data.user);
        setUser(data.user);
    })
    .catch(() => {
        removeStored("user");
        setUser(null);
    })
    .finally(() => setLoading(false));
```

**Returns:** `AppLoading` while checking, then `RouteTransitionProvider` >
`FeedbackProvider` > `Suspense` > `Routes`.
**Side effects:** localStorage writes, one network call.
**Called by:** `src/main.jsx`. **Calls:** `getStored`, `setStored`, `readStoredUser`,
`storeUser`, `removeStored`, `logout` (imported as `endSession`).

The `user` state is only read by the `/` and `*` routes, to choose the role home. All
other routes rely on `ProtectedRoute`, which reads localStorage directly. So there are
two sources of truth for "who is signed in"; see Notes.

**Inner functions of `App`**

| Function | Line | What it does |
|---|---|---|
| `handleLogout` | 79 | Clears the `user` state and calls `endSession()` (`logout` from `src/utils/session.js`). Passed to `SuperAdminPanel` as `onLogout` on `/admin`. |
| `handleLogin` | 85 | Stores the user and sets the state. Passed to the fallback `LoginPage` as `setUser`. |

#### src/components/ProtectedRoute.jsx

### `ProtectedRoute({ children, allowedRoles })`
`src/components/ProtectedRoute.jsx:6` · React component · default export · reads localStorage

| Prop | Type | Meaning |
|---|---|---|
| `children` | node | the page to show when access is allowed |
| `allowedRoles` | string[] | roles that may see the page; empty means any signed-in user |

Client-side guard around every protected route. On the very first render it shows a
"Checking authentication..." spinner, which disappears after the mount effect sets
`loading` to false (in practice one frame). After that, on every render, it:

1. Redirects to `/login` when there is no stored user.
2. When the role is not allowed, redirects to the role's home: `/admin`, `/dc/ir`,
   `/engineer`; an unknown role clears the stored user and goes to `/login`.
3. Expires the client session when `last_activity` is more than 24 hours old.
4. Writes the current time to `last_activity` and renders `children`.

```jsx src/components/ProtectedRoute.jsx:47-60
const lastActivity = getStored("last_activity");
const currentTime = Date.now();
const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

if (lastActivity && (currentTime - parseInt(lastActivity)) > TWENTY_FOUR_HOURS) {
    removeStored("user");
    removeStored("last_activity");
    return <Navigate to="/login" replace />;
}

setStored("last_activity", currentTime.toString());
```

"Activity" here means "a protected route rendered", not user input. The write happens
during render, which React does not expect of a component (see Notes).

**Returns:** a `Navigate` element or `children`.
**Called by:** `App` routes. **Calls:** `readStoredUser`, `getStored`, `setStored`,
`removeStored`.

#### src/components/RouteTransition.jsx

### `useRouteTransition()`
`src/components/RouteTransition.jsx:15` · hook · exported

Returns the context value `{ go }`. Outside the provider, `go` is a no-op. Used by
`EngineerPage` to change pages in code with the same pacing as link clicks.

### `prefersReducedMotion()`
`src/components/RouteTransition.jsx:19` · function · not exported

True when the browser reports `prefers-reduced-motion: reduce`. Guarded for
environments without `window` or `matchMedia`.

### `RouteTransitionProvider({ children })`
`src/components/RouteTransition.jsx:29` · React component · exported · uses `useNavigate`, `useLocation`

Shows `AppLoading quick` for `ROUTE_TRANSITION_MS` (350 ms) before a page change.
It keeps the current path, the latest requested target and two timers in refs.

- Navigations to the **same path** (query, hash, filters) and all navigations under
  **reduced motion** happen at once.
- When several links are clicked quickly, the **latest click wins**: the target is
  replaced but the timer is not restarted.
- **Back and Forward** are never delayed: they change `location`, and the location
  effect calls `finish()`, which also cancels a pending jump.
- A **failsafe** (`ROUTE_TRANSITION_MS + 2500` ms) hides the screen if the route never
  changes.
- A document-level **capture-phase click listener** turns ordinary `<a href>` and
  `<Link>` clicks into `go()` calls. It ignores modified or non-left clicks, links with
  `target` other than `_self`, `download` links, `data-no-transition` links, hash,
  `mailto:`, `tel:`, `javascript:` links, other origins and anything under `/api`.

```jsx src/components/RouteTransition.jsx:89-101
const onClick = (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download") || "noTransition" in anchor.dataset) return;
  const href = anchor.getAttribute("href") || "";
  if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin || stripBase(url.pathname).startsWith("/api")) return;
  event.preventDefault();
  go(`${url.pathname}${url.search}${url.hash}`);
};
```

Only the address is known to this listener, so a `<Link>` that needs `state`,
`replace` or `reloadDocument` must opt out with `data-no-transition` or call `go()`.

**Inner functions of `RouteTransitionProvider`**

| Function | Line | What it does |
|---|---|---|
| `finish` | 38 | Clears both timers and the pending target, hides the screen. Also the unmount cleanup (line 52). |
| `go` | 54 | Navigates to another origin with `window.location.assign`; strips the base path; navigates at once for the same path or reduced motion; otherwise stores the target, shows the screen, arms the failsafe and (if not already armed) the 350 ms timer that calls `navigate`. |
| `onClick` | 89 | The capture-phase document click handler described above. |

#### src/components/AppLoading.jsx

### `AppLoading({ quick })`
`src/components/AppLoading.jsx:10` · React component · default export

| Prop | Type | Meaning |
|---|---|---|
| `quick` | boolean | the short variant held during a route change |

A full-screen `role="status"` card with a drawn "N" mark, the text "Preparing the
workspace" and a progress rail. Styles and animations live in
`src/components/app-loading.css`; animations are switched off under reduced motion. It
imports the Newsreader and Karla fonts so the loading screen already uses them.

#### src/components/InstanceConfigProvider.jsx

### `InstanceConfigProvider({ children })`
`src/components/InstanceConfigProvider.jsx:16` · React component · default export · calls `GET /api/config`

Loads the office configuration and holds every page until it is known.

1. `load()` fetches `GET /api/config`, normalises it, calls `setCoverPrefix` (when a
   prefix came back), `setStorageNamespace` and sets `document.title`, then stores the
   config in state.
2. On the first load a failure shows the "workspace server is not answering" panel with
   a **Try again** button.
3. `reload` (`load({ quiet: true })`) is exposed through `InstanceConfigReloadContext`.
   The Admin settings tab calls it after saving; a quiet reload keeps the page on
   failure and rethrows, so the caller can show the error.

```jsx src/components/InstanceConfigProvider.jsx:23-29
const response = await fetch(`${API_URL}/config`, { credentials: "include", cache: "no-store" });
if (!response.ok) throw new Error(`Configuration request failed (${response.status})`);
const loaded = normalizeInstanceConfig(await response.json());
if (loaded.docPrefix) setCoverPrefix(loaded.docPrefix);
setStorageNamespace(loaded.storageNamespace);
document.title = documentTitle(loaded);
setConfig(loaded);
```

`setCoverPrefix` throws for an invalid prefix; that throw is caught and treated as a
failed load.

**Returns:** the error panel, `AppLoading`, or the two context providers around
`children`.
**Called by:** `src/main.jsx`. **Calls:** `normalizeInstanceConfig`, `setCoverPrefix`,
`setStorageNamespace`, `documentTitle`.

**Inner functions of `InstanceConfigProvider`**

| Function | Line | What it does |
|---|---|---|
| `load` | 20 | Fetches and applies the configuration; `quiet` reloads rethrow instead of blocking the page. |
| `reload` | 37 | `load({ quiet: true })`, provided to the Admin settings tab. |

#### src/components/instanceContext.js

Two contexts: `InstanceConfigContext` (the normalised config, `null` outside the
provider) and `InstanceConfigReloadContext` (the reload function).

| Function | Line | What it does |
|---|---|---|
| `useInstanceConfig()` | 11 | Returns the config; throws when used outside `InstanceConfigProvider`. |
| `useFeature(name)` | 18 | `isFeatureOn(config, name)`: true when the office turned the `FEATURE_*` switch on (for example `"checklist"`). |
| `useDocumentType(type)` | 23 | `isDocumentTypeOn(config, type)`: true unless the office turned IR, CPR or TR off. |
| `useReloadInstanceConfig()` | 27 | Returns the reload function, used by `OfficeSettingsTab` after a save. |

#### src/components/AppHeader.jsx

### `AppHeader({ current, items, actions, onLogout, navLabel })`
`src/components/AppHeader.jsx:24` · React component · default export

| Prop | Type | Meaning |
|---|---|---|
| `current` | string | key of the active section (`"ir"`, `"report"`, `"records"`, …) |
| `items` | array | explicit nav list (Admin tabs); entries with `href` are links, with `onClick` buttons |
| `actions` | array | extra buttons before Logout, `{ label, onClick, ariaLabel }` |
| `onLogout` | function | replaces the default `logout()` (the admin screen asks first) |
| `navLabel` | string | accessible name of the `<nav>`; default `"Sections"` |

The single navigation bar of the app, sticky at the top. It reads the stored user once
(`useMemo` with no dependencies) and defaults the role to `"dc"`. Without `items` it
builds the list with `engineerNavItems(current)` for engineers and heads, or
`dcNavItems(current, documentTypes)` for everyone else, so DC pages of a switched-off
document type disappear. The logo links to `homeFor(role)`.

The current entry renders as a `<span aria-current="page">` (or a button with
`aria-current`), others as `<a>` links, which `RouteTransitionProvider` intercepts.

**Side effects:** an effect scrolls the nav sideways so the current entry is visible
when the list overflows (Admin has many tabs).
**Called by:** every signed-in page (`DcWorkspacePage`, `EngineerPage`,
`SuperAdminPanel`, `RecordsWorkspace`, `ReportsPage`, `DCShopDrawingsPage`).
**Calls:** `readStoredUser`, `dcNavItems`, `engineerNavItems`, `homeFor`,
`isEngineerRole`, `useInstanceConfig`, `logout`.

#### src/components/BrandMark.jsx

### `BrandMark({ size, className })`
`src/components/BrandMark.jsx:11` · React component · default export

The built-in Contech logo: a forest square, a paper "N" and an ochre rule, drawn as an
inline SVG with colours from `BRAND_COLORS` (`#24382c`, `#f7f0e1`, `#a96a1c`). Colours
are fixed in the SVG so the mark looks the same everywhere. `aria-hidden`, so the
surrounding link or text must carry the accessible name. Used by `BrandLogo` and by
`LoginPage`.

#### src/components/InstanceBadge.jsx

### `InstanceBadge({ className })`
`src/components/InstanceBadge.jsx:7` · React component · exported

Shows the office name (`instanceName`) as a small badge with a screen-reader prefix
"Instance:". Renders nothing when the office has no name. Styles in
`src/components/instance-badge.css`.

### `BrandLogo({ size })`
`src/components/InstanceBadge.jsx:19` · React component · exported

Shows the office's uploaded logo when `logoSource(config, API_URL)` returns an address
(the server sends `/api/config/logo?v=…`, rewritten under `API_URL`), otherwise the
built-in `BrandMark`. The image is decorative (`alt=""`).

#### src/components/Feedback.jsx

### `LoadingIndicator({ label, compact, inverse })`
`src/components/Feedback.jsx:1` · React component · exported

A small inline spinner with a text label (`role="status"`), used inside buttons and
forms (`DcRequestForm`, `DcWorkspacePage`). `compact` and `inverse` switch CSS
modifiers.

### `Notification({ value, onDismiss })`
`src/components/Feedback.jsx:10` · React component · exported

Renders one toast from `value.message` (or `value.text`). The type is `value.type`, or
`"error"` when `value.error` is set, otherwise `"success"`. Errors use `role="alert"`
and `aria-live="assertive"`; others use `status`/`polite`. The heading text is fixed per
type ("Action failed", "Please note", "Information", "Success"). Returns `null` with no
message.

### `FeedbackProvider({ children })`
`src/components/Feedback.jsx:34` · React component · exported

Holds the toast list and renders it after `children` in an
`app-notification-stack`. `notify(message, type = "success", duration)` creates an id,
drops an earlier toast with the same message and type, keeps at most two older toasts
(so three are visible), and schedules removal after `duration`, or 10 s for error and
warning, 7 s otherwise. A `duration` of 0 keeps the toast until dismissed. `notify`
returns the id.

```jsx src/components/Feedback.jsx:39-44
setNotifications((current) => [
  ...current.filter((item) => item.message !== message || item.type !== type).slice(-2),
  { id, message, type },
]);
const timeout = duration ?? (type === "error" || type === "warning" ? 10000 : 7000);
if (timeout > 0) window.setTimeout(() => dismiss(id), timeout);
```

**Inner functions of `FeedbackProvider`**

| Function | Line | What it does |
|---|---|---|
| `dismiss` | 36 | Removes one toast by id. |
| `notify` | 37 | Adds a toast with de-duplication, a cap of three and an auto-dismiss timer. |

### `useNotifications()`
`src/components/Feedback.jsx:56` · hook · exported

Returns `{ notify, dismiss }`; throws when used outside `FeedbackProvider`.

#### src/utils/session.js

### `clearLocalSession()`
`src/utils/session.js:12` · function · exported

Removes the namespaced `user` and `last_activity` keys (`LOCAL_KEYS`).

### `logout()`
`src/utils/session.js:21` · async function · exported · calls `POST /api/logout`

The single way to end a session. Clears local keys first (so no screen can still read
them), posts `/api/logout` with `keepalive: true` (errors ignored: the cookie expires on
its own), then `window.location.replace(withBase("/login"))` so the protected page is
not left in history. Used by `App` and `AppHeader`.

### `isPublicPath()`
`src/utils/session.js:31` · function · not exported

True for paths under `/login` or `/design`, except the four design previews that sit
behind `ProtectedRoute` (`PROTECTED_DESIGN_PATHS`). The base path is stripped first.

### `installSessionGuards()`
`src/utils/session.js:42` · function · exported

Adds two window listeners, called once from `src/main.jsx`:

- `pageshow`: a page restored from the back/forward cache (`event.persisted`) on a
  protected path with no stored user goes to `/login`.
- `storage`: when another tab removes the namespaced `user` key, this tab goes to
  `/login` unless it is on a public path.

#### src/utils/storage.js

Every key the frontend stores (`user`, `last_activity`, `system_start_time`; listed in
`STORED_KEYS`) is prefixed with the instance namespace, the session cookie name from
`GET /api/config`, for example `contech_session:user`. Two offices served under
sub-paths of one origin would otherwise share localStorage. The file is plain ESM so
`backend/test/instance-frontend.test.js` imports it under Node; every helper accepts an
optional `storage` argument for that purpose.

| Function | Line | What it does |
|---|---|---|
| `browserStorage(storage)` | 17 | Not exported. Returns the given storage, else `globalThis.localStorage`, else `null`. |
| `storageNamespace()` | 21 | Returns the current namespace (empty until the config is loaded). |
| `storageKey(name)` | 25 | `namespace:name`, or just `name` when no namespace is set. |
| `setStorageNamespace(value, storage)` | 29 | Sets the namespace. For the original deployment's namespace (`LEGACY_NAMESPACE`, `contech_session`) it moves old unprefixed keys under the prefix once, so signed-in people stay signed in after the upgrade. |
| `getStored(name, storage)` | 41 | Reads a namespaced key, `null` when missing. |
| `setStored(name, value, storage)` | 45 | Writes a namespaced key as a string. |
| `removeStored(name, storage)` | 49 | Removes a namespaced key. |
| `readStoredUser(storage)` | 54 | Parses the stored `user` JSON; `null` when missing or invalid. |
| `storeUser(user, storage)` | 62 | Saves the user as JSON. |

```js src/utils/storage.js:29-39
export function setStorageNamespace(value, storage) {
  namespace = String(value || "").trim();
  const store = browserStorage(storage);
  if (!store || namespace !== LEGACY_NAMESPACE) return;
  for (const name of STORED_KEYS) {
    const legacy = store.getItem(name);
    if (legacy === null) continue;
    if (store.getItem(storageKey(name)) === null) store.setItem(storageKey(name), legacy);
    store.removeItem(name);
  }
}
```

#### src/utils/basePath.js

The app normally runs at the site root; a build with Vite's `--base` (the public demo
at `/contechdc/`) serves everything under a prefix. `BASE` is `import.meta.env.BASE_URL`
without its trailing slash (empty at the root). `import.meta.env` is guarded because it
is undefined under plain Node.

| Function | Line | What it does |
|---|---|---|
| `withBase(path)` | 9 | Prefixes a path with `BASE` (adds a leading slash if missing). Used for full-page redirects such as `logout()`. |
| `stripBase(pathname)` | 14 | Removes `BASE` from a pathname (`BASE` alone becomes `/`); other paths are returned unchanged. |

`IS_DEMO` (line 20) is true when built with `VITE_DEMO`; only the sign-in variant C reads
it, to offer demo accounts.

#### src/utils/instanceConfig.js

Plain ESM (tested in `backend/test/instance-frontend.test.js`). `PRODUCT_NAME` is
`"Contech DC Dashboard"`; `OFFICE_DOCUMENT_TYPES` is `["IR", "CPR", "TR"]` (the same list
is declared again in `backend/office-settings.js:35`).

| Function | Line | What it does |
|---|---|---|
| `cleanText(value, fallback)` | 8 | Not exported. Trimmed string or the fallback. |
| `normalizeInstanceConfig(raw)` | 17 | Builds a frozen config: trimmed `instanceName`, uppercase `docPrefix` and `sdReferencePrefix`, `storageNamespace`, `logoUrl` or `null`, `features` with every value coerced to `=== true`, and `documentTypes` for IR, CPR, TR where a type the server does not mention counts as on. |
| `isFeatureOn(config, name)` | 32 | True only when the feature flag is `true`. |
| `isDocumentTypeOn(config, type)` | 37 | True unless the type is IR, CPR or TR and switched off; other types (SD) are always on. |
| `documentTitle(config, page)` | 44 | Tab title `"{office} · {page} · Contech DC Dashboard"`, skipping empty parts. |
| `logoSource(config, apiUrl)` | 49 | Rewrites a server `/api/...` logo address under the frontend's `API_URL`; `null` without a logo. |

## Notes and gotchas

- **Client guard is for display only.** `ProtectedRoute` trusts localStorage; the server
  re-checks the cookie on every API call. A user who edits the stored role sees a page
  shell but every API call still fails.
- **Two "signed-in" sources.** `App` keeps a `user` state from the start-up check;
  `ProtectedRoute` and `AppHeader` read localStorage. After a sign-in through
  `LoginVariantC` the page reloads fully, so both agree; a sign-in that only changes
  localStorage (for example in another tab) leaves `App`'s state stale until reload.
- **Wrong-role redirect for DC** goes to `/dc/ir`, while the DC home elsewhere is
  `/dc/all` (`DC_HOME` in `src/utils/dcNav.js`, `App` `/` route).
- **Inactivity limit** is 24 hours since a protected route last rendered, measured on
  the client only (`last_activity`).
- **Browser-storage keys:** `{namespace}:user`, `{namespace}:last_activity`,
  `{namespace}:system_start_time`. `system_start_time` is written once by `App` and not
  read in these files.
- **Links needing router state** must use `data-no-transition` or call
  `useRouteTransition().go(to, options)`, because the click interceptor only forwards
  the URL.
- **StrictMode** runs mount effects twice in development, so `GET /api/session` and
  `GET /api/config` appear twice in the dev network log.
- **The `/` route for admins** renders `SuperAdminPanel` without `onLogout`. The panel
  then logs out through its own fallback (`src/pages/SuperAdminPanel.jsx:87-95`: posts
  `/api/logout`, removes `user` but not `last_activity`, client-side `navigate`)
  instead of the shared `logout()`, which also replaces the history entry.
