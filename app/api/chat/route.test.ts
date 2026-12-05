import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/chat/route';
import { GENERATED_REPORT, OTHER_USER, OWNER, seedReport, signInAs } from '@/test/helpers';

// The model call is the AI SDK's `streamText`; the stub stands in for it, so no test reaches the
// AI provider. It records what the route asked for and answers with a fixed stream response.
const { streamText } = vi.hoisted(() => ({
  streamText: vi.fn(() => ({
    toUIMessageStreamResponse: () => new Response('stubbed model stream', { status: 200 }),
  })),
}));
vi.mock('ai', async (importOriginal) => ({ ...(await importOriginal<object>()), streamText }));

const MESSAGES = [
  { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'What does it mean?' }] },
];

function chat(body: unknown) {
  return POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

/** The system prompt of the one model call the route made. */
function systemPromptSent(): string {
  expect(streamText).toHaveBeenCalledTimes(1);
  return (streamText.mock.calls[0] as unknown as [{ system: string }])[0].system;
}

describe('POST /api/chat', () => {
  beforeEach(() => {
    streamText.mockClear();
  });

  it('refuses an anonymous caller with 401, without calling the model', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'complete',
      reportData: GENERATED_REPORT,
    });

    for (const body of [{ messages: MESSAGES }, { messages: MESSAGES, reportId: id }]) {
      const res = await chat(body);
      expect(res.status).toBe(401);
    }
    expect(streamText).not.toHaveBeenCalled();
  });

  it('refuses a signed-in user who is not the Owner of the report with 403, without calling the model', async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'complete',
      reportData: GENERATED_REPORT,
    });
    signInAs(OTHER_USER);

    const res = await chat({ messages: MESSAGES, reportId: id });

    expect(res.status).toBe(403);
    expect(streamText).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown report, without calling the model', async () => {
    signInAs(OWNER);

    const res = await chat({ messages: MESSAGES, reportId: 'does-not-exist' });

    expect(res.status).toBe(404);
    expect(streamText).not.toHaveBeenCalled();
  });

  it("lets the Owner chat about their report, with the report's contents in the system prompt", async () => {
    const { id } = await seedReport({
      userId: OWNER,
      status: 'complete',
      reportData: GENERATED_REPORT,
    });
    signInAs(OWNER);

    const res = await chat({ messages: MESSAGES, reportId: id });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('stubbed model stream');
    expect(systemPromptSent()).toContain(GENERATED_REPORT.thesis.extendedAnalysis);
  });

  it('lets a signed-in caller chat without a report', async () => {
    signInAs(OTHER_USER);

    const res = await chat({ messages: MESSAGES });

    expect(res.status).toBe(200);
    expect(systemPromptSent()).not.toContain('CONTEXTO DO RELATÓRIO');
  });
});
