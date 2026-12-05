---
title: Login Screens
kind: frontend
project: ContechDC
summary: The live direction-C sign-in screen at /login with its shared useLogin hook and public-demo accounts, and the older LoginPage that App still renders as a fallback at / and *.
files: [src/pages/LoginPage.jsx, src/pages/login-variants/LoginVariantC.jsx, src/pages/login-variants/use-login.js, src/pages/login-variants/demo-accounts.js]
---

## At a glance

| Route(s) | Who uses it | Main file | Lines | API endpoints called |
|---|---|---|---|---|
| `/login` (live), `/design/c` (design preview) | everyone who signs in | `src/pages/login-variants/LoginVariantC.jsx` | 170 | `POST /api/login` (through `useLogin`) |
| (hook) | `LoginVariantC`, and the design variants A, B, D | `src/pages/login-variants/use-login.js` | 94 | `POST /api/login` |
| (data) | `LoginVariantC` in demo builds | `src/pages/login-variants/demo-accounts.js` | 10 | none |
| `/` and `*` (fallback only) | a browser with a stored user that `App` does not recognise | `src/pages/LoginPage.jsx` | 137 | `POST /api/login` |

**Which route shows which screen:**

- **`/login` shows `LoginVariantC`** (`src/App.jsx:99-102`). This is the sign-in screen
  every user sees: every protected route redirects a signed-out visitor here, and
  `logout()` sends people here. It is also shown at `/design/c` as one of the design
  directions.
- **`/` and `*` can show `LoginPage`** (`src/App.jsx:284-322`), but only inside
  `ProtectedRoute`, which first redirects a signed-out visitor to `/login`. So
  `LoginPage` is a rarely reached fallback (see "When is LoginPage rendered?").

The live screen sits in `src/pages/login-variants/` because it began as one of four
design directions (A to D). Variants A, B and D remain design-only previews under
`/design/*` and are not covered here; they share the same `useLogin` hook.

## What the user sees and does

### The live sign-in (`LoginVariantC`, direction C "Field manual")

A sand-and-forest page in the direction-C look (Newsreader headings, Karla text):

- **Header:** the office logo (`BrandLogo`) and "Contech" linking to `/`, plus a tag with
  the office name (`InstanceBadge`) and "Document control".
- **Intro column:** the headline "The site register, kept in order.", a sentence on what
  the register holds, and three lines saying what engineers, document controllers and
  administrators do.
- **Sign-in panel:** Username and Password fields, a show/hide password toggle
  (`aria-pressed`), and the **Sign in** button ("Signing in…" while busy; the form has
  `aria-busy`).
- **Footer note:** "No account yet? An administrator creates one from Admin Mode."
- **Demo builds only** (`VITE_DEMO` set): instead of the note, a "Public demo" box lists
  three accounts (Administrator, Document controller, Engineer) as one-click sign-in
  buttons and shows their shared password. Opening `/login?as=dc` (or `admin`,
  `engineer`) signs in straight away.

States:

| State | What is shown |
|---|---|
| idle | empty form, username focused |
| validation error | "Enter your username and password to continue." |
| loading | disabled Sign in and demo buttons, "Signing in…" |
| wrong credentials (401) | "That username and password do not match an account." |
| other server error | the server's `error` text, or "Sign-in failed. Check the local server and try again." |
| unreadable reply | "The local server returned an unreadable response. Try again." |
| success | full page load of the role's home |

Typing in either field clears a shown error.

### The fallback (`LoginPage`)

An older two-column page in the earlier navy/cyan style (`login-*` classes in
`src/main.css` from line 264): a dark intro column with the Contech mark, the headline
"Clear control for every site document." and three numbered capability lines, and a
sign-in card with Username, Password, **Sign in**, an error box and an account note. It
has no password toggle and no demo box.

## Diagrams

```mermaid Which sign-in component a visitor meets
flowchart TD
  visit["Visitor opens a URL"] --> stored{"stored user?"}
  stored -- no --> toLogin["ProtectedRoute redirects to /login"]
  toLogin --> variantC["LoginVariantC with useLogin"]
  stored -- yes --> path{"path is / or unknown?"}
  path -- no --> page["the requested page"]
  path -- yes --> appUser{"App user state set<br/>with a known role?"}
  appUser -- yes --> home["role home page"]
  appUser -- no --> loginPage["LoginPage fallback"]
```

```mermaid Component tree of the live sign-in
flowchart TD
  route["Route /login"] --> c["LoginVariantC"]
  c --> hook["useLogin hook"]
  c --> logo["BrandLogo"]
  c --> badge["InstanceBadge"]
  c --> form["form lgc__form"]
  form --> fields["Username, Password, reveal toggle"]
  form --> submit["Sign in button"]
  form --> demo["Public demo box (IS_DEMO only)"]
  demo --> accounts["DEMO_ACCOUNTS"]
  logo --> mark["BrandMark fallback"]
```

```mermaid Signing in on /login
sequenceDiagram
  participant U as User
  participant C as LoginVariantC
  participant H as useLogin
  participant S as Server
  participant B as Browser
  U->>C: submit form or click a demo account
  C->>H: submit(event) or signInAs(username, password)
  H->>H: trim username, check both fields
  H->>S: POST /api/login with username and password
  S-->>H: 200 user and HttpOnly session cookie, or 401
  alt success
    H->>H: storeUser(user), setStored last_activity
    H->>B: window.location.assign(withBase(role home))
    B->>B: full reload, App checks GET /api/session
  else failure
    H->>H: setError(message)
  end
```

## How it works

### Live sign-in (`LoginVariantC` + `useLogin`)

1. **State lives in the hook.** `useLogin()` holds `form` (`username`, `password`),
   `error`, `loading` and `revealed` (password visible), and returns them with the
   actions `update`, `submit`, `signInAs` and `toggleReveal`. The component only renders.
2. **Typing** uses `update("username")` / `update("password")`, curried change handlers
   that set one field and clear any error.
3. **Submit** prevents the browser submit, trims the username and refuses empty values
   (the form has `noValidate`, so the browser's own bubbles do not appear).
4. **Request.** `POST /api/login` with JSON and `credentials: "include"`, so the browser
   keeps the session cookie the server sets. The body is read as text and then parsed,
   so an empty or HTML reply (for example a proxy error page while the API is down)
   becomes a readable message instead of a JSON exception.
5. **Success.** The returned user is stored (`storeUser`), `last_activity` is set to now,
   and the browser does a **full page load** of the role's home: admin `/admin`, dc `/dc`
   (which redirects to `/dc/all`), engineer and head `/engineer`; an unknown role goes to
   `/engineer`. `withBase` keeps the address inside a sub-path build. The full load makes
   `App` run its start-up session check again, so `App`'s state and localStorage agree.
6. **Demo auto sign-in.** In a demo build an effect reads `?as=` from the address once
   (guarded by the `autoSignIn` ref) and calls `signInAs` for the matching account.

The server side (`backend/server.js:782-790`) looks the user up by cleaned username,
verifies the password hash, creates a session row and an HttpOnly cookie, and answers
`{ user: publicUser(row) }`, or 401 `{ error: "Invalid username or password" }`.

### Fallback sign-in (`LoginPage`)

`LoginPage` keeps the same validation and request code in the component itself, but on
success it calls the `setUser` prop (`App`'s `handleLogin`) and moves on with a
client-side `navigate` instead of a full page load.

### When is `LoginPage` rendered?

`App` renders `LoginPage` in only two places, the `/` and `*` routes. Both are wrapped in
`ProtectedRoute` with no role list, so a stored user must already exist, otherwise the
guard redirects to `/login`. Inside, `LoginPage` is shown when:

1. `App`'s own `user` state is empty although localStorage holds a user. This appears to
   happen only when a user was stored after `App` mounted without a full reload, for
   example a sign-in in another tab followed by an in-app link to `/`.
2. The stored user has a role other than `admin`, `dc`, `engineer` or `head`.

## API calls

| Method + path | Called from | Purpose | Request body | Response used for |
|---|---|---|---|---|
| `POST /api/login` | `submit` in `useLogin` (live) | sign in and receive the session cookie | `{ username, password }` | `data.user` stored; role picks the home page; `data.error` shown on non-401 failures |
| `POST /api/login` | `handleSubmit` in `LoginPage` (fallback) | same | `{ username, password }` | `data.user` stored and passed to `App`; `data.error` shown on failure |

## Files

| File | Lines | Role |
|---|---|---|
| `src/pages/login-variants/LoginVariantC.jsx` | 170 | Live sign-in screen at `/login` (direction C), with demo accounts in demo builds. |
| `src/pages/login-variants/use-login.js` | 94 | Shared sign-in state and `POST /api/login` call for every login direction. |
| `src/pages/login-variants/demo-accounts.js` | 10 | The three public-demo accounts and their shared password. |
| `src/pages/LoginPage.jsx` | 137 | Older fallback sign-in page used by the `/` and `*` routes. |

Styles: `src/pages/login-variants/variant-c.css` (`lgc__*` classes) for the live screen,
`src/main.css` (`login-*`) for the fallback.

## Functions reference {.page-break}

#### src/pages/login-variants/LoginVariantC.jsx

### `LoginVariantC()`
`src/pages/login-variants/LoginVariantC.jsx:14` · React component · default export · uses `useLogin`, calls `POST /api/login` through it

No props. Renders the direction-C sign-in page described above and wires every control
to the `useLogin` hook. When `IS_DEMO` is true it replaces the account note with the
demo box and, on mount, signs in automatically for `?as=admin|dc|engineer`.

```jsx src/pages/login-variants/LoginVariantC.jsx:19-26
useEffect(() => {
  if (!IS_DEMO || autoSignIn.current) return;
  const key = new URLSearchParams(window.location.search).get("as");
  const account = DEMO_ACCOUNTS.find((entry) => entry.key === key);
  if (!account) return;
  autoSignIn.current = true;
  signInAs(account.username, DEMO_PASSWORD);
}, [signInAs]);
```

`signInAs` is a new function on every render, so this effect runs after every render;
the `autoSignIn` ref is what makes the automatic sign-in happen only once (it also
protects against StrictMode's double mount in development).

**Returns:** the page markup.
**Side effects:** through the hook: network call, localStorage writes, full page load.
**Called by:** `App` routes `/login` and `/design/c`. **Calls:** `useLogin`,
`BrandLogo`, `InstanceBadge`, `withBase`.

The demo buttons use unnamed inline handlers (`onClick={() => signInAs(...)}`,
line 144).

#### src/pages/login-variants/use-login.js

`HOME_BY_ROLE` (line 6) maps `admin` to `/admin`, `dc` to `/dc`, `engineer` and `head`
to `/engineer`.

### `useLogin()`
`src/pages/login-variants/use-login.js:19` · hook · exported · calls `POST /api/login`

Shared sign-in behaviour for every login direction, so each variant is a real, working
screen rather than a mock. Returns
`{ form, error, loading, revealed, update, submit, signInAs, toggleReveal }`.

```js src/pages/login-variants/use-login.js:60-72
if (!response.ok) {
  throw new Error(
    response.status === 401
      ? "That username and password do not match an account."
      : data.error || "Sign-in failed. Check the local server and try again."
  );
}

if (!data.user) throw new Error("The server did not return your account. Try again.");

storeUser(data.user);
setStored("last_activity", Date.now().toString());
window.location.assign(withBase(HOME_BY_ROLE[data.user.role] || "/engineer"));
```

A full navigation is used on success so the session cookie and the stored user are
picked up by a fresh `App`, which re-checks the session with `GET /api/session`.

**Side effects:** network call, writes the namespaced `user` and `last_activity` keys,
full page load. **Called by:** `LoginVariantC` (and the design variants A, B, D).
**Calls:** `storeUser`, `setStored`, `withBase`.

**Inner functions of `useLogin`**

| Function | Line | What it does |
|---|---|---|
| `update` | 25 | Curried change handler: `update(field)` returns an `onChange` that sets that field and clears a shown error. |
| `submit` | 31 | `submit(event, credentials)`: prevents the default submit if there is an event, uses `credentials` when given (demo buttons) or the form values, validates, posts `/api/login`, stores the user and loads the role home, or sets the error. Clears `loading` in `finally`. |
| `signInAs` | 88 | Fills the form with a demo account and calls `submit(null, { username, password })`. Returned inline from the hook. |
| `toggleReveal` | 92 | Flips `revealed`, which switches the password input between `password` and `text`. Returned inline from the hook. |

#### src/pages/login-variants/demo-accounts.js

No functions. `DEMO_PASSWORD` (line 4) is the shared password of the three accounts that
exist only in the public demo database, and `DEMO_ACCOUNTS` (line 6) lists them as
`{ key, role, username }`: `admin` / `admin.demo`, `dc` / `dc.demo`, `engineer` /
`engineer.demo`. The `key` is the value of `?as=` for automatic sign-in. The real
deployment has no such accounts.

#### src/pages/LoginPage.jsx

### `LoginPage({ setUser })`
`src/pages/LoginPage.jsx:7` · React component · default export · calls `POST /api/login`

| Prop | Type | Meaning |
|---|---|---|
| `setUser` | function | receives the signed-in user; `App` passes `handleLogin`, which stores it and updates `App`'s state |

Renders the fallback sign-in page and handles the submit with the same text-then-JSON
parsing as `useLogin`:

```jsx src/pages/LoginPage.jsx:44-57
const raw = await response.text();
let data = {};

try {
  data = raw ? JSON.parse(raw) : {};
} catch {
  throw new Error("The local server returned an invalid response. Please try again.");
}

if (!response.ok) {
  throw new Error(data.error || (raw ? "Unable to sign in." : "The local API did not return a response. Please check that the server is running and try again."));
}

if (!data.user) throw new Error("The local server did not return your account details.");
```

Reading the body as text first separates three failure kinds: the server's own error
message, a non-JSON body, and an empty body (API not running behind the proxy).

**Returns:** the page markup.
**Side effects:** network call, writes the namespaced `user` key, SPA navigation.
**Called by:** `App` (`/` and `*` routes). **Calls:** `storeUser`, `setUser`,
`useNavigate`, `BrandMark`.

**Inner functions of `LoginPage`**

| Function | Line | What it does |
|---|---|---|
| `updateField` | 13 | Sets one form field and clears a visible error. |
| `goToDashboard` | 18 | Navigates by role: admin `/admin`, dc `/dc/all`, head `/head`, anyone else `/engineer`. |
| `handleSubmit` | 25 | Validates, posts `/api/login`, interprets the reply, stores the user and redirects, or shows the error. |

## Notes and gotchas

- **Two implementations of one task.** The differences matter when debugging a
  sign-in report:

  | Aspect | `useLogin` (live, `/login`) | `LoginPage` (fallback) |
  |---|---|---|
  | After success | full page load `window.location.assign(withBase(...))` | SPA `navigate` |
  | `last_activity` | written at sign-in | not written (`ProtectedRoute` writes it on the next render) |
  | 401 message | fixed "That username and password do not match an account." | server text "Invalid username or password" |
  | DC home | `/dc` (redirects to `/dc/all`) | `/dc/all` |
  | Head's home | `/engineer` | `/head`, which is not a route; `*` then renders `EngineerPage` |
  | Password toggle, demo accounts | yes | no |

- **Credentials** never touch localStorage; only the user object returned by the server
  is stored. The session itself is the HttpOnly cookie set by the server
  (`backend/server.js:645`).
- **Demo builds.** `IS_DEMO` comes from `VITE_DEMO` at build time
  (`src/utils/basePath.js:20`). The demo password is in the source and therefore in the
  JavaScript bundle; that is intended for the public demo, whose accounts exist only in
  its synthetic database.
- **Brand link** on the live page points to `withBase("/")`; for a signed-out visitor
  that route redirects straight back to `/login`.
- **Accessibility:** errors use `role="alert"`; the reveal button has an `aria-label`
  that changes with its state and `aria-pressed`; decorative SVGs are `aria-hidden`.
