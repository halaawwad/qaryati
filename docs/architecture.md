# Architecture

Qaryati is a **modular monolith**: one Node.js + Express + TypeScript service, split into feature modules that each own their routes, logic and data access ([ADR 0003](adr/0003-modular-monolith.md)).
It runs with PostgreSQL and Redis through Docker Compose. Database tables are described in [erd.md](erd.md).

Items marked *planned* describe work not yet merged at the historical snapshot `dec2f22` (2026-11-23); sections outside provenance and review retain that snapshot. The Sources, Population, audit and Change Requests descriptions below reflect the current branch. Source verification and rejection are implemented on this branch and await team confirmation of their transition policy and merge to `main`.

## 1. System context

```mermaid
flowchart LR
    client["API clients<br/>(web / mobile, API-Dog)"]
    k6["k6 load tests"]

    subgraph compose["Docker Compose"]
        api["Qaryati API<br/>Node.js 22 · Express 5<br/>:3000"]
        pg[("PostgreSQL 16<br/>:5433 → 5432")]
        redis[("Redis 7<br/>:6380 → 6379")]
    end

    osm["OpenStreetMap<br/>(planned)"]

    client -- "HTTPS / JSON<br/>/api/v1" --> api
    k6 -.-> api
    api -- "Prisma" --> pg
    api -- "rate limits,<br/>cache (planned)" --> redis
    api -. "integrations/geo<br/>(planned)" .-> osm
```

| Service | From your machine | Inside Docker |
|---|---|---|
| API | `localhost:3000` | `app:3000` |
| PostgreSQL | `localhost:5433` | `postgres:5432` |
| Redis | `localhost:6380` | `redis:6379` |

Host ports can be changed in `.env` with `APP_HOST_PORT`, `POSTGRES_HOST_PORT` and `REDIS_HOST_PORT`.

## 2. Modules

Every module lives in `src/modules/<name>` and only reaches another module through that module's service (for example `villageService.ensureExists`), never its repository.

```mermaid
flowchart TB
    app["app.ts · routes.ts<br/>/api/v1"]

    subgraph hala["Platform"]
        auth[auth]
        users[users]
    end
    subgraph yaman["Villages"]
        villages[villages]
        governorates[governorates]
    end
    subgraph sara["Provenance and review"]
        sources[sources]
        audit["audit<br/>recordAudit()"]
        population[population]
        changes["change-requests"]
    end
    subgraph zeina["Village content"]
        events[events]
        landmarks[landmarks]
        heritage[heritage]
        economy[economy]
        facilities[facilities]
    end

    geo["integrations/geo<br/>Nominatim client (planned)"]

    app --> hala & yaman & sara & zeina
    zeina -- "ensureExists" --> villages
    zeina -- "getById" --> sources
    population -- "ensureExists" --> villages
    population -- "getById" --> sources
    changes -- "validate / apply proposal" --> population
    zeina -.-> geo
    geo -. "applyGeoEnrichment()" .-> villages
```

All modules also use `src/shared/`: `db` (Prisma), `cache` (Redis), `logger`, `errors`, `pagination`, and the middlewares `requestId`, `validate`, `authenticate`, `requireRole`, `rateLimit` and `errorHandler`.

| Owner | Modules |
|---|---|
| Hala | `auth`, `users`, `shared/`, project setup, database schema and seed |
| Yaman | `villages`, `governorates`, Redis cache, k6 read tests |
| Sara | `sources`, `audit`, `population`, `change-requests`, k6 write tests |
| Zeina | `events`, `landmarks`, `heritage`, `economy`, `facilities`, `integrations/geo` |

## 3. Layers inside a module

```mermaid
flowchart LR
    routes["*.routes.ts<br/>URL + middlewares"] --> controller["*.controller.ts<br/>HTTP in / out"]
    controller --> service["*.service.ts<br/>business rules"]
    service --> repository["*.repository.ts<br/>Prisma queries"]
    repository --> db[("PostgreSQL")]
    schemas["*.schemas.ts<br/>zod input shapes"] -. "validate()" .-> routes
```

| File | Responsibility |
|---|---|
| `*.routes.ts` | Declares endpoints and their middleware chain |
| `*.controller.ts` | Reads the validated request, calls the service, sends the response. No business logic |
| `*.service.ts` | Rules such as "village must exist", version checks, and calling `recordAudit()` |
| `*.repository.ts` | Talks to the database |
| `*.schemas.ts` | zod schemas for params, query and body |

Exceptions to the layering:
- `GET /api/v1/health` lives in `src/routes.ts` and calls Prisma (`SELECT 1`) and Redis (`PING`) directly, without a module or repository, because it only checks that the dependencies answer.
- `sources` and `users` call `recordAudit()` from their repository, inside the same transaction as the write; `landmarks`, `economy` and `facilities` call it from the service with the transaction client.

## 4. Request lifecycle

A write request, for example `POST /api/v1/villages/:villageId/landmarks`:

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant M as App middlewares
    participant A as authenticate + requireRole
    participant V as validate
    participant S as Controller + service
    participant DB as PostgreSQL
    participant E as errorHandler

    C->>M: HTTP request
    Note over M: requestId → pino-http logger → helmet → CORS<br/>→ JSON body (1 MB) → global rate limit (Redis)
    M->>A: route matched under /api/v1
    A->>A: verify JWT (401), then check role (403)
    A->>V: signed in with an allowed role
    V->>V: zod checks params / body (400)
    V->>S: valid input
    S->>DB: BEGIN
    S->>DB: check parent rows (FOR SHARE)
    S->>DB: insert / update with version check
    S->>DB: recordAudit (same transaction)
    S->>DB: COMMIT
    S-->>C: 201 { "data": ... }
    Note over A,E: Any error from any step goes to errorHandler
    E-->>C: { "error": { code, message, details, requestId } }
```

This order applies to the **protected write routes** (content writes and the `users` routes): `authenticate` → `requireRole(...)` → `validate(...)` → controller, so an anonymous or unauthorised request gets `401` / `403` before its body is checked. The `users` router applies `authenticate` and `requireRole('ADMIN')` once, to all its routes.

The auth routes are different:
- `POST /auth/register`, `/auth/login` and `/auth/refresh`: their own rate limiter → `validate` → controller (no `authenticate`).
- `POST /auth/logout`: `validate` → controller (no `authenticate`; the refresh token in the body identifies the session).
- `GET /auth/me`: `authenticate` → controller (no role check, no body).

Which routes need a token:
- **Public:** all content reads (villages, governorates, sources, population, events, landmarks, heritage, economy, facilities), `/health`, and `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`.
- **Signed in:** `GET /auth/me`, and every create / update on content (`EDITOR`, `REVIEWER`, `ADMIN`).
- **`ADMIN` only:** `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/status`, and deletes.
- **Provenance and review:** reviewers and administrators verify or reject Sources and Population records and select preferred Population records. Change Request submission is restricted to editors, and withdrawal is restricted to the editor who submitted the pending request; editors can read only their own requests, while reviewers and administrators can read, approve or reject requests. A reviewer or administrator cannot approve their own request.

Audit: these writes add an audit row in the same transaction as the change, so both succeed or fail together:
- villages: create, update, delete, verify, reject, and geo enrichment (`after.source = 'geo-enrichment'`)
- village relations: alternate names (add, update, delete) and nearby places (add, delete)
- sources, population, landmarks, economy and facilities: their writes
- Change Requests: submission and review; approval also updates Population and records both audits in the same transaction
- users: role and status changes

Auth actions (register, login, refresh, logout) do not write audit rows.

## 5. API conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1` |
| List response | `{ "data": [...], "meta": { page, limit, total, totalPages, hasNextPage, hasPrevPage } }` |
| Single item | `{ "data": { ... } }` |
| Errors | `{ "error": { code, message, details: [{ field, message }], requestId } }` |
| Pagination | `page` (default 1), `limit` (default 20, capped at 100) |
| Request ID | `X-Request-Id` header on every response; also in logs and audit rows |
| Health | `GET /api/v1/health` returns `200` or `503` with `db` and `redis` status |
| Roles | Visitor reads; `EDITOR` adds (as `PENDING`); `REVIEWER` verifies or rejects; `ADMIN` also deletes and manages users. The full matrix is in the team guide |
| Conflicts | Endpoints that implement optimistic locking require the version the client read and return `409 CONFLICT` when it is stale. Sources update / delete and Population update / review / preferred selection use `expectedVersion`; Change Request submission and approval check `baseVersion`. Source review on this branch also uses `expectedVersion`. Actual versioned changes increment the version; matching no-ops do not. Population soft delete does not check or increment a version. The column alone does not prevent overwrites. Village update / verify / reject, alternate-name update and optional-version geo enrichment also use version checks; Village and alternate-name deletes and nearby-place writes do not check or increment it. |

### Merged vs planned workflows

| Workflow | On `main` | Planned |
|---|---|---|
| Content creation (`PENDING`) with audit | villages, alternate names, sources, population, landmarks, economy, facilities | — |
| Nearby places (no `verification_status`, so never `PENDING`) | Add with audit; ADMIN delete is a hard delete with audit | — |
| Update with role and ownership rules (`EDITOR`: own `PENDING` only) | villages, alternate names, sources, population | other content |
| Verify / reject endpoints | villages and population | Source endpoints are implemented on the current branch, pending policy confirmation and merge; other content remains planned in the historical snapshot |
| Geo enrichment | `villageService.applyGeoEnrichment()` (no route) | Nominatim client in `integrations/geo` |
| Population records (multiple sources per year) | CRUD, review and automatic `needs_review` | — |
| Choosing the preferred population record | Reviewer / administrator endpoint and preferred-only default reads | — |
| Change requests for edits to `VERIFIED` Population | Submit, list, detail, approve, reject and owner withdrawal | — |

### Sources, Population and review behavior

Sources and Population have public reads. Editors, reviewers and administrators can create; editors can directly edit only their own PENDING records, and reviewers and administrators can edit PENDING or VERIFIED records. Direct edits of VERIFIED Sources and Population preserve verification status and, for Population, verification metadata. Only administrators can soft-delete. Source deletion requires a matching `expectedVersion` and increments the stored `version`; Population deletion does neither. Existing Population rows retain their Source references and remain readable after Source soft deletion.

Source VERIFY changes PENDING or REJECTED to VERIFIED; REJECT changes PENDING or VERIFIED to REJECTED. A matching repeated decision is a no-op after the version check. This is implemented on the current branch by following the Population convention; the specific Source transition policy awaits team confirmation and merge, and is not presented as accepted on `main`. Source review records `updatedById` and a VERIFY or REJECT audit; the Source model has no separate verifier or verification-time fields.

Population anomaly detection compares a created or changed value with the latest applicable non-deleted VERIFIED record for the village, excluding the record being updated. A difference greater than 50% sets `needsReview`; direct updates preserve an existing flag. VERIFY clears the flag and records the reviewer and time; REJECT preserves it, clears verification metadata and preference, and chooses no replacement. An actual `referenceYear` change also clears preference without replacement.

Reviewers and administrators select a VERIFIED preferred record using its `expectedVersion` and the observed preferred slot (ID and version, or `null`). Population lists default to preferred records; `includeAll=true` includes both preference values and cannot be combined with `isPreferred`. An explicit `isPreferred` selects either flag; there is no fallback when a year has no preferred record and no implicit VERIFIED filter.

An editor can propose an effective change to a VERIFIED Population record at its `baseVersion`. Approval rechecks the target and applies the proposal as a new verification; rejection leaves Population unchanged. An editor can withdraw their own pending request, represented as REJECTED with a withdrawal audit marker. Locks, guarded updates and database constraints protect concurrent mutations. A mutation and its audit share a transaction; approval includes the Population update, request transition and both audits, so a failure rolls them back together. Failed requests and matching no-ops do not create mutation audits. Source audit snapshots redact URL query strings and fragments. See [ADR-0007](adr/0007-conflicting-population-information.md), which remains Proposed, and the [Sources](openapi/sources.yaml), [Population](openapi/population.yaml) and [Change Requests](openapi/change-requests.yaml) contracts.

The [isolated k6 write workload](../k6/write-performance/README.md) tests Source and Population writes and reconciles audit records; its documented measurement predates Change Request approval and withdrawal and is not a production-capacity target.

## 6. Security

- Passwords hashed with bcrypt (`bcryptjs`); access tokens are short-lived JWTs (HS256); refresh tokens are random, stored only as SHA-256 hashes, and rotated on use ([ADR 0004](adr/0004-authentication-tokens.md)).
- `helmet` security headers, configurable CORS, `x-powered-by` disabled, 1 MB body limit.
- Rate limits stored in Redis: a global API limit plus stricter limits on login, register and refresh. `/health` is not limited. Limits and windows are set with the `*RATE_LIMIT*` variables; see [security.md](security.md#rate-limiting).
- The API itself serves plain HTTP on port 3000. In a deployment, HTTPS is expected to be terminated by a reverse proxy in front of it; set `TRUST_PROXY=true` only in that case so rate limits use the real client IP.
- Server errors return a generic message; details stay in the logs. The `Authorization` header is redacted from logs.
