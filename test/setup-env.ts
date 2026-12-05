import { inject } from 'vitest';
import { assertLocalDatabaseUrl } from './prisma-cli';

// Runs before every test file, ahead of any import of lib/prisma, so the app's Prisma client
// connects to the throwaway `prisma dev` server started in global-setup.ts.
const databaseUrl = inject('databaseUrl');
assertLocalDatabaseUrl(databaseUrl);
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_URL = databaseUrl;
