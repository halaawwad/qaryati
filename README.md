# Qaryati Backend

Qaryati is a REST API for a sourced, reviewed knowledge base about Palestinian villages: identity and alternate names, administrative affiliation, geography, population history by year and source, history, landmarks, heritage, economy and agriculture, and public facilities. Anyone can read; registered editors add information; reviewers verify it. Content writes are audited in the same transaction, records under review carry a `version` that guards against lost updates, and conflicting sources are kept side by side instead of being overwritten (the exceptions are listed in [engineering-decisions.md](docs/engineering-decisions.md) and below).

Built with Node.js 22, Express 5, TypeScript, Prisma 6 (PostgreSQL 16) and Redis 7, as a modular monolith ([ADR 0003](docs/adr/0003-modular-monolith.md)), with OpenStreetMap as the external geographic provider. A dependency-free Arabic / English web [frontend](#frontend) in `frontend/` uses the same API.

**Contents:** [Quick start](#quick-start-docker) · [Frontend](#frontend) · [Architecture](#architecture-and-technology-choices) · [Scripts](#scripts) · [Environment](#environment-variables) · [Features](#features) · [Roles](#roles-and-permissions) · [API](#api) · [Modules](#modules) · [Seed data](#seed-data) · [Testing](#testing) · [Performance](#performance) · [Known limitations](#known-limitations) · [Documentation](#documentation) · [Structure](#project-structure) · [Team](#team)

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

The health endpoint returns `200` when PostgreSQL and Redis are both reachable, and `503` otherwise. The container applies pending migrations on start.

To load the [seed data](#seed-data) on a new machine, set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `.env` (and keep `DATABASE_URL` pointing at `localhost:5433`, or your `POSTGRES_HOST_PORT`), then run from the repository root:

```bash
npm ci
npm run prisma:generate
npm run db:seed
```

The seed is meant to **initialise a development database**. It upserts by fixed ids and slugs, which avoids duplicates but **does not keep earlier changes**: running it again resets the seed admin's password, role and active flag, rewrites the seeded villages' fields (including coordinates, which also clears `geoDisplayName` and `geoEnrichedAt`), and overwrites the seeded sources, population and content records. Records created through the API are not touched.

## Frontend

`frontend/` is the web interface: plain HTML, CSS and native ES modules, with no build step and no third-party libraries. With the backend running:

```bash
cd frontend
python -m http.server 5173 --bind ::1      # or: npx http-server . -p 5173 -a localhost -c-1
```

Open `http://localhost:5173`. Port 5173 matters: it is the origin allowed by `CORS_ORIGINS` in `.env`, and the API address (`http://localhost:3000/api/v1`) is set in `frontend/js/config.js`. The files must be served over HTTP, not opened directly from disk.

| Area | What it offers |
|---|---|
| Public pages | Home with search and figures, village directory (search, governorate filter, sorting, pagination), village page (overview, facts, population curve from the growth endpoint, landmarks, heritage, economy, facilities, events, alternate names, statistics, data coverage, nearby villages), sources, about |
| Maps | Interactive OpenStreetMap maps for villages and their places (OSM tiles with attribution, no map library) |
| Contributors | Register and sign in; add and edit villages, alternate names, sources, population records and all content types; change requests for verified population records; **My records** lists what the signed-in user created (`createdByMe=true`) |
| Reviewers and admins | **Review workspace** for pending records, verify / reject, preferred population records, change request approval, reviewed geographic enrichment, and **user management** (roles and activation) for admins |
| Experience | Arabic (right to left, default) and English interface, light and dark themes following the system or the user's choice, responsive layouts, accessible forms, and conflict messages when a record changed in the meantime (`409`) |

The pages hide actions the current role cannot use, and the API still enforces every rule. Architecture, session refresh and the manual browser checklist are in [frontend/FOUNDATION.md](frontend/FOUNDATION.md); run its tests with `node --test frontend/tests/*.node.mjs`.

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

When you run the app locally, it uses `DATABASE_URL` and `REDIS_URL` from `.env`. These point at the host ports (`localhost:5433` and `localhost:6380`), so if you change `POSTGRES_HOST_PORT` or `REDIS_HOST_PORT`, update the URLs to match. On Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm.ps1`.

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Start the API with hot reload (tsx watch) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled build |
| `npm run typecheck` | Type-check without emitting |
| `npm test` | Unit and HTTP tests (no database needed) |
| `npm run test:integration:isolated` | Run every integration suite, each on a fresh disposable PostgreSQL and Redis in Docker (see [Testing](#testing)) |
| `npm run test:integration` | Low-level runner for an already provisioned disposable target |
| `npm run audit:check` | Fail on unreviewed high or critical npm advisories (also runs in CI) |
| `npm run prisma:generate` | Generate the Prisma client |
| `npm run prisma:migrate` | Create and apply a migration (development) |
| `npm run prisma:deploy` | Apply pending migrations (CI / production) |
| `npm run db:seed` | Load the seed data |
| `npm run perf:data` / `perf:clean` | Create / remove synthetic `perf-` villages for k6 (local database only) |

## Environment variables

See [`.env.example`](.env.example) for the full list. `.env` is gitignored, so never commit it. Every variable is validated with zod when the app starts, and an invalid value stops it with a list of the problems.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `test` or `production` |
| `PORT` | Port the app listens on when run locally |
| `LOG_LEVEL` | Pino log level |
| `CORS_ORIGINS` | Comma-separated allowed origins, or `*` (set real origins when deploying) |
| `JWT_ACCESS_SECRET` | At least 32 characters; never the `.env.example` placeholder |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL_DAYS` | Access token lifetime (default `15m`) and refresh token lifetime (default 7 days) |
| `TRUST_PROXY` | `true` only behind a trusted reverse proxy that terminates HTTPS |
| `RATE_LIMIT_*`, `LOGIN_RATE_LIMIT_*`, `REGISTER_RATE_LIMIT_*`, `REFRESH_RATE_LIMIT_*` | Rate limit switch, windows and maxima; see [security.md](docs/security.md#rate-limiting) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Database credentials, used by docker-compose |
| `DATABASE_URL` / `REDIS_URL` | Connection URLs for local runs (Compose sets its own) |
| `APP_HOST_PORT` / `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` | Host ports published by docker-compose |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | The first admin, created by the seed |
| `GEO_*` | Geographic integration, see [below](#geographic-environment-variables) |

## Architecture and technology choices

```mermaid
flowchart LR
    web["Frontend<br/>frontend/ (HTML, CSS, ES modules)"] -- "JSON /api/v1<br/>HTTP locally, HTTPS when deployed" --> api
    web -- "map tiles" --> tiles["OpenStreetMap<br/>tile server"]
    subgraph compose["Docker Compose"]
        api["Qaryati API<br/>Node.js 22 · Express 5 · TypeScript"]
        pg[("PostgreSQL 16")]
        redis[("Redis 7")]
    end
    api -- "Prisma + parameterized raw SQL" --> pg
    api -- "rate limits, geo cache" --> redis
    api -. "integrations/geo<br/>(off by default)" .-> osm["OpenStreetMap<br/>Nominatim search"]
```

The browser loads map tiles from OpenStreetMap directly; only the API talks to Nominatim, and only when geographic lookup is enabled.

The API is a **modular monolith**: one deployable service split into feature modules, each layered as `routes → controller → service → repository`. Business rules live in services (unit tested with mocked repositories), and modules normally reach each other through services; the few exceptions, such as the health check querying the database directly and two modules recording audit rows from their repositories, are listed in [architecture.md](docs/architecture.md#3-layers-inside-a-module). An audited write and its audit row share one transaction. Optimistic locking (`version` / `expectedVersion`) is used by the writes that check a version: updates, reviews, preferred selection, source deletes and geo enrichment, but not every write (most deletes and nearby places do not). Diagrams of the modules, layers and request lifecycle are in [architecture.md](docs/architecture.md); the schema, relations and constraints in [erd.md](docs/erd.md).

| Technology | Why |
|---|---|
| Node.js 22, Express 5, TypeScript (strict) | One language across modules for a four-person team; Express 5 sends async errors to one error handler; shared types catch contract mistakes at compile time |
| PostgreSQL 16 | Partial unique indexes, check constraints, window functions (`LAG`) and `pg_trgm`, which the data rules, population growth and search rely on |
| Prisma 6 | Typed client and versioned migrations, with `$queryRaw` tagged templates (always bound parameters) where SQL is clearly better |
| zod | One schema both validates each request and gives its TypeScript type |
| Redis 7 | Shared rate-limit counters and the geographic lookup cache and coordination |
| Docker Compose | The same app, database and cache for every member and for the grader, with one command |

The full reasoning, including maintainability, security, testability, scalability and development efficiency, and the alternatives that were rejected, is in the ADRs:

| ADR | Decision |
|---|---|
| [0001](docs/adr/0001-reference-tables-read-only.md) | Reference tables are read-only and have no soft delete |
| [0002](docs/adr/0002-technology-stack.md) | Technology stack: Node.js, Express 5, TypeScript, PostgreSQL, Prisma, Redis |
| [0003](docs/adr/0003-modular-monolith.md) | Modular monolith with a fixed layered module structure |
| [0004](docs/adr/0004-authentication-tokens.md) | Short-lived JWT access tokens with rotating opaque refresh tokens |
| [0005](docs/adr/0005-optimistic-locking-and-audit.md) | Optimistic locking with a version column and same-transaction audit |
| [0006](docs/adr/0006-reviewed-village-geo-enrichment.md) | Reviewed village geo enrichment through a replaceable provider |
| [0007](docs/adr/0007-conflicting-population-information.md) | Conflicting population information and reviewed source selection |

Other engineering choices (DTOs and errors, caching, logging, configuration, testing strategy, and where the result differs from the team's plan) are in [engineering-decisions.md](docs/engineering-decisions.md).

## Features

| # | Feature | Owner |
|---|---|---|
| 1–6 | Project setup and Docker, database schema and seed data, registration / login / logout / refresh, roles and permissions, user management, security and rate limiting, CI with dependency audit | Hala |
| 7–12 | Villages CRUD with verification, search / filter / sort / pagination, alternate names with verification, governorates and local authorities, nearby villages, k6 read performance | Yaman |
| 13–18 | Sources with verification, population records by year and source, verification and preferred records, audit log, change requests and conflicts, village data coverage, k6 write performance | Sara |
| 19–25 | Historical events, landmarks, heritage, economy and agriculture, facilities (all with verification), village statistics, village location, OpenStreetMap integration, isolated integration test runner | Zeina |
| — | Web frontend: started by Hala, completed by Zeina (management, review workspace, My records, admin, maps, Arabic / English, dark mode) | Hala, Zeina |

Every module has unit and integration tests and an OpenAPI file, and each member recorded their main design decision as an ADR ([docs/adr](docs/adr)). Population growth and village data coverage were added after the final audit of the team's agreements; see [engineering-decisions.md](docs/engineering-decisions.md#10-team-agreements-versus-the-final-implementation).

## Roles and permissions

The API works like a reviewed wiki: anyone reads, editors add, reviewers confirm, and nothing is lost silently.

| Action | Visitor | `EDITOR` | `REVIEWER` | `ADMIN` |
|---|---|---|---|---|
| Read all public data | ✅ | ✅ | ✅ | ✅ |
| Add information (created as `PENDING`) | ❌ | ✅ | ✅ | ✅ |
| Edit a `PENDING` record | ❌ | Only their own | ✅ | ✅ |
| Change a `VERIFIED` record | ❌ | Population: through a change request. Other content: `403 CHANGE_REQUEST_REQUIRED` | ✅ | ✅ |
| Verify or reject; approve or reject change requests | ❌ | ❌ | ✅ (not their own request) | ✅ (not their own request) |
| Delete | ❌ | ❌ | ❌ | ✅ |
| Manage users | ❌ | ❌ | ❌ | ✅ |

Exceptions to the table, as implemented:

- **Rejected records:** a reviewer or administrator may edit a rejected village, alternate name or content record, but not a rejected source or population record (those are closed to direct edits).
- **Change requests** exist for population records only. A reviewer or administrator cannot approve their own request, but may reject it; the requesting editor may withdraw it.
- **Versions:** updates, reviews, preferred selection, source deletes and geo enrichment require `version` or `expectedVersion`; other deletes and nearby places do not.
- **Nearby places** have no owner rule and no verification status (see below).

Registration always creates an `EDITOR`; the first `ADMIN` comes from the seed. Change requests are implemented for **population records only**: for villages, alternate names and the content modules, an editor cannot change a reviewed record and a reviewer or administrator edits it directly (the reason is in [engineering-decisions.md](docs/engineering-decisions.md#10-team-agreements-versus-the-final-implementation)). Nearby places have no owner rule and no verification status: any signed-in role may add one, and only an `ADMIN` may remove one.

Conflicting data is kept, not overwritten: two sources can report different population figures for the same year, and a reviewer marks one as preferred ([ADR 0007](docs/adr/0007-conflicting-population-information.md)). Writes carry the `version` (or `expectedVersion`) the client read, and a stale one returns `409` ([ADR 0005](docs/adr/0005-optimistic-locking-and-audit.md)).

## API

Base URL: `http://localhost:3000/api/v1`. Protected endpoints take `Authorization: Bearer <accessToken>`.

| Shape | Format |
|---|---|
| List | `{ "data": [...], "meta": { page, limit, total, totalPages, hasNextPage, hasPrevPage } }` |
| Single item | `{ "data": { ... } }` |
| Error | `{ "error": { code, message, details: [{ field, message }], requestId } }` |

Pagination uses `page` (default 1) and `limit` (default 20, capped at 100). For a signed-in caller, villages, sources, population records and the five content modules accept `createdByMe=true` to list only the caller's own records, and their records carry `isOwn`, so a client knows which ones the caller may still edit. Every response carries an `X-Request-Id` header, which also appears in the logs and the audit log. Status codes: `400` validation, `401` missing or invalid token, `403` role or ownership, `404` missing or soft-deleted, `409` stale version or duplicate, `422` a rule on related data, `429` rate limit.

The endpoints are documented in OpenAPI 3.0 files under [`docs/openapi`](docs/openapi), also imported into the team's Apidog project. **Public API documentation (Apidog): <https://hu89by3y4n.apidog.io>**

| Area | Spec |
|---|---|
| Auth, users, health | [auth-users.yaml](docs/openapi/auth-users.yaml) |
| Villages, alternate names, nearby villages, statistics | [villages.yaml](docs/openapi/villages.yaml) |
| Village data coverage | [coverage.yaml](docs/openapi/coverage.yaml) |
| Governorates and local authorities | [governorates.yaml](docs/openapi/governorates.yaml) |
| Sources | [sources.yaml](docs/openapi/sources.yaml) |
| Population records and growth | [population.yaml](docs/openapi/population.yaml) |
| Change requests | [change-requests.yaml](docs/openapi/change-requests.yaml) |
| Historical events | [events.yaml](docs/openapi/events.yaml) |
| Landmarks | [landmarks.yaml](docs/openapi/landmarks.yaml) |
| Heritage | [heritage.yaml](docs/openapi/heritage.yaml) |
| Economy and agriculture | [economy.yaml](docs/openapi/economy.yaml) |
| Facilities | [facilities.yaml](docs/openapi/facilities.yaml) |
| Village geographic review | [village-geo.yaml](docs/openapi/village-geo.yaml) |

### All endpoints

Paths are under `/api/v1`. **Public** = no token; **Signed in** = `EDITOR`, `REVIEWER` or `ADMIN`; **Reviewer** = `REVIEWER` or `ADMIN`.

| Area | Endpoints | Access |
|---|---|---|
| Health | `GET /health` | Public |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | Public (rate limited) |
| | `GET /auth/me` | Signed in |
| Users | `GET /users`, `GET /users/:id`, `PATCH /users/:id/role`, `PATCH /users/:id/status` | `ADMIN` |
| Governorates | `GET /governorates`, `GET /governorates/:id`, `GET /governorates/:id/local-authorities` | Public |
| Villages | `GET /villages`, `GET /villages/:idOrSlug`, `GET /villages/:idOrSlug/nearby`, `GET /villages/:id/statistics`, `GET /villages/:id/coverage` | Public |
| | `POST /villages`, `PATCH /villages/:id` | Signed in |
| | `POST /villages/:id/verify`, `POST /villages/:id/reject` | Reviewer |
| | `DELETE /villages/:id` | `ADMIN` |
| Alternate names | `POST /villages/:id/names`, `PATCH /villages/:id/names/:nameId` | Signed in |
| | `POST /villages/:id/names/:nameId/verify`, `POST /villages/:id/names/:nameId/reject` | Reviewer |
| | `DELETE /villages/:id/names/:nameId` | `ADMIN` |
| Nearby places | `POST /villages/:id/nearby` | Signed in |
| | `DELETE /villages/:id/nearby/:relationId` | `ADMIN` |
| Geo review | `GET /villages/:id/geo-candidates`, `POST /villages/:id/geo-enrichment` | Reviewer |
| Sources | `GET /sources`, `GET /sources/:id` | Public |
| | `POST /sources`, `PATCH /sources/:id` | Signed in |
| | `POST /sources/:id/verify`, `POST /sources/:id/reject` | Reviewer |
| | `DELETE /sources/:id` | `ADMIN` |
| Population | `GET /villages/:villageId/population-records`, `GET /population-records/:id`, `GET /villages/:villageId/population-growth` | Public |
| | `POST /villages/:villageId/population-records`, `PATCH /population-records/:id` | Signed in |
| | `POST /population-records/:id/verify`, `/reject`, `/preferred` | Reviewer |
| | `DELETE /population-records/:id` | `ADMIN` |
| Change requests | `GET /change-requests`, `GET /change-requests/:id` (an editor sees only their own) | Signed in |
| | `POST /change-requests`, `POST /change-requests/:id/withdraw` | `EDITOR` |
| | `POST /change-requests/:id/approve`, `POST /change-requests/:id/reject` | Reviewer |
| Events, landmarks, heritage, economy, facilities (`:module` = `events`, `landmarks`, `heritage`, `economy`, `facilities`) | `GET /villages/:villageId/:module`, `GET /:module/:id` | Public |
| | `POST /villages/:villageId/:module`, `PATCH /:module/:id` | Signed in |
| | `POST /:module/:id/verify`, `POST /:module/:id/reject` | Reviewer |
| | `DELETE /:module/:id` | `ADMIN` |

## Modules

### Platform: authentication, users and security

- `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` and `GET /auth/me`. Access tokens are 15-minute JWTs (HS256); refresh tokens are random, stored only as SHA-256 hashes, rotated on every use, and reusing a revoked one revokes all of that user's sessions ([ADR 0004](docs/adr/0004-authentication-tokens.md), [auth.md](docs/auth.md)).
- `GET /users`, `GET /users/:id`, `PATCH /users/:id/role` and `PATCH /users/:id/status`, ADMIN only, with filters (`role`, `isActive`, `q`) and sorting. An admin cannot change their own role or deactivate themselves, and the last active admin cannot be removed. Deactivating a user revokes their refresh tokens. Role and status changes are audited.
- Security: bcrypt password hashing (cost 12, passwords up to 72 bytes), `helmet` headers, CORS, a 1 MB body limit, generic `500` responses, the `Authorization`, `Cookie` and `Set-Cookie` headers and any password or token field redacted from logs, and Redis-backed rate limits (global, plus stricter limits on login, register and refresh). The final security review and its fixes are in [security.md](docs/security.md).
- Shared code in `src/shared`: Prisma and Redis clients, logger, error types, pagination, and the `requestId`, `validate`, `authenticate`, `requireRole`, `rateLimit` and `errorHandler` middlewares.
- CI ([ci.yml](.github/workflows/ci.yml)) and the dependency audit: see [Testing](#testing).

### Villages, governorates and nearby villages

- `GET /villages` lists villages with pagination, search (`search`, matched in Arabic and English names, slugs and alternate names), filters (`governorateId`, `localAuthorityId`, `verificationStatus`) and sorting (`sort` = `nameAr`, `nameEn`, `createdAt`, `elevationM`, `areaDunums`; `order` = `asc` / `desc`). `GET /villages/:idOrSlug` returns one village by UUID or slug.
- Search uses `pg_trgm` GIN indexes and a raw-SQL `UNION`, so each part uses its own index; this is the measured optimisation in [performance.md](docs/performance.md) (median 908 ms → 176 ms). Wildcards in the search term are matched literally.
- `POST`, `PATCH` and `DELETE /villages` follow the roles table above, with optimistic locking (`version`), soft delete and an audit row in the same transaction; `POST /villages/:id/verify` and `/reject` are for reviewers and administrators.
- Alternate names (`/villages/:id/names`) store former names, spellings and transliterations with their language (`ar` / `en`), type, period and source; each name in a village's details carries its `version` and `verificationStatus`. Verifying or rejecting one works exactly like a village: the body carries the `version` the reviewer read, a stale one is a `409` that writes nothing, and each decision increments `version` and writes one `VERIFY` or `REJECT` audit row in the same transaction. A missing or deleted village or name is a `404`, checked before the version. Deciding the same thing twice is not a no-op: the second request needs the new `version`. Editing a name afterwards sends it back to `PENDING`.
- A village cannot have two active alternate names with the same text (ignoring case) in the same language: the second one is `409 VILLAGE_NAME_EXISTS`, on create and on update. The service checks this first, and a partial unique index on `village_names` (`village_id`, `language`, `lower(name)`, where the name is not deleted) makes sure two simultaneous requests cannot both succeed.
- Nearby villages: `GET /villages/:idOrSlug/nearby` returns the stored relations; with `?radiusKm=` (up to 50) it computes distances with the Haversine formula in raw SQL from the stored coordinates, nearest first, and returns `422 VILLAGE_HAS_NO_COORDINATES` when the village has none. A relation whose other village is soft-deleted is left out, in both directions and in the radius search; the relation row itself stays in the database.
- `GET /governorates`, `GET /governorates/:id` and `GET /governorates/:id/local-authorities` expose the administrative hierarchy as read-only reference data ([ADR 0001](docs/adr/0001-reference-tables-read-only.md)).
- k6 scenarios for search, village details and village writes: [performance.md](docs/performance.md).

### Sources, population, verification, audit and change requests

Sources provide attribution for Population records. A Village can have different sourced figures for the same year; the Village/year/Source business key prevents duplicate combinations, including after soft deletion. New records require an active Village and Source. Existing historical Population records retain their source references and remain visible when the Source is soft-deleted.

Source and Population reads are public. EDITOR, REVIEWER and ADMIN can create records; an editor can directly update their own PENDING records, while reviewers and administrators can update PENDING or VERIFIED records. Direct edits to VERIFIED Population and Sources preserve verification status and metadata. Only administrators can soft-delete. Source deletion requires `expectedVersion` and increments it; Population deletion requires no version and does not increment it. Source audit URL snapshots omit query strings and fragments, while the stored URL retains them.

REVIEWER and ADMIN can verify or reject a Source using its `expectedVersion`. VERIFY moves PENDING or REJECTED to VERIFIED; REJECT moves PENDING or VERIFIED to REJECTED. A matching repeated decision is a no-op; an actual transition increments the version and records a VERIFY or REJECT audit atomically. Source reviews do not change referencing Population records, and Sources have no separate verifier or verification-time fields.

Population anomaly detection compares a new or changed population value with the latest applicable non-deleted VERIFIED record for the Village, excluding the edited record on update. A difference greater than 50% sets `needsReview`; direct edits preserve an existing flag. REVIEWER and ADMIN can verify or reject Population records. VERIFY clears `needsReview`; verifying an already VERIFIED record with the flag set refreshes verification metadata, increments the version and writes an audit. With the flag clear, a matching repeat VERIFY is a no-op. REJECT preserves `needsReview`, clears verification metadata and preference, and selects no replacement.

Reviewers and administrators select a VERIFIED preferred record using its `expectedVersion` and the observed `expectedPreferred` slot ID and version, or `null` for an empty slot. At most one record is preferred per Village and year. Village Population lists return preferred records by default; `includeAll=true` returns all eligible preference values, while explicit `isPreferred=true` or `false` filters by that flag. `includeAll=true` cannot be combined with `isPreferred`. The default adds no implicit VERIFIED filter and does not fall back when no preferred record exists. An actual `referenceYear` change clears preference without selecting a replacement.

**Population growth.** `GET /villages/:villageId/population-growth` (public) returns the year-over-year change of the village's preferred, non-deleted records, oldest first, computed with the PostgreSQL `LAG()` window function in parameterized raw SQL: for each year the previous recorded year, the change and the percentage change, plus a summary from the first to the last year. Percentages are rounded to two decimals half away from zero, like PostgreSQL `ROUND`, and are `null` when there is no previous year. A missing or soft-deleted village is a `404`. The PostgreSQL test runs with `node scripts/test-growth-integration.mjs`.

**Change requests (population records).** An EDITOR can submit a Change Request for a VERIFIED Population record using its `baseVersion`. Editors can list and view their own requests; reviewers and administrators can see all and approve or reject pending requests. Approval is a new verification: the Population verifier and Change Request reviewer use the same approver ID and timestamp, and `needsReview` becomes false. Approval applies the proposal, request transition and both audits in one transaction; other pending requests remain pending and can become stale. Self-approval is prohibited, including for administrators; self-rejection is allowed. The requesting EDITOR can withdraw their own pending request without changing Population; withdrawal uses the `REJECTED` state, the comment `Withdrawn by requester`, and `withdrawn=true` in the REJECT audit's after snapshot.

Versioned writes check `expectedVersion` or `baseVersion` and return a conflict for stale values. Authorized matching no-ops do not update or audit; mutations requiring an increment at the signed 32-bit maximum conflict. Business changes and their audits share transactions, so audit failure rolls back the change. Audit records are application-managed, not a database-enforced immutable ledger. See [ADR 0007](docs/adr/0007-conflicting-population-information.md) and [sources.md](docs/sources.md).

### Village data coverage

`GET /villages/:id/coverage` (public) reports, for one village, which fields are filled and how many active, publicly readable records exist in six sections: population, historical events, landmarks, heritage, economy and facilities. All verification statuses and all population alternatives are counted. Each section total is split by verification status and by source availability (active, unassigned, unavailable); population also reports preferred and alternative records, distinct reference years, estimates and `needsReview`. Historical years come from population `referenceYear`, event `eventYear` and economy / facility `asOfYear`; landmarks and heritage have no year field and are marked inapplicable. A missing or soft-deleted village is a `404`.

It is database coverage, not a judgment of the village: a missing record does not prove that a site or activity does not exist, and a verified status, a source or coordinates do not by themselves guarantee accuracy. The endpoint is one parameterized SQL statement with independent branches and an active-village sentinel, so all counts come from one snapshot; no cache, write or audit is involved. `generatedAt` is the UTC response time, and policy version `1.0` names these counting rules. The schema, denominators and interpretation are in [coverage.yaml](docs/openapi/coverage.yaml); the PostgreSQL test runs with `node scripts/test-coverage-integration.mjs`.

### Village content modules and geographic integration

| Module | Description |
|---|---|
| Historical Events | Historical events and timeline entries of a village, with a year or date and an approximate flag |
| Landmarks | Heritage and archaeological sites, traditional buildings, springs, religious sites and viewpoints, with optional coordinates |
| Heritage | Traditional crafts, foods, customs and other documented heritage |
| Economy & Agriculture | Crops, products, crafts and industries, with a major-activity flag and `asOfYear` |
| Facilities | Schools, clinics, libraries, community centers and other public facilities, with optional coordinates and `asOfYear` |

These modules support reading (per village, with pagination, filters and sorting; the pagination offset is validated), creating, updating and deleting records, with input validation, role-based authorization and audit logging in the same transaction. A source is required when creating a landmark, an economic activity or a facility, and optional for historical events and heritage items. Historical events, landmarks, heritage items, economic activities and facilities support version-controlled verification and rejection by reviewers and administrators; an editor who tries to edit a reviewed record gets `403 CHANGE_REQUEST_REQUIRED`. Module notes: [events.md](docs/events.md), [landmarks.md](docs/landmarks.md), [heritage.md](docs/heritage.md), [economy.md](docs/economy.md), [facilities.md](docs/facilities.md).

#### Village statistics

`GET /villages/:id/statistics` is public and accepts a UUID. It returns `{ data: { villageId, landmarks: { total, byType }, facilities: { total, byType } } }`. Counts describe records, not necessarily individual physical sites or buildings. Every type appears in declaration order, including zeros, and totals equal the grouped sums. All verification statuses are counted; deleted records are excluded; a missing or deleted village is a `404`.

The repository uses one parameterized `$queryRaw` statement with an independent `GROUP BY` branch per table, so village existence and both counts come from one statement snapshot, without join multiplication. There are no writes, audit entries, new indexes or response caches. Tests: `npm test -- --run tests/village-statistics.test.ts`, and on a real PostgreSQL and Redis `node scripts/test-statistics-integration.mjs` (disposable containers on random loopback ports, removed afterwards; it does not load `.env` or contact Nominatim).

#### Geographic integration

The geographic integration uses OpenStreetMap's Nominatim service to retrieve candidate locations for a village. A REVIEWER or ADMIN reviews the candidates and explicitly confirms one before the village coordinates are updated:

- `GET /villages/:id/geo-candidates`: retrieve candidates for review.
- `POST /villages/:id/geo-enrichment`: apply a reviewed and confirmed candidate (`candidateRef`, `version`, `confirm: true`).

The provider sits behind an interface in `src/integrations/geo`, so it can be replaced with limited impact. Redis holds the lookup cache, the candidates and global request coordination. The client has request timeouts, a bounded retry budget, `Retry-After` handling, a circuit breaker, candidate expiry, version checks and audit logging. Provider requests are limited to one per second, with at most two retries, and all of them are serialized through Redis. Geographic lookup is disabled by default: enabling it needs `GEO_ENABLED=true`, a valid identifying User-Agent and the Redis activation key, which an operator sets only after Redis coordination is healthy; without it the lookup fails closed (no uncoordinated provider requests).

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

## Seed data

`npm run db:seed` loads [`prisma/data/localities.json`](prisma/data/localities.json). Its policy is **real data only, no invented values**: a value that could not be verified from a cited source is left empty.

| Data | Contents |
|---|---|
| Governorates | All 16 Palestinian governorates |
| Villages | 14 localities in Nablus, Ramallah and al-Bireh, Bethlehem and Qalqilya, with PCBS locality codes, local authorities, coordinates (from OpenStreetMap or GeoNames, noted per village), and name origin and historical overview where a source gives them |
| Sources | 16: PCBS, ARIJ locality profiles, UNESCO and Al-Quds University |
| Population | 140 records: PCBS mid-year population **projections** for 2017–2026 (published 2021), one preferred record per village and year. They are estimates (`isEstimate = true`), not census counts |
| Content | 13 landmarks, 9 heritage items, 25 economic activities, 16 facilities, 2 historical events and 5 alternate names, each with its source |
| Users | One `ADMIN` from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` |

Four villages have population records only, because no verifiable source was found for their other content. Load tests use separate synthetic `perf-` villages (`npm run perf:data`), never the seed. More in [database.md](docs/database.md).

## Testing

| Level | Command | What it covers |
|---|---|---|
| Unit and HTTP | `npm test` | Services, schemas, middlewares and routes with supertest; PostgreSQL and Redis are mocked, so no services are needed |
| Frontend | `node --test frontend/tests/*.node.mjs` | Pages, forms, permissions, session refresh and API calls with a mocked `fetch` and a small DOM adapter |
| Integration | `npm run test:integration:isolated` | All 23 suites in `tests/integration`, each in its own Vitest process on a fresh PostgreSQL 16 and Redis 7 container pair: real SQL, constraints, locks, concurrency and raw queries |
| Load | k6 scripts in [`k6/`](k6) | Search, village details and write scenarios ([performance.md](docs/performance.md)) |

Latest full run (local, 2026-12-05): **2,767** backend unit and HTTP tests, **578** integration tests in 23 suites and **283** frontend tests, all passing (3,628 in total). The frontend tests are run separately with `node --test`; they are not part of the GitHub Actions workflow.

The isolated runner needs Docker with Linux containers, installed dependencies and a generated Prisma client; it does not load `.env`, seed data or use Compose, and it removes only its own labeled containers. Each suite checks that its target is the disposable database it expects before writing anything. Suite inventory, guards, diagnostics and the per-module standalone runners: [integration-testing.md](docs/integration-testing.md).

GitHub Actions ([ci.yml](.github/workflows/ci.yml)) runs on every pull request and on `main`, in four jobs: **typecheck, tests and build**; **dependency audit** (fails on any unreviewed high or critical advisory); **all isolated integration suites**; and **migrations**, which applies every migration to an empty PostgreSQL 16 and fails if `schema.prisma` has changes without a migration.

## Performance

Load tests use [k6](https://k6.io): 20 virtual users (constant), 60 s measured after a 15 s warm-up that is discarded, on a laptop under a quiet-machine gate, with rate limiting disabled for the runs only. Every number below is copied from the k6 result files in [`k6/results`](k6/results) and [k6/write-performance](k6/write-performance/README.md). The results describe one machine and one run each; they are **not** production capacity.

| Scenario | Dataset and code | Average | p95 | Throughput | Unexpected errors |
|---|---|---|---|---|---|
| Village search, **before** ([result](k6/results/2026-11-23-before-rerun-20k.txt)) | 20,014 villages and 26,068 alternate names; code before the `UNION`, no trigram indexes | 874.7 ms | 1,305.0 ms | 22.69 req/s | 0 % |
| Village search, after the trigram indexes ([result](k6/results/2026-11-23-after-indexes-20k.txt)) | Same data; indexes added, Prisma query unchanged | 669.1 ms | 1,013.2 ms | 29.67 req/s | 0 % |
| Village search, **after** the `UNION` ([result](k6/results/2026-11-23-after-union-20k.txt)) | Same data; indexes plus the `UNION` query | **182.5 ms** | **334.7 ms** | **108.74 req/s** | 0 % |
| Village details by id and slug ([result](k6/results/2026-12-01-details-isolated-20k.txt)) | Same data on an isolated stack, `main@5125d27` | 58.8 ms | 95.6 ms | 330.68 req/s | 0 % (the deliberate 404s for unknown villages are expected) |
| Village writes: create, update, verify, reject, delete ([result](k6/results/2026-11-23-writes-20k.txt)) | Same data, `main@dec2f22` | 146.9 ms | 215.6 ms | 133.52 req/s | 0 % (1,023 deliberate stale-version `409`s are expected; 0 unexpected `409`s; 7,161 successful writes, one audit row each) |
| Source and population writes ([workload](k6/write-performance/README.md)) | Isolated workload with a small synthetic fixture, baseline commit `efa86e0` | 82.48 ms | 170.52 ms | 262.20 req/s | 0 / 15,951 failed requests; 0 / 14,355 unexpected mutation responses (4,785 deliberate `409`s are expected) |

**The optimisation (village search).** The bottleneck was the query Prisma generates for a case-insensitive search over names, slug and alternate names: an `OR` with an `IN` subquery, which made PostgreSQL scan the whole `villages` table (shown with `EXPLAIN ANALYZE`). Trigram GIN indexes alone helped little, because the planner still could not use them through that `OR`; rewriting the query as a `UNION` in parameterized raw SQL let each part use its own index. Median 908 ms → 176 ms, p95 1,305 ms → 335 ms, throughput 22.7 → 108.7 requests/s, with identical results. This before / after comparison applies to the search only.

**The other scenarios** have no before / after comparison: nothing was changed for them, so they are reference measurements. Village details shows no bottleneck that indexes would not cover, which is why village reads are not cached. For the source and population writes, population create and update had the highest averages, but the run did not measure database waits or pool usage, so no component is established as their bottleneck; that workload does not cover change request approval or withdrawal.

Method, per-request metrics, `EXPLAIN` output and caveats: [performance.md](docs/performance.md).

## Known limitations

- **Access tokens are stateless.** Deactivating a user revokes their refresh tokens at once, but an access token issued before keeps working until it expires (15 minutes by default), and a role change reaches protected routes only with the next token. Checking the user on every request would add a database query to every protected call ([security.md](docs/security.md), finding 7).
- **Change requests cover population records only.** For villages, alternate names, sources and the content modules, an editor cannot change a reviewed record; a reviewer or administrator edits it directly.
- **Repeated reviews differ by module.** A repeated verify or reject bumps `version` for villages, alternate names and the content modules, and is a no-op for sources and population records.
- **Geographic enrichment is off by default.** Fetching candidates for a village (Beita) from Nominatim through the frontend was tested and the Redis cache was in place, but the test did not prove whether the last request was a live call or a cache hit, and the candidate was not applied, so no village was changed.
- **Seed coverage is uneven.** Only data with a cited source is seeded; four villages have population records only.
- **Performance runs** are single 60-second runs on a laptop with rate limiting disabled; they compare before and after, not production capacity.

## Documentation

| Document | Contents |
|---|---|
| [architecture.md](docs/architecture.md) | System context, modules and owners, layers, request lifecycle, route access, API conventions |
| [erd.md](docs/erd.md) | Entity relationship diagrams generated from the Prisma schema, constraints and indexes |
| [engineering-decisions.md](docs/engineering-decisions.md) | Module boundaries, DTOs and errors, transactions, indexing, caching, logging, configuration, testing, security, and the team's agreements versus the final implementation |
| [security.md](docs/security.md) | Final security review, rate limiting, dependency audit |
| [performance.md](docs/performance.md) | k6 measurements: search before and after the optimisation, village details, writes |
| [integration-testing.md](docs/integration-testing.md) | Isolated integration runner, suite inventory, guards and CI job |
| [geo-integration.md](docs/geo-integration.md) | Nominatim integration guide |
| [database.md](docs/database.md), [auth.md](docs/auth.md), [sources.md](docs/sources.md) and the module pages | Module-level notes |
| [docs/openapi](docs/openapi) | 13 OpenAPI 3.0 files, one per area (also in the team's Apidog project) |
| [Apidog (public)](https://hu89by3y4n.apidog.io) | The same 13 areas as published, browsable API documentation |
| [docs/adr](docs/adr) | Architecture decision records 0001–0007, all accepted |

## Project structure

```
frontend/        Web interface (HTML, CSS, ES modules) and its Node tests
prisma/          Prisma schema, migrations, seed and the seed dataset (data/localities.json)
src/
  config/        Environment validation (zod)
  modules/       Feature modules (auth, users, villages, governorates, sources, population,
                 change-requests, events, landmarks, heritage, economy, facilities, audit)
  integrations/  External services (geo: Nominatim behind a provider interface)
  shared/        DB/Redis clients, logger, errors, pagination, middlewares
  app.ts         Express app setup
  routes.ts      API router (/api/v1)
  server.ts      HTTP server and graceful shutdown
docs/            Architecture, ERD, engineering decisions, security, performance, OpenAPI specs and ADRs
tests/           Unit and HTTP tests; tests/integration for real-database tests
scripts/         Isolated integration runners and their safety guards, dependency audit check
k6/              Load tests, data scripts and results
.github/         CI workflow
```

## Team

| Member | Area |
|---|---|
| Hala Awwad | Platform: project setup, database and seed data, authentication, permissions, user management, security, CI, population growth, first frontend, documentation |
| Yaman Abo Asal | Villages, search, alternate names, governorates, nearby villages, read performance |
| Sara Abd-aldayem | Sources, population, verification, audit, change requests, village data coverage, write performance |
| Zeina Anabtawi | Historical events, landmarks, heritage, economy, facilities, village statistics, geographic integration, isolated integration testing, frontend completion |
