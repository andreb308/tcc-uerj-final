import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

// Runtime connection: DATABASE_URL points at Supavisor transaction mode (port 6543) in
// production, or at `prisma dev` locally. SSL is configured through the URL (`sslmode=...`).
// The pool is kept small because each serverless instance gets its own, and Supavisor does the
// real pooling (see docs/research/2026-12-05-supabase-migration-research.md, "Vercel concerns").
// Don't set `statementNameGenerator`: transaction mode can't handle named prepared statements.
function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    idleTimeoutMillis: 5_000,
  });
  return new PrismaClient({ adapter });
}

const globalForPrisma = global as unknown as { prisma: PrismaClient | undefined };

const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export { prisma };
