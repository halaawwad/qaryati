# Phase 5 checkpoint — Content management

## Recovered Codex work
`content-fields.js` and `content-pages.js` (untracked) plus edits to `lifecycle.js`, `router.js`, `pages.js`, `management-actions.js`, `presentation.js` and `source-selector.js` were inspected against the backend schemas and kept. Field names, enums, required sources, nullable fields and the `version` body matched `src/modules/{events,landmarks,heritage,economy,facilities}/*.schemas.ts`. The 191 existing tests passed with the interrupted work in place.

Fixes made: links no longer carry a stale `contentSaved` flag; the ISO date validator was extracted (`isoDateValid`) for reuse by population.

## Implemented
- Routes `#/village/:slug/content/:kind/(new|:id|:id/edit)` for events, landmarks, heritage, economy and facilities.
- Detail, create (`POST /villages/:villageId/:kind`), edit (`PATCH /:kind/:id` with `version`), verify/reject (`POST /:kind/:id/(verify|reject)` with `{version}`), admin delete (`DELETE /:kind/:id`, confirmed).
- Required source for landmarks, economy and facilities on create; never clearable on edit. Optional sources for events and heritage.
- Only changed fields are sent; empty optional fields become explicit `null`; zero and `false` are preserved; coordinates are sent as a pair.
- Village tabs link each record to its detail page and offer "add record" to contributors.
- Ambiguous writes lock the form and point to list inspection; nothing is replayed.

## Limits
- Editors cannot edit their own pending records: content DTOs omit `createdById`, so the UI fails closed (see backend proposal in PHASE6-CHECKPOINT.md).
- List-level verify/reject buttons on the village tab predate this phase and use a toast on conflict instead of the recovery panel; the detail page uses the full gate.

## Tests
`tests/content.node.mjs`: 14 tests (routes, payloads, required source, null/zero/false, ownership, POST/PATCH/verify/delete flows, ambiguous create, conflict lock, foreign-village record, escaping). Full suite after phase: 205/205.
