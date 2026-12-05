# Frontend foundation — Phase 2

## Architecture

Native ES modules, no build step and no added dependencies:

```text
app.js                    bootstrap and session/UI synchronization
js/config.js              explicit development API destination and URL validation
js/api.js                 bounded transport, structured errors and one 401 retry
js/session.js             rotating credentials, identity and cross-tab lifecycle
js/permissions.js         presentation hints from validated identity
js/lifecycle.js            cancellation, latest-result guards and hash parsing
js/router.js              route-local DOM ownership and navigation
js/render.js              escaping, URL allowlist, formatting, errors and toast
js/forms.js               validation, submission lock and accessible field errors
js/navigation.js          existing header navigation
js/presentation.js        existing labels, photographs and content metadata
js/pages.js               existing public pages and review/name behavior
js/auth-pages.js          existing login and registration pages
tests/*.node.mjs          isolated node:test regression tests
```

Public templates and CSS are preserved. No CRUD/dashboard/map feature is added. Data presentation findings, full content pagination, chart redesign and image replacement remain deferred.

## API destination and transport

Development keeps `http://localhost:3000/api/v1` and frontend `http://localhost:5173`. Arbitrary localStorage API overrides are ignored. Non-loopback deployment fails closed until its configuration is explicitly reviewed; this phase does not select a production hostname or cross-origin deployment design. The URL validator permits reviewed same-origin HTTPS destinations, but bootstrap does not automatically select one for production.

Only protected requests receive a bearer token. Public reads and authentication endpoints do not. Destinations and paths are validated before transmission; fetch uses `redirect: 'error'`, `credentials: 'omit'` and `cache: 'no-store'`. No cookie contract changes are made.

The transport has a 15-second timeout, caller cancellation, JSON/204 handling and structured status/code/field/request-ID/Retry-After errors. Raw server messages/stacks are not rendered. A protected request receives at most one retry, and only after a definitive 401. A 403, rate limit, network failure or ambiguous mutation outcome is not automatically retried. Users should inspect data before manually resubmitting an interrupted write.

## Session and refresh protocol

The backend rotates refresh tokens and treats reuse as a reason to revoke all refresh sessions. The frontend therefore uses:

1. A single in-flight refresh promise per application instance.
2. The same-origin Web Lock `qaryati.session.refresh.v2` across cooperating tabs. All shared login/logout/refresh state transitions also use a separate short-lived `qaryati.session.state.v2` lock: a read/check/write comparison alone would not be atomic across tabs. Logout can invalidate state while refresh is waiting on HTTP.
3. A fresh read of shared storage after acquiring that lock. If another tab already rotated the credential, adopt it without another refresh.
4. A durable `refreshing` marker written before transmission. A crashed tab, lost response or ambiguous error must not lead to reusing that credential.
5. A session ID changed by each login attempt; logout removes the session immediately. Every late login/refresh completion checks that ID before publication. A late successful result from an obsolete session receives a best-effort logout of its newly issued refresh token.

Waiting for either Web Lock is bounded to 30 seconds. State-lock callbacks do not perform network requests. Once the refresh lock is acquired, the transport timeout bounds the refresh request. Lock acquisition is not cancelled merely because one page request is cancelled: other waiting requests may still need the shared refresh.

### Recovery outcomes

| Outcome | Policy |
|---|---|
| Successful rotation | Publish replacement credentials; eligible requests retry once. |
| Another tab already rotated | Adopt the shared replacement. |
| Refresh 401 or 403 | Clear invalid/inactive session. |
| Received refresh 429 | Preserve credentials; backend limiter runs before rotation. No automatic retry; a later explicit request can retry. |
| Network loss, timeout, malformed success response or 5xx | Keep an `uncertain` marker and require fresh login. Do not reuse the possibly consumed refresh credential. |
| Tab crashed with `refreshing` marker | Require fresh login, even if the server might not have consumed the credential. |
| Web Locks unavailable | Use a tab-only in-memory session; do not read/write shared credentials or refresh at all. Login works in that tab until access expiry. Reload/expiry requires fresh login. Tabs have independent sessions and logout affects that tab's session. This avoids pretending an unlocked shared store is safe. |
| Storage unavailable | Fail closed before refresh/login publication; public browsing remains available. |

There is no non-atomic localStorage lock and no claim that storage alone provides mutual exclusion. Web Locks coordinate cooperating tabs on the same origin, not older code or arbitrary scripts. Close old-version tabs when upgrading. The old `qaryati.session` format is ignored: users sign in again; it is not silently migrated into the rotating-token protocol. The old storage entry is not used or printed.

Tokens remain accessible to same-origin JavaScript in localStorage. Escaping, safe URL handling and destination restrictions reduce risks but cannot protect tokens against arbitrary same-origin script execution. This phase does not claim complete XSS protection or introduce HttpOnly cookies.

User/role data is not stored in the new session record. Login uses the backend response; restoration and newly adopted sessions use `/auth/me`. Cached localStorage roles never grant UI permissions. Backend authorization remains authoritative; creator ownership is not inferred. The backend's access-token validity window and role semantics remain unchanged.

Storage events synchronize logout/session replacement. Temporary identity validation failure leaves the stored credential available but does not grant permission hints. Reload or fresh login provides an explicit recovery path; there is no infinite automatic recovery loop.

Logout clears the local shared session before network revocation. Revocation is best effort: network loss cannot guarantee server-side revocation, and access JWTs retain the backend's normal validity window.

## Route and form lifecycle

Each navigation aborts the prior scope, clears its timers/listeners and mounts a new route-owned DOM root. Old callbacks cannot find elements belonging to a newer page. Tabs have an additional generation guard, because tab changes share one page. Governorate initialization preserves a user's newer choice and retains a URL filter before the choices finish loading.

Malformed hashes and unknown routes use the existing not-found layout. Hash links/back/forward remain native. The main region receives focus on navigation.

Login, registration and alternate-name forms share a submission lock, disabled/pending controls, reliable restoration, Arabic summary errors and field associations. Registration enforces the backend's UTF-8 72-byte bcrypt limit; backend validation remains authoritative, including precise email acceptance. A successful registration followed by failed login is identified separately and is not automatically registered again. External source links accept HTTP(S) without embedded credentials only.

## Validation and manual browser checklist

Run from the repository root:

```powershell
node --test frontend/tests/*.node.mjs
Get-ChildItem frontend -Recurse -Include *.js,*.mjs | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw 'JavaScript check failed' } }
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
git diff --check
```

Tests use mocked HTTP and DOM adapters, including actual page callbacks. No browser automation package is installed by this phase. Before acceptance, verify in a real browser:

- All existing routes and RTL/mobile layouts; module scripts served with JavaScript MIME types.
- Back/forward, rapid village/search/tab changes and navigation during slow responses.
- Field errors, pending controls, keyboard focus and safe external links.
- With approved disposable test accounts/infrastructure: login/register/logout, two-tab expiry, logout during refresh, tab-close recovery, offline refresh and no-Web-Locks fallback.
- No credential logging, unexpected destinations or mutation retries in the network panel.

Do not perform authenticated mutation checks against the persistent development database as part of this phase's verification. No geo requests, seeds, migrations or Docker changes are required.


## Phase 3 public data

Homepage totals count active records across review statuses; the verified-village count uses the backend verificationStatus filter. Each panel has independent loading/error/retry state. No dataset counts or year ranges are hardcoded.

Village content and population lists use metadata-driven, replace-in-place pages of 20 records (one request per page action). The hash retains tab/contentPage/populationPage and existing query parameters. Population uses includeAll=true so competing non-preferred records remain accessible. IDs are deduplicated within each displayed page; the backend's offset pagination is not a snapshot, so concurrent dataset edits can shift records between pages. No unbounded prefetch occurs.

Names are embedded in village details. Nearby relationships, radius results, growth and statistics are unpaginated backend contracts; all returned entries are displayed. Missing coordinates do not hide recorded nearby relationships. Statistics count all active statuses.

Growth uses the backend preferred series and rounded change values, with year-proportional chart spacing and a table alternative. Preferred does not mean verified. The growth response lacks review status; the separate population table displays it. Phase 4 resolves source titles and links to source details as described below; no publisher is inferred. Stock images are explicitly illustrative and have local accessible failure placeholders.

Phase 3 tests are Node tests with mocked HTTP/DOM adapters, not browser rendering tests. Browser acceptance should check keyboard tabs, table scrolling at mobile widths, slow/offline panel retries, page 6+ with sufficient records, URL restoration, zero/empty/error distinctions, blocked images and unchanged public navigation. Do not use persistent authenticated mutations for these checks.

## Phase 4 sources and village management

The public sources directory supports only the backend's type and verification-status
filters and metadata-driven pages. Source details show available bibliographic fields,
status and safe external links. Village management is linked from village details;
contributor creation is linked from both directories. Optional blank edit fields mean
explicit null, unchanged fields are omitted, and coordinates change as a pair.

Forms and actions share a mutation lock. Conflict or ambiguous failure requires an
explicit fresh read before another attempt; refresh discards draft fields only after
confirmation. Delete always requires confirmation. Backend authorization is authoritative.
Ambiguous failures include HTTP 5xx/408, timeouts and network failures. Cancellation or
session replacement cannot unlock or complete an old mutation. Phase 4 management writes
opt out of the API client's authentication replay too; a 401 is shown for explicit
recovery. Existing read/session refresh behavior is unchanged. Definitive validation and
authorization failures permit a corrected explicit attempt.
Ownership-dependent editor PATCH and version-dependent alternate-name operations are
deferred: exact contracts and proposed minimal backend changes are in
[PHASE4-CHECKPOINT.md](PHASE4-CHECKPOINT.md). Source rejected-state editing is prohibited;
reviewer/admin village editing is supported. Existing alternate-name creation remains,
with an additional form for period/source fields and admin deletion.

Village origin-source and alternate-name source fields use the reusable source selector.
It displays titles but submits IDs, retains the current source across pages, and offers
“no source” for optional clearing (null on a changed PATCH field). Browsing fetches one
20-record page per explicit action, with loading/error/retry states and stale-response
guards. No unsupported search or automatic catalogue download. Source types, statuses
and name-type controls use Arabic labels while preserving backend enum values.

Source references reuse embedded titles, otherwise resolve at most 40 distinct entries
per route with four concurrent GETs. The cache is route-local and deduplicates failures too.
References beyond the budget remain clickable as “view source”; deleted sources are
labelled unavailable. No full catalogue prefetch, invented provenance or provider requests.

Acceptance: public source filters/pages/details; creator/editor/reviewer/admin controls;
reference selector changes and failures; paired coordinates and clearing optional fields;
409/ambiguous responses and explicit reload; delete cancellation; source title links;
RTL/mobile widths. Perform mutation checks only with mocks or disposable fixtures.

## Phases 5–10 additions

New route modules share `js/page-kit.js` (route- and identity-guarded `api`, writes without automatic auth replay) and the existing `recoveryGate`/`mutationGate`. Route map: `village/:slug/content/:kind/...`, `population/:id`, `village/:slug/population/new`, `change-requests`, `change-request/:id`, `review`, `village/:slug/geo`, `admin/users`, `admin/user/:id`. Maps use `js/map-view.js` (OSM tiles, attribution, no third-party library). Theme and language preferences live in `localStorage` keys `qaryati.theme` and `qaryati.lang`; Arabic remains the source text and default. Page tests share `tests/dom-fixture.mjs`, a string-backed DOM adapter (not a renderer). Details per phase: `PHASE5-CHECKPOINT.md` … `PHASE11-CHECKPOINT.md`, status in `IMPLEMENTATION-PROGRESS.md`.
