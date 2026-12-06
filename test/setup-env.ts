import { inject } from 'vitest';
import { assertLocalDatabaseUrl } from './prisma-cli';

// Runs before every test file, ahead of any import of lib/prisma, so the app's Prisma client
// connects to the throwaway `prisma dev` server started in global-setup.ts.
const databaseUrl = inject('databaseUrl');
assertLocalDatabaseUrl(databaseUrl);
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_URL = databaseUrl;
// The local test server has no TLS. Blank (not delete) any inherited Supabase CA, so neither the
// shell nor dotenv loading .env can switch the test connection to verified TLS.
process.env.DATABASE_CA_CERT = '';

// Tests must never reach the AI provider, even through code that bypasses the stubbed report
// generator. Drop any provider key inherited from the developer's shell.
delete process.env.OPENROUTER_API_KEY;
