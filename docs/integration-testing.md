# Isolated integration testing

Run `npm run test:integration:isolated` (PowerShell: `npm.cmd run test:integration:isolated`). Requires Node.js 22, installed locked dependencies, a generated Prisma client and Docker with Linux containers. The runner does not install dependencies, load `.env`, seed data or use Compose. Existing eight `scripts/test-*-integration.mjs` runners remain available unchanged.

The low-level `npm run test:integration` command remains available for an already provisioned disposable target. It is **not** an all-suite provisioning command: the suites deliberately have incompatible safety requirements.

## CI architecture

One additional Ubuntu integration job runs all suites sequentially, with a 30-minute job limit. Existing checks, audit and migration jobs and `contents: read` permissions remain intact. Node 22, PostgreSQL 16, Redis 7 and the locked Prisma version are preserved.

A single job avoids repeating dependency installation and avoids contention among suites that require host port 55433. Each file receives a new PostgreSQL and Redis pair and a separate Vitest process, so fixtures, triggers, mocks and cache keys cannot leak across files. The shared runner reuses the existing seven target validators and their database/Redis marker contracts; it adds provisioning for the 13 suites that previously had no dedicated runner. It provides consistent cleanup, diagnostics and execution checks across all 21 files rather than changing eight independent lifecycle implementations.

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
| economy.postgres.integration.ts | Marked economy | test-economy-integration.mjs |
| events.postgres.integration.ts | Marked events | test-events-integration.mjs |
| facilities.postgres.integration.ts | Marked facilities | test-facilities-integration.mjs |
| heritage.postgres.integration.ts | Marked heritage | test-heritage-integration.mjs |
| landmarks.postgres.integration.ts | Marked landmarks | test-landmarks-integration.mjs |
| statistics.postgres.integration.ts | Marked statistics | test-statistics-integration.mjs |
| population-growth.postgres.integration.ts | Marked growth | test-growth-integration.mjs |
| geo.integration.ts | Mocked Geo | test-geo-integration.mjs |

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

Each suite writes JSON to a unique OS-temporary report directory. Success requires a zero subprocess exit status, the exact expected suite, a successful suite result, a positive assertion count, every assertion passed, and matching total/pass counts with zero failures/pending/todo. There are no intentionally skipped tests. A missing report, skipped test, hook failure or premature run termination fails CI. Reports are deleted afterward; no raw reports, environment dumps or secrets are uploaded. Logs contain per-suite executed/passed/failed/skipped counts and sanitized failure output.

`tests/integration-runner.test.ts` covers unmapped/missing files, synthetic failed/skipped/empty/incorrect reports, count disagreement, ownership, persistence and network bindings. It also executes subprocess fixtures for successful and nonzero exits, spawn errors, pre-aborted commands, timeouts and interruption, checking that both child and descendant terminate. This tests failure detection without changing real suites or relaxing guards.

Troubleshooting:

- **Startup:** confirm Docker is available, images can be pulled, and port 55433 is free. Readiness failures include bounded container logs. Never stop a development service to satisfy a test guard.
- **Migrations:** inspect the sanitized Prisma failure; migrations ran only after disposable target checks. Do not point the runner at a development URL.
- **Target validation:** compare the suite against the manifest contract; preserve the guard and fix provisioning.
- **Missing/skipped suite:** add the correct manifest mapping or fix the skipped setup; do not introduce skip allowlists or `continue-on-error`.
- **Test failure:** the runner prints the suite and redacted Vitest output, cleans its containers and exits nonzero. Later suites are not run after a failure.
- **Cleanup:** treat failure as a failed run; use the exact reported resource identity and label for investigation.

## Release verification

Run typecheck, the full default unit/mock HTTP suite, build, dependency audit, and the isolated integration command. Review the workflow diff and run `git diff --check`. Local execution validates the orchestrator and tests, but only an actual GitHub Actions run can establish hosted-runner success. The default tests intentionally use mocks and cannot replace the integration job.

## Coverage PR #83 handoff (not registered yet)

The coverage feature is absent from this branch. After these CI changes merge and Sara updates `feature/village-data-coverage`, inspect her actual suite and safety validator, then:

1. Add `coverage` to the marked targets in `scripts/integration-manifest.mjs`, mapping the now-present `coverage.postgres.integration.ts`. Keep inventory validation strict; do not register a nonexistent file or add a skip allowance.
2. Reuse the generated 24-character lowercase hex token, 48-character lowercase hex password, `coverage_it_<token>` database/user, distinct dynamic loopback ports, `QARYATI_COVERAGE_RUN`, database comment and `coverage-integration-guard` Redis key. Invoke her existing validator without weakening it.
3. In the marked-target provisioning branch, only when `suite.target === 'coverage'`, execute the following against the verified empty disposable database before migrations/tests (substitute the generated, validated token):

   ```sql
   CREATE SCHEMA coverage_guard;
   CREATE TABLE coverage_guard.marker (token text NOT NULL);
   INSERT INTO coverage_guard.marker (token) VALUES ('<token>');
   ```

   Require exactly one matching row; leave her marker checks intact. This is ephemeral runner provisioning, not a production migration or seed.
4. Add a focused regression for the additional marker contract, update this inventory and standalone-runner list, and run all discovered suites. Expect 22 suite files if no other suites changed. Her reported eight coverage tests are a reference, not a hardcoded assertion count: require positive actual counts and zero failures/skips/todo for every suite.
5. Rerun typecheck, default tests, build, audit and cleanup checks; review the resulting PR with the team. This CI branch does not merge, cherry-pick or modify PR #83.
