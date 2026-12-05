# Phase 7 checkpoint — Review and coverage

## Implemented
- `#/review` (reviewers/admins): status filter, module filter, village selector. No global queue endpoint exists for content or population, so villages and sources are listed globally, and the five modules plus population are listed for one chosen village: one request per section and page (at most ~8 requests), never a fan-out across villages. The page says so.
- Inline verify/reject per row with the correct body per module (`version` or `expectedVersion`), one write per row, list re-read after each action, conflict/ambiguous rows locked until refresh.
- Population records flagged `needsReview` are listed separately under VERIFIED.
- Coverage (`GET /villages/:id/coverage`) on the village page and in the review workspace: field presence, records per section, verification counts and source counts shown separately, year ranges, links to create forms when authorised. No percentages.
- **Cross-village scan** (no village chosen): explicit "scan next batch" button; each click reads one page of 5 villages and makes one count request (`verificationStatus=X&limit=1`, reading `meta.total`) per selected section per village, at most 4 in flight. Progress ("scanned X of Y"), "results are partial" until complete, per-section counts linking to the per-village queue, failed counts marked `!`, and a 429 pauses the scan and re-scans that batch later. The section filter reduces requests. Nothing loads without a click; no new endpoint.
- **Alternate names** in the per-village queue (from the village detail `names[]`, filtered by status) with inline verify/reject `{version}` to `/villages/:id/names/:nameId/(verify|reject)` and the same row locking.
- Village-page tab moderation now follows the same rules: one write per row, `retryAuth:false`, success → fresh read; conflict/5xx/timeout → row locked, error and recovery panel ("nothing is resent automatically") with an explicit reload button; 4xx such as 403 → message, row unlocked. The old toast-only handling is gone.

## Tests
`tests/review.node.mjs`: 10 tests (scan bounds, `runBounded` concurrency, names queue). `tests/pages.node.mjs`: tab moderation success/conflict/network/cancel/forbidden.
