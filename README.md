# Qaryati Backend

REST API for Qaryati, built with Node.js 22, Express 5, TypeScript, Prisma (PostgreSQL 16) and Redis 7.

## Prerequisites

- Node.js 22+ and npm
- Docker Desktop (or Docker Engine with the Compose plugin)

## Quick start (Docker)

```bash
cp .env.example .env        # then replace the change_me placeholders
docker compose up --build
```

The API is then available at `http://localhost:3000/api/v1`. Check it with:

```bash
curl http://localhost:3000/api/v1/health
# {"status":"ok","db":"up","redis":"up"}
```

The health endpoint returns `200` when PostgreSQL and Redis are both reachable, and `503` otherwise.

## Ports

docker-compose publishes these host ports. Postgres and Redis use non-default host ports so they don't clash with other local projects. Override any of them in `.env`:

| Service  | Host port (default)          | Container port |
|----------|------------------------------|----------------|
| app      | `APP_HOST_PORT` = 3000       | 3000           |
| postgres | `POSTGRES_HOST_PORT` = 5433  | 5432           |
| redis    | `REDIS_HOST_PORT` = 6380     | 6379           |

Inside the Compose network, containers always talk to each other on the internal ports (`postgres:5432`, `redis:6379`), whatever host ports you choose.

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

| Script                    | Description                                   |
|---------------------------|-----------------------------------------------|
| `npm run dev`             | Start the API with hot reload (tsx watch)     |
| `npm run build`           | Compile TypeScript to `dist/`                 |
| `npm start`               | Run the compiled build                        |
| `npm run typecheck`       | Type-check without emitting                   |
| `npm test`               | Run unit and mock HTTP tests                  |
| `npm run test:integration:isolated` | Run every integration suite on fresh disposable PostgreSQL/Redis |
| `npm run prisma:generate` | Generate the Prisma client                    |
| `npm run prisma:migrate`  | Create and apply a migration (development)    |
| `npm run prisma:deploy`   | Apply pending migrations (CI / production)    |
| `npm run db:seed`         | Seed the database                             |

CI preserves typecheck, unit/HTTP tests, build, dependency audit and migration checks, and also runs all integration suites in a separate job. See [Integration testing](docs/integration-testing.md) for the suite inventory, isolation guards, failure diagnostics and local reproduction. On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`.

## Environment variables

See [`.env.example`](.env.example) for the full list. `.env` is gitignored, so never commit it.

| Variable                                         | Purpose                                                   |
|--------------------------------------------------|-----------------------------------------------------------|
| `NODE_ENV`                                       | `development`, `test` or `production`                     |
| `PORT`                                           | Port the app listens on when run locally                  |
| `LOG_LEVEL`                                      | Pino log level                                            |
| `CORS_ORIGINS`                                   | Comma-separated allowed origins, or `*`                   |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Database credentials, used by docker-compose          |
| `DATABASE_URL` / `REDIS_URL`                     | Connection URLs for local runs (Compose sets its own)     |
| `APP_HOST_PORT` / `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` | Host ports published by docker-compose          |

### Geographic integration

The reviewed village geographic integration is disabled by default.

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

Enabling geographic lookup requires a valid identifying User-Agent and explicit Redis coordination activation. Follow the [geographic integration guide](docs/geo-integration.md) for configuration, activation, provider usage policy, recovery procedures and testing instructions.

## Population Records, Sources, and Data Integrity

Sources provide attribution for Population records. A Village can have different sourced figures for the same year; the Village/year/Source business key prevents duplicate combinations, including after soft deletion. New records require an active Village and Source. Existing historical Population records retain their source references and remain visible when the Source is soft-deleted.

Source and Population reads are public. EDITOR, REVIEWER and ADMIN can create records; an editor can directly update their own PENDING records, while reviewers and administrators can update PENDING or VERIFIED records. Direct edits to VERIFIED Population and Sources preserve verification status and metadata. Only administrators can soft-delete. Source deletion requires `expectedVersion` and increments it; Population deletion requires no version and does not increment it. Source audit URL snapshots omit query strings and fragments, while the stored URL retains them.

REVIEWER and ADMIN can verify or reject a Source using its `expectedVersion`. VERIFY moves PENDING or REJECTED to VERIFIED; REJECT moves PENDING or VERIFIED to REJECTED. A matching repeated decision is a no-op; an actual transition increments the version and records a VERIFY or REJECT audit atomically. These Source transition rules follow the Population convention as an implementation decision and require explicit team confirmation. Source reviews do not change referencing Population records, and Sources have no separate verifier or verification-time fields.

Population anomaly detection compares a new or changed population value with the latest applicable non-deleted VERIFIED record for the Village, excluding the edited record on update. A difference greater than 50% sets `needsReview`; direct edits preserve an existing flag. REVIEWER and ADMIN can verify or reject Population records. VERIFY clears `needsReview`; verifying an already VERIFIED record with the flag set refreshes verification metadata, increments the version and writes an audit. With the flag clear, a matching repeat VERIFY is a no-op. REJECT preserves `needsReview`, clears verification metadata and preference, and selects no replacement.

Reviewers and administrators select a VERIFIED preferred record using its `expectedVersion` and the observed `expectedPreferred` slot ID and version, or `null` for an empty slot. At most one record is preferred per Village and year. Village Population lists return preferred records by default; `includeAll=true` returns all eligible preference values, while explicit `isPreferred=true` or `false` filters by that flag. `includeAll=true` cannot be combined with `isPreferred`; `includeAll=false` permits the explicit filter. The default adds no implicit VERIFIED filter and does not fall back when no preferred record exists. An actual `referenceYear` change clears preference without selecting a replacement; other edits and an unchanged year preserve it. This default changes results for clients that previously expected all records.

An EDITOR can submit an effective Change Request for a VERIFIED Population record using its `baseVersion`. Editors can list and view their own requests; reviewers and administrators can see all and approve or reject pending requests. Approval is a new verification: the Population verifier and Change Request reviewer use the same approver ID and timestamp, and `needsReview` becomes false. Approval applies the proposal, request transition and both audits in one transaction; other pending requests remain pending and can become stale. Self-approval is prohibited, including for administrators; self-rejection is allowed.

The requesting EDITOR can withdraw their own pending request without changing Population, even if the target has become unavailable. As an implementation choice, withdrawal uses the `REJECTED` state, the comment `Withdrawn by requester`, and `withdrawn=true` in the REJECT audit's after snapshot. It is serialized with approval and rejection.

Versioned writes check `expectedVersion` or `baseVersion` and return a conflict for stale values. Authorized matching no-ops do not update or audit; mutations requiring an increment at the signed 32-bit maximum conflict. Guarded writes, uniqueness constraints and locks protect concurrent changes. Business changes and their audits share transactions, so audit failure rolls back the change. Audit records are application-managed, not a database-enforced immutable ledger. See [ADR-0007](docs/adr/0007-conflicting-population-information.md).

### API endpoints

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

### Write performance

The [isolated k6 workload](k6/write-performance/README.md) exercises Source and Population writes at an older baseline, not Change Request approval or withdrawal. A single local 20-VU/60-second comparison reported 15,951 requests, 262.20 requests/s, p50/p95/p99 of 70.28/170.52/277.18 ms, 4,785 expected conflicts and 9,570 expected and actual audit rows, with no unexpected responses or contract failures. Rate limiting was disabled. This closed-loop laptop run is descriptive, not a production-capacity target or proof of a PostgreSQL lock wait.

## Villages and alternate names: who may do what

Village reads are public. Writes need a token, and the role decides what is allowed (the full table is in [`docs/openapi/villages.yaml`](docs/openapi/villages.yaml)):

| Action | EDITOR | REVIEWER | ADMIN |
|---|---|---|---|
| Create a village, add an alternate name, record a nearby place | yes | yes | yes |
| Edit a village or an alternate name | only their own `PENDING` one | any | any |
| Verify or reject a village | no | yes | yes |
| Verify or reject an alternate name (`POST /api/v1/villages/{id}/names/{nameId}/verify` and `/reject`) | no | yes | yes |
| Delete a village, an alternate name or a nearby place | no | no | yes |

Verifying or rejecting an alternate name works exactly like it does for a village. The request body carries the `version` the reviewer read; a stale one is a 409 and writes nothing. A decision increments `version` and writes one `VERIFY` or `REJECT` row to the audit log in the same transaction. A missing or deleted village or name is a 404, checked before the version. Deciding the same thing twice is not a no-op: the second request needs the new `version`. Editing a name afterwards sends it back to `PENDING`.

A village cannot have two active alternate names with the same text (ignoring case) in the same language: the second one is a `409 VILLAGE_NAME_EXISTS`, on create and on update. The service checks this first, and a partial unique index on `village_names` (`village_id`, `language`, `lower(name)`, where the name is not deleted) makes sure that two simultaneous requests cannot both succeed.

Nearby places have no owner rule and no verification status, so any EDITOR, REVIEWER or ADMIN may record one and only an ADMIN may remove one. `GET /api/v1/villages/{id}/nearby` leaves out a relation whose other village is soft-deleted, in both directions and in the radius search; the relation rows themselves stay in the database.

### Village Statistics

`GET /api/v1/villages/:id/statistics` is public and accepts a UUID. It returns
`{ data: { villageId, landmarks: { total, byType }, facilities: { total, byType } } }`.
Counts describe records, not necessarily individual physical sites or buildings.
Every Prisma enum category appears in declaration order, including zeros; totals
equal the grouped sums. All verification statuses remain visible. Deleted children
are excluded; missing/deleted villages return 404.

The repository uses one parameterized Prisma `$queryRaw` statement with independent
PostgreSQL `GROUP BY` branches. Village existence and counts share one statement
snapshot, without child-table join multiplication. Raw SQL fulfills the team's
selected-SQL commitment; no performance advantage over Prisma `groupBy` is claimed.
There are no writes, audit entries, new indexes, migrations or response caches.
See [OpenAPI](docs/openapi/villages.yaml).

Targeted tests: `npm test -- --run tests/village-statistics.test.ts`.
Real PostgreSQL/Redis tests: `node scripts/test-statistics-integration.mjs`.
The runner applies existing migrations only to uniquely named, ownership-checked
disposable containers on random loopback ports and removes only those containers.
It does not load `.env` or contact Nominatim.

## Project structure

```
prisma/          Prisma schema, migrations and seed
src/
  config/        Environment validation (zod)
  modules/       Feature modules (villages, heritage, events, ...)
  integrations/  External services
  shared/        DB/Redis clients, logger, errors, middlewares
  app.ts         Express app setup
  routes.ts      API router (/api/v1)
  server.ts      HTTP server and graceful shutdown
docs/            Architecture decision records and images
tests/           Tests
k6/              Load tests
```

## Village data coverage

`GET /api/v1/villages/{id}/coverage` is public and accepts a village UUID. It reports field availability and active, publicly readable records in six sections, including all verification statuses and all Population alternatives. A missing or soft-deleted village returns 404. See the [coverage OpenAPI contract](docs/openapi/coverage.yaml) for the schema, denominators, applicability, and interpretation. `generatedAt` is the UTC response generation time; policy version `1.0` identifies these counting rules.

A section total counts active rows of that section in an active village, including rows with deleted sources. Both verification and source categories partition that total. Source associations exist in all six sections; Population requires a source. A deleted or missing referenced source is unavailable, and its metadata is never returned. Population preferred and alternative counts use the stored flag, without fallback; distinct reference years count a year once even when sources disagree. `needsReview` is the stored flag, not a fresh anomaly calculation.

Historical years come from Population `referenceYear`, event `eventYear`, and economy/facility `asOfYear`; landmarks and heritage have no historical-year field and are marked inapplicable. Null years in applicable sections mean no recorded year. Soft-deleted content is excluded. Blank text is missing; numeric zero is present; one coordinate is partial. No missing record proves a village lacks an activity, site, facility or event. Verified status, a source, or coordinates do not independently guarantee accuracy or reliability, and old historical data is not automatically invalid. This is database coverage, not a judgment of the village.

The endpoint uses one parameterized SQL statement with independent content branches, an active-village sentinel, and one source join per content row. PostgreSQL provides one statement snapshot. Existing village primary keys, section `village_id` indexes and source primary key support lookup; actual plans depend on data and statistics. Counts are checked against JavaScript's safe-integer limit. No cache, mutation, audit, external provider, or additional index is involved.

For isolated PostgreSQL verification, first run `npm ci` to install the locked development dependencies, including `ajv@8.20.0` and `js-yaml@4.3.2`, followed by `npm run prisma:generate` to generate the Prisma client as in CI. Then run `node scripts/test-coverage-integration.mjs`. It creates uniquely named temporary PostgreSQL and Redis containers, verifies ownership and an empty public schema, applies existing migrations, runs `tests/integration/coverage.postgres.integration.ts`, and removes only its own labeled containers. Docker execution requires explicit authorization. The HTTP contract test resolves both validation packages from the project and fails if either is unavailable. Set `QARYATI_DOCKER` if the Docker executable is not on PATH.

CI owners can instead provide a guarded disposable target conforming to `scripts/coverage-integration-safety.mjs`, including the separate `coverage_guard.marker`, database comment and Redis marker, then run `node node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts tests/integration/coverage.postgres.integration.ts`. The current shared migration job's `ci` database and credentials do not satisfy these guards. Never target persistent data.
