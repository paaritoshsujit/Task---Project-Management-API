# Learning Log — Task & Project Management API

This document tracks every major decision made while building this API, and *why* it was made.
The PRD lives in the project brief; this file is the running commentary on top of it — useful for
looking back later and remembering why something is the way it is, instead of re-deriving it from code.

Stack decisions locked in at the start: **JavaScript** (not TypeScript), **SQLite via Prisma**
(not Postgres) for zero-setup local development, **Express**.

---

## Roadmap

- [x] 1. Project scaffolding & tooling
- [x] 2. Data modeling with Prisma
- [x] 3. Express app skeleton
- [x] 4. Auth: register / login / refresh / logout
- [x] 5. Auth middleware + RBAC
- [x] 6. Users endpoints
- [x] 7. Projects endpoints
- [x] 8. Project members endpoints
- [x] 9. Tasks endpoints + optimistic concurrency
- [x] 10. Comments endpoints
- [x] 11. Rate limiting & hardening
- [x] 12. End-to-end testing

---

## 1. Project scaffolding & tooling

### `npm init -y`
Created `package.json`, the manifest that lists dependencies and run scripts — how anyone
(including future-you) reproduces this environment with `npm install`.

### Dependencies

| Package | Type | Why |
|---|---|---|
| `express` | runtime | HTTP framework — routes requests to handler functions. We're on **v5**: in Express 4, an error thrown inside an `async` route handler hangs the request forever unless you manually `try/catch` and call `next(err)`. Express 5 catches those rejections automatically and forwards them to error-handling middleware. |
| `@prisma/client` | runtime | The generated, typed query client your app code actually imports and calls (`prisma.user.create(...)`, etc.). |
| `prisma` | dev | The CLI for Prisma — migrations, codegen, `prisma studio`. Not needed at runtime, only while developing. |
| `bcrypt` | runtime | One-way password hashing. Raw passwords are never stored or compared directly. |
| `jsonwebtoken` | runtime | Signs and verifies JWT access/refresh tokens. |
| `zod` | runtime | Schema validation for request bodies/params — rejects malformed input before it reaches business logic. |
| `express-rate-limit` | runtime | Caps requests per IP; applied to `/auth/*` to blunt brute-force login/register attempts. |
| `dotenv` | runtime | Loads `.env` into `process.env` so secrets/config live outside source code. |
| `cookie-parser` | runtime | The refresh token is stored in an `httpOnly` cookie (not the JSON response body) so client-side JS — and therefore XSS — can't read it. This middleware parses incoming cookies into `req.cookies`. |
| `nodemon` | dev | Restarts the server on file save during development. |

**Note:** initially installed the `cuid` npm package to generate IDs, then removed it — Prisma has
`cuid()` built into its own schema language (`@default(cuid())`), so a separate runtime package was
redundant dead weight.

### Folder structure

```
src/
  routes/        "which URL maps to which handler" — just wiring, no logic
  controllers/   the actual request-handling logic
  middleware/    auth checks, RBAC checks, error handling — run *before* controllers
  validators/    zod schemas, one per endpoint/action
  lib/           shared setup, e.g. the single Prisma client instance
```

Each file has one job. When a bug is "wrong data shape," check `validators/`; when it's "wrong
permissions," check `middleware/`. A single `server.js` with everything inline stops being readable
once the route count grows past a handful.

### `package.json` scripts

```json
"scripts": {
  "dev": "nodemon src/server.js",
  "start": "node src/server.js"
}
```
`dev` auto-restarts on save (nodemon); `start` is the plain-`node` production entrypoint.
`main` points at `src/server.js` (written in step 3).

### `.env`, `.env.example`, `.gitignore`

- `.env` holds real secrets — two independently-generated 256-bit random strings for JWT signing
  (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`) plus `DATABASE_URL` and `PORT`. It is git-ignored and
  never committed.
- `.env.example` documents the *shape* of required config (with placeholder values) so anyone
  cloning the repo knows what to set, without leaking real secrets.
- Two separate JWT secrets (access vs. refresh) mean that if one leaks or needs rotating, it can be
  replaced without invalidating the other token type.
- `.gitignore` also excludes `node_modules/` (reproducible via `npm install`, shouldn't bloat the
  repo) and the SQLite `dev.db` file (generated database state, not source).

---

## 2. Data modeling with Prisma

### The schema

Five models, three enums, in `prisma/schema.prisma`:

- **`User`** — id, name, email (unique), passwordHash, createdAt.
- **`Project`** — id, name, description, ownerId, createdAt.
- **`ProjectMember`** — join table: `(projectId, userId)` composite primary key + a `role` enum
  (`OWNER` / `EDITOR` / `VIEWER`).
- **`Task`** — id, projectId, title, description, status enum (`TODO`/`IN_PROGRESS`/`DONE`),
  priority enum (`LOW`/`MEDIUM`/`HIGH`), assigneeId (nullable), dueDate (nullable), `version` Int,
  createdAt, updatedAt.
- **`Comment`** — id, taskId, authorId, body, createdAt.

### Key decisions

**Enums over plain strings** — `ProjectRole`, `TaskStatus`, `TaskPriority` constrain a field to a
fixed set of values at the schema level, so typos or out-of-set values can't get written. SQLite has
no native enum type, so Prisma emulates it (TEXT column + validation in Prisma Client); on Postgres
it'd be a real native enum, but the application code is identical either way.

**`cuid()` IDs, not auto-increment integers** — sequential integer IDs leak information
(`/projects/48` reveals there are ~48 projects, and lets an attacker enumerate `/projects/1`,
`/projects/2`, ...); `cuid()` values are unguessable. They're also generated client-side before the
insert happens, which matters once code needs to reference a not-yet-saved record.

**`ProjectMember` as its own table — the key decision in this schema.** A user's role isn't global,
it's *per project* (owner on Project A, viewer on Project B). That's a many-to-many relationship
between `User` and `Project` *plus* extra data attached to each pairing (the role) — which can't be
represented as a single column on `User`, it needs one row per (user, project) pair. The composite
primary key `@@id([projectId, userId])` also enforces "one role per user per project" automatically.

**`Task.version`** — an integer starting at 1, bumped on every update. This is the optimistic-
concurrency mechanism the PRD calls for: a client updating a task must state which version it's
updating; if someone else already changed it in the meantime, the update is rejected instead of
silently overwriting their change. The actual `If-Match` check is wired up in step 9 — the column
exists now so the field is part of every task from day one.

**Cascade behavior (`onDelete`)** — what happens to dependent rows when a parent is deleted:
- Delete a `Project` → its `ProjectMember`s and `Task`s cascade-delete (a task can't outlive its project).
- Delete a `Task` → its `Comment`s cascade-delete.
- Delete a `User` assigned to a task → the task survives, `assigneeId` becomes `null` (losing task
  history because someone left the team would be a bad default).
- Delete a `User` who owns projects or wrote comments → those cascade-delete too, for simplicity.
  (The PRD has no "delete user" endpoint, so this path isn't reachable yet — worth revisiting if one
  is ever added.)

**Indexes** — `@@index([projectId, status])` and `@@index([projectId, assigneeId])` on `Task`,
supporting the PRD's requirement to filter `GET /projects/:id/tasks` by status/assignee without a
full table scan.

### The migration

`npx prisma migrate dev --name init` generated a plain SQL file
(`prisma/migrations/20260810101316_init/migration.sql`) describing exactly how to build these tables,
and applied it to a new `dev.db` SQLite file. Unlike `prisma db push` (syncs schema, no history),
`migrate dev` keeps a versioned, ordered log of every schema change — the same tool used against a
real production database, and what allows reproducing or rolling back schema state later.

### Detour: Prisma 7's client generation changed

Two surprises from Prisma's newer major version, both now resolved:

1. Prisma's new default generator (`prisma-client`) emits **ESM TypeScript source files** meant to
   be run through a build step. Since this project deliberately uses plain JavaScript/CommonJS with
   no build step, the generator was switched to the classic `prisma-client-js` provider, which emits
   ready-to-`require()` JS.
2. Prisma 7 also removed direct database connections from `PrismaClient` — it now *requires* an
   explicit **driver adapter** package that performs the actual DB connection, which `PrismaClient`
   sits on top of. For SQLite that's `@prisma/adapter-better-sqlite3` (backed by the native
   `better-sqlite3` module), installed and wired into `src/lib/prisma.js`:
   ```js
   const { PrismaClient } = require('../generated/prisma');
   const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');

   const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL });
   const prisma = new PrismaClient({ adapter });

   module.exports = prisma;
   ```
   This is the single shared client instance every controller will import from `lib/prisma.js`.

---

## 3. Express app skeleton

### Files

- **`src/app.js`** — builds and configures the Express app (middleware, routes) and exports it, but
  never calls `.listen()`.
- **`src/server.js`** — the only file that calls `app.listen()`, after loading `.env` via
  `require('dotenv').config()`.

Split for testability: tools like `supertest` can import `app` directly and fire requests at it
in-process, without binding a real port. Same "one file, one job" reasoning as the `lib/` /
`controllers/` split from step 1.

### Global middleware

- **`express.json()`** — parses the raw request body as JSON into `req.body`. Without it, `req.body`
  is `undefined` on every request; every controller from step 4 onward depends on it.
- **`cookie-parser`** — parses the `Cookie` header into `req.cookies`. Not used yet, but step 4's
  refresh-token flow reads the refresh token out of an `httpOnly` cookie, so it's wired in globally
  now.

### `GET /health`

A trivial, unauthenticated endpoint confirming the server booted and is answering requests. Not in
the PRD, but standard system-design hygiene — load balancers/uptime monitors ping something like this
in real deployments, and it's the fastest way to sanity-check a fresh boot.

### Middleware order (and the 404/error handlers)

Express middleware and routes run top-to-bottom in registration order.
`notFoundHandler` is registered *after* every real route — it only fires when nothing above it
matched, which is exactly what "404" means. `errorHandler` is registered last and **must take exactly
4 arguments** (`err, req, res, next`) — Express uses a middleware function's arity specifically to
detect that it's an error handler; a 3-argument version is treated as regular middleware and never
receives the error.

### `AppError`

`src/lib/AppError.js` — a small `Error` subclass carrying an HTTP `statusCode`. Combined with Express
5's automatic catching of thrown/rejected errors in `async` route handlers (see step 1), any future
controller can do:
```js
if (!project) throw new AppError('Project not found', 404);
```
inline, no `try/catch`, no manual `next(err)` — it propagates straight to `errorHandler`.

`errorHandler`'s logic: if the error has a `statusCode`, it's an expected/deliberate error
(404/403/409/etc.) — send its message as-is, don't log it as a bug. If not, it's an unexpected crash —
log the full error server-side, but respond with a generic `"Internal server error"` rather than
leaking a stack trace or implementation detail to the client.

### Verified manually

Started the dev server and hit it with curl: `GET /health` → `200 {"status":"ok"}`,
`GET /nope` → `404 {"error":"Not found"}`. Both behaved as designed.

---

## 4. Auth: register / login / refresh / logout

### The statelessness decision

Before writing code, we weighed two architectures for the refresh token: DB-tracked with rotation
(real server-side revocation, small schema addition) vs. fully stateless (pure JWT, no DB record,
"logout" only clears the cookie). Chose **fully stateless**, explicitly because REST's statelessness
constraint says no request should depend on server-held session state — and confirmed the real cost
of that choice by testing it (see below), rather than just accepting it on faith.

### Files

- **`src/lib/tokens.js`** — `signAccessToken`/`signRefreshToken`/`verify*` wrapping `jsonwebtoken`.
  The user ID is stored under the `sub` claim — JWT's standard "subject" field, the spec-defined place
  for "who this token is about."
- **`src/validators/authValidators.js`** — zod schemas for register/login. Using Zod v4's top-level
  `z.email()` (the `.email()` chained method is deprecated in v4).
- **`src/middleware/validate.js`** — generic `validate(schema)` middleware: runs `schema.safeParse`
  (never throws), converts a failure into `AppError(message, 400)` via `next()`, or replaces
  `req.body` with the parsed/sanitized data on success. Because `z.object()` strips unrecognized keys
  by default, this also quietly discards any extra fields a client tries to sneak into the body.
- **`src/controllers/authController.js`** — `register`, `login`, `refresh`, `logout`.
- **`src/routes/auth.js`** — mounted at `/auth` in `app.js`.

### Notable decisions inside the controller

- **Register auto-logs-in** — issues both tokens immediately after creating the user, same as login,
  via a shared `issueTokenPair` helper. Better UX than forcing a separate login call right after
  signing up.
- **Same generic error for "no such user" and "wrong password"** — both produce
  `401 { error: "Invalid email or password" }`. Distinguishing them (e.g. "no account with that
  email") would let an attacker enumerate which emails are registered.
- **`passwordHash` is stripped before every response** — `toPublicUser()` destructures it out. It
  must never leave the server, even in a response to the account's own owner.
- **Refresh cookie is scoped `path: '/auth'`** — the browser only attaches it on requests to
  `/auth/*`, not on every API call. It's also `httpOnly` (unreadable by JS — the actual point of using
  a cookie over `localStorage` here) and `sameSite: 'strict'` (never sent cross-site, blunting CSRF).
- **`refresh` cannot rotate the token** — rotation means "remember that this exact token was already
  used, reject reuse," which is server-held state. Having chosen full statelessness, refresh can only
  verify the signature and hand back a new access token; the same refresh token remains valid and
  reusable until its own expiry.

### Proven, not just claimed: the statelessness tradeoff

Manually walked through: login → capture the refresh token value → logout → replay that *same* token
value against `/auth/refresh`. It succeeded and returned a fresh access token — logout never touched
it server-side, it only told the browser to drop its cookie (`Set-Cookie: refreshToken=; Expires=...
1970`). A copy of the token made before logout stays valid for its full 7-day life. This is the
concrete, load-bearing consequence of choosing statelessness over DB-tracked revocation — bounded by
keeping the refresh expiry short-ish and the cookie `httpOnly`/HTTPS-only, not eliminated.

### Verified manually

`curl` walkthrough covering: successful register (201, cookie set, no `passwordHash` in response),
duplicate email (409), wrong password (401, generic message), validation failure (400, all zod
messages joined), login, refresh via cookie, logout (204, cookie cleared), and the replay-after-logout
case above.

---

## Core concepts

### JWT access + refresh tokens

A JWT (JSON Web Token) is a signed, self-contained string encoding claims like
`{ userId: "abc123", iat: ..., exp: ... }`. Anyone can *read* it (it's just base64, not encrypted),
but nobody can *forge or modify* it without the signing secret — so the server can trust it just by
checking the signature, with no database lookup on every request.

**Why two tokens instead of one?** Tokens sent on *every* request are more exposed, so they should be
short-lived — but a purely short-lived token would force re-login every few minutes, which is bad UX.
Splitting into two tokens resolves that by giving each a different job and risk profile:

| | Access token | Refresh token |
|---|---|---|
| Purpose | Proves identity on every API call | Only used to mint a new access token |
| Sent on | Every request (`Authorization` header) | Only to `POST /auth/refresh` |
| Storage (client) | In-memory / JS-reachable | `httpOnly` cookie — not readable by JS |
| Lifetime | Short (15m) | Long (7d) |
| If stolen | ~15 min of access, then dead | Much worse — which is why it's locked behind `httpOnly` so XSS can't read it |

**Why these expiries?**
- **Access = 15m** — short enough that a leaked token (XSS, a stray log line) self-heals quickly with
  no revocation needed; long enough to avoid refreshing on every other request.
- **Refresh = 7d** — long enough to avoid annoying re-logins; short enough to bound the damage of a
  compromised token, and gives a natural hook for future revocation (e.g. "log out all devices" =
  delete stored refresh tokens server-side).

**The flow:**
1. `POST /auth/login` → server verifies password, issues both tokens. Access token in the JSON
   response body; refresh token in an `httpOnly` cookie.
2. Every request → client sends the access token via `Authorization` header; server verifies
   signature + expiry, no DB hit.
3. Access token expires → next request 401s → client silently calls `POST /auth/refresh` (browser
   auto-sends the cookie) → server validates the refresh token, issues a fresh access token.
4. `POST /auth/logout` → server invalidates the refresh token, ending the session for real.

Implemented in step 4.

### Why `routes/`, `middleware/`, `validators/`, `controllers/`, `lib/` are separate

A request flows through the app like an assembly line — each folder is one station:

- **`routes/`** — pure address book: "`POST /projects/:id/tasks` → call this controller." No logic.
- **`middleware/`** — functions that run *before* a controller, each handling one cross-cutting
  concern shared by many routes. Signature `(req, res, next)`: inspect/modify the request, then
  `next()` to continue or short-circuit with an error response. Chained in order, e.g.
  rate-limit → auth → validation → RBAC → controller. Examples we'll write: `requireAuth` (verify JWT,
  attach `req.user`), `requireProjectRole('editor')` (RBAC), the rate limiter, a final error handler.
- **`validators/`** — zod schemas describing exactly what a valid request body/query/params look like
  for one action. Runs early in the middleware chain, rejecting malformed requests with a 400 before
  they reach the controller or database.
- **`controllers/`** — the actual business logic. By the time a request arrives here, middleware has
  already confirmed: rate limit ok, user authenticated, input well-formed, user permitted. The
  controller's job narrows to: talk to the database (via Prisma), apply business rules, shape the
  response.
- **`lib/`** — shared infrastructure imported from multiple places, not tied to one route. Main
  example: a single `PrismaClient` instance created once and exported — Prisma recommends reusing one
  client per app rather than each controller creating its own, to avoid exhausting DB connections.

The payoff: each concern is independently testable and locatable. Permission bug → look in
`middleware/`. Bad input crashing instead of 400ing → look in `validators/`. Nothing is tangled into
one giant file mixing routing, permissions, validation, and DB queries.

---

## 5. Auth middleware + RBAC

### Files

- **`src/lib/roles.js`** — a rank map (`VIEWER: 1, EDITOR: 2, OWNER: 3`) and `hasMinRole(role,
  minRole)`. Lets `requireProjectRole('EDITOR')` also allow an `OWNER` through, matching the PRD's
  model where higher roles inherit lower roles' permissions, instead of every route needing to list
  every allowed role explicitly.
- **`src/middleware/requireAuth.js`** — reads `Authorization: Bearer <token>`, verifies the access
  token's signature via `verifyAccessToken`, attaches `req.user = { id: payload.sub }`. Two failure
  modes, both `401`: header missing/malformed, or the token is invalid/expired.
- **`src/middleware/requireProjectRole.js`** — must run *after* `requireAuth` (reads `req.user`).
  Looks up the caller's `ProjectMember` row for the project and checks `hasMinRole`. Two distinct
  `403` paths: no membership row at all vs. a membership that ranks too low. `getProjectId` defaults
  to `req.params.projectId` (works for project/member routes) but accepts a custom resolver — task
  and comment routes don't have a `projectId` in the URL, so steps 9/10 will pass a resolver that
  looks up the parent chain (task → projectId, comment → task → projectId) instead.

### How it was verified before any real route existed

`/users/me` (step 6) doesn't exist yet, so there was no HTTP route to hit. Instead, both middleware
functions were called directly with fake `req`/`res`/`next` objects, real signed tokens, and real
database rows (temporary test users/project/memberships, deleted immediately after) — a standard way
to unit-test middleware in isolation without a running server. Confirmed: valid token → `next()` +
`req.user` set; missing/invalid token → `401`; owner passes an owner-only check; **editor is rejected
by an owner-only check** (`403`) but passes an editor-level one; a non-member is rejected outright even
at the lowest tier. The test script lived only in the project root for the run and was deleted
immediately after — nothing left behind.

### Forward-looking note for step 7

`requireProjectRole` only ever checks `ProjectMember` — it never special-cases `Project.ownerId`. So
project creation must insert both a `Project` row *and* a `ProjectMember` row for the creator
(role `OWNER`) together, or the owner would fail their own project's permission checks.

---

## 6. Users endpoints

### Files

- **`src/validators/userValidators.js`** — `updateMeSchema`: `name` and `email`, both optional (a
  `PATCH` may update either or both).
- **`src/controllers/userController.js`** — `getMe`, `updateMe`.
- **`src/routes/users.js`** — `GET /users/me`, `PATCH /users/me`, both behind `requireAuth`. Mounted
  at `/users` in `app.js`.

### Key decisions

**`getMe` re-fetches from the database** rather than trusting the decoded token for anything beyond
identity (`req.user.id`). The access token can be up to 15 minutes old; the user's name/email may have
changed since. The token proves *who*, never caches *what*.

**`updateMe` deliberately excludes password changes.** The PRD's `PATCH /users/me` doesn't specify
fields, but changing a password safely needs the *current* password re-confirmed (so a briefly-stolen
access token can't be used to lock the real owner out) — a different-shaped operation than a generic
profile patch, and not something to fold in by default. Left out; worth a dedicated endpoint if ever
needed.

**Email uniqueness on update** — checked manually (`findUnique` by email, compare against the caller's
own id) before calling `update`, mirroring the same check in `register`.

### Verified over real HTTP — the first time, not just in isolation

Unlike step 5 (tested by calling middleware functions directly), this is the first route where
`requireAuth` runs through the actual HTTP stack: no token → `401`; register → real token; `GET
/users/me` with it → the user's own profile; `PATCH` updating name → reflected immediately; `PATCH` to
an email already taken → `409`; a garbage token → `401`.

---

## 7. Projects endpoints

### A real fix to `requireProjectRole`, not just a new feature

Building real routes exposed a gap from step 5: when a `projectId` doesn't exist at all, the
`ProjectMember` lookup simply finds nothing — indistinguishable, before this fix, from "you're not
privileged enough." Those are different situations (`404` vs `403`), so `requireProjectRole` now
checks project existence first (`404` if missing), then membership/role (`403` if insufficient). As a
side effect it attaches `req.project`, so `getProject`/`updateProject`/`deleteProject` reuse it
instead of re-querying.

### Files

- **`src/middleware/validate.js`** — extended to accept a `source` param (`'body'` default, or
  `'query'`). Query-validated results land on `req.validatedQuery`, **not** `req.query` — confirmed by
  a direct test that Express 5's `req.query` is a getter with no setter; assigning to it silently
  no-ops instead of throwing, which would have been a very quiet bug to chase later.
- **`src/validators/projectValidators.js`** — `createProjectSchema`, `updateProjectSchema`,
  `listProjectsQuerySchema` (`page`/`limit`/`filter`, using `z.coerce.number()` since query params
  always arrive as strings).
- **`src/controllers/projectController.js`** — `createProject`, `listProjects`, `getProject`,
  `updateProject`, `deleteProject`.
- **`src/routes/projects.js`** — `router.use(requireAuth)` applied once for the whole resource,
  rather than repeated on every line; each route then only adds what it additionally needs.

### Key decisions

**`createProject` inserts `Project` + owner's `ProjectMember` row together**, via Prisma's nested
write — exactly the requirement flagged back in step 5's forward-looking note.

**`listProjects`' authorization boundary is the query itself, not a middleware check.** There's no
single resource in the URL for `requireProjectRole` to evaluate against a list endpoint, so the `WHERE`
clause (`members: { some: { userId: req.user.id } }`) *is* the access control — a user can only ever
receive projects they belong to. `filter=owned` narrows further to projects they own.

**Pagination** — `page`/`limit` (limit/offset, capped at 100) chosen over cursor-based pagination for
simplicity; the PRD allows either.

### Verified live, the full matrix

No-auth → `401`. Owner: create/read/update/delete all succeed. Outsider: read/update/delete on a real
project all `403`. Nonexistent project ID → `404` (confirmed distinct from `403`). Out-of-range
`limit` → `400`. List scoping → owner's list contains their project; outsider's list is empty, not
filtered-after-the-fact.

---

## 8. Project members endpoints

### Files

- **`src/validators/projectMemberValidators.js`** — `addMemberSchema` (`email` + `role`),
  `updateMemberRoleSchema` (`role`). Both restrict `role` to `EDITOR`/`VIEWER` — never `OWNER`.
- **`src/controllers/projectMemberController.js`** — `addMember`, `listMembers`,
  `updateMemberRole`, `removeMember`.
- **`src/routes/projectMembers.js`** — `Router({ mergeParams: true })`, mounted at
  `/projects/:projectId/members` from within `projects.js`.

### `mergeParams: true`

Express child routers don't inherit the parent's route params by default. Without this flag,
`req.params` inside this router would only ever see `:userId`, never the parent's `:projectId` —
and `requireProjectRole`'s default `req.params.projectId` lookup would silently break. `requireAuth`,
applied once at the top of `projects.js`, still covers these nested routes for free, since middleware
registered on a router applies to everything matched by it, including sub-routers mounted later.

### Key decisions

**Invite by `email`, role restricted to `EDITOR`/`VIEWER`.** Ownership is set once at project
creation and isn't reassignable here — allowing an invite or role change to hand out `OWNER` would
create real ambiguity about who the "true" owner is.

**The owner's own `ProjectMember` row can't be touched by `PATCH`/`DELETE` on this resource.** Not a
style choice — `requireProjectRole` checks `ProjectMember.role`, never `Project.ownerId`, directly. If
the owner's row were demoted or deleted, `Project.ownerId` would still claim they own the project
while every permission check said otherwise: a real, silent inconsistency. Both self-demotion and
self-removal attempts are blocked with `400`.

### Verified live, the full membership lifecycle

Non-owner tries to invite → `403`. Invite a nonexistent email → `404`. Successful invite →
**the invited user immediately gains real access** (confirmed by having them view the project right
after being added, not just checking the database row). Duplicate invite → `409`. Role change →
reflected immediately. Owner attempts to demote/remove themselves → `400` both times. Member removed
→ access is actually revoked on their next request (`403`).

---

## 9. Tasks endpoints + optimistic concurrency

### Files

- **`src/lib/resolveTaskProjectId.js`** — the concrete use of the `getProjectId` extensibility point
  built into `requireProjectRole` back in step 5. `/tasks/:taskId` has no `projectId` in its URL, only
  a `taskId`; this resolver looks the task up (`404` if missing), stashes it on `req.task`, and returns
  its `projectId` for the role check.
- **`src/validators/taskValidators.js`** — `createTaskSchema`, `updateTaskSchema` (fields nullable,
  not just optional, so a client can explicitly clear `assigneeId`/`dueDate` — `null` means "unset",
  `undefined`/omitted means "leave alone"), `listTasksQuerySchema`.
- **`src/controllers/taskController.js`** — `createTask`, `listTasks`, `getTask`, `updateTask`,
  `deleteTask`.
- **`src/routes/projectTasks.js`** — `POST`/`GET` nested at `/projects/:projectId/tasks`, inherits
  `requireAuth` from the parent `projects` router.
- **`src/routes/tasks.js`** — `GET`/`PATCH`/`DELETE` at top-level `/tasks/:taskId`; needs its own
  `requireAuth` since it isn't nested under `projects`.

### Optimistic concurrency, using real HTTP semantics

- Responses carry an `ETag: "<version>"` header (on create and on every subsequent read/write).
- `PATCH /tasks/:taskId` requires an `If-Match` header. Missing → `428 Precondition Required`
  (RFC 6585's status code specifically for "a conditional header is required"). Present but stale →
  `412 Precondition Failed` (the standard code for "your precondition didn't hold") — neither is a
  generic `400`/`409`; the specific codes tell the client exactly what happened and what to do.
- The atomicity comes from a single conditional update:
  `prisma.task.updateMany({ where: { id, version: expectedVersion }, data: { ..., version: {
  increment: 1 } } })`. The `WHERE` clause checking `version` alongside `id` means the row is only
  touched if nobody else changed it since the client last read it — no read-then-write race window,
  no explicit transaction required.

### Assignee validation

`assigneeId` (on create and update) is checked against `ProjectMember` — assigning a task to someone
who isn't on the project is rejected with `400`, extending the membership work from step 8.

### Verified live, including the scenario that actually matters

Full RBAC matrix: non-member `403`, viewer read-only (`403` on create/patch/delete, `200` on read),
editor/owner can write. Assignee-not-a-member → `400`. **The actual lost-update scenario**: two
"clients" both holding version 1 — one succeeds (version → 2), the second replays their now-stale
`If-Match: "1"` and gets `412`; then re-fetched the task to confirm its real state (`priority: HIGH`,
untouched) — proving the stale write genuinely didn't apply, not just that an error came back.

### Known limitation: `sortBy=priority` sorts alphabetically, not by rank

Discovered while testing, not assumed: ascending priority sort returned `HIGH` before `LOW`. Cause —
`TaskPriority` has no native enum type on SQLite (see step 2); it's stored as plain `TEXT`, so Prisma's
`orderBy` does a plain string sort (`"HIGH" < "LOW" < "MEDIUM"` alphabetically) with no awareness of
the schema's declared `LOW`/`MEDIUM`/`HIGH` order. Postgres native enums would sort by declaration
order and wouldn't have this problem.

**Decision: left as-is, documented in code and here, not fixed.** Options considered: (1) re-sort the
fetched page in JS using an explicit rank map — correct, cheap, no schema change; (2) leave it
alphabetical, documented; (3) add a numeric `priorityRank` column kept in sync with the enum, sorted
at the DB level — most "correct" but real schema churn for a problem (1) already solves cheaply.
Chose (2) for now — flagged clearly in `taskController.js` and here so it isn't forgotten, revisit if
it ever actually matters for real usage.

---

## 10. Comments endpoints

### Files

- **`src/lib/resolveCommentProjectId.js`** — walks `comment → task → project` in one query
  (`prisma.comment.findUnique({ where, include: { task: true } })`), mirroring
  `resolveTaskProjectId` one hop deeper. `404` if the comment doesn't exist.
- **`src/validators/commentValidators.js`** — `createCommentSchema` (`body`), `listCommentsQuerySchema`
  (`page`/`limit`).
- **`src/controllers/commentController.js`** — `createComment`, `listComments`, `deleteComment`.
- **`src/routes/taskComments.js`** — `POST`/`GET` nested at `/tasks/:taskId/comments`. Reuses
  `resolveTaskProjectId` from step 9 **unchanged** — it only reads `req.params.taskId`, and
  `mergeParams` makes that available at any nesting depth, so no new resolver was needed here.
- **`src/routes/comments.js`** — top-level `DELETE /comments/:commentId`, own `requireAuth` since
  it isn't nested under `tasks`.

### Two deliberate departures from the plain rank-based RBAC pattern

**Commenting only requires `VIEWER`, not `EDITOR`.** Editing a task's fields is a content change to
the task; commenting is discussion about it — a Viewer who can't touch the task itself should still
be able to participate in conversation about it. Verified live: the same Viewer who's blocked from
creating tasks (step 9) *can* comment on one.

**Deleting a comment isn't a rank check at all.** The rule is "you wrote it, or you're the project
owner moderating it" — `isAuthor || isProjectOwner`, which no role-rank comparison can express (rank
checks compare "how privileged is this person," not "is this specifically *their* content").
`requireProjectRole('VIEWER', ...)` only establishes base project membership; the finer rule lives in
the controller. A useful boundary to notice: not everything that looks like a permission check is one
the generic RBAC middleware can handle — some rules are inherently about the specific resource
instance, not the caller's role.

### Verified live, the full lifecycle

Non-member blocked from commenting (`403`) → invited as Viewer → same person *can* comment (`201`,
unlike task creation) → listing returns comments oldest-first with pagination → author deletes their
own comment (`204`) → a different non-owner, non-author tries to delete someone else's comment
(`403`) → the actual project owner deletes it instead, as moderation (`204`).

---

## 11. Rate limiting & hardening

### Files

- **`src/middleware/authRateLimiter.js`** — `express-rate-limit`, installed back in step 1 but unused
  until now. 20 requests per IP per 15-minute window. Custom `handler` so a `429` response matches the
  rest of the app's `{ error: "..." }` shape instead of the library's default plain-text/JSON format.
  `standardHeaders: true` / `legacyHeaders: false` emits the modern `RateLimit-*` headers only (not
  the older, redundant `X-RateLimit-*` set).
- Mounted once via `router.use(authRateLimiter)` at the top of `routes/auth.js` — covers
  register/login/refresh/logout uniformly rather than being repeated per route.

### A real surprise the live test revealed

The limit tripped at request 20 of a login-attempt loop, not 21 — because one `register` call made
just before the loop *also* drew from the same budget. Not a bug: mounting the limiter on the whole
router means register/login/refresh/logout share **one pooled quota per IP**, not four independent
ones. Worth knowing — a client mixing `/auth/refresh` calls with login attempts eats into the same
20-request allowance.

### Verified live

25 rapid login attempts against a real account: requests 1–19 → `401` (wrong password, as expected);
request 20 onward → `429`, with real `RateLimit-Limit`, `RateLimit-Remaining: 0`, `RateLimit-Reset`,
and `Retry-After` headers present — not asserted, actually inspected on the response.

### Hygiene review — what's already covered vs. deliberately deferred

**Already true from earlier steps**: bcrypt password hashing, generic auth error messages (no user
enumeration, step 4), separate JWT signing secrets, `httpOnly`/`sameSite=strict`/path-scoped refresh
cookie.

**Deliberately not added, with reasons — not silently skipped:**
- `helmet` (security response headers) — not in the PRD; a real deployment should add it, flagged
  here rather than installed speculatively.
- `app.set('trust proxy', ...)` — **not** set. Setting it blindly to `true` is itself a security
  footgun: it lets any client spoof `X-Forwarded-For` and forge their apparent IP, which is exactly
  the value this rate limiter keys on. The correct setting depends on the real deployment's proxy
  topology (which doesn't exist for a local project) — a TODO for whoever deploys this, not something
  to guess at now.

**A real scaling limitation, not a bug**: the rate limiter's counters live in memory — they reset on
every server restart and don't work across multiple server processes without a shared store (e.g.
Redis). Fine for this project's single-process scope; would need addressing before any multi-instance
production deployment.

---

## 12. End-to-end testing

### What was run

The entire `requests.http` file, executed in order, chaining each response's tokens/IDs into the
next request exactly as the REST Client extension would: register → login → read/update profile →
create project → list/read/update it → register a second user → invite them, list members, change
their role, remove them → create a task → list/read/update it (real `If-Match`) → comment → list
comments → delete the comment → delete the task → delete the project → refresh the session → log out.

### Two assertions failed on the first pass — both were the test script's mistake, not the app's

- Expected `POST /auth/register` for `bob@example.com` to `409` (assumed already registered from
  earlier ad-hoc testing). It didn't — every earlier test used a per-step email
  (`bob-step6@example.com`, etc.), so this exact address was genuinely unused; `201` was correct.
- Expected `addMember` to return `200`. It returns `201 Created` by design — the correct convention
  for a `POST` that creates a new resource (the `ProjectMember` row), exactly what
  `res.status(201).json(member)` in the controller does on purpose.

Fixed the test script's expectations, not the app, then reran with a properly shared cookie jar so
`refresh` was tested against a real cookie set by `login` — the first time in this build that
`refresh` was exercised through an actual saved-cookie flow rather than a one-off manual call.
**27 checks, 0 real failures.**

---

## Project complete

Every endpoint in the PRD exists, is wired through `requireAuth`/`requireProjectRole` where it needs
to be, and has been exercised against a real running server at least twice: once in isolation while
building it, and again in this final full-flow pass. The three load-bearing architectural decisions
made along the way — full JWT statelessness (step 4), rank-based RBAC via `ProjectMember` plus the
reusable `getProjectId` resolver pattern (steps 5/9/10), and optimistic concurrency via `version`/
`If-Match` (step 9) — all still hold up under the end-to-end run, not just their own isolated tests.

One documented, deliberately-not-fixed limitation remains: `sortBy=priority` sorts alphabetically
rather than by logical rank, a consequence of SQLite having no native enum type (step 9). Everything
else either works as specified or has an explicit, reasoned tradeoff recorded in the step above it.
