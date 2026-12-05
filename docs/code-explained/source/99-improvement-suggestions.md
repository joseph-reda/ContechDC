---
title: Improvement Suggestions
kind: improvements
project: ContechDC
summary: A ranked, verified list of concrete changes to ContechDC's frontend and backend, from four bugs that can lose data or stop the server to maintainability and tooling work, each tied to the file and line it concerns.
files: []
---

## Summary

ContechDC has a solid core. The serial-number allocation runs inside one write transaction, and the next number is computed from both the stored counter and the highest existing serial. Shared rules such as `coverName` and serial ordering live in plain ESM files used by both frontend and backend. The integration tests boot the real app. The backend depends on almost nothing outside Node.

The main risks are elsewhere. They sit in a few routes that trust the request too much, in admin screens that save more (or less) than the admin intended, and in four very large files that are hard to change safely. Four findings are bugs that users can hit today:

- one request can stop the server;
- an admin can overwrite another account without noticing;
- saving one Survey catalog entry deletes the survey levels;
- consultant action C on a test request (TR) half-saves.

All four have small fixes.

Writers of the other sections in this pack collected about 230 notes. This document merges the duplicates and re-checks every P1 and P2 finding against the code. Line numbers refer to the code on branch `demo/public-subpath` at the time of writing.

| # | Priority | Area | Suggestion | Effort |
|---|---|---|---|---|
| 1 | [P1] | Security | Stop a malformed URL or cookie from crashing the server or failing every request | S |
| 2 | [P1] | Data integrity | Make "Create User" refuse an existing username instead of overwriting it | S |
| 3 | [P1] | Data integrity | Keep Survey `levels` when an admin saves a description catalog | S |
| 4 | [P1] | Data integrity | Refuse action C on TR records instead of saving it and failing with 500 | S |
| 5 | [P2] | Security | Add role checks to `/generate-word` and `/shopdrawings/generate-word`, and stop rendering the request body | S |
| 6 | [P2] | Security | Take `downloadedBy`, `updatedBy` and `irNo` from the server, not from the request body | S |
| 7 | [P2] | Security | Whitelist the fields accepted when a record is created | M |
| 8 | [P2] | Data integrity | Audit or soft-delete permanent record deletion | S |
| 9 | [P2] | Security | Limit login attempts, use async scrypt, retire the known default password | M |
| 10 | [P2] | Security | Revoke sessions on password change and protect the last admin | S |
| 11 | [P2] | Data integrity | Stop the Projects tab from lowering or overwriting serial counters | M |
| 12 | [P2] | Data integrity | Make project deletion case-insensitive like the rest of the project code | S |
| 13 | [P2] | Data integrity | Align the duplicate-serial rule between CLAUDE.md, the warning check and the priority key | M |
| 14 | [P2] | Data integrity | Freeze the document prefix per record so a prefix change does not renumber old covers | M |
| 15 | [P2] | Usability | Give the Excel register's date columns a date format | S |
| 16 | [P2] | Tooling | Declare `vite` in `devDependencies` | S |
| 17 | [P2] | Tooling | Make ESLint usable: fix the config, add a `lint` script, clear the 62 problems | M |
| 18 | [P2] | Reliability | Add an error boundary around the lazy routes | S |
| 19 | [P2] | Performance | Stop parsing every record of a collection on every request | L |
| 20 | [P2] | Usability | Show the server's error message instead of a fixed one, through one shared fetch helper | M |
| 21 | [P2] | Usability | Fix Data Setup editors that mangle floor names and drop unsaved edits | M |
| 22 | [P2] | Usability | Fix the admin DC tab's always-zero "Completed" card and confirm action C | S |
| 23 | [P2] | Maintainability | Move the live login screen out of the prototype folder and use one role-to-home map | M |
| 24 | [P2] | Usability | Engineer form: let surveyors type a level, and do not invent fake projects on error | S |
| 25 | [P2] | Maintainability | Split `server.js`, `DCModeTab.jsx`, `DataManagementTab.jsx` and `EngineerPage.jsx` | L |
| 26 | [P3] | Maintainability | Map validation errors by `statusCode`, not by a list of 17 message strings | S |
| 27 | [P3] | Data integrity | Use one serial width for `irNo` and the cover name | M |
| 28 | [P3] | Security | Remove the server folder path and unused fields from `GET /api/reports/summary` | S |
| 29 | [P3] | Reliability | Use `withTransaction` everywhere two writes belong together | M |
| 30 | [P3] | Maintainability | Define departments, labels and counter keys once | M |

```mermaid Where the 30 findings sit, by priority and area
flowchart LR
  p1["P1 fix soon: 4"]
  p2["P2 plan: 21"]
  p3["P3 nice to have: 5"]
  sec["Security: 7"]
  dat["Data integrity: 9"]
  usa["Usability: 5"]
  mnt["Maintainability: 4"]
  rel["Reliability: 2"]
  tool["Tooling: 2"]
  perf["Performance: 1"]
  p1 --> sec
  p1 --> dat
  p2 --> sec
  p2 --> dat
  p2 --> usa
  p2 --> mnt
  p2 --> rel
  p2 --> tool
  p2 --> perf
  p3 --> mnt
  p3 --> dat
  p3 --> sec
  p3 --> rel
```

## Quick wins

Each of these is a change of a few lines with a clear benefit. Most can ship with one integration test each.

- Wrap `decodeURIComponent` in `prepareRequest` and `cookieParser` in try/catch (finding 1).
- Add `requireDocumentControl` to `POST /api/generate-word` and `POST /api/shopdrawings/generate-word`. Only DC and admin screens call them (finding 5).
- Send `levels` back from `persistDescriptions`, and merge missing fields on the server (finding 3).
- Refuse action C with 400 when the record is not IR or CPR (finding 4).
- Drop `req.body.downloadedBy`, `req.body.updatedBy` and `req.body.irNo` from the mark-done and update-action routes (finding 6).
- Run `DELETE FROM sessions WHERE username = ?` when a password changes (finding 10).
- Add `"vite": "^7.3.1"` to `devDependencies`, and remove the unused `autoprefixer` (finding 16).
- Add `"lint": "eslint ."` and the `no-unused-vars` options `ignoreRestSiblings` and `argsIgnorePattern: "^_"` (finding 17).
- Delete about 400 lines of components that `DCModeTab.jsx` never renders (lines 82-485) (finding 25).
- Correct the documentation:
  - CLAUDE.md says duplicate serials are rejected, but they are allowed with a warning.
  - CLAUDE.md says counters are never lowered, but the admin can lower them.
  - CLAUDE.md does not list the `audit_log`, `word_templates` and `word_template_versions` tables.
  - README.md says the backend uses Express, which it does not.
- Return only `status` and `time` from the public `/api/health`. Today it also returns the number of user accounts (`backend/server.js:742-745`).
- Fix the typo "Penthiuse" in `FLOOR_OPTIONS` (`src/pages/EngineerPage.jsx:945`).

## Findings {.page-break}

### [P1] 1. A malformed URL or cookie crashes the server or breaks every request

**Where:** `backend/http-app.js:35`, `:103`, `:125`, `:283`   **Area:** Security   **Effort:** S

**What the code does now:** every request first goes through `prepareRequest`. It decodes the path directly inside the `http.createServer` listener, and nothing around it catches an error.

```js backend/http-app.js:33-36
function prepareRequest(req) {
  const parsed = new URL(req.url, "http://localhost");
  req.path = decodeURIComponent(parsed.pathname);
  req.query = Object.fromEntries(parsed.searchParams.entries());
```

```js backend/http-app.js:101-104
listen(port, host, callback) {
  const server = http.createServer((req, res) => {
    prepareRequest(req);
    prepareResponse(res);
```

`new URL` keeps an invalid escape such as `%E0%A4%A`, and `decodeURIComponent` then throws `URIError`. This was checked with Node. The server registers no `uncaughtException` handler, so the exception ends the process.

There are two smaller cases of the same problem:

- Route parameters are decoded a second time at `:125`, although `req.path` is already decoded. `/api/users/%25` therefore throws inside the router and becomes a 500, and `%2541` arrives as `A`.
- `cookieParser` (`:283`) decodes every cookie without a try. One malformed cookie therefore fails every API request from that browser with 500. Cookies ignore ports, so another app on the same host can set such a cookie.

**Why it matters:** anyone who can reach the server can stop it with one request. `server-start.ps1:48-58` restarts Node after 5 seconds, so the office is not down for good. But every request in flight is lost, including Word exports, and a simple loop keeps the server down. The cookie case locks one browser out until its cookies are cleared, and the error message gives no hint why.

**Suggested change:**

```js sketch for backend/http-app.js
function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return null; }
}
// prepareRequest: keep the raw pathname for matching, store the decoded one
req.rawPath = parsed.pathname;
req.path = safeDecode(parsed.pathname);   // null means "answer 400"
// listener: if (req.path === null) return res.status(400).json({ error: "Malformed URL" });
// router: match layer.regex against req.rawPath, decode each param once with safeDecode
// cookieParser: req.cookies[name] = safeDecode(raw) ?? raw;
```

Add integration tests for `GET /%E0`, `GET /api/users/%25` and a request with the cookie `x=%E0`. Each should get a 400 or a normal answer, and the server should still answer `/api/health` afterwards.

**Risk of the change:** low. Matching against the raw path changes how encoded slashes (`%2F`) inside a parameter behave. Today they are decoded before matching. Run the full `npm test`.

### [P1] 2. "Create User" silently overwrites an existing account, password included

**Where:** `backend/server.js:808-848`, `src/components/admin/UsersManagementTab.jsx:166-196`   **Area:** Data integrity   **Effort:** S

**What the code does now:** `POST /api/users` is an upsert. When the username exists, it merges the request body into the stored account and writes role, department, allowed request types, phone and (when one is sent) a new password hash.

```js backend/server.js:808-811
api.post("/users", requireAdmin, (req, res) => {
  const username = cleanUsername(req.body.username);
  const existing = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (existing) {
```

The Users tab uses the same request for both "create" and "edit". It reports success based on its own state, not on what the server did.

```jsx src/components/admin/UsersManagementTab.jsx:183-193
const response = await fetch(`${API_URL}/users`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(userData),
});
...
showToast(editingUser ? "User updated successfully" : "User created successfully");
```

**Why it matters:** suppose an admin creates "ahmed" for a new engineer, and an "ahmed" already exists. The existing person's role, discipline and password are replaced. The admin sees "User created successfully". The original user is locked out, or gets another role, and nothing records it.

**Suggested change:**

- Split the route in two:
  - `POST /api/users` only creates, and answers 409 "Username already exists".
  - `PUT /api/users/:username` only updates, and answers 404 when the user is missing.
- In the tab, send `PUT` when `editingUser` is set.
- Add integration tests: creating a duplicate answers 409 and leaves the stored password hash unchanged, and updating a missing user answers 404.

**Risk of the change:** any other client that relies on the upsert would break. Search shows only `UsersManagementTab.jsx` posts to `/users`.

### [P1] 3. Saving a description catalog erases the Survey levels

**Where:** `src/components/admin/DataManagementTab.jsx:432-451`, `backend/server.js:1296-1306`, `:608-617`, `:146-151`   **Area:** Data integrity   **Effort:** S

**What the code does now:** the Data Setup tab sends only `base` and `floors`:

```jsx src/components/admin/DataManagementTab.jsx:439-446
const requestData = {
  department: descriptions.department,
  descriptions: {
    base: descriptions.base.filter(item => item.trim() !== ""),
    floors: descriptions.floors.filter(item => item.trim() !== ""),
  },
  type: descriptions.type,
};
```

The server replaces the whole department entry. `normalizeCatalogObject` fills every field it does not receive with `[]`:

```js backend/server.js:1301
values[department] = normalizeCatalogObject(req.body.descriptions, "Descriptions", ["base", "floors", "levels"]);
```

```js backend/server.js:611-612
for (const field of fields) {
  const values = value[field] ?? [];
```

The default Survey entries carry `levels: ["FFL", "SSL", "TOS", "TOC"]` (`:146-151`). The engineer form fills its Level dropdown from `data.levels` (`src/pages/EngineerPage.jsx:403`).

**Why it matters:** an admin adds one floor, or one description, to Survey. That deletes the survey levels for every engineer of the office, in the IR catalog or the TR catalog. No screen can edit levels, so the admin cannot put them back. Surveyors then find an empty Level list.

**Suggested change:**

- Server: merge with the stored entry: `values[department] = { ...stored, ...normalized }`, where `normalized` holds only the fields present in the body.
- Client: keep `levels` in `editingDescriptions` and send it back.
- Later: add a small levels editor.
- Test: save the Survey entry without `levels`, then `GET /api/general-descriptions?dept=SURV` still returns the four levels.

**Risk of the change:** low. With the merge, an admin can no longer clear a field by leaving it out of the body. Clearing must then send an explicit empty array, which the current UI never needs.

### [P1] 4. Action C on a TR record is saved, then the request fails with 500

**Where:** `backend/server.js:1990-2020`, `:1580`   **Area:** Data integrity   **Effort:** S

**What the code does now:** `POST /api/update-action` first saves the new action. When the action is C on an `irs` record, it then creates a correction revision. That second step runs outside any transaction and without a try/catch:

```js backend/server.js:2004-2016
const updated = saveItem(collection, {
  ...item, action, actionUpdatedBy: req.body.updatedBy || req.user.username, actionUpdatedAt: timestamp(),
});
const correction = action === "C" && collection === "irs"
  ? createRevisionForParent({
    project: updated.project,
    department: updated.department,
    parentDocumentId: updated.id,
    parentRequestType: updated.requestType || (updated.isCPR ? "CPR" : "IR"),
    ...
```

TR records live in `irs`. For a TR parent, `createRevisionForParent` throws:

```js backend/server.js:1579-1580
const parentRequestType = String(parent?.requestType || (parent?.isCPR ? "CPR" : body.parentRequestType || "IR")).toUpperCase();
if (!["IR", "CPR"].includes(parentRequestType)) throw new Error("Revision type must be IR or CPR");
```

The global handler turns this into a 500. The records workspace offers the A to D select on every queue row, whatever the type (`src/records/records-workspace.jsx:597-605`).

```mermaid What happens when a DC picks action C on a TR row
sequenceDiagram
  participant UI as Records workspace
  participant API as POST /api/update-action
  participant DB as SQLite items
  UI->>API: action C for a TR record
  API->>DB: saveItem with action C
  API->>API: createRevisionForParent throws
  API-->>UI: 500 Revision type must be IR or CPR
  Note over UI,DB: the record keeps action C, no revision exists
```

**Why it matters:**

- The DC sees "Action could not be saved", yet after a reload the record shows C.
- Reports count the record as needing correction, but there is no revision for it.
- In production the message is replaced by "Internal server error".

**Suggested change:**

- Before saving, answer 400 when action C is chosen for a type other than IR or CPR: "Action C is only available for IR and CPR". Hide C in the select for TR rows.
- Wrap the save and the revision in one `withTransaction(() => { ... })`, so any later failure leaves the record unchanged.
- Add an integration test: action C on a TR answers 400 and the stored `action` is unchanged.

**Risk of the change:** if the office actually wants TR corrections, this needs a decision on how a TR revision is numbered. Ask before choosing "refuse".

### [P2] 5. Two Word endpoints have no role check, and one renders whatever the client sends

**Where:** `backend/server.js:2101-2116`, `:2169-2175`   **Area:** Security   **Effort:** S

**What the code does now:** both routes sit behind `requireAuth` only. `/generate-word` renders the request body as the record whenever no checklist is involved. With the checklist feature off, that is always the case, even when a stored record with that id exists:

```js backend/server.js:2101-2107
api.post("/generate-word", async (req, res, next) => {
  try {
    const id = String(req.body.uniqueId || req.body.id || "").trim();
    const collection = id && [...allowedCollections].find((name) => findItem(name, id));
    const storedItem = collection && findItem(collection, id);
    const checklistOn = isFeatureEnabled("checklist");
    const item = checklistOn && (storedItem?.checklistId || req.body.checklistId) ? (storedItem || req.body) : req.body;
```

`/shopdrawings/generate-word` loads by id but lets any signed-in user download any shop drawing.

**Why it matters:**

- Any engineer can produce an official-looking cover on the office template, with any document number, project and description.
- Any engineer can also download another discipline's shop drawings.

The only callers are `DCModeTab.jsx:951-954` and `DCShopDrawingsPage.jsx:186`, both DC or admin screens.

**Suggested change:**

- Add `requireDocumentControl` to both routes.
- In `/generate-word`, always load the stored record by id and answer 404 when it is missing. Ignore the rest of the body.
- Add tests: an engineer gets 403, and a body with a fake `irNo` does not change the generated file name.

**Risk of the change:** low. No engineer screen calls these routes.

### [P2] 6. Who did it is taken from the request body

**Where:** `backend/server.js:1866-1878`, `:2005`; senders `src/components/admin/DCModeTab.jsx:829,952,962,1117`, `src/components/dc/DcWorkspacePage.jsx:199`, `src/records/records-workspace.jsx:372`, `src/pages/DCShopDrawingsPage.jsx:190,204,247`   **Area:** Security   **Effort:** S

**What the code does now:**

```js backend/server.js:1870-1876
const updated = saveItem(collection, {
  ...item,
  ...(req.body.irNo ? { irNo: req.body.irNo } : {}),
  isDone: true,
  downloadedBy: req.body.downloadedBy || req.user.username,
  downloadedAt: timestamp(),
});
```

`SuperAdminPanel.jsx:127` renders `<ActiveComponent />` with no props, so `DCModeTab({ user })` always has `user` undefined. Every admin action is therefore recorded as `"admin"`.

**Why it matters:**

- The "Downloaded by" and "Action by" columns, the workspace's "by …" line and the exports can name the wrong person, or a person who does not exist.
- Any DC user can write any name into them.
- `irNo` can be overwritten with any text, without the serial or counter rules behind the dedicated renumber route.

**Suggested change:**

- On the server, always use `req.user.username`, and remove the `irNo` override.
- Then remove `downloadedBy` and `updatedBy` from the senders listed above. This also removes the `GET /api/session` call that the records workspace makes only to learn the name (`records-workspace.jsx:186-190`).

**Risk of the change:** none for data. Old records keep their stored values.

### [P2] 7. The create route stores any field the client sends

**Where:** `backend/server.js:1822-1850`, `:1521-1541`, `:1744-1751`, `:1759-1765`   **Area:** Security   **Effort:** M

**What the code does now:** `POST /api/{collection}` passes `{ ...req.body, user }` to `createWorkItem`. For IR and CPR, `normalizedInspectionPayload` removes a few reference fields, then spreads the rest into the saved record (`...record`). Only the fields named after it are overwritten: `id`, `irNo`, `serialNumber`, `isDone`, `isArchived` and the dates. Shop drawings spread `...body` directly. Only the TR branch builds a clean object (`:1686-1698`).

**Why it matters:** a client can create a record that already carries fields only DC is supposed to set. Examples are `action`, `downloadedBy`, `archivedBy`, `serialOrderPriority` and `actionSourceId`. Such values skew reports and ordering, and can confuse the idempotency check in `createRevisionForParent`.

**Suggested change:**

- Define an accepted-field list per type, next to the validators. For example, IR accepts project, department, location, floor, category, desc, revision, refDrawings, refMethod, tags and checklistId.
- Copy only those fields. The TR branch already shows the pattern.
- Add a test that posts `action: "C"` with a new IR and checks that it is not stored.

**Risk of the change:** a forgotten field silently disappears from new records. List the fields the engineer form sends today (`EngineerPage.jsx` submit) before writing the list.

### [P2] 8. Permanent record deletion leaves no trace

**Where:** `backend/server.js:1879-1883`; caller `src/pages/DCShopDrawingsPage.jsx:234-243`   **Area:** Data integrity   **Effort:** S

**What the code does now:**

```js backend/server.js:1879-1883
api.post(`/${collection}/delete`, requireDocumentControl, (req, res) => {
  const id = req.body.uniqueId || req.body.id;
  if (!deleteItem(collection, id)) return res.status(404).json({ error: "Item not found" });
  return res.json({ success: true });
});
```

Any DC user can call it for IR, CPR, TR, revisions or shop drawings. Changes to settings, checklists and templates are audited (`writeAudit`), but this route is not.

**Why it matters:** document-control records are business evidence. A mistaken delete can be neither undone nor traced. The serial number of the deleted record can also be issued again, because the next number is computed from the records that still exist.

**Suggested change:**

- Preferred: soft delete. Set `isDeleted`, `deletedBy` and `deletedAt`, and filter deleted records out of lists. Restrict hard delete to `admin`.
- Minimum: `writeAudit("record.delete", { collection, item })` with the full JSON before deleting.

**Risk of the change:** with soft delete, every list and count must skip deleted rows. `listItems` is the single place to do it.

### [P2] 9. Login has no attempt limit and blocks the event loop

**Where:** `backend/server.js:782-790`, `:695-696`, `backend/db.js:82`, `:103`, `:120`   **Area:** Security   **Effort:** M

**What the code does now:**

- `POST /api/login` answers every attempt at once, with no limit or delay.
- `verifyPassword` uses the synchronous `crypto.scryptSync`, so each attempt blocks every other request while it runs.
- The minimum password length is 6.
- Outside production, the first admin is seeded with the documented password `Admin@12345`.
- An unknown username returns before scrypt runs, so response timing reveals which usernames exist (`:784-787`).

**Why it matters:**

- Anyone on the office network can guess passwords without limit.
- A burst of attempts slows the app for all users.
- A test or staging office left on `NODE_ENV=development` keeps a password anyone can find in the README.

**Suggested change:**

- Add a small in-memory limiter keyed by username and by IP, for example 5 failures, then 429 for one minute. No dependency is needed.
- Switch to the async `crypto.scrypt`.
- Run a dummy verify when the user is unknown.
- Raise the minimum length to 10.
- Mark the seeded admin `must_change_password` and redirect it to a change form after login.

Add tests for the 429 and for the reset after a successful login.

**Risk of the change:** a shared office IP can lock several users out at once. Key the IP limit higher than the per-username limit.

### [P2] 10. Password resets do not end sessions, and the last admin can be demoted

**Where:** `backend/server.js:828-841`, `:851-853`; UI `src/components/admin/UsersManagementTab.jsx:642-661`   **Area:** Security   **Effort:** S

**What the code does now:**

- The update branch of `POST /api/users` writes a new `password_hash` or `role`, but leaves the user's rows in `sessions` in place. Sessions last 7 days (`:640`).
- The only guard is against deleting your own account (`:852`).
- An admin can change their own role, or the role of the last remaining admin. The Users tab offers Edit on the admin's own row.

**Why it matters:**

- After a password reset because of a suspected leak, whoever holds the old session stays signed in for up to a week.
- One wrong click can leave the office with no admin, and only a database edit can restore one.

**Suggested change:**

- In the update branch, run `DELETE FROM sessions WHERE username = ?` when the password or the role changes.
- Refuse a role change that leaves zero users with `role = 'admin'`.
- Disable the role select on the signed-in admin's own row.

Add tests for both rules.

**Risk of the change:** an admin who resets their own password is signed out. Say so in the success message.

### [P2] 11. The Projects tab can lower or overwrite serial counters

**Where:** `src/components/admin/ProjectsManagementTab.jsx:205-216`, inputs at `:528`, `:560`, `:593`, edit form `:150-201`; `backend/server.js:587-606`, `:860-870`   **Area:** Data integrity   **Effort:** M

**What the code does now:**

- Each counter input saves on every keystroke (`onChange={(e) => handleUpdateCounter(...)}`).
- Clearing the box passes the empty-string check, because `isNaN("")` is false. `parseInt("")` then gives `NaN`, which JSON turns into `null`, and the server stores `Number(null)`, which is `0`.
- The project Edit form also sends back the counters it loaded when it opened.
- The server replaces the whole `counters` object with what it receives:

```js backend/server.js:593-603
const counters = body.counters && typeof body.counters === "object" && !Array.isArray(body.counters)
  ? body.counters
  : {};
const normalizedCounters = {};
for (const [key, value] of Object.entries(counters)) {
  ...
  normalizedCounters[key] = number;
}
```

**Why it matters:**

- CLAUDE.md promises that "nothing ever lowers" a counter. In fact, a stale edit form, or a cleared input, does lower it.
- Numbering stays safe for records that still exist, because `nextSerialNumber` also scans existing serials. But the serials of deleted records can be issued again.
- Each keystroke is a separate request, so the requests can race.

**Suggested change:**

- Server:
  - Merge the incoming counters with the stored ones.
  - Refuse a decrease unless the request carries an explicit `allowLower: true` from a confirmed admin action.
  - Audit counter changes.
- Client:
  - Keep a draft value, and save on blur or Enter.
  - Reject an empty value.
  - Leave counters out of the Edit form.

**Risk of the change:** admins who use the box to correct a counter downwards need the explicit confirmation path.

### [P2] 12. Deleting a project ignores letter case and leaves orphaned records

**Where:** `backend/server.js:872-885`   **Area:** Data integrity   **Effort:** S

**What the code does now:**

```js backend/server.js:873-879
const name = String(req.params.name || "").trim();
const linkedDocuments = [...allowedCollections].flatMap((collection) => listItems(collection))
  .filter((item) => String(item.project || "") === name).length;
if (linkedDocuments) {
  return res.status(409).json({ error: "This project has linked document records and cannot be deleted" });
}
const changes = db.prepare("DELETE FROM projects WHERE name = ?").run(name).changes;
```

The linked-record check compares names exactly. The `projects.name` column is `COLLATE NOCASE` (`backend/db.js:35`), and `projectExists` accepts any casing when a record is created. The location-rule cleanup also uses the exact key.

**Why it matters:** suppose the records say "badya" and the project is "Badya". The check finds no linked records, the delete succeeds, and the records now point at a project that no longer exists. The location rules for the project are left behind.

**Suggested change:**

- Resolve the stored name first with `projectRecord`.
- Count linked records with `sameProject(item.project, storedName)`.
- Delete `rules[storedName]`.
- Add a test with mixed casing.

**Risk of the change:** none. Only the check becomes stricter.

### [P2] 13. The duplicate-serial rule is stated three different ways

**Where:** `CLAUDE.md` "Serial numbers"; `backend/server.js:2036-2037`, `:2058-2064`, `:1543-1550`; `src/utils/serialOrdering.js:22-24`   **Area:** Data integrity   **Effort:** M

**What the code does now:**

- CLAUDE.md says "duplicates in scope are rejected".
- `POST /api/irs/update-ir-number` deliberately allows a duplicate. Its comment says "The same serial may be used by more than one record". It returns the clashes as `duplicateSerialRequests`.
- The catch branch for `error.duplicate` (`:2058-2064`) is left over from the old rule, and nothing sets that field any more.
- The warning itself uses a different scope from the counters:

```js backend/server.js:1543-1548
function duplicateSerialRequests(item) {
  return listItems("irs")
    .filter((other) => other.id !== item.id
      && other.project === item.project
      && serialRequestType(other) === serialRequestType(item)
      && Number(other.serialNumber) === Number(item.serialNumber))
```

IR and TR serials are counted per discipline (`inspectionCounterKey`). This check ignores the department and compares `project` case-sensitively. `serialPriorityScopeKey` has the same gap: it is `[project, type, serial]`.

**Why it matters:**

- Renumbering ARCH IR 12 warns about MECH IR 12, which is a false alarm.
- Two records with different project casing are not flagged.
- Renumbering an ARCH IR to 5 overwrites the tie-break priority of a Civil IR 5 (`:2047-2052`).
- A developer who trusts CLAUDE.md will write code against a rule the system does not have.

**Suggested change:**

- Decide the rule with the users.
- If duplicates stay allowed:
  - Correct CLAUDE.md.
  - Remove the dead branch.
  - Build the duplicate filter from `inScopeOfCounter(other, item.project, inspectionCounterKey(type, item.department))`.
  - Add the canonical department to `serialPriorityScopeKey` for IR and TR, with a one-time migration of the `serial_order_priorities` setting.

**Risk of the change:** the priority-key migration touches ordering. Test it with `serial-ordering.test.js` and a copy of the real database.

### [P2] 14. Changing the document prefix renumbers every existing cover

**Where:** `src/utils/documentNumber.js:86`, `backend/office-settings.js:316`   **Area:** Data integrity   **Effort:** M

**What the code does now:** `coverName(item, revision, prefix = activeCoverPrefix)` builds the number printed on the Word cover, using the prefix that is active now. The prefix is not stored on the record. The stored `irNo` keeps the old prefix, so after a change the table shows one number and a re-exported cover shows another. The drawing prefix, by contrast, keeps a history (`previousSdReferencePrefixes`).

**Why it matters:** suppose an office changes `DOC_PREFIX` in Admin → Settings. Re-exporting an IR issued last year then prints a document number that differs from the one already on paper and in the consultant's register.

**Suggested change:**

- Store `docPrefix` on each record at creation. Backfill existing records with the current prefix in a one-time migration.
- Have `coverName` use `item.docPrefix ?? activeCoverPrefix`.
- Until then, warn in `OfficeSettingsTab.jsx` before a prefix change is saved.

**Risk of the change:** `coverName` is shared by the frontend and `word.js`. Run its tests in `backend/test/cover-name.test.js`.

### [P2] 15. Excel register dates appear as numbers

**Where:** `backend/report-excel.js:8-15`, `:32-33`; `backend/templates/create-report-template.mjs:30`; `backend/templates/report-register.xlsx`   **Area:** Usability   **Effort:** S

**What the code does now:** `excelDate` writes received and return dates as Excel serial numbers, for example `45632`. The shipped template's `styles.xml` has no `numFmts`. Both `cellXfs` entries use `numFmtId="0"` (General). This was checked by opening the shipped `.xlsx`. The body cells reuse the styles of template rows 9 and 10.

**Why it matters:** the date columns J and K of the register are unreadable until the user formats them by hand, every time.

**Suggested change:**

- Add two date styles (`numFmtId="14"`, plain and zebra) to the template generator. Regenerate the template.
- In `createReportWorkbook`, use those styles for columns J and K.
- Add a test that opens the generated `styles.xml` and checks the style of `J9`.

**Risk of the change:** an office that replaced the template with its own copy needs the new styles too. The code should fall back to the row style when they are missing.

### [P2] 16. Vite is not declared in package.json

**Where:** `package.json:26-36`, `backend/dev.js:10`   **Area:** Tooling   **Effort:** S

**What the code does now:** the scripts `dev`, `build` and `preview` call `vite`, and `backend/dev.js` runs `node_modules/vite/bin/vite.js` directly. But `vite` is not in `devDependencies`. It is installed only as an automatic peer of `@vitejs/plugin-react` and `@tailwindcss/vite`: `package-lock.json` marks it `"peer": true`, version 7.3.1.

**Why it matters:** `npm install --legacy-peer-deps`, or a plugin that widens its peer range, can drop Vite or move it to another major version without warning. That breaks the build on the office server.

**Suggested change:** add `"vite": "^7.3.1"` to `devDependencies`. While there, remove `autoprefixer`: there is no PostCSS config, and Tailwind 4 prefixes CSS itself.

**Risk of the change:** none.

### [P2] 17. ESLint is configured but unusable

**Where:** `eslint.config.js:15-32`, `package.json` scripts   **Area:** Tooling   **Effort:** M

**What the code does now:** `npx eslint .` reports 62 problems (52 errors, 10 warnings), confirmed at the time of writing. The config has three problems:

- the browser block also applies to `backend/**`;
- `ecmaVersion` is set twice with different values (`:23`, `:26`);
- `no-unused-vars` flags the deliberate omit-by-destructuring pattern (`backend/server.js:1660`, `:2427` `_next`).

There is no `lint` script.

**Why it matters:** real warnings drown in noise, for example 17 `react-hooks/set-state-in-effect` and 10 `exhaustive-deps` findings. Several bugs in this document (unused imports, stale effect dependencies) are exactly what the linter would catch.

**Suggested change:**

- Add `ignoreRestSiblings: true`, `argsIgnorePattern: "^_"` and `varsIgnorePattern: "^_"`.
- Limit browser globals and the React plugins to `src/**`, and give `backend/**` only `globals.node`.
- Add `"lint": "eslint ."`.
- Fix the remaining findings in one dedicated commit.

**Risk of the change:** the hook fixes change effect timing. Review them screen by screen.

### [P2] 18. A failed lazy chunk blanks the whole app

**Where:** `src/App.jsx:94`   **Area:** Reliability   **Effort:** S

**What the code does now:** every route is `lazy()` under one `<Suspense>`, and there is no error boundary anywhere in `src/`.

**Why it matters:** after a redeploy, a tab left open since before the update asks for a chunk name that no longer exists. The dynamic import fails and React unmounts everything, leaving a blank white page. This happens on the office server after every release.

**Suggested change:** add a small class component `RouteErrorBoundary` around `<Suspense>`. It shows "A new version is available" with a Reload button, and reloads once by itself on a chunk-load error. No dependency is needed.

**Risk of the change:** none.

### [P2] 19. Every request parses every record of a collection

**Where:** `backend/db.js:154-167` (`listItems`); callers in `backend/server.js:294-302` (`allDocuments`), `:1416-1423` (`highestSerialInScope`), `:1543-1550`, `:913-925` (`GET /locations`), `:1055-1057` (`templateRecords`), `:2386-2410` (`/admin/system-info`); frontend `src/components/admin/DashboardTab.jsx:41-47,74`, `src/components/admin/DCModeTab.jsx:575-660`   **Area:** Performance   **Effort:** L

**What the code does now:**

- `listItems(collection)` loads and `JSON.parse`s every row, then filters in JavaScript. The DC queue, archive, reports, number preview, create, location list and template list each call it one or more times per request.
- On the client:
  - the admin dashboard downloads the full `irs`, `revs` and `shopdrawings` collections every 2 minutes, only to count them;
  - one refresh of the admin DC tab sends 10 requests and fetches the three `/all` lists twice.

**Why it matters:** response time and event-loop blocking grow linearly with the history of the office, for every user at once. This is fine with a few thousand records, and noticeable at tens of thousands.

**Suggested change, in order of payoff:**

1. Add generated columns with indexes for the hot fields (`project`, `isArchived`, `serialNumber`, `parentDocumentId`), using `json_extract(data, '$.project')`. Query them, and compute `MAX(serialNumber)` in SQL.
2. Count with `SELECT collection, COUNT(*) FROM items GROUP BY collection` in `system-info`.
3. Give the dashboard a `GET /api/admin/dashboard` that returns counts and the 6 latest items.
4. In `DCModeTab`, fetch each `/all` list once and derive pending, archive and all with `useMemo`.

Measure first with a copy of the largest office database.

**Risk of the change:** generated columns need a migration in `db.js`. Keep `listItems` as a fallback while moving call sites one by one.

### [P2] 20. Screens replace the server's error message with a fixed one

**Where:** `src/records/records-workspace.jsx:274`, `:293`, `:353`, `:374`; `src/records/reports-page.jsx:190`; `src/components/admin/ProjectsManagementTab.jsx:267-269`; `src/components/admin/DataManagementTab.jsx:304-309`, `:774-776`; `src/pages/DCShopDrawingsPage.jsx:192`   **Area:** Usability   **Effort:** M

**What the code does now:** for example:

```jsx src/records/records-workspace.jsx:274
if (!response.ok) throw new Error("Action could not be saved.");
```

The server answers with a specific `error`, for example:

- the 403 "Action C creates a revision: … is turned off";
- "From date must be on or before To date";
- "This project has linked document records";
- "Location patterns must be unique within a project".

The screens drop it. There are also three different JSON helpers (`templateApi.js:4`, `DcRequestForm.jsx:14`, `DashboardTab.jsx:5`), each with its own error shape, and many raw `fetch` calls run `response.json()` on non-JSON error bodies.

**Why it matters:** users cannot fix what they cannot see. The DC or admin retries, or calls for support, for a problem the server already explained.

**Suggested change:** add one `src/utils/api.js` with `apiFetch(path, options)` that:

- sends credentials;
- parses JSON safely with `.catch(() => ({}))`;
- throws an `Error` carrying `data.error`, `status` and `code`;
- supports `AbortSignal`.

Use it in the screens above first, then everywhere. Keep it plain ESM so tests can import it.

**Risk of the change:** messages shown to users change. Check that no server message leaks internals (finding 28 is one).

### [P2] 21. Data Setup editors mangle floor names and lose unsaved edits

**Where:** `src/components/admin/DataManagementTab.jsx:992-996`, `:254`, `:348`, `:618`, `:717`, `:393-397`; `src/components/admin/ChecklistManagementSection.jsx:39`, `:113-124`, `:220-226`   **Area:** Usability   **Effort:** M

**What the code does now:**

```jsx src/components/admin/DataManagementTab.jsx:993-995
<input
  type="text"
  value={rule.floors?.join(", ") || ""}
  onChange={(e) => handleUpdateRule(index, "floors", e.target.value.split(",").map(f => f.trim()))}
```

- Each keystroke splits and trims, so a space typed at the end of a floor name disappears before the next letter. "1st Floor" becomes "1stFloor". A trailing comma creates a blank floor, which the server refuses.
- Selecting another project, department or catalog replaces the draft without asking.
- "Add & Save Floor" also saves unsaved edits to the base descriptions.
- In the checklist editor, unsaved assignments vanish when the section changes.
- `move` swaps entries in the single global list, so reordering checklists in one department also reorders them in every other department that shares them.

**Why it matters:**

- Admins enter wrong floor names, which then appear in request forms and on Word covers.
- Admins lose edits without warning, or save edits they meant to discard.

**Suggested change:**

- Keep the floors as raw text in local state, and parse it on blur or save: trim, drop empties, remove duplicates.
- Add a `dirty` flag per editor, and confirm before switching.
- Make "Add floor" a draft change like the others.
- For checklists, either store an order per department or say in the UI that the order is shared.

**Risk of the change:** low. This is UI only.

### [P2] 22. The admin DC tab shows "Completed: 0" and creates revisions without asking

**Where:** `src/components/admin/DCModeTab.jsx:677-710`, `:1442`, `:1104-1133`   **Area:** Usability   **Effort:** S

**What the code does now:**

- `stats` is built only from the pending lists (not done) and the archive lists (archived). So `byStatus.completed` is always 0 on the "Completed" card, and the "All (N)" count omits completed, non-archived records.
- Choosing "C" in the action select fires at once. The server then creates a correction revision (finding 4), and the response's `revisionCreated` is ignored.

**Why it matters:**

- The admin reads wrong numbers.
- One mis-selection creates a document.

**Suggested change:**

- Compute `stats` from `allIRs`, `allRevisions` and `allSD`, which are already loaded.
- Confirm action C ("This creates revision N for X").
- Mention the created revision in the toast.

If the tab is kept at all, see finding 25.

**Risk of the change:** none.

### [P2] 23. The live login screen lives in the prototype folder, and roles have three home maps

**Where:** `src/App.jsx:99-102`, `:284-322`; `src/pages/login-variants/LoginVariantC.jsx`, `use-login.js:6-11`; `src/pages/LoginPage.jsx:18-23`; `src/components/ProtectedRoute.jsx:37`; `src/utils/dcNav.js:51`   **Area:** Maintainability   **Effort:** M

**What the code does now:**

- `/login` renders `LoginVariantC` from `src/pages/login-variants/`, a folder that CLAUDE.md describes as design exploration.
- `LoginPage.jsx` is an older sign-in implementation. It is reachable only as a fallback from `/` and `*`, which `ProtectedRoute` normally redirects first.
- A role's home page is defined three times, and the definitions disagree:
  - `ProtectedRoute` sends a DC with the wrong role to `/dc/ir`;
  - `/` sends a DC to `/dc/all`;
  - `LoginPage` sends heads to `/head`, which is not a route.
- The `/` and `*` routes render `SuperAdminPanel` without `onLogout`, and render `EngineerPage` without changing the URL.

**Why it matters:**

- Production code that looks like an experiment is easy to delete or exclude by a glob.
- If an office turns IR off, a DC redirected to `/dc/ir` lands on a disabled type.
- The same screen is reachable under any unknown URL.

**Suggested change:**

- Move `LoginVariantC`, `use-login.js` and `demo-accounts.js` to `src/pages/login/`, and delete `LoginPage.jsx`.
- Make `/`, `*` and `ProtectedRoute` all use `<Navigate to={homeFor(user.role)} replace />`, with `homeFor` from `dcNav.js`.
- Import `demo-accounts.js` only when `VITE_DEMO` is set.

**Risk of the change:** deep links to unknown paths now redirect instead of showing the engineer form. That is the intended behaviour.

### [P2] 24. Engineer form: surveyors cannot type a level, and errors show fake projects

**Where:** `src/components/SearchableInput.jsx:12-21`; `src/pages/EngineerPage.jsx:1287`, `:1094`, `:1159`, `:1169`, `:208-226`   **Area:** Usability   **Effort:** S

**What the code does now:**

- `EngineerPage` passes `creatable={true}` to `SearchableInput`, which does not declare that prop. Typed text is discarded when the menu closes, even though the Level field's placeholder says "Select or type level...".
- When loading projects throws, `loadProjects` fills the list with "Project A" to "Project D":

```jsx src/pages/EngineerPage.jsx:221-223
} catch (err) {
  console.error("Projects load failed:", err);
  setProjects(["Project A", "Project B", "Project C", "Project D"]);
```

**Why it matters:**

- Surveyors cannot record a level that is not in the catalog, and finding 3 can empty that catalog.
- An engineer whose session or network failed can pick a project that does not exist. The server then answers "Select an existing project", which hides the real cause.

**Suggested change:**

- Implement `creatable` in `SearchableInput`: offer "Use ‘text’" as the first option, as `src/records/combobox.jsx` does with `allowCustom`. Otherwise, change the placeholder.
- On a load error, show an error state with a Retry button and keep the list empty. Also check `res.ok`.

**Risk of the change:** free-text levels need server-side length validation. The catalog text rules already exist.

### [P2] 25. Four files are too large to change safely

**Where:** `backend/server.js` (2,444 lines, 74 routes, about 90 top-level functions); `src/components/admin/DCModeTab.jsx` (1,810 lines); `src/components/admin/DataManagementTab.jsx` (1,547 lines, about 30 `useState`, 43 inner functions); `src/pages/EngineerPage.jsx` (1,459 lines, about 60 `useState`)   **Area:** Maintainability   **Effort:** L

**What the code does now:**

- `server.js` holds HTTP setup, auth, projects, catalogs, checklists, settings, templates, the document workflow, serial numbering, Word routes and reports.
- `DCModeTab.jsx` duplicates the live DC workspace. About 400 of its lines (`RevisionChip`, `AdminTableRow`, `ProjectSection`, lines 82-485) are never rendered, and the unused `AdminTableRow`'s Restore button calls `onArchive` (`:259`).
- `DataManagementTab.jsx` holds five independent editors, plus an unreachable SD editor (`:496-613`, `:1117-1149`).
- `EngineerPage.jsx` mixes the IR/CPR form, the hidden SD form (about 400 lines), catalog loading and the revision dialog.

**Why it matters:**

- Every change touches a file where unrelated code can break.
- Reviews cover thousands of lines.
- Several bugs in this document (findings 3, 21 and 22) hide in the middle of these files.

**Suggested change:** split by responsibility, along the lines this documentation pack already uses for its sections. Move code without changing behaviour, one module per commit, and run `npm test` after each.

```mermaid Proposed split of backend/server.js along the pack's section boundaries
flowchart TD
  entry["server.js: middleware, mount routers, listen (about 150 lines)"]
  entry --> auth["routes/auth-users.js (630-857)"]
  entry --> proj["routes/projects-catalogs.js (858-988, 1283-1392)"]
  entry --> sets["routes/office-settings.js (989-1054)"]
  entry --> tpl["routes/word.js (1055-1265, 2074-2176)"]
  entry --> docs["routes/documents.js: collections, queue, archive, actions"]
  entry --> rep["routes/reports.js (2177-2379)"]
  docs --> wf["domain/documents.js: createWorkItem, createRevisionForParent"]
  wf --> ser["domain/serials.js: counter keys, nextCounter, raiseCounter, duplicates"]
  wf --> val["domain/fields.js: accepted fields per type (finding 7)"]
  auth --> err["lib/errors.js: ValidationError, sendError (finding 26)"]
  docs --> err
  ser --> db["db.js (existing)"]
```

For the two admin tabs, the writers of sections 32 and 33 proposed these splits. First decide whether the admin DC tab is still needed: admins can already open `/dc/all`.

```mermaid Proposed split of DCModeTab.jsx (if the tab is kept)
flowchart TD
  tab["DCModeTab.jsx: layout only, about 200 lines"]
  tab --> data["useDcAdminRecords.js: one fetch of the all lists, derived pending, archive, stats"]
  tab --> filt["useRecordFilters.js: search, filters, sort as pure functions"]
  tab --> acts["useRecordActions.js: approve, archive, restore, delete, action, serial"]
  tab --> bar["DcFilterBar.jsx"]
  tab --> row["DcAdminRow.jsx"]
  tab --> dlgs["dialogs: Details, Serial, References"]
  dlgs --> trap["useDialogFocusTrap.js, shared"]
  tab --> grouped["DcGroupedTables, existing"]
```

```mermaid Proposed split of DataManagementTab.jsx
flowchart TD
  shell["DataManagementTab.jsx: section tabs only"]
  shell --> loc["LocationRulesEditor.jsx"]
  shell --> desc["DescriptionsEditor.jsx: IR, CPR, TR, PPIR, keeps levels"]
  shell --> subj["SubjectTitlesEditor.jsx"]
  shell --> sheets["SheetTitlesEditor.jsx"]
  shell --> tpl["WordTemplatesSection, existing"]
  shell --> chk["ChecklistManagementSection, existing"]
  hook["useDepartmentCatalog.js: load, draft, dirty flag, save"]
  desc --> hook
  subj --> hook
  sheets --> hook
  deps["src/utils/departments.js, shared"]
  hook --> deps
```

For `EngineerPage.jsx`:

- extract `RevisionDialog`, and give it `role="dialog"`, `aria-modal`, a focus trap and Escape, which it lacks today (`:1398-1435`);
- extract a `useRequestCatalogs(project, type, department)` hook;
- delete the SD form while SD stays hidden;
- remove the global `<style>` block (`:1440-1456`), which leaks `td { position: relative }` into every table on the page.

**Risk of the change:** moves are low-risk only if each is behaviour-neutral. Do not mix them with the fixes above. The route registration order in `server.js` matters (`api.use(requireAuth)` at `:801`), so keep it.

### [P3] 26. Validation errors are recognised by their exact text

**Where:** `backend/server.js:1860`, `:2312`   **Area:** Maintainability   **Effort:** S

**What the code does now:** the create route turns an error into a 400 only when its message is one of 17 hard-coded strings, or matches one regex. Otherwise it is a 500. The Excel preview decides 404 with `String(error.message).includes("not found")`.

**Why it matters:** any new or reworded validation message becomes a 500 for what is really a user mistake. In production the user then reads "Internal server error".

**Suggested change:**

- Throw `Object.assign(new Error(msg), { statusCode: 400 })` from the validators. `invalidRevisionError` and the checklist errors already do this.
- Map on `statusCode` only.
- Merge `sendSettingsError` (`:1003`), `sendTemplateError` (`:1059`) and the global handler (`:2427`) into one `sendError` helper.

**Risk of the change:** a validator that is missed returns 500 until it is converted. Grep for `throw new Error(` in the validators.

### [P3] 27. One record, two numbers: 3-digit `irNo` and 4-digit cover name

**Where:** `backend/server.js:1462-1469`, `src/utils/documentNumber.js:43`   **Area:** Data integrity   **Effort:** M

**What the code does now:**

```js backend/server.js:1465
const suffix = String(serial).padStart(3, "0");
```

`coverName` pads to `SERIAL_DIGITS = 4` and appends the revision. Tables, searches and Excel use the stored `irNo`, for example `…-ARCH-012`. The Word cover and the file name use `…-ARCH-0012-0`.

**Why it matters:** users search for a number from the cover and do not find it in the list. CLAUDE.md documents only the 4-digit form.

**Suggested change:**

- Confirm with the users which format is official.
- If it is one format, build `irNo` from `formatSerialNumber`, and migrate the stored values in a script with a dry-run flag.
- If both are intended, document why.

**Risk of the change:** stored numbers that are already printed on paper change. That is a business decision, not a code one.

### [P3] 28. The report summary leaks the server's template folder

**Where:** `backend/server.js:2251-2270`, `backend/word.js:604-611`   **Area:** Security   **Effort:** S

**What the code does now:** `GET /api/reports/summary` is open to engineers and heads. It returns `wordTemplates: getWordTemplateInfo()`, which includes the absolute folder path on the server. It also returns `all` (identical to `filtered`) and `recent`, and the Reports page reads neither.

**Why it matters:** this is a needless disclosure of server layout to non-admin users. `publicInstanceConfig` deliberately avoids exposing paths. The unused fields also cost a sort on every request.

**Suggested change:** remove `wordTemplates`, `all` and `recent` from the response. If a caller needs them, return them only for `admin`.

**Risk of the change:** none. `src/` does not read these fields.

### [P3] 29. Some paired writes are not in one transaction

**Where:**

- `backend/server.js:1573-1653` (`createRevisionForParent` saves the revision and then the parent);
- `:437-458` (`archiveItems` opens its own `BEGIN IMMEDIATE`);
- `:1758-1765` (shop-drawing numbers without the existing-max scan);
- `backend/office-settings.js:350-360`, `:380-389`, `:398-407` (setting and audit written separately);
- `backend/db.js:192-206`.

**Area:** Reliability   **Effort:** M

**What the code does now:** `withTransaction` exists and supports nesting, but these places bypass it. `withTransaction` also accepts an `async` function, which would commit before its awaited writes run.

**Why it matters:**

- A failure between two writes leaves a revision whose parent does not know about it, or a settings change without an audit entry.
- `archiveItems` called inside `withTransaction` would throw "cannot start a transaction within a transaction".

**Suggested change:**

- Wrap each of these places in `withTransaction`.
- In `withTransaction`, throw when `work()` returns a thenable.
- Give shop drawings `existingMax: true` like the other types.

**Risk of the change:** low. `BEGIN IMMEDIATE` holds the write lock slightly longer.

### [P3] 30. Departments and their labels are defined in many places

**Where:**

- `src/components/admin/DataManagementTab.jsx:11-17`;
- `src/components/admin/DCModeTab.jsx:15-21`;
- `src/components/admin/UsersManagementTab.jsx:11-30`;
- `src/components/admin/ProjectsManagementTab.jsx:33-53`;
- `src/components/admin/ChecklistManagementSection.jsx:12-17`;
- `src/components/admin/templateApi.js:58-67`;
- `backend/server.js:121-125` (copy of `db.js:67-71`), `:1339`, `:140`.

**Area:** Maintainability   **Effort:** M

**What the code does now:**

- Department values, abbreviations, labels and counter keys are hard-coded in each screen, in two spellings ("Architectural" and "ARCH").
- `canonicalDepartment` is duplicated in `server.js`.
- `COMMON_FLOORS` in the admin differs from the server's `DEFAULT_FLOORS`.
- The counter keys in the Projects tab must match `inspectionCounterKey`, but nothing ties them together.

**Why it matters:** CLAUDE.md calls `Civil` the canonical name and treats departments as a fixed set. Adding or renaming one means finding about eight copies, and a missed copy breaks counters or catalogs silently.

**Suggested change:**

- Create one `src/utils/departments.js` (plain ESM) that exports value, code, label, catalog name and counter-key builder.
- Import it in the screens and in `server.js`.
- Delete the `canonicalDepartment` copy in `server.js`.

**Risk of the change:** low, if a test asserts that the shared counter keys equal `inspectionCounterKey` output.

## Other observations {.page-break}

These smaller items were confirmed by the section writers or by reading the cited code. They are worth doing when someone is already working in the file.

| Area | Where | Observation | Suggested fix |
|---|---|---|---|
| Security | `backend/http-app.js:309-318`, `backend/server.js:2414-2424` | Static files are read with `readFileSync` on every request, with no `Cache-Control` for hashed `dist/assets`, and no `X-Frame-Options` or `X-Content-Type-Options` | Stream files, send `immutable` for `/assets/`, add a small security-headers middleware |
| Security | `backend/server.js:742-745` | Public `/api/health` returns the number of user accounts | Return only `status` and `time` |
| Security | `backend/http-app.js:253-275` | JSON body parsed for any content type; an oversized body gives a 500, not a 413; `next()` inside the parse `try` | Require `application/json`, answer 413, move `next()` out |
| Reliability | `backend/http-app.js:165-179` | When the last handler calls `next()` without answering, the request hangs | Call `done()` when handlers run out |
| Reliability | `backend/server.js:2433-2444` | No `SIGTERM` or `SIGINT` handler to close the server and database | Close the server, then `db.close()` |
| Reliability | `backend/db.js:236-237` | `ensureInitialAdmin()` and migrations run as import side effects of `db.js` | Export `initializeDatabase()` and call it from `server.js` |
| Reliability | `backend/db.js:176-184` | `saveItem` on conflict does not update `collection` | Refuse a collection change, or update it |
| Reliability | `backend/normalize-civil-discipline.js:8-43` | Migration script runs without a transaction or dry-run, and skips `TR_ST` | Use `withTransaction`, add `--dry-run`, merge `TR_ST` |
| Reliability | `backend/env.js:20-31` | `.env` parser keeps inline `# comments` in values | Document it in `.env.example`, or strip unquoted comments |
| Security | `backend/server.js:1822-1842` | A `head` may create any IR/CPR/SD type for any department; only engineers are restricted | Confirm the intended rule and document or enforce it |
| Security | `backend/server.js:638-652` | Sessions last 7 days with no idle timeout; the client applies 24 hours (`ProtectedRoute.jsx:47-60`) | Align the two lifetimes, and purge expired sessions at start-up |
| Security | `backend/excel-files.js:52-53`, `:120-139` | Each list call inflates every workbook, with no `maxUncompressedBytes` | Pass a limit, read only workbook parts, cache by mtime |
| Data integrity | `backend/server.js:1896-1910`, `:1938-1950` | `/archive/project-requests` and `/copy/project-requests` are no longer called by the UI and use criteria instead of ids | Remove them after confirming no external client |
| Data integrity | `backend/word-templates.js:184-196` | Folder template versions are never re-hashed; editing `ST.docx` by hand changes exports silently | Compare the hash in `syncFolderTemplates` and register a new version |
| Data integrity | `backend/server.js:860-911`, `:1296-1379` | Project, location-rule and catalog writes are not audited | Call `writeAudit` with before and after |
| Usability | `backend/checklists.js:30-36`, `:206`; `src/utils/checklistDepartments.js` | Survey has no checklist mapping, so `GET /checklists/options` answers 400 and the form shows "Unrecognized checklist department" | Return `[]` from `checklistOptions` for a known department without checklists |
| Usability | `backend/server.js:2365-2367` | `todayOnly` uses the UTC date while the rest of the app uses Cairo dates | Use `cairoDate()` |
| Usability | `src/utils/documentDisplay.js:63`, `src/excelClipboardService.js:20` | Time zone `Africa/Cairo` is hard-coded, against the per-office rule | Serve it from office settings through `GET /api/config` |
| Usability | `backend/server.js:2206-2220` vs `backend/report-excel.js:21-45` | CSV and Excel exports build their columns differently | One shared column definition |
| Usability | `backend/server.js:2146-2149` | Checklist download builds `Content-Disposition` by hand, with ASCII only | Use `attachmentHeader` |
| Usability | `src/components/admin/templateApi.js:45-46` | Sample export ignores `filename*`, so non-ASCII names lose characters | Prefer and decode `filename*` |
| Usability | `src/records/records-workspace.jsx:275`, `:656` | Tiles are not refreshed after single-row actions; single-row archive has no confirmation or undo | Call `load()`; add undo in the toast |
| Usability | `src/records/records-workspace.jsx:903` | Footer hard-codes "Contech" | Use the office name from `useInstanceConfig()` |
| Usability | `src/records/reports-page.jsx:262-267` | Exports are plain links; with an expired session the browser saves a JSON error as the file | Fetch, check `ok`, then download |
| Usability | `src/components/dc/DcWorkspacePage.jsx:212` | Single-record archive uses `window.confirm`; Archive All uses the accessible dialog | Reuse `ArchiveGroupDialog` |
| Usability | `src/components/admin/UsersManagementTab.jsx:241-246` | Password reset uses `window.prompt`, which shows the password in clear text | A dialog with two password fields |
| Usability | `src/components/admin/DCModeTab.jsx:1253` | Edit Ref Drawings is offered on CPR rows, which the server refuses | Hide it for CPR |
| Usability | `src/components/admin/DCModeTab.jsx:780-805` | Sort comparator never returns 0 and sorts numbers as text | Return 0 on ties and use numeric `localeCompare` |
| Usability | `src/components/admin/DCModeTab.jsx` (render) | Tailwind grey and blue with emoji icons, not direction C | Restyle with `--dwc-*`, or retire the tab |
| Usability | `src/components/admin/DashboardTab.jsx:109`, `:119` | "Inspection requests" counts CPR and TR too | Count by type, or rename the label |
| Usability | `src/pages/DCShopDrawingsPage.jsx:137` | Department filter compares raw values, so legacy "ST" drawings vanish under Civil | Compare `canonicalDiscipline` |
| Accessibility | `src/components/admin/TemplateDialogs.jsx:21-30` | `Dialog` does not trap Tab, and refocuses each time `busy` changes | Split the effect and add a Tab trap |
| Accessibility | `src/components/admin/DCModeTab.jsx:1016-1080` | Two copies of focus-trap code | One `useDialogFocusTrap` hook, shared |
| Maintainability | `src/components/ProtectedRoute.jsx:60` | Writes `last_activity` during render | Move it into an effect |
| Maintainability | `src/records/records-workspace.jsx:176`, `:671-685`; `DCModeTab.jsx:1363-1383` | Own toast implementations next to the shared `Feedback` provider | Use `useNotifications` |
| Maintainability | `src/components/dc/DcWorkspacePage.jsx:150-185`, `DCShopDrawingsPage.jsx:193-201` | Blob-download code copied three times | A `downloadBlob` helper in `src/utils` |
| Maintainability | `src/utils/dcSections.js:23-70`, `src/archiveService.js:37` | Older grouping helpers used only by tests | Move the tests to `groupByTypeProjectDepartment`, delete the old helpers |
| Maintainability | `src/utils/dcGroups.js:25-27` | Comment says IR, CPR and TR pages use the merged kind; no caller does | Fix the comment, or remove `mergeKinds` |
| Maintainability | `src/App.jsx:39-43`, `:139-175`, `:228-237` | Large commented-out route blocks | Delete; put SD behind a document-type switch |
| Maintainability | `src/utils/instanceConfig.js:14`, `backend/office-settings.js:35` | `OFFICE_DOCUMENT_TYPES` declared twice | Import the shared constant |
| Maintainability | `src/utils/documentNumber.js:10-11`, `src/utils/templateHeader.js:11` | `COVER_PREFIX` unused; `TEMPLATE_HEADER` repeated as a literal in `server.js` | Delete `COVER_PREFIX`, import `TEMPLATE_HEADER` |
| Maintainability | `backend/server.js:1355-1390` | Two loops repeat the same catalog route table | Declare the table once |
| Maintainability | `backend/server.js:2352`, `:2357` | Route-level `requireAuth` repeated after `api.use(requireAuth)` | Remove it, saving one session query |
| Maintainability | `vite.config.js:19`, `eslint.config.js:23` | `historyApiFallback` is not a Vite option; `ecmaVersion` is set twice | Delete both |
| Maintainability | `package.json:17`, `:20-21` | Three font packages used only by `/design/*` pages | Remove them with the design routes |
| Documentation | `CLAUDE.md`, `README.md:9` | Tables list incomplete; "Express" mentioned; "duplicates rejected" and "never lowers" do not match the code | Update the docs (see findings 11 and 13) |
| Performance | `backend/word.js:628-660` | Word generation uses synchronous file and zlib calls | Async reads and zlib, after measuring the largest template |
| Performance | `src/pages/EngineerPage.jsx:892-911` | `NextNumberPreview` is defined inside render and remounts every time | Move it to the top level |
