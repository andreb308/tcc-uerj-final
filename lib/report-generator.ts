import { generateText, Output } from 'ai';
import { createOpenRouter, type OpenRouterProviderOptions } from '@openrouter/ai-sdk-provider';
import { REPORT_SYSTEM_PROMPT } from '@/lib/prompts';
import { type ReportData, type TargetLanguage, reportDataSchema } from '@/lib/schemas/report';

/** What the Protocol needs from an Analysis Report to generate its contents. */
export interface ReportGenerationInput {
  artist: string;
  trackTitle: string;
  targetLanguage: TargetLanguage;
  artifactData: string;
}

/**
 * Generates an Analysis Report's contents with the AI provider. Internal to the report
 * access module (`app/actions/report.ts`), which is the only caller; tests replace it with a
 * stub (see `test/helpers/generator.ts`).
 */
export interface ReportGenerator {
  generate(input: ReportGenerationInput): Promise<ReportData>;
}

/** The real generator: OpenRouter, the report system prompt and the report contents schema. */
export const reportGenerator: ReportGenerator = {
  async generate(report) {
    const openrouter = createOpenRouter({
      apiKey: process.env.OPENROUTER_API_KEY,
      appName: 'tcc-uerj',
    });

    const { text, output, sources } = await generateText({
      model: openrouter.chat('google/gemini-3.1-flash-lite'),
      prompt: `
        artist: '${report.artist}',
        trackTitle: '${report.trackTitle}',
        targetLanguage: '${report.targetLanguage}',
        artifactData: ${JSON.stringify(report.artifactData)},`,
      tools: {
        // @ts-expect-error -- the OpenRouter provider tool type does not match the AI SDK ToolSet type
        web_search: openrouter.tools.webSearch({ needsApproval: false }),
      },
      system: REPORT_SYSTEM_PROMPT,
      output: Output.object({ schema: reportDataSchema }),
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

    console.log(JSON.stringify({ text, sources }));

    return output;
  },
};
