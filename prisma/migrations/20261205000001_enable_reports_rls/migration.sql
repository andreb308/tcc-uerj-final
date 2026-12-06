-- Enable row-level security on "reports" with NO policies. This is deliberate (ADR 0007).
--
-- Prisma connects as a role with BYPASSRLS, so the app is unaffected. With RLS on and no
-- policies, Postgres denies every row to the other roles, so Supabase's auto-generated Data API
-- (anon / authenticated, via the public key) can't read or write the table.
--
-- Don't add policies expecting them to filter Prisma queries, and don't disable RLS.
ALTER TABLE "reports" ENABLE ROW LEVEL SECURITY;
