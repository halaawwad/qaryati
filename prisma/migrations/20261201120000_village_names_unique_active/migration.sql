-- A village cannot have two active alternate names with the same text in the same language.
-- This is the database side of the check VillageRelationsService does in code (nameTaken): the same village,
-- the same language (exact), the name compared case-insensitively, deleted names ignored. The code check
-- gives a friendly error, but two simultaneous requests can both pass it; this index makes one of them fail.
--
-- Prisma cannot express a partial or expression index in schema.prisma, so it lives only in this migration
-- (see the comment on the VillageName model).
--
-- If this migration fails with "could not create unique index", the table already holds duplicates:
--   SELECT village_id, language, lower(name), count(*) FROM village_names WHERE deleted_at IS NULL
--   GROUP BY 1, 2, 3 HAVING count(*) > 1;
-- Soft-delete or rename the extra rows, then run the migration again.

CREATE UNIQUE INDEX "village_names_village_language_name_active_key"
  ON "village_names" ("village_id", "language", lower("name"))
  WHERE "deleted_at" IS NULL;
