-- Enable row-level security on Prisma's migration history, with NO policies, like "reports"
-- (1_enable_reports_rls, ADR 0007).
--
-- "_prisma_migrations" lives in "public", so Supabase's Data API exposes it to the anon and
-- authenticated roles, and the Supabase security advisor flags it (rls_disabled_in_public).
-- With RLS on and no policies those roles see no rows. Prisma Migrate is unaffected: it connects
-- as the table's owner (the role that ran the first migration), which RLS does not apply to
-- unless it is FORCEd, or as a role with BYPASSRLS.
--
-- The table may be missing: `prisma migrate dev` replays migrations on a shadow database that
-- has no migration history table, so the statement only runs where the table exists.
--
-- Don't add policies, and don't FORCE row-level security on this table.
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    ALTER TABLE "public"."_prisma_migrations" ENABLE ROW LEVEL SECURITY;
  END IF;
END
$$;
