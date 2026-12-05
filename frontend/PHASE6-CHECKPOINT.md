# Phase 6 checkpoint — Population and change requests

## Contracts (from `src/modules/population`, `src/modules/change-requests`)
- `POST /villages/:id/population-records` `{population 1..2147483647, referenceYear 1800..2100, sourceId (required), referenceDate?, isEstimate=false, notes?}`
- `PATCH /population-records/:id` with **`expectedVersion`**. Editors: own PENDING only. Reviewers/admins: PENDING or VERIFIED. REJECTED: nobody directly.
- `POST /population-records/:id/(verify|reject)` `{expectedVersion}`; `POST /population-records/:id/preferred` `{expectedVersion, expectedPreferred: {id,version} | null}`; `DELETE` admin.
- Lists default to preferred records; `includeAll=true` cannot be combined with `isPreferred`.
- Change requests: `entityType` is only `PopulationRecord`, only for VERIFIED records, submitted by EDITOR only. Statuses `PENDING|APPROVED|REJECTED`. Withdrawal is a REJECTED request whose `reviewedById` equals `requestedById` (no WITHDRAWN enum). Self-approval is refused. Reject needs `reviewComment`.

## Implemented
- `#/population/:id` detail with edit, verify/reject, preferred selection (reads the current preferred record for that year), admin delete, and for editors on verified records a change-request proposal form.
- `#/village/:slug/population/new`; links from the population table and village page.
- `#/change-requests` (reviewers default to PENDING; editors see their own) and `#/change-request/:id` with current vs proposed values, stale-version warning, approve/reject/withdraw, withdrawn label.
- `CHANGE_REQUEST_REQUIRED` now explains that change requests exist only for verified population records.

## Backend prerequisites
1. **Change 1 — alternate names: APPLIED (approved).** `names[]` in `GET /villages/:idOrSlug` now includes `verificationStatus` and `version`.
   - Files: `src/modules/villages/villages.repository.ts` (type + select), `docs/openapi/villages.yaml` (`VillageAlternateName` required + properties).
   - Tests: `tests/villages.repository.test.ts` (new select/return test, no `createdById`), `tests/villages.service.test.ts` (fixture), `tests/integration/villages.names-review.postgres.integration.ts` (detail exposes `REJECTED`/`version 3` after verify+reject, no creator id).
   - Additive, no migration, authorization unchanged.
   - Frontend: `js/names-pages.js` (`#/village/:slug/name/:nameId`): status badge, reviewer/admin edit (`PATCH` changed fields + `version`), verify/reject (`{version}`), admin delete, all through `recoveryGate` (duplicate block, conflict lock, explicit fresh read). Names list and village names panel show badges and links. Editors get the edit form only for their own pending names (`isOwn: true` from change 2); otherwise it fails closed with a reason.
2. **Change 2 — editor ownership: implemented** within the approved scope. Contract, deactivation analysis and tests in PHASE11-CHECKPOINT.md § Change 2.

## Tests
`tests/population.node.mjs`: 14 tests. `tests/names.node.mjs`: 7 tests.
