# Architecture

Qaryati is a **modular monolith**: one Node.js + Express + TypeScript service, split into feature modules that each own their routes, logic and data access ([ADR 0003](adr/0003-modular-monolith.md)).
It runs with PostgreSQL and Redis through Docker Compose. Database tables are described in [erd.md](erd.md), and the internal engineering choices (caching, logging, configuration, testing, transactions) in [engineering-decisions.md](engineering-decisions.md).

This page describes `main` on 2026-11-29, including content verification (PR #61). Items marked *planned* are agreed in the team guide but not built yet.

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

    osm["OpenStreetMap<br/>Nominatim"]

    client -- "HTTPS / JSON<br/>/api/v1" --> api
    k6 -.-> api
    api -- "Prisma" --> pg
    api -- "rate limits,<br/>geo cache" --> redis
    api -. "integrations/geo<br/>(off by default)" .-> osm
```

| Service | From your machine | Inside Docker |
|---|---|---|
| API | `localhost:3000` | `app:3000` |
| PostgreSQL | `localhost:5433` | `postgres:5432` |
| Redis | `localhost:6380` | `redis:6379` |

Host ports can be changed in `.env` with `APP_HOST_PORT`, `POSTGRES_HOST_PORT` and `REDIS_HOST_PORT`. PostgreSQL and Redis are published on `127.0.0.1` only, so other devices on the network cannot reach them.

Redis holds the rate-limit counters and, when `GEO_ENABLED=true`, the Nominatim cache, the geo candidates and request coordination. Read endpoints are served from PostgreSQL, not from a Redis cache. The geo lookup is off by default; see [geo-integration.md](geo-integration.md).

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
        changes[change-requests]
    end
    subgraph zeina["Village content"]
        events[events]
        landmarks[landmarks]
        heritage[heritage]
        economy[economy]
        facilities[facilities]
    end

    geo["integrations/geo<br/>Nominatim client"]

    app --> hala & yaman & sara & zeina
    zeina -- "ensureExists" --> villages
    zeina -- "getById" --> sources
    population -- "ensureExists" --> villages
    changes -- "validate / apply" --> population
    villages -- "geo-candidates,<br/>geo-enrichment" --> geo
```

All modules also use `src/shared/`: `db` (Prisma), `cache` (Redis), `logger`, `errors`, `pagination`, and the middlewares `requestId`, `validate`, `authenticate`, `requireRole`, `rateLimit` and `errorHandler`.

| Owner | Modules |
|---|---|
| Hala | `auth`, `users`, `shared/`, project setup, database schema and seed |
| Yaman | `villages`, `governorates`, trigram search indexes, k6 read tests |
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
- `sources` and `users` call `recordAudit()` from their repository, inside the same transaction as the write. `villages` calls it through `villages.audit.ts`. `population`, `change-requests` and the five content modules call it from the service with the transaction client.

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
- **Public:** all content reads (villages, governorates, sources, population records, events, landmarks, heritage, economy, facilities), `/health`, and `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`.
- **Signed in:** `GET /auth/me`, and every create / update on content (`EDITOR`, `REVIEWER`, `ADMIN`). `GET /change-requests` and `GET /change-requests/:id` are open to all three roles; an `EDITOR` only sees their own requests.
- **`EDITOR` only:** `POST /change-requests` and `POST /change-requests/:id/withdraw` (own requests only).
- **`REVIEWER` and `ADMIN`:** `POST .../:id/verify` and `.../:id/reject` on villages, sources, population records, events, landmarks, heritage, economy and facilities; `POST /population-records/:id/preferred`; `POST /change-requests/:id/approve` and `/reject`; `GET /villages/:id/geo-candidates` and `POST /villages/:id/geo-enrichment`.
- **`ADMIN` only:** `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/status`, and deletes.

Audit: these writes add an audit row in the same transaction as the change, so both succeed or fail together:
- villages: create, update, delete, verify, reject, and geo enrichment (`after.source = 'geo-enrichment'`)
- village relations: alternate names (add, update, delete) and nearby places (add, delete)
- sources: create, update, delete, verify, reject
- population records: create, update, delete, verify, reject, and choosing the preferred record
- events, landmarks, heritage, economy and facilities: create, update, delete, verify, reject
- change requests: submit, approve, reject and withdraw; approving also writes an `UPDATE` row for the changed population record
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
| Conflicts | Endpoints that implement optimistic locking require the version the client read and return `409` when it is stale. Body field `version`: village update / verify / reject, alternate-name update, geo enrichment, and update / verify / reject on events, landmarks, heritage, economy and facilities. Body field `expectedVersion`: sources update / delete / verify / reject, and population update / verify / reject / preferred. Change requests store `baseVersion`, and approval fails if the record changed since. Writes that change a record increment `version`. A repeated review with the same outcome differs by module: villages and the five content modules still increment `version` and write an audit row; sources and population records treat it as a no-op (no version change, no audit), except that re-verifying a population record that `needs_review` refreshes its verification. Deletes other than sources, and nearby-place writes, neither check nor increment it |

### Merged vs planned workflows

| Workflow | On `main` | Planned |
|---|---|---|
| Content creation (`PENDING`) with audit | villages, alternate names, sources, population, events, landmarks, heritage, economy, facilities | — |
| Nearby places (no `verification_status`, so never `PENDING`) | Add with audit; ADMIN delete is a hard delete with audit | — |
| Update with role rules (an `EDITOR` cannot edit reviewed records directly: `403 CHANGE_REQUEST_REQUIRED` on villages and the five content modules, `403` on population) | all content modules | — |
| Verify / reject endpoints | villages, sources, population, events, landmarks, heritage, economy, facilities | — |
| Geo enrichment | `GET /villages/:id/geo-candidates` and `POST /villages/:id/geo-enrichment` (a reviewer confirms the candidate; off by default) | — |
| Population records (multiple sources per year) | Create, read, update, delete; `needs_review` is set when a value differs by more than 50% from the latest `VERIFIED` record, and cleared on verify | — |
| Choosing the preferred population record | `POST /population-records/:id/preferred`; lists return only preferred records unless `includeAll=true` | — |
| Change requests for edits to `VERIFIED` data | Population records: submit, list, approve, reject, withdraw; no self-approval | Other entity types |

## 6. Security

- Passwords hashed with bcrypt (`bcryptjs`); access tokens are short-lived JWTs (HS256); refresh tokens are random, stored only as SHA-256 hashes, and rotated on use ([ADR 0004](adr/0004-authentication-tokens.md)).
- `helmet` security headers, configurable CORS, `x-powered-by` disabled, 1 MB body limit.
- Rate limits stored in Redis: a global API limit plus stricter limits on login, register and refresh. `/health` is not limited. Limits and windows are set with the `*RATE_LIMIT*` variables; see [security.md](security.md#rate-limiting).
- The API itself serves plain HTTP on port 3000. In a deployment, HTTPS is expected to be terminated by a reverse proxy in front of it; set `TRUST_PROXY=true` only in that case so rate limits use the real client IP.
- Server errors return a generic message; details stay in the logs. The `Authorization`, `Cookie` and `Set-Cookie` headers are redacted from logs. The full review is in [security.md](security.md).
