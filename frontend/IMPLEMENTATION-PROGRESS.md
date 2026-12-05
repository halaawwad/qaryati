# Frontend implementation progress

Branch `feature/frontend-completion`. Starting HEAD `0b703b7`. Nothing below is committed yet.

| Phase | State | Checkpoint |
|---|---|---|
| 5 Content management | Done (recovered Codex work + fixes + tests) | PHASE5-CHECKPOINT.md |
| 6 Population and change requests | Done | PHASE6-CHECKPOINT.md |
| Backend change 1 (alternate-name `version`/`verificationStatus`) | **Done** (approved); alternate-name workflow complete | PHASE6-CHECKPOINT.md § Backend |
| Backend change 2 (editor ownership `isOwn`, `createdByMe`) | **Done** (approved scope); automated tests pass; browser-validated on the isolated stack and read-only on the real stack | PHASE11-CHECKPOINT.md § Change 2 |
| 7 Review and coverage | Done, incl. cross-village scan and alternate names | PHASE7-CHECKPOINT.md |
| 8 Maps and geography | Done, incl. drag, keyboard, resize, bounded load-more | PHASE8-CHECKPOINT.md |
| 9 Administration | Done | PHASE9-CHECKPOINT.md |
| 10 UI and UX | Done; English covers the interface (stored content stays as stored) | PHASE10-CHECKPOINT.md |
| 11 Final validation | **Accepted within the implemented scope.** Final review done (3 defects fixed), app container rebuilt (approved; DB and Redis untouched). All write scenarios pass on an isolated stack. Real-stack checks pass read-only as a guest and signed in (existing editor and admin; 4 more small frontend fixes). Retained: geo disabled; access token valid until expiry after deactivation or a role change. Reviewer role and editor-owned records not available on the real stack (isolated only) | PHASE11-CHECKPOINT.md |

## How to resume

1. `git status` — all work is in the working tree.
2. `node --test frontend/tests/*.node.mjs` must pass (283 tests).
3. Read PHASE11-CHECKPOINT.md: status, retained limitations and the "Still untested" list. Next steps are committing (three commits: backend, frontend, docs) and opening a PR.

## Module map (new in phases 5–11)

| File | Purpose |
|---|---|
| `js/content-fields.js`, `js/content-pages.js` | Five content modules: config, payloads, detail/create/edit/moderate/delete |
| `js/page-kit.js` | Route+identity-guarded API wrapper, layout and document title for new pages |
| `js/population-pages.js` | Population detail/create/edit/moderation/preferred, change requests |
| `js/names-pages.js` | Alternate name detail: edit, verify/reject, admin delete (needs backend change 1) |
| `js/my-records-pages.js` | `#/my-records`: the signed-in contributor's own villages and sources, and per village their names, content and population (`createdByMe=true`) |
| `js/review-pages.js`, `js/coverage-view.js` | Review workspace (global, per village, progressive cross-village scan), coverage |
| `js/map-view.js`, `js/geo-pages.js` | Tile map (drag/keyboard/zoom/resize), geographic enrichment UI |
| `js/admin-pages.js` | `/users` administration |
| `js/i18n.js`, `js/theme.js` | Language (`tr()`, dictionary, patterns) and theme preferences |
| `tests/dom-fixture.mjs` | Shared string-backed DOM adapter for page tests |
