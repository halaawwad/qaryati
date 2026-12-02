# Engineering decisions

This page collects the internal engineering choices the course leaves to the team. Each section says what we chose and why, and links to the detailed page or ADR.

| Topic | Section |
|---|---|
| Module boundaries and architecture style | [1](#1-module-boundaries-and-architecture) |
| DTOs, mapping, validation and errors | [2](#2-dtos-mapping-validation-and-errors) |
| Transactions and consistency | [3](#3-transactions-and-consistency) |
| Indexing and query optimisation | [4](#4-indexing-and-query-optimisation) |
| Caching | [5](#5-caching) |
| Logging and request tracing | [6](#6-logging-and-request-tracing) |
| Configuration and environments | [7](#7-configuration-and-environments) |
| Testing | [8](#8-testing) |
| Security configuration | [9](#9-security-configuration) |
| Team agreements versus the final implementation | [10](#10-team-agreements-versus-the-final-implementation) |

## 1. Module boundaries and architecture

- **Style:** a modular monolith. One deployable Express service, split into feature modules (`auth`, `users`, `villages`, `sources`, `population`, `change-requests`, `events`, `landmarks`, `heritage`, `economy`, `facilities`). Microservices, a single unmodular layered app, and full hexagonal modules were considered and rejected in [ADR 0003](adr/0003-modular-monolith.md).
- **Inside a module:** `routes → controller → service → repository`. Controllers only handle HTTP; business rules live in services, so they can be unit tested with a mocked repository; repositories are the only layer that talks to Prisma.
- **Dependency direction:** a module reaches another module only through that module's service (for example `villageService.ensureExists`), never its repository. Shared infrastructure lives in `src/shared`, and external providers live in `src/integrations`, behind an interface (see [geo-integration.md](geo-integration.md)).
- Diagrams and the list of cross-module calls: [architecture.md](architecture.md).

## 2. DTOs, mapping, validation and errors

- **Request DTOs** are zod schemas in each module's `*.schemas.ts`. The same schema validates the request and gives the TypeScript type (`z.infer`), so the two cannot drift apart.
- **Validation** runs in the `validate({ params, query, body })` middleware before the controller. Invalid input returns `400 VALIDATION_ERROR` with one `{ field, message }` entry per problem. Write bodies that must not carry unknown fields use `z.strictObject`.
- **Response mapping** happens in the repository or service: rows are mapped to public shapes (for example `PublicUser` has no `passwordHash`, and internal fields such as `createdById` and `deletedAt` are removed before content is returned).
- **One error format** for the whole API: `{ "error": { code, message, details, requestId } }`. Services throw typed errors (`AppError`, `NotFoundError`, `ForbiddenError`, ...); the single `errorHandler` turns them, plus body-parser errors (`INVALID_JSON`, `PAYLOAD_TOO_LARGE`), into that format. Unexpected errors become a generic `500 INTERNAL_ERROR`; the stack trace is only included when `NODE_ENV=development`.

## 3. Transactions and consistency

- Every audited write and its audit row run in **one database transaction** (`prisma.$transaction`), so a failed audit rolls back the change. Auth actions (register, login, refresh, logout) are not audited, and requests that change nothing (a failed request, or a no-op repeated review) write no audit row ([ADR 0005](adr/0005-optimistic-locking-and-audit.md)).
- **Optimistic locking:** clients send the `version` (or `expectedVersion`) they read; a stale value returns `409`, and a write that changes the record increments it. A repeated review with the same outcome is a no-op for sources and population records, but still increments `version` for villages and the five content modules. Change requests keep a `baseVersion` and fail on approval if the record changed since.
- **Row locks** (`SELECT ... FOR UPDATE` / `FOR SHARE`) protect multi-step operations, always parent before child (village, then its content), the same order deletes use, to avoid deadlocks.
- **Database constraints** back the rules that must never break, even under concurrency: unique keys, the partial unique index for one preferred population record per village and year, and check constraints ([erd.md](erd.md#constraints-and-indexes)).

## 4. Indexing and query optimisation

- Every foreign key column has its own index; `audit_logs` is indexed for "history of one entity" and "actions of one user" queries.
- The village search was measured with k6 before changing anything. The bottleneck was a sequential scan caused by the SQL Prisma generates for a case-insensitive `OR` with a subquery. The fix was four `pg_trgm` GIN indexes plus a raw-SQL `UNION` that lets each part use its index: median 908 ms → 176 ms ([performance.md](performance.md)).
- Raw SQL is used only where it is clearly better (search `UNION`, Haversine distance for nearby villages, hand-written constraints in migrations) and always through parameterised `$queryRaw` tagged templates.

## 5. Caching

| Data | Cached? | Why |
|---|---|---|
| Nominatim (OpenStreetMap) lookups | **Yes**, in Redis: found results for 30 days (`GEO_CACHE_TTL_SECONDS`), "not found" for 5 minutes (`GEO_NEGATIVE_TTL_SECONDS`) | Place coordinates almost never change, and Nominatim's usage policy limits requests. A short negative TTL avoids hammering the provider for a missing place without hiding a later fix |
| Geo candidates shown to a reviewer | **Yes**, in Redis for 15 minutes (`GEO_CANDIDATE_TTL_SECONDS`) | The reviewer confirms a candidate by reference, so the server applies exactly what was reviewed, and stale candidates expire |
| Rate-limit counters | **Yes**, in Redis | Shared by all app instances and kept across app restarts |
| Village, population and content reads | **No** | The data changes through edits, verification and rejection, and readers must see the current review status immediately. Correct invalidation across modules would add risk, and the measured search bottleneck was fixed at the database level instead (section 4). This can be revisited if a read scenario is still too slow after indexing |
| Auth and user data | **No** | Login, refresh and the `users` endpoints always read the current row. Access tokens are the exception by design: a JWT carries the role it was issued with for up to 15 minutes, so a role change or deactivation applies to protected routes when the token expires; refresh tokens are revoked on deactivation ([security.md](security.md), finding 7) |
| Geo review responses | **No**, `Cache-Control: no-store` | They are short-lived, per-reviewer results |

If Redis is down, rate limiting lets requests through with a warning, and the geo lookup fails closed (it never sends uncoordinated requests to the provider); `GET /health` reports Redis as `down`.

## 6. Logging and request tracing

- **Structured JSON logs** with pino; every line has `service`, an ISO timestamp and the request ID.
- **Levels:** `LOG_LEVEL` (default `info`). Request logs are `info` for 2xx/3xx, `warn` for 4xx, and `error` for 5xx or a thrown error.
- **Correlation:** every request gets an `X-Request-Id`. A client may send its own (letters, digits and `._:-`, up to 128 characters); otherwise the server generates a UUID. The ID is returned in the response header, written in every log line, included in error responses, and stored in audit rows, so one ID links the client's report, the logs and the audit trail.
- **Sensitive data:** the `Authorization`, `Cookie` and `Set-Cookie` headers and any `password` or token field are redacted; request bodies are not logged at all. Details are in [security.md](security.md).

## 7. Configuration and environments

- All configuration comes from **environment variables**, validated with zod in `src/config/env.ts` when the app starts. A missing or invalid value stops the app with a list of every problem (fail fast), instead of failing later at runtime.
- `.env.example` lists every variable with a safe placeholder; `.env` is git-ignored and never committed.
- **Development:** `npm run dev`, with PostgreSQL and Redis from Docker Compose on `localhost:5433` and `localhost:6380`.
- **Test:** unit tests set their own values (`vi.stubEnv`) and mock the database and Redis, so they need no services. Integration tests use a separate config (`vitest.integration.config.ts`) and refuse to run against anything but their disposable local database.
- **Production-like:** `docker compose up --build` builds the multi-stage image, runs as the non-root `node` user with `NODE_ENV=production`, applies migrations before starting, and refuses to start with the `.env.example` JWT secret.
- Features with external effects are off by default and need explicit configuration (for example `GEO_ENABLED=false` until a valid `GEO_USER_AGENT` is set).

## 8. Testing

| Level | What | How |
|---|---|---|
| Unit | Services, schemas, middlewares, helpers | vitest; the repository, Prisma (`shared/db`) and Redis (`shared/cache`) are mocked with `vi.mock`, so business rules are tested without infrastructure |
| HTTP | Routes, middleware order, status codes, error format | supertest against `createApp()`, with the same mocks |
| Integration | Real SQL, constraints, locks, concurrency, raw queries | `npm run test:integration:isolated` creates fresh PostgreSQL/Redis per suite and preserves every target guard; runs locally and in CI ([guide](integration-testing.md)) |
| Load | Read search and authenticated writes | k6 ([performance.md](performance.md), [k6/write-performance](../k6/write-performance/README.md)) |
| CI | Every pull request and `main` | GitHub Actions: typecheck, unit and HTTP tests, build, dependency audit, migration check against empty PostgreSQL 16, and a separate mandatory isolated integration job |

**Test data:** unit tests build their own small fixtures in each file. `prisma/seed.ts` loads realistic sample data (an admin, governorates, villages, sources and content) for manual and API testing. Load tests use synthetic `perf-` villages created and removed by `npm run perf:data` / `perf:clean`, so they never touch real rows.

**Why mock in unit tests:** they stay fast and run anywhere (including CI without services). What mocks cannot prove (SQL, constraints, locking) is covered by the integration tests.

**Coverage runner guard:** reuse the centralized disposable lifecycle and the original Coverage validator. Before migrations, verify the host-loopback database identity with a bounded Prisma CLI SQL assertion from the isolated temporary directory, then check public catalog objects and provision/read back the database, guard-table and Redis markers. Using the CLI avoids importing an application client with generated `.env` paths. See [integration testing](integration-testing.md#coverage-target).

## 9. Security configuration

Password hashing (bcrypt, cost 12), token lifetimes (15-minute access JWT, 7-day rotating refresh token), CORS, rate limits and secret handling are described in [security.md](security.md) and [ADR 0004](adr/0004-authentication-tokens.md).

## 10. Team agreements versus the final implementation

The team split the work in October 2026 and agreed on a feature list per member. A final audit on 2026-12-01 compared that list with `main`. This section records where the result differs from the plan, and why, so the differences are decisions rather than gaps nobody noticed.

### Built as agreed, or added during the final review

| Agreement | Final state |
|---|---|
| Population as history, not one number | 2017–2026 figures for every seeded village, one preferred record per year. They are PCBS mid-year population **projections** (published 2021), not census counts, and are stored with `isEstimate = true` ([database.md](database.md)) |
| Population growth with a window function | `GET /villages/:villageId/population-growth` computes year-over-year change with `LAG()` in raw SQL |
| Village statistics with raw SQL | `GET /villages/:id/statistics` counts landmarks and facilities per type with `GROUP BY` in raw SQL |
| Verification for every content type | Verify / reject endpoints for villages, alternate names, sources, population records, events, landmarks, heritage, economy and facilities |
| No duplicate alternate names | Checked in the service and enforced by a partial unique index, so two requests at the same moment cannot both succeed |
| Nearby villages | Distance search with Haversine in raw SQL; relations to a deleted village are hidden in both directions |
| Dependency audit | CI fails on any unreviewed high or critical npm advisory ([security.md](security.md)) |

### Deliberately different from the plan

| Agreement | Decision | Why |
|---|---|---|
| Redis cache for village reads | Not built. Redis caches only the external geo lookups | The measured search bottleneck was a sequential scan, fixed with trigram indexes and a `UNION` (908 ms → 176 ms median). A read cache would add invalidation on every edit and review for little gain ([section 5](#5-caching)). The village-details k6 scenario confirms it: on an isolated stack with 20,014 villages, 20 virtual users for 60 s read villages by id and slug (and some ids that do not exist) at 330.68 requests per second, with a p50 of 52.2 ms, a p95 of 95.6 ms, a p99 of 143.6 ms and no errors, with no cache ([performance.md](performance.md#village-details-scenario)). Caching becomes the next step only if a later measurement shows a bottleneck that indexes cannot fix |
| Change requests for every content type | Implemented for population records only. For villages and the content modules, an `EDITOR` who edits a reviewed record gets `403 CHANGE_REQUEST_REQUIRED`, and a `REVIEWER` or `ADMIN` makes the change directly | Each entity type needs its own proposal validation and apply step inside the same transaction as the audit. Population, where conflicting sources are the core problem ([ADR 0007](adr/0007-conflicting-population-information.md)), was done first; the other types are planned and the table already supports them (`entity_type`, `entity_id`) |
| A repeated review behaves the same everywhere | Villages, alternate names and the five content modules bump `version` and audit a repeated verify or reject. Sources and population records treat it as a no-op, with one exception: re-verifying a `VERIFIED` population record that has `needs_review` set clears the flag, refreshes `verified_by_id` / `verified_at`, bumps `version` and writes an audit row | Both are safe under optimistic locking; the modules were built in parallel and the difference was found in the final audit, too late to change without risk. It is documented per endpoint in the OpenAPI files |
| Rich content for every seeded village | Four villages have population records only; coordinates are only stored where a cited source gives them | The dataset policy is real, sourced data only: a value that cannot be verified stays empty instead of being invented |
| Instant role changes | An access token keeps its role for up to 15 minutes after an admin changes the role; refresh tokens are revoked on deactivation | Checking the user on every request would add a database query to every protected call; accepted in [security.md](security.md), finding 7 |


### Village coverage read model

The coverage endpoint follows the existing Statistics read-model precedent: a dedicated village repository reads the six content tables directly for one cross-module report rather than importing their repositories. This coupling is confined to the read model and must track each module's public visibility and schema. One parameterized statement uses independent `UNION ALL` branches, then groups once and joins source IDs to the source primary key, avoiding cross-section fan-out and providing a single PostgreSQL statement snapshot. It counts all public active statuses and Population alternatives (`includeAll` policy), excludes deleted content and parents, and retains records whose source was deleted. Existing village foreign-key indexes and source primary key are available; no production performance claim or cache is assumed. See [coverage OpenAPI](openapi/coverage.yaml) for metric definitions and limitations.
