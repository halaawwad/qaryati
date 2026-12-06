# Phase 11 checkpoint — Final validation (2026-12-05)

**Status: accepted within the implemented scope, with the limitations below.**
- The final review is done. The local app container was rebuilt (approved) and serves backend changes 1 and 2.
- Every planned write scenario passed in an isolated environment.
- Public read-only validation passed on the real stack.
- Signed-in read-only validation passed on the real stack with the existing editor and admin accounts. The owner signed in manually; no passwords were handled and nothing was written.
- **Retained limitations:**
  - geographic enrichment stays disabled, and no provider was called;
  - a deactivated account's, or a demoted account's, previously issued access token keeps its old permissions until it expires (15 minutes by default).
- **Not covered on the real stack:**
  - the real database has no reviewer account, so reviewer-only behaviour was validated on the isolated stack only;
  - neither real editor owns a live record, so an editor's own-pending edit link was validated on the isolated stack only;
  - see "Still untested".

## Automated results (all run in this session, after backend change 2)
| Check | Result |
|---|---|
| Frontend `node --test frontend/tests/*.node.mjs` | 283/283 pass (after the real-stack signed-in fixes) |
| Backend `npm.cmd test` (Vitest) | 2,767/2,767 pass, 93 files (no backend code changed in the final review; not rerun) |
| `npm.cmd run typecheck` / `npm.cmd run build` | pass / pass (rerun after the final fixes) |
| `npm.cmd run test:integration:isolated` (disposable PostgreSQL + Redis per suite) | 23 suites, 578 tests, 0 failures/skips, incl. the new `ownership` suite (backend unchanged since; not rerun) |
| `node --check` on every frontend `.js` and test | pass |
| ESM link check (every `js/*.js` imported by Node, named exports resolved) | 34/34 (rerun) |
| `git diff --check`, untracked files checked for trailing whitespace and mixed line endings | clean |

The runner has no per-suite filter, so the ownership suite ran as part of the full isolated run.

## Real-stack rebuild and validation (2026-12-05, approved)

**Before the rebuild:**
- `docker compose ps`: app, postgres and redis all healthy.
- postgres `a59293d1407d…`, volume `qaryati_postgres_data`; redis `ad105a3b3e19…`, volume `qaryati_redis_data`.
- Migrations: 5 in `prisma/migrations`, 5 applied, 0 unfinished. `prisma/` is unchanged against HEAD.
- Build context is `.`. `.dockerignore` excludes `node_modules`, `dist`, `.env*`, tests and docs.
- Read-only record baseline: villages 16, sources 19, population 140, names 6, users 3, landmarks 16, audit logs 33.

**Rebuild:** `docker compose up -d --no-deps --build app`. Only the app was recreated (new id `05d4853b8e1a`). The startup log shows "No pending migrations to apply" and "Server listening", and health is `healthy`.

**After the rebuild:**
- PostgreSQL and Redis kept the same container ids, start times (2026-12-04) and volumes.
- Every record count is unchanged.
- The live API now behaves as expected:
  - `createdByMe=true` without a token returns 401 with `Vary: Origin, Authorization`;
  - an invalid token returns 200, the guest body, and `Cache-Control: private, no-store`;
  - village detail names carry `verificationStatus` and `version`, and guests get no `isOwn`.

**Real stack, read-only, guest (frontend :5173 serving the current working tree → API :3000):**
| Check | Result |
|---|---|
| Home, villages directory, village page (Beita), sources, about | PASS: all API calls 200, no errors on the page |
| Village details: alternate names with status badges, coverage table (6 sections), statistics, nearby, map (zoom controls, markers, tiles) | PASS |
| Signed-in-only pages as a guest (review, My records, change requests, admin users, names management) | PASS: sign-in prompt, no requests sent |
| English + dark at 360px (8 pages): no page overflow, no interface Arabic left | PASS |
| Arabic (RTL) + dark at 768px, Arabic + light at 1280px: no overflow | PASS |
| Console | No errors from this pass. Two older entries (a 404 that did not reproduce, and a `setPointerCapture` error raised by a synthetic test pointer event from an earlier script) are not caused by real use |

**Real stack, signed in, read-only (2026-12-05).**

The account owner signed in manually in the Browser pane, first as the existing editor and then as the existing admin. The real database has 1 admin, 2 editors and no reviewer. No disposable accounts or records were created, no record or account was modified, and no form was submitted. The only writes were the sign-ins and sign-outs themselves, which touch session tokens, not records.

Record counts were identical before and after the session (see "Persistent data check" below).

*Session 1: editor*
| Check | Result |
|---|---|
| Navigation: My records and Change requests only; no Review or Users | PASS |
| My records: `createdByMe=true` reads for villages and sources, then the 7 per-village sections for Battir, each sent with the token (200) | PASS. Empty, which is correct: both editor-owned records in the DB are soft-deleted |
| Ownership: Battir landmarks return `isOwn:false` (proves the token was sent); no edit links on others' rows | PASS |
| Others' records by direct URL: Battir village (pending), a pending source, a pending landmark, all created by someone else | PASS: "created by another user" or a read-only detail; no form |
| Verified records by direct URL: Burin village, a verified source | PASS: "reviewed records are not edited directly"; no form |
| Content, population and names management: add forms open, not submitted; others' names have no edit link | PASS |
| Change requests: own list (200), empty | PASS |
| `#/review` and `#/admin/users`: role notice, no data requests | PASS |
| Own pending record edit link | Not possible on real data (no live editor-owned record); covered on the isolated stack |
| English and dark mode, 10 signed-in pages: no overflow | PASS after fix 5 |
| Network: every GET 200 and every OPTIONS 204; the only POST was the sign-in. Console: no new errors | PASS |

*Session 2: review workspace (admin account, since no reviewer account exists)*
| Check | Result |
|---|---|
| Pending villages list (14) and sources list (16), with verify and reject buttons | PASS: matches the DB exactly |
| Cross-village scan, "scan next batch" ×3: 15 of 15 villages, 14 with pending records, scan complete, button disabled | PASS: each per-village, per-section count matches a direct DB count |
| Village queue (Battir): coverage panel plus 20 pending rows across sections, each with verify and reject | PASS: matches the DB |
| Names queue (Beita) and name detail: verify, reject, delete and edit form present (not used) | PASS |
| Moderation permissions: verified records show reject only; pending records show verify and reject; delete for admin | PASS |
| Rate limiting: repeated scans during testing reached the global limit of 300 requests per 15 minutes. The scan showed "Too many requests" with a request id and stayed retryable | PASS (correct handling) |
| Reviewer-specific behaviour (reviewer has no delete, no Users link) | Validated on the isolated stack only |

*Session 3: admin*
| Check | Result |
|---|---|
| Navigation: Review, Users, My records, Change requests | PASS |
| Users list (3 users, filters) and details | PASS |
| Another user's detail: role selector and "deactivate account" present, not submitted | PASS |
| Own account: no controls, plus the "cannot change your own role" note | PASS |
| Source management: list, edit forms for verified (save, reject, delete) and pending (save, verify, reject, delete) sources | PASS |
| Village management (Burin verified, Battir pending), content edit (landmark), population detail (preferred badge, review buttons) | PASS: forms open, nothing submitted |
| Map (tiles, markers, attribution) and coverage panels | PASS |
| English and dark mode on signed-in pages (review, village queue, users, user detail, village, source, name, population, My records, change requests): no overflow; only stored content (village names) left in Arabic | PASS after fixes 5, 7 and 8 |
| Console: no new errors. Network: all 200 or 204, except the 429s caused by the testing volume | PASS |

*Persistent data check (read-only queries, before the editor sign-in and after the admin sign-out):* identical.

| villages | sources | population | names | users | landmarks | events | heritage | economy | facilities | change requests | audit logs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 16 | 19 | 140 | 6 | 3 | 16 | 2 | 9 | 26 | 17 | 0 | 33 |

- The latest `updated_at` across villages, sources, population, landmarks and users was unchanged (2026-12-05 10:32:37).
- Every user kept their role and active status (1 admin, 2 editors, all active).
- Containers were unchanged: app `05d4853b8e1a`, postgres `a59293d1407d`, redis `ad105a3b3e19`, all healthy.

*Restored afterwards:* Arabic, light mode and the desktop viewport. Signed out, and only the language and theme preferences remain in storage.

**Remaining isolated checks (executed in this pass on a disposable stack, then removed):**
| Scenario | Result |
|---|---|
| Editor edits own pending source in the UI: edit link shown, save persisted (title changed, v2, still PENDING); another editor's PATCH gets 403 | PASS |
| Two-tab conflict on an alternate name (owner): 409 message, form locked, resubmit sends nothing, explicit reload shows the other tab's value and unlocks | PASS |
| Two-tab conflict on a population record (owner): same behaviour | PASS |
| Village-tab moderation row (reviewer, two tabs): tab A verifies; tab B's reject gets 409. The row locks (no resend); the recovery notice and "reload data" button appear; the fresh read shows VERIFIED with only "reject" (v2) enabled | PASS |

## Final review and authenticated validation (2026-12-05)

**Runtime finding (historical; resolved by the approved rebuild above):** the running `qaryati-app-1` container was **stale**.
- Its image was built 2026-12-04 10:10, before backend changes 1 and 2, and has no source mounts.
- Probe: `GET /api/v1/villages?createdByMe=true` without a token returns 200 with `Vary: Origin` only. The new code returns 401 with `Vary: Origin, Authorization`.
- Village detail names carry no `version` or `verificationStatus`, so change 1 is missing too.
- A successful `npm run build` does not update it. Rebuilding replaces only the app container. The image's start command runs `prisma migrate deploy`, a no-op here because the change adds no migrations. The PostgreSQL and Redis containers and their volumes are untouched.
- Command, **pending approval** (do not add `-v` or `down`):

  `docker compose up -d --build app`

**Isolated environment used instead** (all disposable, removed afterwards; the persistent DB, containers and real accounts were untouched):
- tmpfs PostgreSQL 16 and Redis 7, labelled `qaryati.phase11=disposable`, on 127.0.0.1:55441/56391, with all migrations applied;
- the freshly built `dist/server.js` on :3001 with geo disabled (no provider requests). Login and global limits were raised for repeated test logins;
- the frontend served on http://localhost:5180 by a harness that changes only `js/config.js` to point at :3001. This keeps the real cross-origin path (CORS, preflights, Authorization);
- synthetic accounts (admin, two reviewers, three editors; generated passwords kept in the session scratchpad only) and fixture villages, sources and population.

**Defects found and fixed**
1. *Protected GETs sent no token* (`js/api.js`). The change-request list and detail, the `/users` list and detail, and geo candidates all returned 401 in a real browser, so change-request withdrawal, the review pages and admin user management did not work. Mocked tests did not check tokens.

   Fix: an explicit `PROTECTED_READ` list mirroring the backend's strict-auth GET routes. These reads now send the token, with a single refresh-and-retry on 401 that stops on an account switch. Regression tests are in `tests/ownership.node.mjs`.
2. *My records hid the edit link on an editor's own pending village.* Village list items have no `version`, and the hint required one.

   Fix: the hint uses the module's permission rule only, since every edit page re-reads and re-checks. The unit test now uses the real list shape.
3. *English mode left 7 signed-in helper sentences in Arabic*: the change-request intro, population, content and source-selector hints, and the admin note. Dictionary entries were added in `js/i18n.js`.
4. *Docs correction:* preflights are **not** counted by the global rate limiter. `cors` answers OPTIONS before the limiter runs: three preflights left `RateLimit remaining` unchanged.

Found during the real-stack signed-in sessions (frontend only):

5. *The source selector's blank option stayed Arabic in English mode* ("اختيار مصدر" / "دون مصدر"). The `<select>` is excluded from page translation because its options are stored titles. Fix: `js/source-selector.js` translates the blank label itself. A regression test was added in `tests/source-selector.node.mjs`.
6. *Zero counts in the cross-village scan table were a hard-coded Latin `0`,* next to Arabic-Indic digits. Fix: `js/review-pages.js` uses `num(0)`.
7. *The admin deactivation note overstated revocation.* It said deactivation or a role change "ends its current sessions". Code check: deactivation revokes refresh tokens only; a role change revokes nothing and takes effect at the next refresh. Fix: the Arabic text in `js/admin-pages.js` and its English entry in `js/i18n.js` now state that a previously issued access token keeps its previous permissions until it expires (15 minutes by default). No authentication behaviour changed.
8. *The village and source management help sentence had no English entry* ("الحقول الاختيارية الفارغة تُحذف قيمها عند التعديل؛ …"). Fix: a dictionary entry in `js/i18n.js`, with a test in `tests/ui-prefs.node.mjs`.

**Code review notes (no change needed):**
- 16 optional-auth routes, with the correct ownership entity per module.
- The filter is inside each repository `where`, before pagination and counts.
- `ownerArgs` throws 401 inside the controller try.
- Strict auth is unchanged on every write route.
- No creator IDs in responses.
- Rendered user strings are escaped. Unescaped values are server UUIDs or numbers in paths and attributes, or text-only `confirm()` prompts.
- No debug output, secrets or tokens in the diff.

**What the ownership integration suite covers:**
- real PostgreSQL for villages (search SQL and Prisma path), sources, landmarks, population (preferred/`includeAll`) and `readOwnedIds` for village, villageName and populationRecord;
- optional auth for active, inactive and missing accounts;
- the editor rules for **landmarks only**: own pending OK, `LANDMARK_EDIT_FORBIDDEN`, `CHANGE_REQUEST_REQUIRED`.

The other four content modules, villages, names and sources were exercised against the live isolated API below, not in that suite.

**Executed against the isolated stack (HTTP and persisted results checked):**
| Scenario | Result |
|---|---|
| 29 HTTP checks: guest body and headers, `isOwn` per user, `private, no-store`, `Vary: Origin, Authorization`, `createdByMe` pagination and totals (total 2 / limit 1), 401 for guest or invalid token, client `createdById` ignored, no creator ids or emails | PASS |
| Villages: editor A PATCHes own pending (200); A on B's village 403 `VILLAGE_EDIT_FORBIDDEN`; A on own rejected 403; B's village unchanged | PASS |
| All 5 content modules, with request bodies from the frontend `contentPayload`: create PENDING, owner PATCH, non-owner 403, verify, reject, editor 403 `CHANGE_REQUEST_REQUIRED` on verified and rejected, admin DELETE then 404, reviewer DELETE 403 | PASS |
| Browser: editor login, My records (own villages; per village names, landmarks, all modules, population), edit link only on own pending | PASS (after fix 2) |
| Browser: editor edits own village; creates an event (double-submit: 1 record) and edits it | PASS |
| Browser: two-tab conflict on the event: 409, message with request id, form locked, resubmit sends nothing, explicit reload shows fresh value and unlocks | PASS |
| Browser: logout clears the session (no token on the next read); account switch to editor B: "another user" note, no edit form, none of A's records in My records | PASS |
| Browser: reviewer workspace for a village: queue, coverage table, verify event, reject name; DB shows VERIFIED v3 and REJECTED v2 | PASS |
| Browser: alternate name (admin): edit back to pending, verify, reject, delete (row gone in DB). Editor ownership of names: HTTP owner 200, non-owner 403 | PASS |
| Browser: population: editor creates and edits own pending value (same-source duplicate gives backend 409, form locked); reviewer verifies, replaces the preferred value; growth uses it | PASS |
| Browser: change requests: submit, withdraw, empty-comment reject blocked client-side, reject with comment, approve (record 1500 → 1800 in DB) | PASS (after fix 1) |
| Browser: admin users: filter, role change and back, deactivate and reactivate (persisted), own account has no controls | PASS (after fix 1) |
| Browser: English and dark mode at 360px on 8 signed-in pages: no page overflow; only stored content left in Arabic; preferences reset afterwards | PASS (after fix 3) |
| Browser: access token expiry (API restarted with a 30 s TTL): silent refresh (all 200), session and ownership kept | PASS |
| Deactivation while signed in: `createdByMe` 401 and reads no longer personalised at once; **the old access token still created a record (201)** | Documented limitation confirmed |
| Console | Only the 401s from defect 1 (before the fix) and the expected 409s; no script errors |

The Browser pane auto-cancels `confirm()`, so `window.confirm` was stubbed to "yes" in the test tab to stand in for the user's confirmation.

**Still untested:**
1. Reviewer-role behaviour on the real stack: no reviewer account exists, and no role was changed to create one. Covered on the isolated stack.
2. An editor's own pending record on the real stack: neither real editor owns a live record. Covered on the isolated stack.
3. Writes on the real stack (intentionally none: read-only acceptance). All write flows passed on the isolated stack.
4. The default 15-minute expiry in a browser (only a 30 s TTL was tested).
5. Geo (intentionally not exercised; enrichment stays disabled and no provider requests were made).
6. The real-stack signed-in pages were checked at desktop width only. Narrow widths were covered on the isolated stack and on the real stack as a guest.

## Real browser vs mocked
- **Real (Chromium pane, guest, localhost, read-only):**
  - No page-level horizontal overflow at 320, 360, 400, 768, 1024 and 1440px on: home, villages, Battir village page, names, sources, about, login, register, review (guest message), change requests (guest message).
  - English at 320px: no Arabic interface text left outside stored content. Document titles are translated.
  - Map: pointer drag, zoom, touch-action, attribution.
  - Preferences and viewport were reset afterwards.
- **Real, signed in:** see the isolated-stack tables (all write flows) and "Real stack, signed in, read-only" (existing editor and admin accounts).
- **Mocked in unit tests (in addition to the real runs above):** every signed-in page and write (content, population, change requests, review, names, geo, admin, editor ownership and `#/my-records`), conflicts and recovery. Tests use the string-backed DOM in `tests/dom-fixture.mjs` and fake API responses.

## Change 2 — editor ownership (IMPLEMENTED within the approved scope; validated in the browser on the isolated stack and read-only on the real stack)

**Contract**
- Optional authentication (`src/shared/middlewares/authenticateOptional.ts`) on 16 public GETs only: the list and detail of villages, sources, events, landmarks, heritage, economy, facilities and population records. The village detail also covers its embedded `names[]`.
  - No `Authorization` header: the response body is unchanged.
  - The header must be exactly `Bearer <token>`. The token is checked with the same `authService.verifyAccessToken` as strict auth: HS256 signature, expiry, `sub`, and a valid `role`. A decoded payload is never trusted.
  - A malformed, invalid, expired or unsigned token is treated as anonymous: still 200, never a 401.
  - A valid token triggers one account lookup. A missing (deleted) or inactive account is anonymous. The role comes from the database, not the token.
  - Any other verification error, or a database failure, goes to the error handler (500 without details). It is never treated as an invalid credential.
  - Grants nothing: `req.viewer` is separate from `req.user`. Every write route keeps strict `authenticate` and the module's own checks.
- `isOwn: boolean` appears on every record of those responses for an active signed-in caller, computed by one scoped query (`id IN page AND createdById = viewer`, `src/shared/ownership.ts`). No creator id, email or other user data is returned. Guests never receive the field.
- `createdByMe=true` on the 8 list endpoints (schema `src/shared/queryParams.ts`, values `true`/`false` only):
  - The creator comes only from the verified viewer. A client `createdById` is not in any schema and is ignored.
  - Without an active verified account: 401, never unfiltered results.
  - The filter is part of the repository `where` (Prisma and the raw village search SQL, bound parameter on both UNION sides), so it applies before pagination and totals. Other filters, sorting, soft delete and population preferred/`includeAll` behave as before.
  - `false` or omitted calls the service exactly as before.
- Cache isolation: every response on these routes sends `Vary: Authorization`, added with `res.vary` so the CORS `Vary: Origin` is kept. Any request that carried an Authorization header gets `Cache-Control: private, no-store`. Guest responses get no new `Cache-Control`.
- No migration. OpenAPI documents the optional security, `createdByMe`, the 401 and `isOwn` in 8 files.

**Frontend**
- `js/api.js` attaches the token to those reads only when the session phase is `ready`. It never does on `refreshing`/`uncertain`.
  - If the token expires within 30 s, it refreshes first. `exp` is read only to schedule this; the server verifies.
  - If refresh fails, the read proceeds without new credentials. Ownership is then absent and the UI fails closed with "ownership could not be confirmed".
  - The review scan opts out (`personal: false`) to avoid CORS preflights against the rate limit.
- `canEdit` requires an editor, `PENDING`, and `isOwn === true`. `createdById`, a string `'true'` or a missing field are all false. Reviewer and admin rules are unchanged per module: sources REJECTED is fail-closed; population is PENDING/VERIFIED. Editors see no moderation.
- `editorEditNote` explains why an editor sees no edit action: reviewed, another user's, or ownership unconfirmed.
- `#/my-records` (nav "سجلاتي / My records" for contributors):
  - own villages and sources (`createdByMe=true`, strict `auth: true`, one refresh-and-retry on 401);
  - for a village slug: own names (from the detail's `isOwn`), own events, landmarks, heritage, economy and facilities, and own population (`includeAll=true`);
  - a status filter;
  - edit links only where the module's rule allows it.
- Session isolation: there is no client response cache. Every route re-fetches, the router renavigates on identity change, and the page-kit drops responses from a previous identity, so `isOwn` cannot survive a logout or an account switch.

**Account deactivation (inspected; behaviour unchanged except on the optional path)**
| Aspect | Behaviour |
|---|---|
| Access token lifetime | `JWT_ACCESS_TTL`, default 15 min; stateless HS256, no per-request account check on strict routes |
| Refresh token lifetime | `JWT_REFRESH_TTL_DAYS`, default 7 |
| Deactivation (`PATCH /users/:id/status`) | sets `isActive=false` and revokes all of the user's refresh tokens (`revokedAt`) |
| Refresh / login after deactivation | refused (`isActive` checked) |
| Already-issued access tokens | **remain usable on strict authenticated routes until expiry (up to 15 min)**, with the role they were issued with (a role change does not revoke tokens). Confirmed live: a deactivated editor's token still created a record (201) |
| Optional-auth path (this change) | checks `isActive` and the current role on every request, so a deactivated user's unexpired token gets no `isOwn` and `createdByMe` returns 401 |

Residual risk: for up to one access-token lifetime after deactivation or a role downgrade, the old token can still call protected write endpoints with its old role. This is not immediate revocation.

Recommended remediation, as a separate decision: either an `isActive` and current-role check in `authenticate` (one indexed read per authenticated request), or a per-user `tokenVersion` claim bumped on deactivation or role change, checked against a short-lived cache, possibly with a shorter access TTL.

**Tests**
- `tests/ownership.routes.test.ts` (22, real app, routes, JWT, middleware; mocked services and DB) covers:
  - guest body and headers;
  - malformed, empty, garbage, expired, wrong-signature, `alg none` and unknown-role tokens;
  - deleted and inactive accounts;
  - a DB failure returns 500;
  - owner, non-owner and reviewer `isOwn`;
  - no creator data in the body;
  - PATCH without a token returns 401;
  - `createdByMe` for a guest, an invalid or expired token, and an inactive account;
  - owner id passed to the service; `false` is unchanged; invalid values give 400; a client creator id is ignored;
  - population `includeAll`;
  - village names `isOwn` with version and status.
- `tests/villages.repository.test.ts`: the raw search binds `createdById` on both UNION sides; the Prisma path is also covered.
- `tests/integration/ownership.postgres.integration.ts` (real PostgreSQL, synthetic rows removed by id) covers:
  - pagination and totals under the filter, and with the status filter;
  - village search and the governorate filter;
  - sources;
  - population preferred and `includeAll`;
  - `readOwnedIds`;
  - optional auth for active, inactive and missing accounts;
  - the real service rules: an editor edits their own pending landmark, gets `LANDMARK_EDIT_FORBIDDEN` on another editor's, and `CHANGE_REQUEST_REQUIRED` on a verified one.
- Frontend (`tests/ownership.node.mjs` and additions in the content, names, population and management tests) covers:
  - token only for a ready session on personal paths;
  - refresh-before-read, an anonymous read on refresh failure, an uncertain session, and the `personal:false` opt-out;
  - logout and account switch;
  - `#/my-records` (guest prompt, strict auth, `createdByMe` only, edit links, names via `isOwn`, fail-closed, a 401 never falls back);
  - editor PATCH of their own pending content, name, source and village with the correct version field; their own pending population edit form;
  - `isOwn:false`, missing `isOwn`, and verified or rejected records show a reason and send no write.

## Known limitations
- Geographic enrichment is disabled and was not exercised; no provider requests were made.
- Access-token revocation: deactivation revokes refresh tokens at once, but a previously issued access token stays valid until it expires (15 minutes by default). It can still perform protected writes (confirmed: 201). A role change takes effect at the next refresh. This is unchanged by design in this phase.
- `#/my-records` lists content, population and names for one chosen village. The backend has no cross-village list for those modules, and no new alternate-name list endpoint was added (as required).
- Personal reads send `Authorization` cross-origin locally (5173 → 3000), so each one triggers a CORS preflight. No `Access-Control-Max-Age` is set, so the browser preflights again per URL. Preflights are **not** counted by the rate limiter (verified), so the cost is one extra round trip per read, not throttling. Same-origin hosting avoids it.
- With an access TTL of 30 s or less, `tokenExpiresSoon` (30 s margin) refreshes before every personal read. The default 15 min is unaffected.
- Access tokens are not revoked immediately on deactivation or a role change (see the table above).
- The cross-village review scan counts records; it does not list them globally. Each count is one request, under the global 300 requests per 15 minutes limit (a 429 pauses the scan).
- The map shows at most 500 landmarks and 500 facilities per village (explicit load-more). The directory map shows the current result page only.

## Authenticated acceptance checklist (prioritised; use disposable records and test accounts only)
**P1 — correctness of writes**
1. Content (each of events, landmarks, heritage, economy, facilities):
   - Editor creates a record. Landmarks, economy and facilities require a source; the others do not.
   - The record appears as Pending.
   - Reviewer verifies it, and rejects another.
   - Admin deletes a disposable record.
2. Population:
   - Editor adds two values for the same year from different sources.
   - Reviewer verifies one and sets it as preferred.
   - Replacing the preferred value asks for confirmation; growth uses the preferred values.
3. Change requests:
   - On a verified population record, the editor submits a change request, then withdraws it. It shows as rejected/withdrawn.
   - The editor submits again. Reviewer rejects it (comment required); on a new request the reviewer approves it, and the record value changes.
4. Conflicts: open the same record (content, population, name, village tab row) in two tabs. Act in tab A, then act in tab B. Expect:
   - an error, a locked control and a recovery panel;
   - no automatic resend;
   - the reload button shows fresh state.
5. Alternate names:
   - Editor adds a name; it is Pending.
   - Reviewer opens it from Names → "Manage": edits it (it returns to Pending), verifies it, then rejects it. The badges update.
   - Admin deletes it.

**P2 — review and administration**

6. Review workspace:
   - `#/review` with no village: "scan next batch" shows progress and the partial notice; counts link to per-village queues.
   - With a village: every section including names; the section filter.
7. Admin `#/admin/users`:
   - filter;
   - change a test user's role;
   - deactivate and reactivate (that user's refresh tokens are revoked; an issued access token lasts until expiry);
   - your own account shows no controls; the last admin cannot be removed.
8. Editor ownership (change 2; editor A, editor B, a reviewer, all test accounts):
   - A creates a village, source, name, landmark and population value. Each shows as Pending and is editable by A, and appears in `#/my-records` (village slug for the per-village sections).
   - B sees "another user's record" and no edit action on them. A direct PATCH by B is refused by the backend.
   - The reviewer verifies one: A loses the edit action (population offers a change request).
   - Log out → the same pages show no ownership. Sign in as B in the same tab → none of A's `isOwn` remains.
   - DevTools: these GETs send `Authorization` only when signed in. Responses carry `Vary: Origin, Authorization` and, when signed in, `Cache-Control: private, no-store`.
   - Let the access token expire (wait 15 min idle), then open a record. Expect a silent refresh with ownership kept, or the "ownership could not be confirmed" message. Never stale data.
   - An admin deactivates A while A is signed in. A's personal reads stop showing ownership at once, and `#/my-records` errors. Write endpoints may still accept A's token until it expires (documented limitation).

**P3 — presentation**

9. Signed-in pages in English at 360px and 1024px: forms, tables (internal scroll only), recovery panels and confirmation dialogs in English.
10. Geo page (`#/village/<slug>/geo`):
    - with geo disabled, expect the "disabled/unavailable" message;
    - with geo enabled (only if approved), lookup is explicit and applying needs manual confirmation.
