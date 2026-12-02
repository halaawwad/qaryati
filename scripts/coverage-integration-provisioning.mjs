import { validateCoverageTarget } from './coverage-integration-safety.mjs';

// Operations are supplied by the centralized lifecycle: no containers, clients or
// inherited configuration are opened here. Every rejection prevents migrations.
export async function provisionCoverage(env, { verifyHost, sql, redis }) {
  const { token, name } = validateCoverageTarget(env);
  // Both interpolated values come exclusively from the strict existing validator.
  // Prisma db execute runs this assertion through the exact host DATABASE_URL.
  await verifyHost(`DO $coverage_identity$
BEGIN
  IF current_database() <> '${name}' OR current_user <> '${name}' THEN
    RAISE EXCEPTION 'Coverage host database identity mismatch';
  END IF;
END;
$coverage_identity$;`);
  const objects = await sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S')");
  if (objects !== '0') throw new Error('Coverage public schema is not empty');
  await sql(`COMMENT ON DATABASE ${name} IS '${token}';`);
  await sql(`CREATE SCHEMA coverage_guard; CREATE TABLE coverage_guard.marker (token text NOT NULL); INSERT INTO coverage_guard.marker (token) VALUES ('${token}');`);
  if (await sql("SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname=current_database()") !== token) {
    throw new Error('Coverage database comment mismatch');
  }
  if (await sql("SELECT count(*)::text || ':' || min(token) FROM coverage_guard.marker") !== `1:${token}`) {
    throw new Error('Coverage marker table mismatch');
  }
  if (await redis('SET', 'coverage-integration-guard', token) !== 'OK' ||
      await redis('GET', 'coverage-integration-guard') !== token) {
    throw new Error('Coverage Redis marker mismatch');
  }
}
