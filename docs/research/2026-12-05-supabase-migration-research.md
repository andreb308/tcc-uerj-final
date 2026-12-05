# Research: Moving Semant_OS from MariaDB/MySQL to Supabase Postgres

Date: 2026-12-05. Scope: Prisma 7 on Supabase, Prisma vs supabase-js, RLS, Clerk + Supabase, moving the schema and data, and Supabase Storage for album covers.
Sources are primary only: official docs, first-party source code and npm metadata. Anything not confirmed in a primary source is marked **unverified**.

## Summary

Current state of the repo:
- One model, `Report` (`reports` table), on the `mysql` provider.
- Prisma Client `^7.8.0` with `@prisma/adapter-mariadb`, set up in `lib/prisma.ts` from separate `DATABASE_HOST/PORT/USER/...` variables.
- Three MySQL-specific migrations, with a lock file that says `provider = "mysql"`.
- Clerk user IDs are stored as plain strings in `reports.userId`.
- Every DB access runs on the server (server actions and route handlers) and checks ownership in application code.
- Album covers are stored as JSON holding four Deezer CDN URLs. No image bytes are stored.

Decisions this research informs:
1. **Runtime driver and connection string.** Use `@prisma/adapter-pg` against Supavisor transaction mode (port 6543) from Vercel. Prisma CLI and migrations use a separate session-mode (5432) URL. Vercel is IPv4-only and the direct host is IPv6 unless you buy the add-on.
2. **Data access layer.** Keeping Prisma is the smallest change. supabase-js only pays off if you want RLS enforced through the Data API with Clerk tokens.
3. **RLS posture.** Prisma connects as a `bypassrls` role, so RLS does not protect Prisma queries. You still need to enable RLS on `reports` (or turn off the Data API) so the auto-exposed REST endpoint can't read the table.
4. **Auth.** Keep Clerk through Supabase's native third-party auth integration, or migrate to Supabase Auth. Keeping Clerk preserves `reports.userId` as-is. Migrating means remapping every `userId` to a UUID.
5. **Migration mechanics.** Start a fresh Postgres migration history with a new baseline, then copy data with the existing dump/restore scripts (one table) rather than pgloader.
6. **Album covers.** Moving them to Storage is optional. Today's hotlinking needs no storage. Image transformations and Smart CDN are Pro-only.

---

## 1. Prisma 7 on Supabase Postgres

### Findings

**Driver adapter**
- Prisma 7 requires a driver adapter for every database. For PostgreSQL that is `@prisma/adapter-pg` (`new PrismaPg({ connectionString })`) ([Prisma upgrade guide v7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7); [Prisma v7 PostgreSQL page](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)).
- Supabase's own Prisma guide installs `@prisma/adapter-pg` and `pg` and builds the client the same way ([Supabase: Prisma](https://supabase.com/docs/guides/database/prisma)).
- npm currently lists `@prisma/adapter-pg@7.10.1` as latest. Its dependencies are `pg ^8.16.3` and `@prisma/driver-adapter-utils` ([npm metadata, `npm view @prisma/adapter-pg`](https://www.npmjs.com/package/@prisma/adapter-pg)).
- Source: the `PrismaPgAdapterFactory` constructor accepts either a connection string/config or an existing `pg.Pool` ([prisma/orm `packages/adapter-pg/src/pg.ts`, branch 7.9.x](https://github.com/prisma/orm/blob/7.9.x/packages/adapter-pg/src/pg.ts)).

**`prisma.config.ts` and connection URLs in v7**
- `datasource.directUrl` was removed in v7. `datasource.url` is the URL the CLI uses for `prisma migrate *`, and `shadowDatabaseUrl` is optional ([Prisma config reference v7](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference)).
- `url`, `directUrl` and `shadowDatabaseUrl` in the schema `datasource` block are deprecated. A former migration `directUrl` goes into the config's `url` ([upgrade guide v7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)).
- Prisma 7 does not load `.env` itself; you need `import "dotenv/config"`. The repo already does this ([config reference v7](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference)).
- Pattern recommended by both Prisma and Supabase:
  - `DATABASE_URL` holds the pooled URL and is passed to the adapter at runtime.
  - `DIRECT_URL` holds a non-pooled or session URL and is read by `prisma.config.ts` for the CLI.
  - Sources: [Prisma v6 Supabase page](https://www.prisma.io/docs/orm/v6/overview/databases/supabase), [Prisma v7 PostgreSQL page](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql), [Supabase: Prisma](https://supabase.com/docs/guides/database/prisma).
- The Schema Engine (migrate) does not support PgBouncer-style pooling, so migrations need a direct or session URL ([Prisma v7 PgBouncer page](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/pgbouncer)).
- Note: projects created with Prisma 7.10 or later use a `prisma7.config.ts` file. If both files exist, the CLI reads `prisma7.config.ts` ([Prisma v7 PostgreSQL page](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)). The repo is on 7.8 with `prisma.config.ts`, so edit that file.

**Supabase connection modes** ([Supabase: Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres))
- **Direct** (`db.<ref>.supabase.co:5432`): IPv6, or IPv4 only with the IPv4 add-on. Meant for persistent backends, migrations and `pg_dump`.
- **Shared pooler, session mode** (`*.pooler.supabase.com:5432`): IPv4 on every plan. Supports all session features. Supabase recommends it for IPv4-only networks.
- **Shared pooler, transaction mode** (`:6543`): IPv4. Meant for serverless and edge. Prepared statements are not supported; Supabase's list says Prisma should use `pgbouncer=true`. Session state, cursors that span transactions, and pipelining also break.
- **Dedicated pooler** (PgBouncer): Pro plan and above, transaction mode only, prepared statements on PgBouncer 1.21+, reached over the direct host (IPv6 unless you have the add-on).

**`pgbouncer=true` and prepared statements with adapter-pg**
- Supabase and Prisma docs still add `?pgbouncer=true` to the 6543 URL ([Supabase: Prisma](https://supabase.com/docs/guides/database/prisma); [Prisma v7 PostgreSQL page](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)).
- Prisma's v7 PgBouncer page says the flag is only needed for PgBouncer versions below 1.21.0 ([Prisma v7 PgBouncer](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/pgbouncer)).
- The adapter-pg source passes a statement `name` to `pg` only if you supply `statementNameGenerator`; otherwise "prepared statements are not cached" ([pg.ts, 7.9.x](https://github.com/prisma/orm/blob/7.9.x/packages/adapter-pg/src/pg.ts)). With defaults, the adapter sends no named prepared statements, which is the thing transaction poolers can't handle.
- `pg-connection-string` copies unknown query parameters (such as `pgbouncer`) onto the config object ([node-postgres `pg-connection-string/index.js`](https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js)). That `pg` then ignores `pgbouncer` is **unverified**, though it is likely.
- Takeaway: with adapter-pg, `pgbouncer=true` appears to be a leftover from the Rust-engine era. Including it, as the docs show, should be harmless (**unverified**). Do not set `statementNameGenerator` when going through port 6543.

**Pool defaults and SSL**
- Driver adapters use the `pg` pool defaults:
  - connection timeout `0` (v6 used 5 s)
  - idle timeout `10 s` (v6 used 300 s)
  - Source: [Prisma v7 PostgreSQL page](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql).
- In `pg-connection-string`, `sslmode=require|prefer|verify-ca` are treated as `verify-full` and log a deprecation warning, unless libpq compatibility is enabled. `sslmode=no-verify` sets `rejectUnauthorized=false` ([pg-connection-string source](https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js)).
- Supabase does not enforce SSL by default. The CA certificate is downloaded from Database Settings, and `verify-full` is recommended ([Supabase: SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)).
- Whether a plain `sslmode=require` URL verifies successfully against Supabase's certificate chain without supplying the CA is **unverified**. Test it.

**Vercel concerns**
- Vercel accepts only IPv4. Use the shared pooler, or buy the IPv4 add-on (Pro plan and above) ([Supabase: IPv4/IPv6 compatibility](https://supabase.com/docs/guides/troubleshooting/supabase--your-network-ipv4-and-ipv6-compatibility-cHe3BP); [Supabase: Dedicated IPv4](https://supabase.com/docs/guides/platform/ipv4-address)).
- Free plan uses Nano compute: 60 direct connections and 200 pooler clients. Micro is the same; Small has 90 and 400 ([Supabase: Compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk)).
- Supabase's serverless guidance ([Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres)):
  - Create the client once at module scope.
  - Use a small pool, ideally 1.
  - Disable prepared statements.
  - Use transaction mode.
- Vercel Fluid compute ([Vercel: Fluid compute](https://vercel.com/docs/fluid-compute); [Vercel: Connection pooling with functions](https://vercel.com/guides/connection-pooling-with-functions)):
  - On by default for projects created after 2025-04-23.
  - Runs several invocations concurrently in one instance.
  - Vercel recommends a module-scope pool, registering it with `attachDatabasePool` from `@vercel/functions`, a short idle timeout (around 5 s), and **not** setting max pool size to 1.
- The two vendors' pool-size advice conflicts (Supabase says 1, Vercel says not 1). A middle ground is a small `max` (for example 3–5) behind Supavisor transaction mode. That suggestion is a judgement call, not documented.
- Because adapter-pg accepts an external `pg.Pool`, you can create the pool yourself, pass it to `attachDatabasePool`, and also pass it to `PrismaPg` (source above). That this combination works end-to-end is **unverified**.

### Repo-specific impact
- **`lib/prisma.ts`:** Replace `PrismaMariaDb({host, port, user, password, database, connectionLimit: 5, ssl: {rejectUnauthorized:false}})` with `PrismaPg({ connectionString: process.env.DATABASE_URL, max: … })` or a shared `pg.Pool`. The separate `DATABASE_HOST/PORT/USER/PASSWORD/NAME` variables in `.env.example` go away. The current `rejectUnauthorized:false` habit should not carry over silently; decide on CA verification.
- **`prisma.config.ts`:** It currently reads `DATABASE_URL`. Point it at a `DIRECT_URL`. From Vercel builds or local IPv4 networks that must be the **session pooler (5432)**; the direct host is IPv6. If `postinstall: prisma generate` is the only CLI step at build time, it does not need a URL ([config reference](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference) lists only some commands as needing `url`).
- **Dependencies:** Swap `@prisma/adapter-mariadb` for `@prisma/adapter-pg` and `pg`. Note that npm's `latest` tag for `prisma` is now `8.0.0-rc.40` ([npm `prisma` dist-tags](https://www.npmjs.com/package/prisma)). Pin `^7.x` for both packages and keep them in sync. `^7.8.0` will not pull v8.
- **`/api/report/[id]`:** Holds a DB connection across a long `generateText` call (`maxDuration = 30`). Two short queries before and after are fine in transaction mode, because there is no open transaction while waiting on the LLM.

---

## 2. Prisma vs supabase-js, and RLS

### Findings
- **RLS bypass rules:**
  - "Superusers and roles with the BYPASSRLS attribute always bypass the row security system."
  - Table owners also bypass it unless the table has `FORCE ROW LEVEL SECURITY`.
  - RLS enabled with no policies means default deny.
  - Source: [PostgreSQL: Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
- **Prisma's role on Supabase:**
  - Supabase's Prisma guide creates a dedicated user with `create user "prisma" with password '…' bypassrls createdb;`, grants it rights on `public`, and runs `grant "prisma" to "postgres"` ([Supabase: Prisma](https://supabase.com/docs/guides/database/prisma)).
  - The `postgres` role has `bypassrls`, and `service_role` is used by PostgREST to bypass RLS ([Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security); [Supabase: Postgres roles](https://supabase.com/docs/guides/database/postgres/roles)).
  - Result: **Prisma queries are not filtered by RLS** under the documented setup.
- **Enforcing RLS through Prisma anyway:**
  - Connect as a role without `BYPASSRLS` that is not the table owner, or use `FORCE ROW LEVEL SECURITY`.
  - In each interactive transaction, run `select set_config('request.jwt.claims', '<json>', true)` and `set local role authenticated`.
  - `set_config(..., is_local => true)` lasts only for the current transaction ([PostgreSQL: set_config](https://www.postgresql.org/docs/current/functions-admin.html)). `SET LOCAL ROLE` likewise reverts at commit, and the session user must have `SET` permission on the target role ([PostgreSQL: SET ROLE](https://www.postgresql.org/docs/current/sql-set-role.html)).
  - Supabase's `auth.jwt()` reads `current_setting('request.jwt.claims')` (or `request.jwt.claim`) as jsonb, and `auth.uid()` reads `sub` **cast to `uuid`** ([supabase/auth migrations: auth.uid](https://github.com/supabase/auth/blob/master/migrations/20220224000811_update_auth_functions.up.sql), [auth.jwt](https://github.com/supabase/auth/blob/master/migrations/20220531120530_add_auth_jwt_function.up.sql)).
  - Prisma's own example ([prisma-client-extensions/row-level-security](https://github.com/prisma/prisma-client-extensions/tree/main/row-level-security)) uses a client extension that wraps each query in a batch transaction with `set_config(..., TRUE)`. It says the approach works with a shared pool because the setting is transaction-local, warns about interaction with explicit `$transaction`, and is labelled demo-only.
  - Transaction-local settings are compatible with transaction-mode pooling. Session-level `SET` is not ([Supabase: Connect](https://supabase.com/docs/guides/database/connecting-to-postgres)).
- **Data API exposure:**
  - New objects in `public` get default grants that make them reachable through the Data API. Tables without RLS "can be accessed by any role with matching grants", including `anon` via the publishable key.
  - Options: enable RLS on every exposed table, turn off "Automatically expose new tables", disable the Data API, or use an unexposed schema.
  - Source: [Supabase: Hardening the Data API](https://supabase.com/docs/guides/database/hardening-data-api); [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
- **supabase-js** goes over PostgREST (HTTP). It needs no Postgres connection, and Vercel lists HTTP data APIs as an option outside Fluid compute ([Vercel guide](https://vercel.com/guides/connection-pooling-with-functions)). It is IPv4-compatible ([Supabase IPv4/IPv6](https://supabase.com/docs/guides/troubleshooting/supabase--your-network-ipv4-and-ipv6-compatibility-cHe3BP)). Types come from `supabase gen types typescript` and are used as `createClient<Database>()` ([Supabase: Generating types](https://supabase.com/docs/guides/api/rest/generating-types)). With Clerk, the server client passes `accessToken: async () => (await auth()).getToken()`, so RLS policies run per user ([Clerk: Supabase integration](https://clerk.com/docs/integrations/databases/supabase)).

Trade-offs for this app (analysis, based on the facts above):

| | Keep Prisma | Switch to supabase-js |
|---|---|---|
| Code churn | Small: replace adapter, regenerate client. `app/actions/report.ts` is unchanged | Rewrite every query in `app/actions/report.ts`, `app/api/report/[id]/route.ts` and the scripts. Replace the Zod/Prisma enum types |
| Authorization | Application code checks `report.userId !== userId`, as today | RLS can enforce ownership in the DB using Clerk tokens |
| Connections | Needs the pooler and sizing work (section 1) | HTTP, so no pool to manage |
| Migrations | Prisma Migrate, as today | Supabase CLI migrations or Prisma Migrate for DDL only |

### Is RLS worth it if all access is server-side?
- For Prisma traffic, RLS is defense in depth only. It does nothing unless you take on the set_config/role pattern above.
- **Enabling RLS on `reports` with no policies is still worth doing.** Postgres denies by default, so `anon` and `authenticated` get nothing through the Data API, while the `bypassrls` Prisma role keeps working (Postgres and Supabase docs above). Turning off the Data API is the alternative.

### Repo-specific impact
- Every query in `app/actions/report.ts` already filters by Clerk `userId` in code. No raw SQL exists in app code; the only raw query is `SELECT * FROM reports` in `scripts/dump-db.ts`.
- Authorization gaps exist today, unrelated to the migration. RLS would not catch them under a `bypassrls` Prisma role:
  - `getPublicReportAction` returns `chatHistory` to **any signed-in user**. It only nulls it when signed out.
  - `GET /api/report/[id]` updates `status` and triggers generation for anyone who knows the ID.
  - Worth raising in the interview.
- Case sensitivity: MySQL filters case-insensitively, Postgres case-sensitively, and Prisma offers `mode: 'insensitive'` on Postgres ([Prisma: case sensitivity](https://www.prisma.io/docs/orm/prisma-client/queries/case-sensitivity)). The repo only filters on `id` and `userId` with exact matches, so behavior does not change.

---

## 3. Clerk + Supabase vs Supabase Auth

### Findings
- **Status:**
  - The native third-party auth integration is the recommended path.
  - Clerk's old "Supabase JWT template" has been deprecated since 2025-04-01, because it shared the Supabase JWT secret, made secret rotation painful, and added latency.
  - Sources: [Supabase: Clerk third-party auth](https://supabase.com/docs/guides/auth/third-party/clerk); [Clerk: Supabase integration](https://clerk.com/docs/integrations/databases/supabase).
- **How it works:**
  - Supabase verifies Clerk session tokens (asymmetric JWTs found via OIDC discovery, `kid` required). Supabase can verify these tokens but not issue them, and rotated signing keys can take up to 30 minutes to be picked up ([Supabase: Third-party auth overview](https://supabase.com/docs/guides/auth/third-party/overview)).
  - Setup: activate the Supabase integration in the Clerk Dashboard (it adds `"role": "authenticated"` to session tokens), then add Clerk as a provider in Supabase under Authentication > Sign In / Providers using the Clerk domain ([Clerk docs](https://clerk.com/docs/integrations/databases/supabase); [Supabase docs](https://supabase.com/docs/guides/auth/third-party/clerk)).
  - For local CLI use, add `[auth.third_party.clerk] enabled = true, domain = "…"` ([Supabase docs](https://supabase.com/docs/guides/auth/third-party/clerk)).
- **How Clerk IDs show up in Postgres:**
  - The Clerk `sub` claim is the user ID, in the form `user_123` ([Clerk: Session tokens](https://clerk.com/docs/guides/sessions/session-tokens)).
  - Clerk's example uses `user_id text not null default auth.jwt()->>'sub'` with the policy `((select auth.jwt()->>'sub') = (user_id)::text)` `to authenticated` ([Clerk docs](https://clerk.com/docs/integrations/databases/supabase)).
  - Since `auth.uid()` casts `sub` to `uuid` ([auth.uid source](https://github.com/supabase/auth/blob/master/migrations/20220224000811_update_auth_functions.up.sql)), **`auth.uid()` will fail on Clerk IDs**. Use `auth.jwt()->>'sub'`.
- **No user sync.** The integration "does not synchronize user records between Clerk and Supabase"; use webhooks if you need user data ([Clerk docs](https://clerk.com/docs/integrations/databases/supabase)).
- **Pricing:** Third-party MAUs: 50,000 on Free and 100,000 on Pro, then $0.00325/MAU ([Supabase pricing](https://supabase.com/pricing); [third-party overview](https://supabase.com/docs/guides/auth/third-party/overview)). Supabase Auth itself cannot be disabled (same overview page).
- **Migrating to Supabase Auth:**
  - Supabase says third-party auth means "you no longer need to migrate your users" ([overview](https://supabase.com/docs/guides/auth/third-party/overview)).
  - No merged official Clerk-to-Supabase-Auth guide was found. A draft exists only as an open PR ([supabase/supabase#54168](https://github.com/supabase/supabase/pull/54168), **unverified / not merged**).
  - The closest official template is the Auth0 migration KB ([Supabase: Migrate from Auth0](https://supabase.com/kb/guides/migrate-from-auth0)): create users through the admin endpoints, with bcrypt/Argon2 hash import supported.

### Repo-specific impact
- Clerk is used in these places:
  - `proxy.ts` (`clerkMiddleware`)
  - `app/layout.tsx`, `app/chat/layout.tsx`, `app/report/layout.tsx` (`ClerkProvider`, `SignInButton`, `UserButton`, `Show`)
  - client `useAuth()` in `app/chat/[id]/page.tsx` and `app/report/[id]/page.tsx`
  - `auth()` in `app/actions/report.ts`
  - Clerk CSS variables in `app/globals.css`
- **Keeping Clerk:** `reports.userId` (a Clerk `user_…` string, `text` on Postgres) carries over unchanged. The Clerk integration only matters if you use supabase-js/RLS or Storage policies; with Prisma alone, nothing in Clerk has to change.
- **Moving to Supabase Auth:** You would need to rewrite all of the above and remap every `reports.userId` from Clerk IDs to Supabase `auth.users` UUIDs, which needs a mapping table built from a Clerk export. Existing sentinel values (`legacy-user` default, `restored-user` from `restore-db.ts`) need a decision.

---

## 4. Moving schema and data from MySQL/MariaDB to Postgres

### Findings

**Type mapping (Prisma defaults)** ([Prisma schema reference v7](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference))

| Field | MySQL today (from migrations) | Postgres via Prisma | Notes |
|---|---|---|---|
| `id String @default(cuid())` | `VARCHAR(191)` | `text` | Whether cuid is generated by Prisma rather than the DB is not stated on the reference page (**unverified**, but generally Prisma generates it) |
| `artist`, `trackTitle`, `targetLanguage`, `userId` | `VARCHAR(191)` | `text` | The 191-character limit disappears |
| `artifactData String @db.Text` | `TEXT` | `text` | `@db.Text` is valid on PG and is the default |
| `albumCover`, `reportData`, `chatHistory Json?` | `JSON` | `jsonb` | jsonb drops key order, whitespace and duplicate keys, and rejects `\u0000` ([PostgreSQL: JSON types](https://www.postgresql.org/docs/current/datatype-json.html)) |
| `createdAt DateTime @default(now())` | `DATETIME(3)` | `timestamp(3)` | |
| `status ReportStatus` | inline `ENUM(...)` | named enum type created by Prisma | The reference page doesn't list the native enum type (**unverified** naming; normally `"ReportStatus"`) |
| Charset/collation | `utf8mb4_unicode_ci` (case-insensitive) | database default (deterministic) | See case-sensitivity note in section 2 |

**Resetting migration history**
- Migrate SQL is provider-specific. A provider mismatch with `migration_lock.toml` raises P3014.
- Documented steps: change the provider, change the config URL, archive or delete `prisma/migrations`, run `prisma migrate dev`. Manual SQL edits must be redone, and the new DB starts empty.
- Source: [Prisma v7: Limitations and known issues](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/limitations-and-known-issues).
- Baselining (when the target schema already exists), from [Prisma v7: Baselining](https://prisma.io/docs/orm/v7/prisma-migrate/workflows/baselining):
  - `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/migrations/0_init/migration.sql`
  - `npx prisma migrate resolve --applied 0_init`
- For a fresh Supabase project, `prisma migrate dev` or `deploy` against the session or direct URL is simpler than baselining.

**pgloader** ([pgloader MySQL reference](https://pgloader.readthedocs.io/en/latest/ref/mysql.html))
- Defaults that clash with a Prisma-managed schema:
  - The `downcase` default lowercases identifiers. `trackTitle` would become `tracktitle`, but Prisma expects the quoted camelCase columns it creates.
  - Enum columns become types "named after the table and column names", not Prisma's enum name.
  - `datetime` becomes `timestamptz` (Prisma uses `timestamp(3)`).
  - `include drop` is in the default WITH list.
- No JSON casting rule is documented.
- If used: create the schema with Prisma first, then run pgloader with `create no tables` / `data only`, `include no drop`, and `quote identifiers`.
- For one table this adds a tool and its configuration for little gain.

**Reusing the repo's scripts**
- `scripts/dump-db.ts` runs `$queryRawUnsafe('SELECT * FROM reports')` through the MariaDB adapter and writes `db_backup_<ts>.json`. These files are gitignored, and none are present in the worktree.
- `scripts/restore-db.ts` uses provider-agnostic `prisma.report.create` per row and preserves `id` and `createdAt`. It runs `deleteMany` first.
- Flow: dump with the current MariaDB client, switch the adapter, provider and URL, run `migrate deploy`, then restore.
- **Risk: JSON columns in the raw query.** adapter-mariadb maps a column to Json only when MariaDB reports `dataTypeFormat === 'json'` on a BLOB/LONGTEXT column, or when the column type is `JSON`; otherwise it returns Text ([adapter-mariadb `conversion.ts`, 7.9.x](https://github.com/prisma/orm/blob/7.9.x/packages/adapter-mariadb/src/conversion.ts)). If the dump holds `albumCover`/`reportData`/`chatHistory` as **strings**, `restore-db.ts` will store them as JSON string scalars in `jsonb` (double-encoded). **Check the dump before restoring.** Alternatively, dump with `prisma.report.findMany()`, which uses the schema's Json types.
- Other `restore-db.ts` details:
  - `|| undefined` turns falsy JSON into SQL NULL, which is acceptable.
  - `userId || 'restored-user'` rewrites any empty `userId`.
  - It counts rows but does not verify them.
- **Repo inconsistency:** `package.json` has `db:backfill-covers: tsx scripts/backfill-album-covers.ts`, but `scripts/backfill-album-covers.ts` does not exist in this worktree.

**Cutover approach** (proposal, based on the facts above)
1. Create the Supabase project. Create the `prisma` role per the Supabase guide, or decide to use `postgres`.
2. On a branch:
   - Switch to `provider = "postgresql"`.
   - Archive the MySQL migrations.
   - Generate a new `0_init` (or run `migrate dev`).
   - Swap the adapter.
   - Enable RLS on `reports` (or disable the Data API) in a migration.
3. Rehearse: run `db:dump` against prod MySQL, `migrate deploy` plus `db:restore` against a throwaway Supabase project, compare row counts and spot-check JSON fields, then run `db:test`.
4. Cutover: pause writes (maintenance window; the app has low write volume), dump again, restore to the prod Supabase project, switch the Vercel environment variables (`DATABASE_URL` = 6543 pooler, `DIRECT_URL` = 5432 session), and redeploy.
5. Keep MySQL read-only for rollback until it has been verified.

### Repo-specific impact
- Files to rewrite: `prisma/schema.prisma` (provider), `prisma/migrations/*` and `migration_lock.toml` (archive and replace), `lib/prisma.ts`, `prisma.config.ts`, `.env.example`.
- The existing MySQL migration SQL (backticks, inline `ENUM`, `DEFAULT CHARACTER SET utf8mb4`) cannot be reused.
- No app code depends on MySQL-specific SQL.

---

## 5. Album covers and Supabase Storage

### Findings
- **Buckets:** Public buckets serve files to anyone with the URL. Upload, list, delete, move and copy still go through RLS on `storage.objects`. Private buckets need a JWT or a signed URL. Size and MIME limits are set per bucket ([Supabase: Bucket fundamentals](https://supabase.com/docs/guides/storage/buckets/fundamentals)).
- **Uploads:** Standard uploads via `supabase.storage.from(b).upload(path, file, { upsert, contentType })` suit files of 6 MB or less ([Supabase: Standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)).
- **CDN:**
  - Public buckets cache better than private ones ([Supabase: CDN fundamentals](https://supabase.com/docs/guides/storage/cdn/fundamentals)).
  - Smart CDN, which invalidates automatically (up to 60 s), is on **Pro and above**. The browser TTL from `cacheControl` decides how fast clients see changes ([Supabase: Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)).
- **Image transformations:**
  - **Pro and above only.**
  - Use `transform` on `getPublicUrl`/`createSignedUrl`/`download`, or the `/storage/v1/render/image/` endpoint.
  - Parameters: width/height 1–3000, `resize` (`cover`/`contain`/`fill`), quality 20–100. WebP is served automatically. Source limit is 50 MB / 110 MP.
  - A custom Next.js image loader is supported.
  - Billing: 100 origin images included on Pro, then $5 per 1,000.
  - Source: [Supabase: Image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations); [Supabase pricing](https://supabase.com/pricing).
- **Plan limits** ([Supabase pricing](https://supabase.com/pricing)):

  | | Free | Pro |
  |---|---|---|
  | Price | $0 | from $25/mo |
  | Database | 500 MB | 8 GB disk |
  | File storage | 1 GB | 100 GB |
  | Max upload | 50 MB | 500 GB |
  | Egress / cached egress | 5 GB / 5 GB | 250 GB / 250 GB |
  | Image transformations | none | 100 included |
  | Inactivity pausing | paused after 1 week | never |
  | Projects | 2 active | — |
  | Backups | none | daily, kept 7 days |
  | Compute credits | — | $10 |

### Repo-specific impact
- **Today:**
  - `app/api/songs/search/route.ts` maps lyrics.ovh `/suggest` results, which are Deezer data, to `{ small, medium, big, xl }` URLs (`cover_small`, …).
  - `createReportAction` saves that object in `reports.albumCover` (`Json?`), validated by `albumCoverSchema` in `lib/schemas/report.ts`.
  - Covers are rendered with plain `<img>` in `app/report/[id]/page.tsx` and `components/intake/app-sidebar.tsx`, with a `placehold.co` fallback.
  - `next.config.ts` `images.remotePatterns` allows `cdn-images.dzcdn.net`/`api.deezer.com`, but those patterns only apply to `next/image`, which these components don't use.
  - No image bytes are stored, so Storage is **not needed** for the database migration.
- **Moving covers into Storage** would mean:
  - a server-side fetch and upload per report, plus a backfill (the missing `backfill-album-covers.ts` may have been intended for this; **unverified**)
  - a public bucket with an insert policy, or server uploads with a secret key
  - changing `albumCover` to hold Storage paths or URLs
- What Storage would buy: independence from Deezer CDN URL lifetimes (whether Deezer URLs expire is **unverified**) and resized variants. Resizing via transformations needs Pro; on Free you would store the four sizes as Deezer provides them.
- The Free tier's 1 GB storage and 5 GB egress are ample for thumbnails at TCC scale. Whether you may re-host Deezer cover art under Deezer's API terms is **unverified** and not checked here.

---

## Open questions for the grilling interview
1. **Plan:** Free or Pro? Free pauses after a week of inactivity (a risk for a TCC demo or defense), has no backups, no Smart CDN, no image transforms, and no IPv4 add-on.
2. **Data layer:** Keep Prisma (minimal change) or move to supabase-js plus RLS? Is DB-enforced ownership a goal of this refactor?
3. **Auth:** Keep Clerk (with or without the Supabase third-party integration), or switch to Supabase Auth and remap `reports.userId`? What happens to `legacy-user`/`restored-user` rows?
4. **Prisma role:** Use the dedicated `prisma` role (`bypassrls`) or `postgres`? Enable RLS with no policies, or disable the Data API entirely?
5. **Pool settings on Vercel:** Pool `max`, `attachDatabasePool`, and SSL verification (download the CA vs `no-verify`)? Is Fluid compute enabled on this project?
6. **Migration history:** Is a fresh `0_init` acceptable, losing the MySQL migration history (archived in git)?
7. **Downtime:** Is a short write freeze acceptable? How many rows and how much data are in prod (`reportData`/`chatHistory` JSON size against the 500 MB Free limit)?
8. **The authorization gaps** (`getPublicReportAction` exposes `chatHistory` to any signed-in user; `GET /api/report/[id]` mutates for anyone): fix them in this refactor or separately?
9. **Album covers:** Keep hotlinking Deezer URLs, or re-host in Storage? What was `backfill-album-covers.ts` meant to do, and should it be restored?
10. **Prisma 8:** `prisma@latest` is now an 8.0 RC. Stay on 7.x for this migration?
    **Decided 2026-12-05:** upgrade `prisma`, `@prisma/client` and the adapter to 7.10.1 (pinned, not `@latest`) as part of this migration. Moving to Prisma 8 is a separate migration, to be done after 8.0 final ships. Reasons: 7.9.0 fixed an `@prisma/adapter-pg` connection leak on transaction timeout, and 7.10.1 added the P3025 shadow-database guard. Prisma 8 is still an RC whose releases can break APIs, and it would mean rewriting every query. See the [7.9.0](https://github.com/prisma/prisma/releases/tag/7.9.0), [7.10.0](https://github.com/prisma/prisma/releases/tag/7.10.0), [7.10.1](https://github.com/prisma/prisma/releases/tag/7.10.1) and [8.0.0-rc.1](https://github.com/prisma/prisma/releases/tag/v8.0.0-rc.1) release notes.
11. **Previews:** Use Supabase branching or Vercel preview environments ([Supabase: Vercel Marketplace](https://supabase.com/docs/guides/integrations/vercel-marketplace) syncs `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`, etc.), or set the variables by hand?

## Sources
- Prisma: [Upgrade to v7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7) · [Config reference v7](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference) · [PostgreSQL (v7)](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql) · [PgBouncer (v7)](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/pgbouncer) · [Supabase (v6)](https://www.prisma.io/docs/orm/v6/overview/databases/supabase) · [Schema reference v7](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference) · [Baselining v7](https://prisma.io/docs/orm/v7/prisma-migrate/workflows/baselining) · [Migrate limitations v7](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/limitations-and-known-issues) · [Case sensitivity](https://www.prisma.io/docs/orm/prisma-client/queries/case-sensitivity) · [RLS client extension example](https://github.com/prisma/prisma-client-extensions/tree/main/row-level-security)
- Prisma source: [adapter-pg `pg.ts` (7.9.x)](https://github.com/prisma/orm/blob/7.9.x/packages/adapter-pg/src/pg.ts) · [adapter-mariadb `conversion.ts` (7.9.x)](https://github.com/prisma/orm/blob/7.9.x/packages/adapter-mariadb/src/conversion.ts) · npm: [`@prisma/adapter-pg`](https://www.npmjs.com/package/@prisma/adapter-pg), [`prisma`](https://www.npmjs.com/package/prisma)
- node-postgres: [`pg-connection-string/index.js`](https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js)
- Supabase: [Prisma](https://supabase.com/docs/guides/database/prisma) · [Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Connection management](https://supabase.com/docs/guides/database/connection-management) · [Pooling and limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) · [Compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk) · [IPv4/IPv6 compatibility](https://supabase.com/docs/guides/troubleshooting/supabase--your-network-ipv4-and-ipv6-compatibility-cHe3BP) · [Dedicated IPv4](https://supabase.com/docs/guides/platform/ipv4-address) · [SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Postgres roles](https://supabase.com/docs/guides/database/postgres/roles) · [Hardening the Data API](https://supabase.com/docs/guides/database/hardening-data-api) · [Generating types](https://supabase.com/docs/guides/api/rest/generating-types) · [Clerk third-party auth](https://supabase.com/docs/guides/auth/third-party/clerk) · [Third-party auth overview](https://supabase.com/docs/guides/auth/third-party/overview) · [Migrate from Auth0](https://supabase.com/kb/guides/migrate-from-auth0) · [Bucket fundamentals](https://supabase.com/docs/guides/storage/buckets/fundamentals) · [Standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) · [CDN fundamentals](https://supabase.com/docs/guides/storage/cdn/fundamentals) · [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn) · [Image transformations](https://supabase.com/docs/guides/storage/serving/image-transformations) · [Vercel Marketplace integration](https://supabase.com/docs/guides/integrations/vercel-marketplace) · [Pricing](https://supabase.com/pricing)
- Supabase source: [auth.uid/role/email](https://github.com/supabase/auth/blob/master/migrations/20220224000811_update_auth_functions.up.sql) · [auth.jwt](https://github.com/supabase/auth/blob/master/migrations/20220531120530_add_auth_jwt_function.up.sql) · [Clerk migration guide PR #54168 (unmerged draft)](https://github.com/supabase/supabase/pull/54168)
- Clerk: [Supabase integration](https://clerk.com/docs/integrations/databases/supabase) · [Session tokens](https://clerk.com/docs/guides/sessions/session-tokens)
- PostgreSQL: [Row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) · [set_config](https://www.postgresql.org/docs/current/functions-admin.html) · [SET ROLE](https://www.postgresql.org/docs/current/sql-set-role.html) · [JSON types](https://www.postgresql.org/docs/current/datatype-json.html)
- pgloader: [MySQL reference](https://pgloader.readthedocs.io/en/latest/ref/mysql.html)
- Vercel: [Fluid compute](https://vercel.com/docs/fluid-compute) · [Connection pooling with functions](https://vercel.com/guides/connection-pooling-with-functions)
