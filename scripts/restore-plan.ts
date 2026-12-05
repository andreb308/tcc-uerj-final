// Pure argument and data checks for scripts/restore-db.ts. Nothing here touches the database,
// so every refusal happens before the script connects.

import type { Prisma } from '../generated/prisma/client';
import { ReportStatus } from '../generated/prisma/enums';

export const RESTORE_USAGE =
  'Usage: yarn db:restore <backup.json> --owner <Clerk user ID, e.g. user_2abc...> [--confirm-wipe]';

/** A problem with how the script was called. Nothing has been read or written yet. */
export class UsageError extends Error {}

export type RestoreArgs = {
  backupPath: string;
  /** Clerk user ID assigned as Owner of every restored Analysis Report. */
  ownerId: string;
  /** Allows clearing a database that already has reports. */
  confirmWipe: boolean;
};

const CLERK_USER_ID = /^user_[A-Za-z0-9]+$/;

export function parseRestoreArgs(argv: string[]): RestoreArgs {
  let ownerId: string | undefined;
  let confirmWipe = false;
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--owner') {
      ownerId = argv[++i];
      if (!ownerId || ownerId.startsWith('--')) throw new UsageError('Missing value for --owner.');
    } else if (arg === '--confirm-wipe') {
      confirmWipe = true;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}.`);
    } else {
      positional.push(arg);
    }
  }

  if (!ownerId) {
    throw new UsageError('Missing --owner <Clerk user ID>. Every restored report needs an Owner.');
  }
  if (!CLERK_USER_ID.test(ownerId)) {
    throw new UsageError(`"${ownerId}" is not a Clerk user ID (expected the form user_...).`);
  }
  if (positional.length !== 1) {
    throw new UsageError('Expected exactly one backup file path.');
  }

  return { backupPath: positional[0], ownerId, confirmWipe };
}

const STATUSES = Object.values(ReportStatus) as string[];
const JSON_FIELDS = ['reportData', 'chatHistory', 'albumCover'] as const;

/**
 * Turns the records of a backup file (already JSON-parsed) into rows to insert. Every row gets
 * `ownerId` as its Owner, keeps its original ID and creation date, and keeps its JSON fields as
 * parsed values. Throws, naming the report, on anything that doesn't look like a backup record,
 * so a bad file is refused before the database is touched.
 */
export function toReportRows(backup: unknown, ownerId: string): Prisma.ReportCreateManyInput[] {
  if (!Array.isArray(backup)) throw new Error('Backup file is not a JSON array of reports.');

  return backup.map((record: Record<string, unknown>, index) => {
    const label = `report ${typeof record?.id === 'string' ? record.id : `#${index}`}`;
    const text = (field: string): string => {
      const value = record?.[field];
      if (typeof value !== 'string') throw new Error(`${label}: ${field} must be a string.`);
      return value;
    };

    const status = text('status');
    if (!STATUSES.includes(status)) throw new Error(`${label}: unknown status "${status}".`);

    const createdAt = new Date(text('createdAt'));
    if (Number.isNaN(createdAt.getTime())) throw new Error(`${label}: invalid createdAt.`);

    const json: Partial<Record<(typeof JSON_FIELDS)[number], Prisma.InputJsonValue>> = {};
    for (const field of JSON_FIELDS) {
      const value = record[field];
      if (value === null || value === undefined) continue;
      if (typeof value !== 'object') {
        throw new Error(
          `${label}: ${field} is a ${typeof value}, not a JSON object or array. ` +
            'It may have been stringified; refusing to store it as a string.',
        );
      }
      json[field] = value as Prisma.InputJsonValue;
    }

    return {
      id: text('id'),
      userId: ownerId,
      status: status as ReportStatus,
      artist: text('artist'),
      trackTitle: text('trackTitle'),
      targetLanguage: text('targetLanguage'),
      artifactData: text('artifactData'),
      createdAt,
      ...json,
    };
  });
}
