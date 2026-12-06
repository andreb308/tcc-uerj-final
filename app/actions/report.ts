'use server';

import { prisma } from '@/lib/prisma';
import {
  type ReportRecord,
  reportRecordSchema,
  TargetLanguage,
  intakeFormSchema,
  type AlbumCover,
} from '@/lib/schemas/report';
import { ReportStatus } from '@/generated/prisma/enums';
import { Prisma } from '@/generated/prisma/client';
import { auth } from '@clerk/nextjs/server';
import { reportGenerator } from '@/lib/report-generator';
import { staleGenerationCutoff } from '@/lib/report-generation-timing';

// ---------------------------------------------------------------------------
// Form data accepted by createReportAction
// ---------------------------------------------------------------------------
export interface CreateReportInput {
  artist: string;
  trackTitle: string;
  targetLanguage: TargetLanguage;
  artifactData: string;
  albumCover?: AlbumCover;
}

/**
 * Creates a new report record with status `pending`.
 * Returns the generated `{ id }`.
 */
export async function createReportAction(input: CreateReportInput): Promise<{ id: string }> {
  const { userId } = await auth();
  if (!userId) {
    throw new Error('Unauthorized: User must be logged in to create a report');
  }

  // Validate input data using the shared schema to prevent HTML manipulation bypass
  const validated = intakeFormSchema.parse(input);

  const report = await prisma.report.create({
    data: {
      userId,
      status: 'pending',
      artist: validated.artist,
      trackTitle: validated.trackTitle,
      targetLanguage: validated.targetLanguage,
      artifactData: validated.artifactData,
      albumCover: validated.albumCover || undefined,
    },
  });

  return { id: report.id };
}

/**
 * Retrieves a report record by ID, or `null` if not found.
 */
export async function getReportAction(id: string): Promise<ReportRecord | null> {
  const { userId } = await auth();
  if (!userId) return null;

  const report = await prisma.report.findUnique({
    where: { id },
  });

  if (!report || report.userId !== userId) return null;

  // We parse it through our unified zod schema to ensure the type matches perfectly.
  // The Prisma json field needs to be parsed or safely assumed to match ReportData schema.
  return reportRecordSchema.parse(report);
}

export type OwnerReportLookup =
  | { ok: true; report: ReportRecord }
  | { ok: false; reason: 'signed-out' | 'not-found' | 'not-owner' };

/**
 * Get for Owner, with the reason when it's refused, so an HTTP caller (the chat API) can answer
 * 401, 404 or 403. Returns the full record, chat history included, only to its Owner.
 */
export async function lookUpReportForOwnerAction(id: string): Promise<OwnerReportLookup> {
  const { userId } = await auth();
  if (!userId) return { ok: false, reason: 'signed-out' };

  const report = await prisma.report.findUnique({ where: { id } });
  if (!report) return { ok: false, reason: 'not-found' };
  if (report.userId !== userId) return { ok: false, reason: 'not-owner' };

  return { ok: true, report: reportRecordSchema.parse(report) };
}

/**
 * Merges partial data into an existing record.
 * Commonly used to persist the final AI output after streaming completes.
 */
export async function updateReportAction(
  id: string,
  partial: Partial<Pick<ReportRecord, 'reportData' | 'artist' | 'trackTitle'>>
): Promise<ReportRecord | null> {
  const { userId } = await auth();
  if (!userId) return null;

  // In our schema, reportData is an object that matches ReportData, which Prisma accepts as JsonValue.
  const dataToUpdate = { ...partial } as Prisma.ReportUpdateInput;

  try {
    const existing = await prisma.report.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      return null;
    }

    const updated = await prisma.report.update({
      where: { id },
      data: dataToUpdate,
    });

    return reportRecordSchema.parse(updated);
  } catch {
    // Return null if record not found or other update issue
    return null;
  }
}

/**
 * Updates the status field of an existing record.
 */
export async function setReportStatusAction(
  id: string,
  status: ReportStatus
): Promise<ReportRecord | null> {
  const { userId } = await auth();
  if (!userId) return null;

  try {
    const existing = await prisma.report.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      return null;
    }

    const updated = await prisma.report.update({
      where: { id },
      data: { status },
    });

    return reportRecordSchema.parse(updated);
  } catch {
    return null;
  }
}

/**
 * Retrieves all report records.
 */
export async function getAllReportsAction(take?: number): Promise<ReportRecord[]> {
  const { userId } = await auth();
  if (!userId) return [];

  try {
    const reports = await prisma.report.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: take ?? 10,
    });

    return reports.map((r) => reportRecordSchema.parse(r));
  } catch (err) {
    console.error('Error getting all reports:', err);
    return [];
  }
}

/**
 * Persists the chat messages array (UIMessage[]) as JSON on the report record.
 */
export async function saveChatHistoryAction(
  reportId: string,
  chatHistory: unknown
): Promise<{ success: boolean }> {
  const { userId } = await auth();
  if (!userId) return { success: false };

  try {
    const existing = await prisma.report.findUnique({
      where: { id: reportId },
    });

    if (!existing || existing.userId !== userId) {
      return { success: false };
    }

    await prisma.report.update({
      where: { id: reportId },
      data: { chatHistory: chatHistory as Prisma.InputJsonValue },
    });
    return { success: true };
  } catch {
    return { success: false };
  }
}

/**
 * Get shared: retrieves a report record by ID for anyone with its link, or `null` if there is
 * no report with that ID.
 * Chat history is included only for the Owner and stripped for everyone else,
 * signed in or not.
 */
export async function getPublicReportAction(id: string): Promise<ReportRecord | null> {
  // Only a missing report is `null`. Database or parsing errors propagate, so the report
  // endpoint answers 500 rather than a misleading 404.
  const { userId } = await auth();
  const report = await prisma.report.findUnique({
    where: { id },
  });

  if (!report) return null;

  const isOwner = userId != null && report.userId === userId;
  return reportRecordSchema.parse(isOwner ? report : { ...report, chatHistory: null });
}

/**
 * Retrieves a report record by ID for the authorized owner to chat.
 * Includes chat history.
 */
export async function getChatSessionAction(id: string): Promise<ReportRecord | null> {
  const { userId } = await auth();
  if (!userId) {
    throw new Error(
      'Unauthorized: This record does not belong to your active session credentials or the record is missing.'
    );
  }

  const report = await prisma.report.findUnique({
    where: { id },
  });

  if (!report || report.userId !== userId) {
    throw new Error('Unauthorized: You do not have access to this chat session');
  }

  return reportRecordSchema.parse(report);
}

// ---------------------------------------------------------------------------
// Start generation (runs the Protocol)
// ---------------------------------------------------------------------------
export type StartReportGenerationResult =
  | { ok: true; report: ReportRecord }
  | { ok: false; reason: 'not-owner' | 'not-startable' }
  | { ok: false; reason: 'generation-failed'; report: ReportRecord };

/**
 * Owner only. Runs the Protocol for an Analysis Report that has no contents yet, or whose
 * status is `error`, or that was left `generating` by a run that was killed (its claim is older
 * than GENERATION_STALE_AFTER_MS); refuses reports that are complete or still generating.
 * Sets `generating`, calls the AI generator, then stores the contents and sets `complete`.
 * If generation fails the report ends in `error` rather than staying `generating`.
 */
export async function startReportGenerationAction(
  id: string
): Promise<StartReportGenerationResult> {
  const { userId } = await auth();
  const report = await prisma.report.findUnique({ where: { id } });
  if (!userId || !report || report.userId !== userId) {
    return { ok: false, reason: 'not-owner' };
  }

  // Claim the report in one conditional write, so two concurrent starts (two tabs, a double
  // render) can't both run the Protocol: only the first one finds it still startable.
  // A `generating` report is startable again once its claim is stale: the run that claimed it
  // was killed (timeout or crash) and can no longer finish (lib/report-generation-timing.ts).
  const claimed = await prisma.report.updateMany({
    where: {
      id,
      userId,
      OR: [
        {
          // A pending report with no contents yet: SQL NULL or a JSON `null` value (e.g. from a
          // restore). A complete report is never claimed, even if its contents are missing.
          status: 'pending',
          OR: [
            { reportData: { equals: Prisma.DbNull } },
            { reportData: { equals: Prisma.JsonNull } },
          ],
        },
        { status: 'error' },
        {
          status: 'generating',
          OR: [
            { generationStartedAt: null },
            { generationStartedAt: { lt: staleGenerationCutoff() } },
          ],
        },
      ],
    },
    data: { status: 'generating', generationStartedAt: new Date() },
  });
  if (claimed.count === 0) {
    return { ok: false, reason: 'not-startable' };
  }

  try {
    const reportData = await reportGenerator.generate({
      artist: report.artist,
      trackTitle: report.trackTitle,
      targetLanguage: report.targetLanguage as TargetLanguage,
      artifactData: report.artifactData,
    });

    const completed = await prisma.report.update({
      where: { id },
      data: { reportData, status: 'complete' },
    });
    return { ok: true, report: reportRecordSchema.parse(completed) };
  } catch (err) {
    console.error(`Protocol failed for report ${id}:`, err);
    const failed = await prisma.report.update({
      where: { id },
      data: { status: 'error' },
    });
    return { ok: false, reason: 'generation-failed', report: reportRecordSchema.parse(failed) };
  }
}
