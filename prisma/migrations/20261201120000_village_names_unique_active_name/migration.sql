-- One active alternate name per village, language and name, ignoring letter case.
-- The service already checks this before writing, but two requests at the same moment could both pass
-- that check (READ COMMITTED does not see the other's uncommitted insert). This index makes the database
-- reject the second one; the service turns the violation into 409 VILLAGE_NAME_EXISTS.
-- lower(name) matches the case-insensitive check in nameTaken; soft-deleted names are not counted,
-- so a deleted name can be added again. Prisma cannot model expression or partial indexes, so it is
-- written by hand, like the other hand-written indexes in the init migration.
CREATE UNIQUE INDEX "village_names_unique_active_name_idx"
  ON "village_names" ("village_id", "language", lower("name"))
  WHERE "deleted_at" IS NULL;
