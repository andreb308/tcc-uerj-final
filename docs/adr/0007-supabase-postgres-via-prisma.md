# 7. Move the database to Supabase Postgres, keeping Prisma 7 and Clerk

Date: 2026-12-05

## Status

Accepted

## Context

The production MariaDB database is down, and the only copy of its data is a local JSON backup (`scratch/db_backup_2026-07-04T14-37-51-399Z.json`: 53 Analysis Reports created between 10 May and 4 July 2026, without a `userId` column). The app reaches the database only through Prisma on the server, and authentication is handled by Clerk. We are moving to Supabase, on its Free plan, for hosted Postgres. The facts behind each choice below, with sources, are in `docs/research/2026-12-05-supabase-migration-research.md`.

## Decision

1. **Supabase is used only as hosted Postgres.** The app keeps talking to it through Prisma. We don't adopt `supabase-js`, Supabase Auth or Supabase Storage.
2. **Prisma stays on 7.x, pinned to 7.10.1**, with `@prisma/adapter-pg`. At runtime the app connects through the Supavisor pooler in transaction mode (port 6543). Migrations connect through session mode (port 5432) via `DIRECT_URL` in `prisma.config.ts`. Prisma connects as a dedicated `prisma` role.
3. **Row-level security is on for `reports`, with no policies.** Prisma's role bypasses RLS, so this doesn't restrict the app. What it does is lock down the auto-generated Data API, which would otherwise let anyone with the public key read the table. Authorization stays in server code.
4. **Clerk stays as the auth provider.** `reports.userId` keeps holding Clerk user IDs (`user_…`). No Supabase third-party auth integration is set up, because nothing queries the database with a user's JWT.
5. **Every Analysis Report has an Owner.** The `'legacy-user'` default is removed and `userId` becomes required. When the backup is restored, all 53 reports are assigned to the project author's Clerk user. Anyone with a report's link can read it, but only its Owner can see or continue its chat and start or rerun the Protocol. This refactor also fixes two bugs that broke that rule: `GET /api/report/[id]` started generation for anyone with the ID, and `getPublicReportAction` returned chat history to any signed-in user.
6. **Postgres migration history starts over** with a fresh `0_init` migration. The MySQL migrations are archived. Prisma refuses to apply migrations written for a different provider (P3014).
7. **There is one Supabase project for everything.** Schema changes are rehearsed with `prisma migrate dev` against `prisma dev`, then applied with `prisma migrate deploy`. `prisma dev` is Prisma's local Postgres server: PGlite running as a plain Node process, so there's no Docker. It provides the shadow database and is also the database the automated tests run against. Neither migrations nor tests ever run against production, and production is never reset.
8. **A scheduled keep-alive query** stops the Free project from pausing after a week without activity.

## Considered Options

- **`supabase-js` with RLS as the main authorization layer.** Rejected. It would mean rewriting every query and setting up the Clerk third-party integration just to move rules that are already enforced on the server.
- **Supabase Auth instead of Clerk.** Rejected. It would mean rewriting sign-in and middleware and remapping every `userId`, and this migration doesn't need it.
- **Prisma 8.** Deferred. It has first-class Supabase RLS and role binding, but it is still a release candidate whose releases can break APIs, and it replaces the query API. Revisit as a separate migration after 8.0 final ships.
- **A separate dev Supabase project, or Supabase branching.** Rejected in favour of a single project, to keep things simple. The trade-off is that Vercel preview deployments write to production data.

## Consequences

- RLS on `reports` with no policies is deliberate. Don't add policies expecting them to filter Prisma queries, and don't disable RLS, which would open the table to the Data API.
- `userId` holds Clerk IDs, which are not UUIDs. If any RLS policy is ever written, it must use `auth.jwt()->>'sub'`, not `auth.uid()`.
- Reports created in MariaDB after 4 July 2026 are lost.
- Vercel preview deployments share the production database.
- Album covers stay as Deezer CDN links, and the missing `db:backfill-covers` script gets rewritten to fill the 49 empty covers.
