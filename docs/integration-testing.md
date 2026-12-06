# Isolated integration testing

Run `npm run test:integration:isolated` (PowerShell: `npm.cmd run test:integration:isolated`). Requires Node.js 22, installed locked dependencies, a generated Prisma client and Docker with Linux containers. The runner does not install dependencies, load `.env`, seed data or use Compose. Existing nine standalone `scripts/test-*-integration.mjs` runners retain their commands and suite selections; centralized execution is the complete mandatory gate.

The low-level `npm run test:integration` command remains available for an already provisioned disposable target. It is **not** an all-suite provisioning command: the suites deliberately have incompatible safety requirements.

## CI architecture

One additional Ubuntu integration job runs all suites sequentially, with a 30-minute job limit. Existing checks, audit and migration jobs and `contents: read` permissions remain intact. Node 22, PostgreSQL 16, Redis 7 and the locked Prisma version are preserved.

A single job avoids repeating dependency installation and avoids contention among suites that require host port 55433. Each file receives a new PostgreSQL and Redis pair and a separate Vitest process, so fixtures, triggers, mocks and cache keys cannot leak across files. The shared runner reuses the existing eight target validators and their database/Redis marker contracts; it adds provisioning for the 13 suites that previously had no dedicated runner. It provides consistent cleanup, diagnostics and execution checks across all 22 files with shared subprocess management also used by the standalone runners.

## Inventory and guards

Every file is under `tests/integration/`. Counts are obtained from executed Vitest reports, never a fixed expected test total (parameterized tests expand at runtime).

| Suite file | Target | Existing standalone runner |
|---|---|---|
| change-requests.pool.postgres.integration.ts | Legacy + UUID marker | None |
| change-requests.read.postgres.integration.ts | Legacy + UUID marker | None |
| change-requests.reject.postgres.integration.ts | Legacy | None |
| change-requests.submit.postgres.integration.ts | Legacy + UUID marker | None |
| population.postgres.integration.ts | Legacy | None |
| population.preferred.postgres.integration.ts | Legacy | None |
| population.read.postgres.integration.ts | Legacy | None |
| population.review.postgres.integration.ts | Legacy | None |
| sources.postgres.integration.ts | Legacy | None |
| villages.names-review.postgres.integration.ts | Legacy | None |
| villages.names-unique.postgres.integration.ts | Legacy | None |
| villages.nearby-deleted.postgres.integration.ts | Legacy | None |
| villages.search.postgres.integration.ts | Legacy | None |
| ownership.postgres.integration.ts | Legacy | None |
| economy.postgres.integration.ts | Marked economy | test-economy-integration.mjs |
| events.postgres.integration.ts | Marked events | test-events-integration.mjs |
| facilities.postgres.integration.ts | Marked facilities | test-facilities-integration.mjs |
| heritage.postgres.integration.ts | Marked heritage | test-heritage-integration.mjs |
| landmarks.postgres.integration.ts | Marked landmarks | test-landmarks-integration.mjs |
| statistics.postgres.integration.ts | Marked statistics | test-statistics-integration.mjs |
| population-growth.postgres.integration.ts | Marked growth | test-growth-integration.mjs |
| geo.integration.ts | Mocked Geo | test-geo-integration.mjs |
| coverage.postgres.integration.ts | Marked coverage + guard table | test-coverage-integration.mjs |

- **Legacy:** `QARYATI_POSTGRES_INTEGRATION=1`, PostgreSQL at `127.0.0.1:55433/qaryati_local`, database/user `qaryati_local`. The runner also creates `qaryati_test_safety.disposable_instance` with one random UUID and sets `QARYATI_DISPOSABLE_MARKER`, satisfying the stronger Change Request guards. Redis is supplied on a dynamic port; most legacy tests mock it. Port conflicts fail without connecting to or stopping the existing listener.
- **Marked:** `QARYATI_<TARGET>_RUN` is a 24-character random hex token. Database/user `<target>_it_<token>`, generated 48-character hex password, dynamic loopback ports, database comment matching the token, and Redis `<target>-integration-guard` key. Existing validators run in the orchestrator and again in the tests. Production-mode HTTP middleware uses generated JWT secrets, real isolated Redis and a test-specific rate limit.
- **Geo:** `QARYATI_GEO_DISPOSABLE=1`, database `qaryati_geo_disposable`, user `geo_test`, dynamic loopback ports. Only this child sets `GEO_ENABLED=true` to exercise the existing mocked integration. `secureGeoFetch` is mocked by the suite. All integration workers also block `globalThis.fetch`; the all-suite runner sets the endpoint to `https://qaryati-ci.invalid/search`. The fetch block is defense in depth, not a network firewall: it does not intercept `node:http`, `node:https`, independently imported HTTP clients or arbitrary sockets. The existing provider transport mock remains essential. No live provider activation or Nominatim calls are required.

## Isolation and lifecycle

The orchestrator discards inherited application variables and `NODE_OPTIONS`; only OS process-launch variables are retained. Each child receives generated test credentials. No real application secrets are read. PostgreSQL and Redis data directories use tmpfs; bind mounts and persistent volume mounts are rejected. Ports must bind to `127.0.0.1` only.

Before migrations, the runner verifies container ownership labels, running state, mount types, port bindings, database identity and an empty public schema. It then provisions the suite's markers and applies the repository's actual migrations. Prisma runs from a private OS-temporary copy of the unchanged schema and migrations, preventing its automatic `.env` discovery from reading application configuration. No migration or schema changes are introduced by this CI work.

Cleanup runs after every suite, on errors, and after SIGINT/SIGTERM interruption. Only container names created by this invocation with its exact random ownership label may be removed. Removal is checked, and cleanup errors fail the run. Temporary-directory removal has ten bounded retries (100ms increasing backoff) for transient Windows file locks; persistent errors fail the run. The final success message is printed only after container and temporary-file cleanup succeeds. The runner never prunes Docker, stops Compose or deletes existing application data. A concurrent invocation encountering occupied port 55433 fails safely at Docker startup; it does not automatically wait or retry the other invocation. Retry manually after the port is free.

PostgreSQL readiness uses `pg_isready -h 127.0.0.1 -p 5432` inside the owned container. Explicit TCP excludes the image's temporary initialization server, which listens only on a Unix socket. The disposable cluster requires SCRAM host authentication. After container checks, `psql -X -w` connects over TCP with the generated password and a two-second connection timeout; `SELECT 1`, database/user identity and empty-public-schema checks must succeed before markers and migrations. `pg_isready` alone does not prove authentication. Redis readiness uses TCP `redis-cli --raw PING` and requires exactly `PONG`, not merely exit code zero.

Each readiness loop has a 45-second deadline, three-second individual probes and a 500ms retry interval; there is no fixed startup sleep. Ordinary subprocesses, including authenticated SQL, have a 60-second limit, migrations 120 seconds and each test process 240 seconds. A probe or termination already in progress can extend the loop deadline by its bounded duration.

`scripts/integration-process.mjs` runs commands without a shell. Timeout or interruption always rejects, even if the child otherwise exits zero. On Linux/POSIX each child leads a separate process group; cancellation force-kills the entire group, and normal completion also removes remaining group members. Windows cancellation uses `taskkill /PID <owned-child-pid> /T /F`, with a ten-second bound, to kill the child and its descendants. Termination errors fail the run. This is process lifecycle management, not an OS sandbox: descendants deliberately creating a new POSIX session can escape the group, and Windows cannot reliably recover orphan descendants after their parent has already exited. The runner assumes the trusted Prisma/Vitest tools do not deliberately detach background daemons. Windows forced process termination, abrupt machine loss or SIGKILL cannot run JavaScript cleanup. Docker daemon loss can also prevent removal. Hosted runners are ephemeral; locally, inspect the logged runner-owned container name and label before manually removing an interrupted resource. Do not remove unrelated containers.

## Fail-closed execution and diagnostics

`scripts/integration-manifest.mjs` maps every discovered `.integration.ts` file to a target. Added, removed, duplicate or unmapped files fail inventory validation, including nested files. The runner accepts no test filters. Vitest disallows `.only` and empty runs.

Each suite writes JSON to a unique OS-temporary report directory. Success requires a zero subprocess exit status, the exact expected suite, a successful suite result, a positive assertion count, every assertion passed, and matching total/pass counts with zero failures/pending/todo. There are no intentionally skipped tests. A missing report, skipped test, hook failure or premature run termination fails CI. After a nonzero exit, timeout or interruption, the central runner still inspects any available report. It prints the original process failure, suite/test names, assertion messages and stacks before container cleanup. Missing, malformed, oversized (over 10 MiB) or incomplete reports produce fallback diagnostics without replacing the original failure. Report parsing can never convert a subprocess failure into success. Output reserves 20,000 characters for the original failure and 80,000 for report details; generated credentials and marker tokens, connection URLs and common credential assignments are redacted before truncation. Console output captured by CI remains available after cleanup, including if cleanup itself fails. Reports are deleted afterward; no raw reports, environment dumps or secrets are uploaded. Logs contain per-suite executed/passed/failed/skipped counts and sanitized failure output.

`tests/integration-runner.test.ts` covers unmapped/missing files, synthetic failed/skipped/empty/incorrect reports, count disagreement, ownership, persistence and network bindings. It also executes subprocess fixtures for successful and nonzero exits, spawn errors, pre-aborted commands, timeouts and interruption, checking that both child and descendant terminate. This tests failure detection without changing real suites or relaxing guards.

Troubleshooting:

- **Startup:** confirm Docker is available, images can be pulled, and port 55433 is free. Readiness failures include bounded container logs. Never stop a development service to satisfy a test guard.
- **Migrations:** inspect the sanitized Prisma failure; migrations ran only after disposable target checks. Do not point the runner at a development URL.
- **Target validation:** compare the suite against the manifest contract; preserve the guard and fix provisioning.
- **Missing/skipped suite:** add the correct manifest mapping or fix the skipped setup; do not introduce skip allowlists or `continue-on-error`.
- **Test failure:** the runner prints the suite and redacted Vitest output, cleans its containers and exits nonzero. Later suites are not run after a failure.
- **Cleanup:** treat failure as a failed run; use the exact reported resource identity and label for investigation.

## Standalone reproduction and limits

For a single module, run `node scripts/test-landmarks-integration.mjs` (or another standalone file from the inventory). Prefer `npm.cmd run test:integration:isolated` for the complete release gate. Do not supply a development database URL or bypass target guards. Coverage retains its existing `QARYATI_DOCKER` executable override.

All nine standalone runners now reuse `integration-process.mjs` through `integration-standalone.mjs`. Timeouts and SIGINT/SIGTERM remain failures even if the child later reports exit zero. Cancellation terminates the owned process tree using the same Windows/POSIX strategy described above. Signal handlers are removed in final cleanup. Once interruption is recorded, further test work is refused, but bounded ownership-checked cleanup commands are permitted. Cleanup errors set a nonzero exit status.

The standalone readiness checks require final-server TCP readiness, authenticated SQL, matching database/user, an empty public schema and Redis PONG. Each service has a 45-second readiness deadline, with three-second probes and retry polling rather than a fixed startup sleep. Authenticated SQL is bounded to 15 seconds. Ordinary standalone commands have 120-second bounds (Geo Docker commands: 60 seconds), migrations 120 seconds (Geo: 60 seconds), and tests 180 seconds. Coverage retains its additional host-loopback Prisma identity check in a subprocess bounded to 15 seconds, plus its existing public-object and marker guards.

Standalone migrations also use private temporary copies of the unchanged Prisma inputs to avoid automatic application `.env` discovery. Only OS launch variables are inherited. Geo retains its mocked suite and disposable database identity, adds per-run ownership labels and generated credentials, uses tmpfs and the invalid provider endpoint, and registers containers before creation so interrupted starts can be cleaned up safely. Existing per-module guards and suite selections remain unchanged. Standalone success output is buffered and redacted when the command finishes; failure output is bounded by the shared process utility. The strict JSON inventory/count gate remains a central-runner feature.

Capture console output outside the repository when reproducing a failure, for example in PowerShell: `node scripts/test-landmarks-integration.mjs *> "$env:TEMP\qaryati-landmarks.log"`; inspect `$LASTEXITCODE` afterward. Reports are intentionally ephemeral. Redaction is defense in depth, not a general-purpose secret detector; trusted test fixtures must not print unknown sensitive data. The process-group, orphan-process and forced-termination limitations above apply to standalone execution too.

## Release verification

Run typecheck, the full default unit/mock HTTP suite, build, dependency audit, and the isolated integration command. Review the workflow diff and run `git diff --check`. Local execution validates the orchestrator and tests, but only an actual GitHub Actions run can establish hosted-runner success. The default tests intentionally use mocks and cannot replace the integration job.

**Latest verification (2026-12-05, after the frontend and ownership changes):** 23 mandatory suites, 578 passed integration tests, with zero failures and skips; the default suite passed 2,767 tests across 93 files. The frontend's 283 tests (`node --test frontend/tests/*.node.mjs`) were run separately; they are not part of this runner or of the GitHub Actions workflow.

Earlier result, kept for history: verified locally on 2026-12-02 after Coverage registration: 22 mandatory suites, 547 passed integration tests (the original 539 plus eight Coverage tests), with zero failures, skips, pending or todo tests. The default suite passed 2,623 tests across 88 files, including 52 Coverage runner regressions. The full integration run used Windows/Node 24.14.1; the new helper also passed a smoke check under Linux/Node 22.23.5. Counts describe this execution only and are not hardcoded acceptance criteria. Hosted CI for these changes remains pending.

## Coverage target

Coverage uses the same centralized lifecycle and shared migration/report path as every other suite. Its existing `validateCoverageTarget` runs unchanged both before provisioning and in the original suite. The runner generates `QARYATI_COVERAGE_RUN` as 24 lowercase hexadecimal characters, a 48-character lowercase hexadecimal password, and database/user `coverage_it_<token>`. PostgreSQL and Redis use distinct dynamic loopback ports. The PostgreSQL URL has no query or fragment; Redis uses `/0` without credentials, query or fragment.

After the shared authenticated container checks, `scripts/coverage-integration-provisioning.mjs` performs these additional steps before any markers, migrations or fixtures:

1. Execute a SQL identity assertion using the installed Prisma CLI's `db execute --url <explicit disposable DATABASE_URL> --file <temporary guard SQL>`. This authenticates through the exact host-loopback URL used by migrations/tests and raises an error unless both `current_database()` and `current_user` match the generated identity. The CLI runs in the private temporary directory without importing application clients or discovering the repository `.env`. Its connection closes on process exit; the shared process-tree mechanism enforces a 15-second bound, including failures, and redacts URLs/passwords.
2. Inspect `pg_class` joined to `pg_namespace` for any public ordinary/partitioned tables, views, materialized views or sequences (`r`, `p`, `v`, `m`, `S`). Only an exact zero count is accepted. The shared empty-table check also remains in place.
3. Set the database comment to the validated token. Create `coverage_guard.marker (token text NOT NULL)` outside `public` and insert the token. Read back the comment and require exactly one marker row with the matching token.
4. Set `coverage-integration-guard` in Redis, require `OK`, and read back the exact token.

All operations use the verified owned containers and authenticated SQL path. Any failure prevents migrations and test execution; shared ownership-checked container cleanup and bounded temporary-report cleanup still run. The marker is disposable runner metadata, not a production migration or seed. The original Coverage `beforeAll` independently verifies identity and all three markers and is unchanged.

`tests/coverage-integration-runner.test.ts` exercises registration, the existing URL/identity validator, operation ordering, the catalog guard, all marker readbacks, and failures that prevent the migration continuation. The eight original Coverage integration tests include actual HTTP/OpenAPI contract validation using the locked development-only Ajv and js-yaml tools.
