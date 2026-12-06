# Phase 4 checkpoint

Baseline: `feature/frontend-completion`, `f732930`; initial working tree clean.

Completed: sources directory/details/filters/pagination and create/edit/review/delete;
village create/edit with governorate/local-authority references, coordinates and nullable
PATCH fields; shared mutation exclusion and explicit conflict recovery; extended name
creation and admin deletion; route-local source-title resolution (40 distinct requests,
4 concurrent, cache discarded on navigation). All 86 existing tests preserved.

Validation after focused acceptance: 150 frontend tests passed (all previous 120 + 30
new regressions), zero failures/skips; 27 JS/MJS syntax checks, 93 local imports resolved. Tracked/untracked whitespace checks
completed. No backend tests/build repeated. No mutations against persistent data.

Actual headless Edge checks at 400px: public sources directory (16 entries), source
details (6 bibliographic fields, no anonymous mutation actions), Beita (22 resolved
source references), all with 400px body width. Browser village form used an in-memory
request stub: correct POST fields, zero latitude, both reference IDs, visible 409 and
locked subsequent mutations. This is not a live authenticated mutation test.

One new Node test initially failed because its governorate mock returned a village
object instead of an array. Fixture corrected; focused and final suites passed.
Logs: OS temporary directory, `qaryati-phase4-*`. No unresolved execution failures.

Focused acceptance follow-up: 5xx/408/timeout/network/session/cancellation locks; no
management write authentication replay; reusable 20-record source selector for village
and name attribution; Arabic enum labels. Headless Edge at 400px verified Arabic labels,
zero automatic picker GETs, selection retained over two requested pages, explicit null
PATCH, one mocked write after 503, locked controls and unlocked form only after fresh read.
Browser checks used in-memory mutation stubs. A test assertion incorrectly matched the
word “page” in the empty-state explanation, and a temporary browser harness lost Arabic
literals through PowerShell encoding; both harness issues corrected and checks passed.
Additional files: `js/api.js`, `js/presentation.js`, `js/source-selector.js`,
`tests/source-selector.node.mjs`. Backend limitations below remain deferred.

Remaining: team review/manual acceptance and separately approved backend contract changes
below. No staging, commit or push. All implementation files are inside frontend/:
`js/management-pages.js`, `js/management-fields.js`, `js/management-actions.js`,
`js/source-resolver.js`, `js/router.js`, `js/lifecycle.js`, `js/navigation.js`,
`js/permissions.js`, `js/forms.js`, `js/errors.js`, `js/pages.js`, `js/public-data.js`,
`styles.css`, `tests/management.node.mjs`, `FOUNDATION.md`, this checkpoint.

## Confirmed contract limitations

- `sources.repository.ts` SourceDetails omits `createdById`. Editors can PATCH only their
  own PENDING source; REVIEWER/ADMIN may PATCH PENDING/VERIFIED, not REJECTED. Source
  PATCH/DELETE/verify/reject require `expectedVersion`. Frontend cannot determine editor
  ownership and does not enable editor PATCH from the current public response.
- `villages.repository.ts` VillageDetails omits `createdById`. REVIEWER/ADMIN can PATCH
  any village; editors only their own PENDING village. Village PATCH/review uses `version`;
  admin DELETE has no version body. The frontend does not invent a delete precondition.
- VillageAlternateName has `id,name,language,nameType,periodFrom,periodTo,source` but no
  `version`, `verificationStatus` or owner. PATCH and review require version; editor PATCH
  also requires ownership and PENDING status. These operations remain deferred. Admin
  DELETE needs no version, and creation supports period/source fields, so both are enabled.
- Smallest proposed backend changes, requiring separate approval: expose `version` and
  `verificationStatus` for names, and an authenticated `canEdit` capability (or creator ID)
  for sources, villages and names. Do not assume ownership from a successful public GET.

Public source details expose bibliographic fields but not creator identity. The directory
supports only `sourceType`, `verificationStatus`, `page`, `limit`: no invented search/sort.
Reference endpoints: `/governorates`, `/governorates/:id/local-authorities` (unpaginated).
No new backend endpoints, dependencies, schemas, CI, Docker or database changes.

## Final manual-acceptance follow-up (2026-12-05)

- User reports 17 successful manual browser scenarios covering public browsing,
  source filters/attribution, source/village CRUD, verify/reject, alternate-name
  create/delete, ADMIN/EDITOR/REVIEWER permissions, empty states and conflicts.
  These are user-provided results, not a new browser execution by Codex.
- Root causes: recovery markup rendered unconditionally; moderation markup ignored
  verificationStatus; village management navigation used contributor role alone.
- Recovery now starts as an empty region and appears only on an actual conflict or
  ambiguous mutation. Existing-record recovery explicitly reloads fresh data/version.
  Unknown-ID create recovery goes to the directory for inspection, retains the lock,
  and never clears/replays the uncertain submission. Recovery navigation checks
  the original session and route. Definitive validation/authorization errors remain
  correctable without a reconciliation prompt.
- Sources and villages expose Verify for PENDING/REJECTED and Reject for
  PENDING/VERIFIED, only to authorized reviewers/admins with valid versions.
  Successful actions reload fresh records and recalculate controls. Rejected sources
  remain non-editable. Public village moderation now shares the mutation safety gate,
  retains errors/request IDs and requires explicit recovery rather than auto-refresh
  on an ambiguous failure; automatic auth replay is disabled for these mutations.
- Editors no longer see an unusable village edit link when ownership cannot be
  established; alternate-name management stays available. User-facing text is concise
  Arabic and no longer exposes DTO/ownership details or suggests source/village
  change-request submission. Only verified population change requests are implemented.
- Backend inspection: source review uses expectedVersion and supports both target
  statuses (same-target review is a no-op); village review uses version. These remain
  backend semantics; action filtering is a frontend UX rule, not authorization.
- Deferred backend prerequisites remain unchanged: authenticated ownership/canEdit
  capability for editor edits; alternate-name version/status/ownership for edit/review.
- Follow-up files: js/management-actions.js, js/management-pages.js, js/permissions.js,
  js/pages.js, tests/management.node.mjs, tests/pages.node.mjs and this checkpoint.
- Added 41 regression cases: initial/public/read-only recovery, status/role matrices,
  genuine 409/503/408/network outcomes, fresh versions, unknown-ID create inspection,
  stale recovery navigation, definitive errors, refreshed moderation and public-village
  duplicate prevention. Existing source-selector and alternate-name tests still pass.
- Validation on Node v24.14.1: 191 frontend tests passed (150 prior + 41 new),
  zero failed/skipped/cancelled; 2,742 backend default tests passed across 92 files;
  typecheck and production build passed. All 27 JS/MJS files pass syntax checks;
  94 local imports resolve. Tracked diff check and all 21 changed/untracked files
  pass whitespace checks. Logs: OS temp qaryati-phase4-final-*.log.
- Focused/intermediate frontend runs passed (42, then 178, 190, final 191 tests).
  No failed test attempts. Git emits existing LF-to-CRLF conversion notices only.
- No browser run or PostgreSQL integration run performed in this follow-up. No
  Docker commands, persistent DB writes, dependency changes, staging or commits.
- Post-fix manual browser retests: **7/7 passed**, confirmed by the user:
  1. Guest source details no longer display recovery controls.
  2. Pristine source/village create and edit forms display correctly without recovery controls.
  3. Source moderation buttons correctly reflect PENDING and VERIFIED statuses.
  4. Village moderation buttons correctly reflect PENDING and VERIFIED statuses.
  5. EDITOR permissions, village management navigation and alternate-name access work correctly.
  6. Two-tab optimistic concurrency conflicts and explicit fresh-version recovery work correctly.
  7. Mobile layout at 400 x 648, RTL rendering, source selection and clearing work correctly.

## Phase 4 acceptance

Phase 4 is **accepted within its implemented scope**.

- Initial manual acceptance: **17/17 scenarios passed**.
- Post-fix manual browser retests: **7/7 passed**.
- Both sets of manual browser results are **user-reported evidence**, not browser
  verification independently performed by Codex.
- Automated validation: **191 frontend tests passed** and **2,742 backend default
  tests passed**. **41 final follow-up regression tests were added**.
- Automated results above come from the previous actual execution, not a new run
  during this documentation-only acceptance update.
- Authenticated ownership capabilities and alternate-name version/status contracts
  remain deferred backend prerequisites. Dependent editor ownership checks and
  alternate-name edit/review functionality are not claimed as implemented.
- Acceptance does not extend to deferred functionality or begin Phase 5.
