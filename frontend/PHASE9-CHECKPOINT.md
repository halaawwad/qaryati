# Phase 9 checkpoint — Administration

## Contracts (`src/modules/users`)
All routes require ADMIN. `GET /users?page&limit&role&isActive&q&sort&order`, `GET /users/:id`, `PATCH /users/:id/role {role}`, `PATCH /users/:id/status {isActive}`. Errors `CANNOT_MODIFY_SELF`, `LAST_ADMIN`, `USER_NOT_FOUND`. No version field, deletion, password reset or audit browsing.

## Implemented
`#/admin/users` (filters, paginated table, totals labelled as filtered results) and `#/admin/user/:id` (details, role change, activate/deactivate) with confirmation, duplicate-submission gate, refresh after success, no self-modification controls, readable last-admin errors. Admin-only nav link.

## Tests
`tests/admin.node.mjs`: 7 tests, mocked; no real accounts were modified. Full suite after phase: 242/242.
