import { describe, expect, it } from 'vitest';
import {
  createReportAction,
  getAllReportsAction,
  getChatSessionAction,
  getPublicReportAction,
  getReportAction,
  lookUpReportForOwnerAction,
  saveChatHistoryAction,
  startReportGenerationAction,
  updateReportAction,
  type CreateReportInput,
} from '@/app/actions/report';
import { Prisma } from '@/generated/prisma/client';
import { TargetLanguage, type ReportData } from '@/lib/schemas/report';
import { GENERATION_STALE_AFTER_MS } from '@/lib/report-generation-timing';
import {
  GENERATED_REPORT,
  OTHER_USER,
  OWNER,
  generatorCalls,
  seedReport,
  signInAs,
  signOut,
  stubGeneratorFailure,
  testDb,
} from '@/test/helpers';

const intake: CreateReportInput = {
  artist: 'Caetano Veloso',
  trackTitle: 'Sampa',
  targetLanguage: TargetLanguage.English,
  artifactData: 'Alguma coisa acontece no meu coração',
};

describe('createReportAction', () => {
  it('rejects anonymous callers', async () => {
    signOut();

    await expect(createReportAction(intake)).rejects.toThrow(/unauthorized/i);
  });

  it('creates a pending report owned by the caller', async () => {
    signInAs(OWNER);

    const { id } = await createReportAction(intake);

    const report = await getReportAction(id);
    expect(report).toMatchObject({
      id,
      userId: OWNER,
      status: 'pending',
      artist: 'Caetano Veloso',
      trackTitle: 'Sampa',
      reportData: null,
    });
  });

  it.each([
    ['artist', 'a'.repeat(501), /Nome do artista muito longo.*500/],
    ['trackTitle', 'a'.repeat(501), /Título da faixa muito longo.*500/],
    ['artifactData', 'a'.repeat(20_001), /trecho selecionado é muito longo.*20\.000/],
    ['artist', ' \n\t ', /Informe o artista/],
    ['trackTitle', ' \n\t ', /Selecione uma faixa/],
    ['artifactData', ' \n\t ', /Selecione um trecho da letra/],
    ['artist', '', /Informe o artista/],
    ['trackTitle', '', /Selecione uma faixa/],
    ['artifactData', '', /Selecione um trecho da letra/],
  ])('refuses an oversized or blank %s (case %#) and creates nothing', async (field, value, message) => {
    signInAs(OWNER);

    await expect(createReportAction({ ...intake, [field]: value })).rejects.toThrow(message);

    expect(await getAllReportsAction()).toEqual([]);
  });

  it('accepts values exactly at the maximum lengths', async () => {
    signInAs(OWNER);
    const longest = {
      artist: 'a'.repeat(500),
      trackTitle: 't'.repeat(500),
      artifactData: 'v'.repeat(20_000),
    };

    const { id } = await createReportAction({ ...intake, ...longest });

    expect(await getReportAction(id)).toMatchObject(longest);
  });

  it('stores the Verse Selection exactly as submitted, surrounding whitespace included', async () => {
    signInAs(OWNER);
    const artifactData = '\n[01] Primeira linha\n/* [Refrão] */\n\n[02] Segunda linha \n';

    const { id } = await createReportAction({ ...intake, artifactData });

    expect(await getReportAction(id)).toMatchObject({ artifactData });
  });
});

describe('an existing Analysis Report longer than the Intake limits', () => {
  it('still opens everywhere it is read', async () => {
    const long = {
      artist: 'a'.repeat(501),
      trackTitle: 't'.repeat(501),
      artifactData: 'v'.repeat(20_001),
    };
    const { id } = await seedReport({ userId: OWNER, ...long });

    expect(await getPublicReportAction(id)).toMatchObject(long);

    signInAs(OWNER);
    expect(await getReportAction(id)).toMatchObject(long);
    expect(await getChatSessionAction(id)).toMatchObject(long);
    expect(await getAllReportsAction()).toMatchObject([long]);
  });
});

describe('getReportAction (Get for Owner)', () => {
  const chatHistory = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Oi' }] }];

  it('returns the full record, chat history included, to the Owner', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory });
    signInAs(OWNER);

    const report = await getReportAction(id);

    expect(report).toMatchObject({ id, userId: OWNER, chatHistory });
  });

  it('returns nothing to a signed-in user who is not the Owner', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory });
    signInAs(OTHER_USER);

    expect(await getReportAction(id)).toBeNull();
  });

  it('returns nothing to an anonymous caller', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory });

    expect(await getReportAction(id)).toBeNull();
  });
});

describe('lookUpReportForOwnerAction (Get for Owner, with the refusal reason)', () => {
  it('returns the full record, chat history included, to the Owner', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      chatHistory: [{ role: 'user', content: 'oi' }],
    });
    signInAs(OWNER);

    expect(await lookUpReportForOwnerAction(id)).toMatchObject({
      ok: true,
      report: { id, chatHistory: [{ role: 'user', content: 'oi' }] },
    });
  });

  it.each([
    ['an anonymous caller', () => signOut(), 'signed-out'],
    ['a signed-in user who is not the Owner', () => signInAs(OTHER_USER), 'not-owner'],
  ])('refuses %s', async (_caller, actAs, reason) => {
    const { id } = await seedReport({ userId: OWNER });
    actAs();

    expect(await lookUpReportForOwnerAction(id)).toEqual({ ok: false, reason });
  });

  it('says an unknown ID is not found', async () => {
    signInAs(OWNER);

    expect(await lookUpReportForOwnerAction('does-not-exist')).toEqual({
      ok: false,
      reason: 'not-found',
    });
  });
});

describe('getPublicReportAction (Get shared)', () => {
  const chatHistory = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Oi' }] }];

  it('returns the report without chat history to an anonymous visitor', async () => {
    const { id } = await seedReport({ userId: OWNER, artist: 'Gal Costa', chatHistory });

    const report = await getPublicReportAction(id);

    expect(report).toMatchObject({ id, userId: OWNER, artist: 'Gal Costa', chatHistory: null });
  });

  it('returns the report without chat history to a signed-in user who is not the Owner', async () => {
    const { id } = await seedReport({ userId: OWNER, artist: 'Gal Costa', chatHistory });
    signInAs(OTHER_USER);

    const report = await getPublicReportAction(id);

    expect(report).toMatchObject({ id, userId: OWNER, artist: 'Gal Costa', chatHistory: null });
  });

  it('returns chat history to the Owner', async () => {
    const { id } = await seedReport({ userId: OWNER, artist: 'Gal Costa', chatHistory });
    signInAs(OWNER);

    const report = await getPublicReportAction(id);

    expect(report).toMatchObject({ id, userId: OWNER, artist: 'Gal Costa', chatHistory });
  });

  it('returns nothing for an unknown ID', async () => {
    await seedReport({ id: 'known', userId: OWNER });
    signInAs(OWNER);

    expect(await getPublicReportAction('unknown')).toBeNull();
  });
});

describe('saveChatHistoryAction', () => {
  const savedHistory = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Oi' }] }];
  const newHistory = [
    ...savedHistory,
    { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Olá!' }] },
  ];

  it('saves chat history for the Owner', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory: savedHistory });
    signInAs(OWNER);

    expect(await saveChatHistoryAction(id, newHistory)).toEqual({ success: true });

    expect(await getReportAction(id)).toMatchObject({ chatHistory: newHistory });
  });

  it('fails for a signed-in user who is not the Owner, leaving the stored history unchanged', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory: savedHistory });
    signInAs(OTHER_USER);

    expect(await saveChatHistoryAction(id, newHistory)).toEqual({ success: false });

    signInAs(OWNER);
    expect(await getReportAction(id)).toMatchObject({ chatHistory: savedHistory });
  });

  it('fails for an anonymous caller, leaving the stored history unchanged', async () => {
    const { id } = await seedReport({ userId: OWNER, chatHistory: savedHistory });

    expect(await saveChatHistoryAction(id, newHistory)).toEqual({ success: false });

    signInAs(OWNER);
    expect(await getReportAction(id)).toMatchObject({ chatHistory: savedHistory });
  });

  it('fails for an unknown ID', async () => {
    signInAs(OWNER);

    expect(await saveChatHistoryAction('unknown', newHistory)).toEqual({ success: false });
  });
});

describe('getAllReportsAction (List mine)', () => {
  async function seedHistory() {
    await seedReport({
      id: 'owner-may',
      userId: OWNER,
      createdAt: new Date('2026-05-10T12:00:00Z'),
    });
    await seedReport({
      id: 'other-jun',
      userId: OTHER_USER,
      createdAt: new Date('2026-06-01T12:00:00Z'),
    });
    await seedReport({
      id: 'owner-jul',
      userId: OWNER,
      createdAt: new Date('2026-07-04T12:00:00Z'),
    });
    await seedReport({
      id: 'owner-jun',
      userId: OWNER,
      createdAt: new Date('2026-06-15T12:00:00Z'),
    });
  }

  it("returns only the caller's reports, newest first", async () => {
    await seedHistory();
    signInAs(OWNER);

    const reports = await getAllReportsAction();

    expect(reports.map((r) => r.id)).toEqual(['owner-jul', 'owner-jun', 'owner-may']);
  });

  it('respects the limit', async () => {
    await seedHistory();
    signInAs(OWNER);

    const reports = await getAllReportsAction(2);

    expect(reports.map((r) => r.id)).toEqual(['owner-jul', 'owner-jun']);
  });

  it('returns nothing to an anonymous caller', async () => {
    await seedHistory();

    expect(await getAllReportsAction()).toEqual([]);
  });
});

describe('JSON fields', () => {
  const albumCover = {
    small: 'https://cdn-images.dzcdn.net/s.jpg',
    xl: 'https://cdn-images.dzcdn.net/xl.jpg',
  };
  const reportData: ReportData = {
    id: 'r1',
    metadata: { album: 'Muito', year: 1978, genre: 'MPB', bpm: 92, musicalKey: 'D major' },
    thesis: { summary: 'S', extendedAnalysis: 'E', instructorNote: 'N' },
    dataMetrics: {
      wordCount: 120,
      uniqueStems: 80,
      complexity: 0.4,
      complexityLabel: 'Moderate',
      rhymeDensity: 3,
      dialectMap: [{ label: 'Paulistano', value: 70 }],
    },
    idioms: [{ term: 'Sampa', definition: 'São Paulo' }],
  };
  const chatHistory = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Oi' }] }];

  it('round-trip as objects, and are stored as JSON objects rather than JSON strings', async () => {
    signInAs(OWNER);
    const { id } = await createReportAction({ ...intake, albumCover });
    await updateReportAction(id, { reportData });
    await saveChatHistoryAction(id, chatHistory);

    const report = await getReportAction(id);
    expect(report).toMatchObject({ albumCover, reportData, chatHistory });

    const [stored] = await testDb.$queryRaw<
      { albumCover: string; reportData: string; chatHistory: string }[]
    >`
      SELECT jsonb_typeof("albumCover") AS "albumCover",
             jsonb_typeof("reportData") AS "reportData",
             jsonb_typeof("chatHistory") AS "chatHistory"
      FROM reports WHERE id = ${id}
    `;
    expect(stored).toEqual({ albumCover: 'object', reportData: 'object', chatHistory: 'array' });
  });
});

describe('startReportGenerationAction (Start generation)', () => {
  it('runs the Protocol for the Owner on a pending report, which ends complete with contents stored', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'pending' });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toMatchObject({
      ok: true,
      report: { id, status: 'complete', reportData: GENERATED_REPORT },
    });
    expect(await getReportAction(id)).toMatchObject({
      status: 'complete',
      reportData: GENERATED_REPORT,
    });
    expect(generatorCalls()).toEqual([
      {
        artist: 'Chico Buarque',
        trackTitle: 'Construção',
        targetLanguage: 'ENGLISH',
        artifactData: 'Amou daquela vez como se fosse a última',
      },
    ]);
  });

  it('runs the Protocol on a pending report whose contents are a JSON null', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'pending',
      reportData: Prisma.JsonNull,
    });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toMatchObject({ ok: true, report: { status: 'complete' } });
    expect(await getReportAction(id)).toMatchObject({ reportData: GENERATED_REPORT });
  });

  it('leaves the report in error, without contents, when the generator fails', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'pending' });
    signInAs(OWNER);
    stubGeneratorFailure();

    const result = await startReportGenerationAction(id);

    expect(result).toMatchObject({ ok: false, reason: 'generation-failed' });
    expect(await getReportAction(id)).toMatchObject({ status: 'error', reportData: null });
  });

  it('lets the Owner rerun the Protocol from error', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'error' });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toMatchObject({ ok: true, report: { status: 'complete' } });
    expect(await getReportAction(id)).toMatchObject({
      status: 'complete',
      reportData: GENERATED_REPORT,
    });
  });

  it.each([
    ['a signed-in user who is not the Owner', () => signInAs(OTHER_USER)],
    ['an anonymous caller', () => signOut()],
  ])('refuses %s and leaves the report unchanged', async (_caller, actAs) => {
    const { id } = await seedReport({ userId: OWNER, status: 'pending' });
    actAs();

    const result = await startReportGenerationAction(id);

    expect(result).toEqual({ ok: false, reason: 'not-owner' });
    expect(generatorCalls()).toEqual([]);
    signInAs(OWNER);
    expect(await getReportAction(id)).toMatchObject({ status: 'pending', reportData: null });
  });

  it('refuses a complete report and keeps its contents', async () => {
    const existing = { ...GENERATED_REPORT, id: 'existing-contents' };
    const { id } = await seedReport({ userId: OWNER, status: 'complete', reportData: existing });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toEqual({ ok: false, reason: 'not-startable' });
    expect(generatorCalls()).toEqual([]);
    expect(await getReportAction(id)).toMatchObject({ status: 'complete', reportData: existing });
  });

  it('refuses a complete report even when its contents are missing', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'complete' });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toEqual({ ok: false, reason: 'not-startable' });
    expect(generatorCalls()).toEqual([]);
    expect(await getReportAction(id)).toMatchObject({ status: 'complete', reportData: null });
  });

  it('records when the run was claimed', async () => {
    const { id } = await seedReport({ userId: OWNER, status: 'pending' });
    signInAs(OWNER);
    const before = Date.now();

    const result = await startReportGenerationAction(id);

    const startedAt = (await getReportAction(id))?.generationStartedAt;
    expect(result).toMatchObject({ ok: true });
    expect(startedAt).toBeInstanceOf(Date);
    expect(startedAt!.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    expect(startedAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('restarts a generating report whose run was claimed longer ago than a run can last', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'generating',
      generationStartedAt: new Date(Date.now() - GENERATION_STALE_AFTER_MS - 60_000),
    });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toMatchObject({ ok: true, report: { status: 'complete' } });
    expect(await getReportAction(id)).toMatchObject({
      status: 'complete',
      reportData: GENERATED_REPORT,
    });
  });

  it('does not let a non-Owner restart a stale generating report', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'generating',
      generationStartedAt: new Date(Date.now() - GENERATION_STALE_AFTER_MS - 60_000),
    });
    signInAs(OTHER_USER);

    const result = await startReportGenerationAction(id);

    expect(result).toEqual({ ok: false, reason: 'not-owner' });
    expect(generatorCalls()).toEqual([]);
  });

  it('refuses a report that is already generating', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'generating',
      generationStartedAt: new Date(Date.now() - 60_000),
    });
    signInAs(OWNER);

    const result = await startReportGenerationAction(id);

    expect(result).toEqual({ ok: false, reason: 'not-startable' });
    expect(generatorCalls()).toEqual([]);
    expect(await getReportAction(id)).toMatchObject({ status: 'generating', reportData: null });
  });
});
