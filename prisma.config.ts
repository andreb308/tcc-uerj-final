import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// The Prisma CLI (migrate, introspection) connects with DIRECT_URL: Supavisor session mode
// (port 5432) in production, or the `prisma dev` URL locally. The app connects with
// DATABASE_URL instead (see lib/prisma.ts). SHADOW_DATABASE_URL is optional and only used by
// `prisma migrate dev`. `prisma generate` needs no URL, so installs and builds work without them.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DIRECT_URL'],
    shadowDatabaseUrl: process.env['SHADOW_DATABASE_URL'],
  },
});
