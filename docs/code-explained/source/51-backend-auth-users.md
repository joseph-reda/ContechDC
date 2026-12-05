---
title: Authentication, Sessions and Users
kind: backend
project: ContechDC
summary: How users log in, how the session cookie is created and checked on every request, what each role may do, and how administrators manage accounts.
files: [backend/server.js]
---

## At a glance

| Responsibility | Main file(s) | Lines | Depends on | Used by |
|---|---|---|---|---|
| Username cleaning | `backend/server.js` | 571–574 | none | login, user routes |
| Sessions, identity, role guards | `backend/server.js` | 630–683 | `node:crypto`, `db` (`sessions`, `users`) | every protected route |
| Account validation and insertion | `backend/server.js` | 685–738 | `hashPassword` from `db.js` | `POST /users` |
| Login, logout, session and user routes | `backend/server.js` | 782–857 | `verifyPassword`, `publicUser` from `db.js` | `LoginPage.jsx`, `src/utils/session.js`, Admin users tab |

Password hashing (`hashPassword`, `verifyPassword`), the shape returned to the browser (`publicUser`) and the first admin account (`ensureInitialAdmin`) live in `backend/db.js`. They are explained in *52 Database*. The HTTP layer (cookies, `req.get`) is in *50 Server Foundation*.

## Responsibilities

This part of `server.js` owns:

- **Identity.** It checks a username and password, issues a random session token, and stores only its SHA-256 hash in the `sessions` table.
- **Authentication on every request.** `requireAuth` finds the user behind the cookie, or behind an `Authorization: Bearer` header, and puts the current database row on `req.user`.
- **Coarse authorisation.** The `requireAdmin` and `requireDocumentControl` guards. Finer rules (engineer request types, department scoping) are checked inside the document and report routes (PDFs 54 and 56).
- **User administration.** List, create or update (one upsert route), and delete accounts.

It does not own password storage details (`db.js`) or the frontend's local copy of the user (`src/utils/session.js`).

## Diagrams

```mermaid Login, an authenticated request, and logout
sequenceDiagram
participant L as LoginPage.jsx
participant A as POST /api/login
participant D as SQLite
participant P as protected route
L->>A: username and password as JSON
A->>A: cleanUsername (trim, lower-case)
A->>D: SELECT user by username
A->>A: verifyPassword (scrypt, timing-safe)
alt unknown user or wrong password
A-->>L: 401 Invalid username or password
else valid
A->>D: delete expired sessions, insert token hash
A-->>L: Set-Cookie session token (HttpOnly, SameSite Lax, 7 days) and user JSON
L->>L: store user in localStorage, go to the role home page
end
L->>P: later request with the cookie
P->>D: requireAuth - currentUser joins sessions and users
P-->>L: 401 when the session is missing or expired, else the answer
L->>A: POST /api/logout
A->>D: delete the session row
A-->>L: clear cookie, success
```

```mermaid How a request is checked before it reaches a handler
flowchart TD
req["Request to /api/..."] --> pub{"Registered before<br/>api.use(requireAuth)?"}
pub -- "yes: health, config, login, logout" --> handler["Route handler"]
pub -- "no" --> auth["requireAuth<br/>cookie or Bearer token"]
auth -- "no valid session" --> r401["401 Authentication required"]
auth -- "ok, req.user set" --> guard{"Route guard"}
guard -- "requireAdmin, role is not admin" --> r403a["403 Administrator access required"]
guard -- "requireDocumentControl, not admin or dc" --> r403b["403 Document Controller access required"]
guard -- "passes" --> inner["Handler-level checks<br/>(request types, department scope)"]
inner --> handler
```

```mermaid Tables this module reads and writes
erDiagram
users ||--o{ sessions : "has"
users {
  string username PK
  string password_hash
  string fullname
  string phone
  string department
  string role
  json allowed_request_types
  string created_at
  string updated_at
}
sessions {
  string token_hash PK
  string username FK
  string expires_at
  string created_at
}
```

## Endpoints

| Method | Path | Roles allowed | What it does | Main validation / errors |
|---|---|---|---|---|
| POST | `/api/login` (`/login`) | public | Checks credentials, creates a session, sets the cookie, returns `{ user }`. | 401 `Invalid username or password` for an unknown user or a wrong password (same message for both) |
| POST | `/api/logout` (`/logout`) | public | Deletes the session row for the cookie (or Bearer token) and clears the cookie. | Always 200 `{ success: true }` |
| GET | `/api/session` (`/session`) | any signed-in user | Returns `{ user: publicUser(req.user) }`. The frontend uses it to confirm that the stored login is still valid. | 401 without a valid session |
| GET | `/api/users` (`/users`) | admin | All users, sorted by username (case-insensitive), as `publicUser` objects. | 401, 403 |
| POST | `/api/users` (`/users`) | admin | **Upsert.** Updates the account when the username exists, creates it otherwise (201). | 400 with the `validateAccount` message; 400 for a role outside `admin, dc, engineer, head` |
| DELETE | `/api/users/:username` (`/users/:username`) | admin | Deletes the account. Its sessions go with it (`ON DELETE CASCADE`). | 400 when deleting yourself; 404 when not found |

### Role permissions

The four roles are stored in `users.role`. A `CHECK` constraint in `db.js` limits it to these values. The table shows which guard lets each role through. Guards defined outside this section are named with the PDF that explains them.

| Capability (guard) | admin | dc | engineer | head |
|---|---|---|---|---|
| Public routes (health, config, logo, login, logout) | yes | yes | yes | yes |
| Any signed-in route (`requireAuth`): session, projects, locations, catalogs, own records | yes | yes | yes | yes |
| User, project, catalog, template, checklist and office-settings administration, system info (`requireAdmin`) | yes | no | no | no |
| DC queue, archive, copy, mark done, Word export, Excel files (`requireDocumentControl`) | yes | yes | no | no |
| Reports (`requireReportsAccess`, PDF 56) | yes, all records | yes, all records | own department only | own department only |
| Engineer records pages (`requireEngineerRecords`, PDF 56) | no | no | yes | yes |
| Create IR / CPR / SD / revision (`POST /irs` etc., PDF 54) | yes | yes | only types in `allowedRequestTypes` | yes |
| Create TR (PDF 54) | yes | yes | no | no |

`allowedRequestTypes` (`ir`, `cpr`, `sd`) is set only for engineers. For every other role it is stored as `[]` and ignored.

## How it works

1. **Login** (`server.js:782`). The username is cleaned (trimmed, lower-cased) and looked up. The `users.username` column is `COLLATE NOCASE` anyway. The password is checked with `verifyPassword` (scrypt with a random salt and a timing-safe compare, in `db.js`). An unknown user and a wrong password get the same 401 message.
2. **Session creation** (`createSession`, line 638). 32 random bytes become a base64url token. Only its SHA-256 hash is stored, with an expiry seven days ahead. Expired sessions of all users are deleted first. The raw token goes to the browser as an `HttpOnly`, `SameSite=Lax`, `Path=/` cookie named after the instance (`sessionCookieName()`). The cookie is `Secure` when the socket is TLS or `X-Forwarded-Proto` is `https`.
3. **Each request** (`requireAuth`, line 666). The token comes from `Authorization: Bearer ...` if present, otherwise from the cookie. It is hashed and joined to `users` while it has not expired. The **current** user row is put on `req.user`, so a role or department change takes effect on the user's next request, without a new login.
4. **Guards.** `requireAdmin` and `requireDocumentControl` look only at `req.user.role`. They rely on `requireAuth` having run first, which `api.use(requireAuth)` at line 801 guarantees for every route registered after it.
5. **Logout** (line 792). The session row is deleted, using the cookie token first and the Bearer token second. Then the cookie is cleared. The frontend (`src/utils/session.js`) clears its local copy first and replaces the history entry with `/login`.
6. **User upsert** (line 808). When the username exists, the stored values are merged with the request body, validated without requiring a password, and written back. A blank password keeps the old hash. When it does not exist, the body is validated with a role required, and `insertUser` creates the account.

## Functions reference {.page-break}

#### backend/server.js

### `cleanUsername(value)`
`backend/server.js:571` · function · internal

Turns any value into a trimmed, lower-case string (`""` for null). Every username that comes from a request goes through it: login, user validation, insertion and the delete route. So `Ahmed ` and `ahmed` are the same account.

### `getInitials(value)`
`backend/server.js:630` · function · internal

Builds an abbreviation from the first letter of each word, upper-cased and cut to 20 characters. It returns `X` when nothing is left. Despite its place among the account helpers, its only caller is `normalizeStringCatalog` (line 624). There it fills in a missing `abbr` for catalog entries with a title.

### `tokenHash(token)`
`backend/server.js:634` · function · internal

SHA-256 of the session token, as hex. Only this hash is stored. A leaked copy of the database does not give usable session cookies. The tokens are 256 bits of randomness, so a fast unsalted hash is appropriate here, unlike passwords.

### `createSession(username, req, res)`
`backend/server.js:638` · function · internal · writes `sessions`

Creates a seven-day session and sets the cookie.

| Parameter | Type | Meaning |
|---|---|---|
| `username` | string | The stored username of the user who logged in. |
| `req` | request | Used to decide whether the cookie is `Secure`. |
| `res` | response | The `Set-Cookie` header is added to it. |

**Returns:** the raw token. The login route ignores it, because the cookie carries it.

**Side effects:**

- deletes every expired session, for all users;
- inserts the new session row;
- sets the cookie.

**Called by:** `POST /login`.

```js backend/server.js:639-650
const token = crypto.randomBytes(32).toString("base64url");
const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(timestamp());
db.prepare("INSERT INTO sessions (token_hash, username, expires_at, created_at) VALUES (?, ?, ?, ?)")
  .run(tokenHash(token), username, expires.toISOString(), timestamp());
res.cookie(sessionCookieName(), token, {
  httpOnly: true,
  sameSite: "lax",
  secure: Boolean(req.socket.encrypted || req.headers["x-forwarded-proto"] === "https"),
  expires,
  path: "/",
});
```

Things to notice:

- The expiry is fixed. It does not slide with activity.
- `expires_at` is compared as an ISO string, which sorts correctly because every timestamp is UTC with the same format.

### `currentUser(req)`
`backend/server.js:654` · function · internal · reads `sessions`, `users`

Finds the signed-in user. A Bearer token takes priority over the cookie. Returns the full `users` row, including `password_hash`, or `null`. Callers send only `publicUser(row)` to the browser. **Called by:** `requireAuth`.

### `requireAuth(req, res, next)`
`backend/server.js:666` · middleware

Answers `401 { error: "Authentication required" }` when there is no valid session. Otherwise it sets `req.user` and continues. It is mounted globally at line 801 and also listed explicitly on a few routes (`GET /session`, and the engineer routes at line 2352 onwards, where it runs twice, harmlessly).

### `requireAdmin(req, res, next)`
`backend/server.js:673` · middleware

`403 { error: "Administrator access required" }` unless `req.user.role === "admin"`. It guards every `/admin/*` route, the user routes, project changes, location rules and catalogs.

### `requireDocumentControl(req, res, next)`
`backend/server.js:678` · middleware

`403 { error: "Document Controller access required" }` unless the role is `admin` or `dc`. It guards the DC queue, `/{collection}/all`, mark-done, delete, archive, copy, the Word, checklist and reference exports, and the Excel files routes.

### `normalizePhone(value)`
`backend/server.js:685` · function · internal

Trims the phone number. The allowed characters are checked by `validateAccount`. No other normalisation is done (spaces and dashes are kept).

### `validateAccount(body, { passwordRequired, roleRequired })`
`backend/server.js:689` · function · internal

Checks an account payload. It returns an error message, or `null` when the payload is valid. It does not throw.

| Parameter | Type | Meaning |
|---|---|---|
| `body` | object | `username`, `password`, `phone`, `role`, `department`, `allowedRequestTypes` |
| `passwordRequired` | boolean | Default `true`. `false` for updates. |
| `roleRequired` | boolean | Default `false`. `true` for creation. |

Rules, in order:

| Field | Rule | Message |
|---|---|---|
| username | `^[a-z0-9._-]{3,40}$` after cleaning | Username must be 3-40 letters, numbers, dots, dashes or underscores |
| password | at least 6 characters when required, or whenever given | Password must be at least 6 characters |
| phone | at most 30 characters; digits, `+`, `(`, `)`, `-`, spaces | Phone number may contain only digits, spaces, +, -, and parentheses |
| role | required when `roleRequired`; one of `admin dc engineer head` | Role is required / Invalid role |
| department (engineers) | `canonicalDepartment(...)` must be in `ARCH Civil ELECT MECH SURV` | A valid department is required for engineers |
| request types (engineers) | at least one of `ir cpr sd` | At least one request type is required for engineers |

**Called by:** `POST /users` (both branches).

### `insertUser(body, forcedRole)`
`backend/server.js:713` · function · internal · writes `users`

Inserts a new account and returns the stored row.

- `fullname` is set to the username. The Admin form has no separate full name.
- The password is hashed with `hashPassword`.
- Engineers keep their department, upper-cased, and their filtered request types.
- Other roles get department `N/A` and `[]`.
- `forcedRole` overrides `body.role`. No caller in the current code passes it.

> **Note:** the department is stored as `String(body.department).trim().toUpperCase()`, not through `canonicalDepartment`. An engineer created with `ST` or `Civil` is stored as `ST` or `CIVIL`. `publicUser` canonicalises it to `Civil` when reading, so the API is consistent, but the raw column is not.

### `POST /login`
`backend/server.js:782` · route · public

Looks the user up by the cleaned username and verifies the password. On success it calls `createSession` and returns `{ user: publicUser(row) }`. The frontend (`src/pages/LoginPage.jsx`) stores that user and navigates by role: `/admin`, `/dc/all`, `/head` or `/engineer`.

### `POST /logout`
`backend/server.js:792` · route · public

Deletes the session matching the cookie or the Bearer token, clears the cookie with `Path=/`, and returns `{ success: true }`. It is public on purpose: an expired session can still log out cleanly.

### `GET /session`
`backend/server.js:799` · route · signed in

Returns the current user in its public shape. A 401 tells the frontend that the stored local user is stale.

### `GET /users`
`backend/server.js:803` · route · admin

Every account, sorted with `ORDER BY username COLLATE NOCASE`, mapped through `publicUser`. No password hashes are sent.

### `POST /users`
`backend/server.js:808` · route · admin · writes `users`

One route both creates and updates accounts.

- **Existing username:** builds `merged` from the public user, the request body and the requested role. Non-engineers get department `N/A` and no request types. It validates with `passwordRequired: false` and updates every column. The password hash changes only when a non-empty `password` is sent. Returns 200 `{ user }`.
- **New username:** validates with `roleRequired: true`, checks the role against `creatableRoles`, inserts through `insertUser`, and returns 201 `{ user }`.

```js backend/server.js:811-822
if (existing) {
  const requestedRole = String(req.body.role ?? existing.role).toLowerCase();
  const isEngineer = requestedRole === "engineer";
  const merged = {
    ...publicUser(existing),
    ...req.body,
    role: requestedRole,
    department: isEngineer ? (req.body.department ?? existing.department) : "N/A",
    allowedRequestTypes: isEngineer
      ? (req.body.allowedRequestTypes ?? publicUser(existing).allowedRequestTypes)
      : [],
  };
```

There are consequences worth knowing:

- A "create" with a username that already exists silently edits that account instead of failing.
- Changing a password or role does **not** end the user's existing sessions. A role change still takes effect at once, because `requireAuth` re-reads the row. A password reset after a suspected compromise leaves the old sessions valid for up to seven days.
- An admin can demote their own account, or the last remaining admin. Nothing prevents it.

### `DELETE /users/:username`
`backend/server.js:850` · route · admin · writes `users`

Refuses to delete the signed-in admin's own account (400). Otherwise it deletes the row (404 when there is none). `PRAGMA foreign_keys = ON` and `ON DELETE CASCADE` remove the user's sessions. Records the user created keep the username in their JSON `user` field.

## Notes and gotchas

- **No brute-force protection.** `POST /login` has no rate limit, delay or lockout. `verifyPassword` uses `scryptSync`, which blocks the event loop for every attempt, so a burst of login attempts also slows every other user.
- **Default admin.** On an empty database, `db.js` creates `admin` with the password `Admin@12345` unless `INITIAL_ADMIN_PASSWORD` is set. In production (`NODE_ENV=production`, set by `server-start.ps1`) the password is required.
- **CSRF.** The cookie is `SameSite=Lax`, so cross-site `POST`s do not carry it. Sites on the same host but another port are *same-site*, though, and the JSON parser does not require `Content-Type: application/json`. See the improvement notes.
- **Bearer tokens.** `currentUser` accepts `Authorization: Bearer <token>`, which is useful for scripts and tests. No route issues a token other than through the cookie.
- **Cookie per instance.** The cookie name comes from `SESSION_COOKIE_NAME`. Two offices on one host must use different names (PDF 50).
