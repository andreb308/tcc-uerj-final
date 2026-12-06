import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { pgPoolConfig } from './database-connection';

// Connection settings (URL, pool size, TLS verification against DATABASE_CA_CERT) are built in
// lib/database-connection.ts.
function createPrismaClient() {
  const adapter = new PrismaPg(pgPoolConfig());
  return new PrismaClient({ adapter });
}

const globalForPrisma = global as unknown as { prisma: PrismaClient | undefined };

const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export { prisma };
