import { describe, expect, it } from 'vitest';
import { parseRestoreArgs, toReportRows } from './restore-plan';

// Shaped like a record in the July 2026 backup (no userId column back then).
const backupRecord = {
  id: '1',
  status: 'complete',
  artist: 'Taylor Swift',
  trackTitle: 'Need',
  targetLanguage: 'ENGLISH',
  artifactData: 'Desire is the sound of the whiskey',
  reportData: { id: 'TS-NEED-ANA-001', idioms: [{ term: 'whiskey' }] },
  createdAt: '2026-05-10T11:40:37.730Z',
  chatHistory: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
  albumCover: null,
};

describe('toReportRows', () => {
  it('assigns the given Owner to every row, replacing any Owner in the backup', () => {
    const rows = toReportRows(
      [backupRecord, { ...backupRecord, id: '2', userId: 'legacy-user' }],
      'user_test123',
    );
    expect(rows.map((r) => r.userId)).toEqual(['user_test123', 'user_test123']);
  });

  it('keeps the original ID and creation date', () => {
    const [row] = toReportRows([backupRecord], 'user_test123');
    expect(row.id).toBe('1');
    expect(row.createdAt).toEqual(new Date('2026-05-10T11:40:37.730Z'));
  });

  it('writes JSON fields as the parsed values, and leaves empty ones unset', () => {
    const [row] = toReportRows([backupRecord], 'user_test123');
    expect(row.reportData).toEqual({ id: 'TS-NEED-ANA-001', idioms: [{ term: 'whiskey' }] });
    expect(row.chatHistory).toEqual([{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }]);
    expect(row.albumCover).toBeUndefined();
  });

  it('refuses a JSON field that was stringified, naming the report', () => {
    const stringified = { ...backupRecord, id: '7', reportData: '{"id":"x"}' };
    expect(() => toReportRows([stringified], 'user_test123')).toThrow(/7.*reportData/);
  });

  it('refuses a backup that is not a list of reports', () => {
    expect(() => toReportRows({ reports: [] }, 'user_test123')).toThrow(/array/);
    expect(() => toReportRows([{ ...backupRecord, createdAt: 'yesterday' }], 'user_test123')).toThrow(
      /createdAt/,
    );
    expect(() => toReportRows([{ ...backupRecord, status: 'done' }], 'user_test123')).toThrow(
      /status/,
    );
  });
});

describe('parseRestoreArgs', () => {
  it('refuses to run without an Owner ID', () => {
    expect(() => parseRestoreArgs(['backup.json'])).toThrow(/--owner/);
    expect(() => parseRestoreArgs(['backup.json', '--owner'])).toThrow(/--owner/);
  });

  it('refuses an Owner ID that is not a Clerk user ID', () => {
    expect(() => parseRestoreArgs(['backup.json', '--owner', 'restored-user'])).toThrow(/user_/);
    expect(() => parseRestoreArgs(['--owner', 'backup.json'])).toThrow(/user_/);
  });

  it('refuses to run without a backup path', () => {
    expect(() => parseRestoreArgs(['--owner', 'user_test123'])).toThrow(/backup/);
  });

  it('reads the backup path and Owner, and does not confirm a wipe by default', () => {
    expect(parseRestoreArgs(['backup.json', '--owner', 'user_test123'])).toEqual({
      backupPath: 'backup.json',
      ownerId: 'user_test123',
      confirmWipe: false,
    });
  });

  it('confirms a wipe only with the explicit flag', () => {
    expect(
      parseRestoreArgs(['--owner', 'user_test123', '--confirm-wipe', 'backup.json']).confirmWipe,
    ).toBe(true);
  });

  it('rejects unknown flags, so a typo in the confirmation flag is not ignored', () => {
    expect(() =>
      parseRestoreArgs(['backup.json', '--owner', 'user_test123', '--confirm']),
    ).toThrow(/--confirm/);
  });
});
