import { streamText, UIMessage, convertToModelMessages } from 'ai';
import { createOpenRouter, OpenRouterProviderOptions } from '@openrouter/ai-sdk-provider';
import { auth } from '@clerk/nextjs/server';
import { lookUpReportForOwnerAction } from '@/app/actions/report';
import { CHAT_SYSTEM_PROMPT } from '@/lib/prompts';

export const maxDuration = 30;

// ---------------------------------------------------------------------------
// POST /api/chat — Conversational AI (optionally seeded with report context)
// ---------------------------------------------------------------------------
// When `reportId` is provided in the request body, the completed report data
// is injected into the system prompt so the LLM can reference the analysis.
//
// Every call spends AI credits, so only signed-in callers may chat (401 otherwise), and only the
// Owner may chat about an Analysis Report (403 for anyone else, 404 for an unknown ID).
// ---------------------------------------------------------------------------

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) return jsonError('Sign in to chat', 401);

    const { messages, reportId }: { messages: UIMessage[]; reportId?: string } = await req.json();

    // Build the system prompt — optionally enriched with report context
    let systemPrompt = CHAT_SYSTEM_PROMPT;

    if (reportId) {
      const lookup = await lookUpReportForOwnerAction(reportId);
      if (!lookup.ok) {
        if (lookup.reason === 'not-found') return jsonError('Report not found', 404);
        if (lookup.reason === 'signed-out') return jsonError('Sign in to chat', 401);
        return jsonError('Only the Owner can chat about this report', 403);
      }
      const record = lookup.report;

      if (record.reportData) {
        systemPrompt = [
          systemPrompt,
          '',
          '--- CONTEXTO DO RELATÓRIO GERADO ---',
          `Artista: ${record.artist}`,
          `Faixa: ${record.trackTitle}`,
          '',
          'O seguinte é o relatório de análise já gerado para referência:',
          JSON.stringify(record.reportData, null, 2),
          '--- FIM DO CONTEXTO ---',
          '',
          'Use o relatório acima como base para responder às perguntas do usuário.',
          'Responda de forma conversacional, mas mantenha a precisão técnica.',
        ].join('\n');
      }
    }

    const openrouter = createOpenRouter({
      apiKey: process.env.OPENROUTER_API_KEY,
      appName: 'tcc-uerj',
    });

    const result = streamText({
      model: openrouter.chat('google/gemini-3.1-flash-lite'),
      messages: await convertToModelMessages(messages || []),
      tools: {
        // @ts-expect-error The OpenRouter provider types its server-side web search tool against an older AI SDK Tool shape (inputSchema: FlexibleSchema<unknown> vs never).
        web_search: openrouter.tools.webSearch({ needsApproval: false }),
      },
      system: systemPrompt,
      experimental_onToolCallStart(event) {
        console.log('Tool starting:', event.toolCall.toolName);
      },
      experimental_onToolCallFinish(event) {
        console.log('Tool finished:', event.toolCall.toolName);
      },
      providerOptions: {
        reasoning: {
          enabled: true,
          effort: 'medium',
        },
      } satisfies OpenRouterProviderOptions,
    });

    return result.toUIMessageStreamResponse({ sendReasoning: true });
  } catch (error) {
    console.error('Error in chat route:', JSON.stringify(error));
    const details = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify({ error: 'Internal server error', details }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
