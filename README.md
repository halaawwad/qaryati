# Qaryati Backend

Qaryati is a REST API for a sourced, reviewed knowledge base about Palestinian villages: names and alternate names, geography, population by year and source, history, landmarks, heritage, economy and facilities. Anyone can read; registered editors add information; reviewers verify it; every change is versioned and audited.

Built with Node.js 22, Express 5, TypeScript, Prisma (PostgreSQL 16) and Redis 7, as a modular monolith ([ADR 0003](docs/adr/0003-modular-monolith.md)).

- [Quick start](#quick-start-docker)
- [Features](#features)
- [Roles and permissions](#roles-and-permissions)
- [API](#api)
- [Modules](#modules)
- [Testing](#testing)
- [Performance](#performance)
- [Documentation](#documentation)
- [Team](#team)

## Prerequisites

- Node.js 22+ and npm
- Docker Desktop (or Docker Engine with the Compose plugin)

## Quick start (Docker)

```bash
cp .env.example .env        # then replace the change_me placeholders and the JWT secret
docker compose up --build
```

Generate a JWT secret with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. The app refuses to start in production with the `.env.example` placeholder.

The API is then available at `http://localhost:3000/api/v1`. Check it with:

```bash
curl http://localhost:3000/api/v1/health
# {"status":"ok","db":"up","redis":"up"}
```

The health endpoint returns `200` when PostgreSQL and Redis are both reachable, and `503` otherwise. The container applies pending migrations on start. To load the seed data (an admin, the 16 governorates, 14 villages with their content, 16 sources, and PCBS population figures for 2017–2026), run `npm run db:seed` with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` set in `.env`.

## Ports

docker-compose publishes these host ports. PostgreSQL and Redis use non-default host ports so they don't clash with other local projects, and they are bound to `127.0.0.1`, so only your machine can reach them. Override any of them in `.env`:

| Service  | Host port (default)          | Container port |
|----------|------------------------------|----------------|
| app      | `APP_HOST_PORT` = 3000       | 3000           |
| postgres | `POSTGRES_HOST_PORT` = 5433  | 5432           |
| redis    | `REDIS_HOST_PORT` = 6380     | 6379           |

Inside the Compose network, containers always talk to each other on the internal ports (`postgres:5432`, `redis:6379`), whatever host ports you choose. After changing `docker-compose.yml`, run `docker compose up -d` once so the new bindings apply.

## Local development (app outside Docker)

Run only the database and cache in Docker, and the app on your machine with hot reload:

```bash
docker compose up -d postgres redis
npm install
npm run prisma:generate
npm run dev
```

When you run the app locally, it uses `DATABASE_URL` and `REDIS_URL` from `.env`. These point at the host ports (`localhost:5433` and `localhost:6380`), so if you change `POSTGRES_HOST_PORT` or `REDIS_HOST_PORT`, update the URLs to match.

## Scripts

| Script                     | Description                                                |
|----------------------------|------------------------------------------------------------|
| `npm run dev`              | Start the API with hot reload (tsx watch)                  |
| `npm run build`            | Compile TypeScript to `dist/`                              |
| `npm start`                | Run the compiled build                                     |
| `npm run typecheck`        | Type-check without emitting                                |
| `npm test`                 | Unit and HTTP tests (no database needed)                   |
| `npm run test:integration` | Tests against a real PostgreSQL database (see [Testing](#testing)) |
| `npm run audit:check`      | Fail on unreviewed high or critical npm advisories (also runs in CI) |
| `npm run prisma:generate`  | Generate the Prisma client                                 |
| `npm run prisma:migrate`   | Create and apply a migration (development)                 |
| `npm run prisma:deploy`    | Apply pending migrations (CI / production)                 |
| `npm run db:seed`          | Seed the database                                          |
| `npm run perf:data` / `perf:clean` | Create / remove synthetic `perf-` villages for k6 (local database only) |

## Environment variables

See [`.env.example`](.env.example) for the full list. `.env` is gitignored, so never commit it.

| Variable                                         | Purpose                                                   |
|--------------------------------------------------|-----------------------------------------------------------|
| `NODE_ENV`                                       | `development`, `test` or `production`                     |
| `PORT`                                           | Port the app listens on when run locally                  |
| `LOG_LEVEL`                                      | Pino log level                                            |
| `CORS_ORIGINS`                                   | Comma-separated allowed origins, or `*` (set real origins when deploying) |
| `JWT_ACCESS_SECRET`                              | At least 32 characters; never the `.env.example` placeholder |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL_DAYS`        | Access token lifetime (default `15m`) and refresh token lifetime (default 7 days) |
| `TRUST_PROXY`                                    | `true` only behind a trusted reverse proxy that terminates HTTPS |
| `RATE_LIMIT_*`, `LOGIN_RATE_LIMIT_*`, `REGISTER_RATE_LIMIT_*`, `REFRESH_RATE_LIMIT_*` | Rate limit windows and maxima; see [security.md](docs/security.md#rate-limiting) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Database credentials, used by docker-compose          |
| `DATABASE_URL` / `REDIS_URL`                     | Connection URLs for local runs (Compose sets its own)     |
| `APP_HOST_PORT` / `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` | Host ports published by docker-compose          |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`       | The first admin, created by the seed                      |
| `GEO_*`                                          | Geographic integration, see [below](#geographic-environment-variables) |

## Features

| # | Feature | Owner |
|---|---|---|
| 1–6 | Project setup and Docker, database schema and seed, registration / login / logout / refresh, roles and permissions, user management, security and rate limiting | Hala |
| 7–12 | Villages CRUD with verification, search / filter / sort / pagination, alternate names, governorates and local authorities, nearby villages, k6 read performance | Yaman |
| 13–18 | Sources, population records by year and source, verification, audit log, change requests and conflicts, k6 write performance | Sara |
| 19–25 | Historical events, landmarks, heritage, economy and agriculture, facilities, village location, OpenStreetMap integration | Zeina |

Every module has tests and OpenAPI documentation, and each member recorded their main design decision as an ADR ([docs/adr](docs/adr)).

## Roles and permissions

The API works like a reviewed wiki: anyone reads, editors add, reviewers confirm, and nothing is lost silently.

| Action | Visitor | `EDITOR` | `REVIEWER` | `ADMIN` |
|---|---|---|---|---|
| Read all public data | ✅ | ✅ | ✅ | ✅ |
| Add information (created as `PENDING`) | ❌ | ✅ | ✅ | ✅ |
| Edit a `PENDING` record | ❌ | Only their own | ✅ | ✅ |
| Change a `VERIFIED` record | ❌ | Only through a change request | ✅ | ✅ |
| Verify or reject, approve change requests | ❌ | ❌ | ✅ | ✅ |
| Delete | ❌ | ❌ | ❌ | ✅ |
| Manage users | ❌ | ❌ | ❌ | ✅ |

Registration always creates an `EDITOR`; the first `ADMIN` comes from the seed. Conflicting data is kept, not overwritten: two sources can report different population figures for the same year, and a reviewer marks one as preferred ([ADR 0007](docs/adr/0007-conflicting-population-information.md)). Edits carry the `version` the client read, and a stale version returns `409 Conflict` ([ADR 0005](docs/adr/0005-optimistic-locking-and-audit.md)).

## API

Base URL: `http://localhost:3000/api/v1`. Protected endpoints take `Authorization: Bearer <accessToken>`.

| Shape | Format |
|---|---|
| List | `{ "data": [...], "meta": { page, limit, total, totalPages, hasNextPage, hasPrevPage } }` |
| Single item | `{ "data": { ... } }` |
| Error | `{ "error": { code, message, details: [{ field, message }], requestId } }` |

Pagination uses `page` (default 1) and `limit` (default 20, capped at 100). Every response carries an `X-Request-Id` header, which also appears in the logs and the audit log.

The endpoints are documented in OpenAPI 3.0 files under [`docs/openapi`](docs/openapi), also imported into the team's Apidog project:

| Area | Spec |
|---|---|
| Auth, users, health | [auth-users.yaml](docs/openapi/auth-users.yaml) |
| Villages, alternate names, nearby villages | [villages.yaml](docs/openapi/villages.yaml) |
| Governorates and local authorities | [governorates.yaml](docs/openapi/governorates.yaml) |
| Sources | [sources.yaml](docs/openapi/sources.yaml) |
| Population records | [population.yaml](docs/openapi/population.yaml) |
| Change requests | [change-requests.yaml](docs/openapi/change-requests.yaml) |
| Historical events | [events.yaml](docs/openapi/events.yaml) |
| Landmarks | [landmarks.yaml](docs/openapi/landmarks.yaml) |
| Heritage | [heritage.yaml](docs/openapi/heritage.yaml) |
| Economy and agriculture | [economy.yaml](docs/openapi/economy.yaml) |
| Facilities | [facilities.yaml](docs/openapi/facilities.yaml) |
| Village geographic review | [village-geo.yaml](docs/openapi/village-geo.yaml) |

## Modules

### Platform: authentication, users and security

- `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` and `GET /auth/me`. Access tokens are 15-minute JWTs (HS256); refresh tokens are random, stored only as SHA-256 hashes, rotated on every use, and reusing a revoked one revokes all of that user's sessions ([ADR 0004](docs/adr/0004-authentication-tokens.md), [auth.md](docs/auth.md)).
- `GET /users`, `GET /users/:id`, `PATCH /users/:id/role` and `PATCH /users/:id/status`, ADMIN only. An admin cannot change their own role or deactivate themselves, and the last active admin cannot be removed. Deactivating a user revokes their refresh tokens. Role and status changes are audited.
- Security: bcrypt password hashing, `helmet` headers, CORS, a 1 MB body limit, generic `500` responses, the `Authorization`, `Cookie` and `Set-Cookie` headers redacted from logs, and Redis-backed rate limits (global, plus stricter limits on login, register and refresh). The final security review and its fixes are in [security.md](docs/security.md).
- Shared code in `src/shared`: Prisma and Redis clients, logger, error types, pagination, and the `requestId`, `validate`, `authenticate`, `requireRole`, `rateLimit` and `errorHandler` middlewares.

### Villages, governorates and nearby villages

<!-- Drafted from the code on main; Yaman to review. -->

- `GET /villages` lists villages with pagination, search (`search`, matched in Arabic and English names, slugs and alternate names), filters (`governorateId`, `localAuthorityId`, `verificationStatus`) and sorting (`sort` = `nameAr`, `nameEn`, `createdAt`, `elevationM`, `areaDunums`; `order` = `asc` / `desc`). `GET /villages/:idOrSlug` returns one village by UUID or slug.
- Search uses `pg_trgm` GIN indexes and a raw-SQL `UNION`, so each part uses its own index; this is the measured optimisation in [performance.md](docs/performance.md) (median 908 ms → 176 ms). Wildcards in the search term are matched literally.
- `POST`, `PATCH` and `DELETE /villages` follow the roles table above, with optimistic locking (`version`), soft delete and an audit row in the same transaction; `POST /villages/:id/verify` and `/reject` are for reviewers and administrators.
- Alternate names (`/villages/:id/names`) store former names, spellings and transliterations with their language, type, period and source.
- Nearby villages: `GET /villages/:idOrSlug/nearby` returns the stored relations; with `?radiusKm=` (up to 50) it computes distances with the Haversine formula in raw SQL from the stored coordinates, nearest first, and returns `422 VILLAGE_HAS_NO_COORDINATES` when the village has none yet.
- `GET /governorates`, `GET /governorates/:id` and `GET /governorates/:id/local-authorities` expose the administrative hierarchy as read-only reference data ([ADR 0001](docs/adr/0001-reference-tables-read-only.md)).
- k6 read scenarios for search and village writes: [performance.md](docs/performance.md).

### Sources, population, verification, audit and change requests

Sources provide attribution for Population records. A Village can have different sourced figures for the same year; the Village/year/Source business key prevents duplicate combinations, including after soft deletion. New records require an active Village and Source. Existing historical Population records retain their source references and remain visible when the Source is soft-deleted.

Source and Population reads are public. EDITOR, REVIEWER and ADMIN can create records; an editor can directly update their own PENDING records, while reviewers and administrators can update PENDING or VERIFIED records. Direct edits to VERIFIED Population and Sources preserve verification status and metadata. Only administrators can soft-delete. Source deletion requires `expectedVersion` and increments it; Population deletion requires no version and does not increment it. Source audit URL snapshots omit query strings and fragments, while the stored URL retains them.

REVIEWER and ADMIN can verify or reject a Source using its `expectedVersion`. VERIFY moves PENDING or REJECTED to VERIFIED; REJECT moves PENDING or VERIFIED to REJECTED. A matching repeated decision is a no-op; an actual transition increments the version and records a VERIFY or REJECT audit atomically. These Source transition rules follow the Population convention as an implementation decision and require explicit team confirmation. Source reviews do not change referencing Population records, and Sources have no separate verifier or verification-time fields.

Population anomaly detection compares a new or changed population value with the latest applicable non-deleted VERIFIED record for the Village, excluding the edited record on update. A difference greater than 50% sets `needsReview`; direct edits preserve an existing flag. REVIEWER and ADMIN can verify or reject Population records. VERIFY clears `needsReview`; verifying an already VERIFIED record with the flag set refreshes verification metadata, increments the version and writes an audit. With the flag clear, a matching repeat VERIFY is a no-op. REJECT preserves `needsReview`, clears verification metadata and preference, and selects no replacement.

Reviewers and administrators select a VERIFIED preferred record using its `expectedVersion` and the observed `expectedPreferred` slot ID and version, or `null` for an empty slot. At most one record is preferred per Village and year. Village Population lists return preferred records by default; `includeAll=true` returns all eligible preference values, while explicit `isPreferred=true` or `false` filters by that flag. `includeAll=true` cannot be combined with `isPreferred`; `includeAll=false` permits the explicit filter. The default adds no implicit VERIFIED filter and does not fall back when no preferred record exists. An actual `referenceYear` change clears preference without selecting a replacement; other edits and an unchanged year preserve it. This default changes results for clients that previously expected all records.

An EDITOR can submit an effective Change Request for a VERIFIED Population record using its `baseVersion`. Editors can list and view their own requests; reviewers and administrators can see all and approve or reject pending requests. Approval is a new verification: the Population verifier and Change Request reviewer use the same approver ID and timestamp, and `needsReview` becomes false. Approval applies the proposal, request transition and both audits in one transaction; other pending requests remain pending and can become stale. Self-approval is prohibited, including for administrators; self-rejection is allowed.

The requesting EDITOR can withdraw their own pending request without changing Population, even if the target has become unavailable. As an implementation choice, withdrawal uses the `REJECTED` state, the comment `Withdrawn by requester`, and `withdrawn=true` in the REJECT audit's after snapshot. It is serialized with approval and rejection.

Versioned writes check `expectedVersion` or `baseVersion` and return a conflict for stale values. Authorized matching no-ops do not update or audit; mutations requiring an increment at the signed 32-bit maximum conflict. Guarded writes, uniqueness constraints and locks protect concurrent changes. Business changes and their audits share transactions, so audit failure rolls back the change. Audit records are application-managed, not a database-enforced immutable ledger. See [ADR-0007](docs/adr/0007-conflicting-population-information.md).

#### API endpoints

All paths include the `/api/v1` prefix. These 21 operations are described in the [Sources](docs/openapi/sources.yaml), [Population](docs/openapi/population.yaml), and [Change Requests](docs/openapi/change-requests.yaml) OpenAPI documents.

| Module | Method and path | Purpose |
|---|---|---|
| Sources | `GET /api/v1/sources` | List sources |
| Sources | `POST /api/v1/sources` | Create a source |
| Sources | `GET /api/v1/sources/{id}` | Get a source |
| Sources | `PATCH /api/v1/sources/{id}` | Update a source |
| Sources | `DELETE /api/v1/sources/{id}` | Soft-delete a source |
| Sources | `POST /api/v1/sources/{id}/verify` | Verify a source |
| Sources | `POST /api/v1/sources/{id}/reject` | Reject a source |
| Population | `GET /api/v1/villages/{villageId}/population-records` | List a Village's records |
| Population | `POST /api/v1/villages/{villageId}/population-records` | Create a record |
| Population | `GET /api/v1/population-records/{id}` | Get a record |
| Population | `PATCH /api/v1/population-records/{id}` | Update a record |
| Population | `DELETE /api/v1/population-records/{id}` | Soft-delete a record |
| Population | `POST /api/v1/population-records/{id}/verify` | Verify a record |
| Population | `POST /api/v1/population-records/{id}/reject` | Reject a record |
| Population | `POST /api/v1/population-records/{id}/preferred` | Select a preferred record |
| Change Requests | `POST /api/v1/change-requests` | Submit a proposal |
| Change Requests | `GET /api/v1/change-requests` | List requests |
| Change Requests | `GET /api/v1/change-requests/{id}` | Get a request |
| Change Requests | `POST /api/v1/change-requests/{id}/approve` | Approve a proposal |
| Change Requests | `POST /api/v1/change-requests/{id}/reject` | Reject a request |
| Change Requests | `POST /api/v1/change-requests/{id}/withdraw` | Withdraw an owned request |

The OpenAPI documents define request bodies, responses and authorization details. An Apidog import should be reviewed against the shared project's existing operations and environments; no import is implied by these files.

#### Write performance

The [isolated k6 workload](k6/write-performance/README.md) exercises Source and Population writes at an older baseline, not Change Request approval or withdrawal. A single local 20-VU/60-second comparison reported 15,951 requests, 262.20 requests/s, p50/p95/p99 of 70.28/170.52/277.18 ms, 4,785 expected conflicts and 9,570 expected and actual audit rows, with no unexpected responses or contract failures. Rate limiting was disabled. This closed-loop laptop run is descriptive, not a production-capacity target or proof of a PostgreSQL lock wait.

### Village content modules and geographic integration

The Qaryati backend provides several modules for managing and presenting Palestinian village information.

| Module | Description |
|---|---|
| Historical Events | Manages historical events associated with villages. |
| Landmarks | Manages historical, cultural, and geographical landmarks. |
| Heritage | Preserves and manages village heritage, traditions, and cultural information. |
| Economy & Agriculture | Manages information about local economic and agricultural activities. |
| Facilities | Manages public facilities and services associated with villages. |

These modules support reading, creating, updating, and deleting records, with input validation, role-based authorization for protected operations, and audit logging for data modifications.

Historical events, landmarks, heritage items, economic activities, and facilities support version-controlled verification and rejection by reviewers and administrators, with atomic audit logging and concurrency protection.

The geographic integration uses OpenStreetMap's Nominatim service to retrieve geographic candidates for individual Palestinian villages. Authorized ADMIN and REVIEWER users review the candidates and explicitly confirm the selected location before the village coordinates are updated:

- `GET /api/v1/villages/{id}/geo-candidates`: retrieve geographic candidates for review.
- `POST /api/v1/villages/{id}/geo-enrichment`: apply a reviewed and confirmed candidate.

The integration uses Redis for caching, global request coordination, and rate limiting. It includes request timeouts, retry handling, a circuit breaker, candidate expiration, version checks, and audit logging. Geographic lookup is disabled by default; enabling it requires a valid identifying User-Agent and explicit Redis coordination activation.

#### Village statistics

`GET /api/v1/villages/:id/statistics` (public) returns, for one village, the number of landmarks and facilities in total and per type: `{ data: { villageId, landmarks: { total, byType }, facilities: { total, byType } } }`. Every type appears, including zeros, and deleted records are excluded. It is one parameterized raw-SQL statement with a `GROUP BY` per table, so the village check and both counts come from the same snapshot.

#### Geographic environment variables

| Variable | Default | Purpose |
|---|---|---|
| `GEO_ENABLED` | `false` | Enable geographic lookup |
| `GEO_NOMINATIM_URL` | `https://nominatim.openstreetmap.org/search` | Nominatim search endpoint |
| `GEO_USER_AGENT` | Empty | Identifying application name/version and contact |
| `GEO_TIMEOUT_MS` | `5000` | Provider request timeout in milliseconds |
| `GEO_CACHE_TTL_SECONDS` | `2592000` | Successful lookup cache lifetime (30 days) |
| `GEO_NEGATIVE_TTL_SECONDS` | `300` | Negative lookup cache lifetime (5 minutes) |
| `GEO_CANDIDATE_TTL_SECONDS` | `900` | Candidate reference lifetime (15 minutes) |
| `GEO_CIRCUIT_THRESHOLD_PERCENT` | `50` | Circuit breaker failure threshold percentage |
| `GEO_CIRCUIT_RESET_MS` | `30000` | Circuit breaker reset interval in milliseconds |

For configuration, activation, provider usage requirements, recovery procedures and testing, see the [geographic integration guide](docs/geo-integration.md) and [ADR 0006](docs/adr/0006-reviewed-village-geo-enrichment.md).

## Testing

- `npm test` runs the unit and HTTP tests. They mock PostgreSQL and Redis, so they need no running services.
- `npm run test:integration` runs the opt-in tests in `tests/integration` against a real local PostgreSQL (and Redis for the geo tests). They are not part of `npm test`, and each file checks its target before running and refuses anything but the disposable local database it expects; see the top of each file for its setup.
- GitHub Actions ([ci.yml](.github/workflows/ci.yml)) runs on every pull request and on `main`: typecheck, tests and build, a dependency audit, and a job that applies all migrations to an empty PostgreSQL 16 database and fails if `schema.prisma` has changes without a migration.

## Performance

Load tests use [k6](https://k6.io). With 20,014 villages and 26,068 alternate names, trigram indexes and a rewritten search query brought the village search median from **908 ms to 176 ms** and throughput from 22.7 to 108.7 requests per second, with identical results. Write workloads for sources and population have their own isolated runner. Method, results and `EXPLAIN` output: [performance.md](docs/performance.md), [k6/](k6).

## Documentation

| Document | Contents |
|---|---|
| [architecture.md](docs/architecture.md) | System context, modules and owners, layers, request lifecycle, API conventions |
| [erd.md](docs/erd.md) | Entity relationship diagrams generated from the Prisma schema, constraints and indexes |
| [engineering-decisions.md](docs/engineering-decisions.md) | Module boundaries, DTOs and errors, transactions, indexing, caching, logging, configuration, testing |
| [security.md](docs/security.md) | Final security review, rate limiting, dependency audit |
| [performance.md](docs/performance.md) | k6 measurements before and after the search optimisation |
| [geo-integration.md](docs/geo-integration.md) | Nominatim integration guide |
| [database.md](docs/database.md), [auth.md](docs/auth.md), [sources.md](docs/sources.md) and the module pages | Module-level notes |
| [docs/adr](docs/adr) | Architecture decision records 0001–0007 |

## Project structure

```
prisma/          Prisma schema, migrations and seed
src/
  config/        Environment validation (zod)
  modules/       Feature modules (auth, users, villages, sources, population, change-requests, ...)
  integrations/  External services (geo: Nominatim)
  shared/        DB/Redis clients, logger, errors, pagination, middlewares
  app.ts         Express app setup
  routes.ts      API router (/api/v1)
  server.ts      HTTP server and graceful shutdown
docs/            Architecture, ERD, security, performance, OpenAPI specs and ADRs
tests/           Unit and HTTP tests; tests/integration for real-database tests
k6/              Load tests and their results
.github/         CI workflow
```

## Team

| Member | Area |
|---|---|
| Hala Awwad | Platform: project setup, database, authentication, permissions, user management, security, CI, documentation |
| Yaman Abo Asal | Villages, search, alternate names, governorates, nearby villages, read performance |
| Sara Abd-aldayem | Sources, population, verification, audit, change requests, write performance |
| Zeina Anabtawi | Historical events, landmarks, heritage, economy, facilities, geographic integration |
