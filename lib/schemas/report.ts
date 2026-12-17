import { z } from 'zod';

// ---------------------------------------------------------------------------
// Sub-schemas
// ---------------------------------------------------------------------------

export const dialectMapEntrySchema = z.object({
  label: z.string(),
  value: z.number().min(0).max(100),
});

export const idiomSchema = z.object({
  term: z.string(),
  definition: z.string(),
});

// ---------------------------------------------------------------------------
// AI-generated report output schema
// ---------------------------------------------------------------------------
// This schema describes the structured data that the LLM generates.
// Fields that come from form input (reportId, trackTitle, artist, footer)
// are intentionally excluded — they live in the ReportRecord envelope.
// ---------------------------------------------------------------------------

export const reportDataSchema = z.object({
  id: z.string(),
  metadata: z.object({
    album: z.string(),
    year: z.number(),
    genre: z.string(),
    bpm: z.number(),
    musicalKey: z.string(),
  }),

  thesis: z.object({
    summary: z.string(),
    extendedAnalysis: z.string(),
    instructorNote: z.string(),
  }),

  dataMetrics: z.object({
    wordCount: z.number(),
    uniqueStems: z.number(),
    complexity: z.number().min(0).max(1),
    complexityLabel: z.string(),
    rhymeDensity: z.number().min(1).max(5),
    dialectMap: z.array(dialectMapEntrySchema),
  }),

  idioms: z.array(idiomSchema),
});

// ---------------------------------------------------------------------------
// Inferred TypeScript type — use this everywhere instead of manual interfaces
// ---------------------------------------------------------------------------

export type ReportData = z.infer<typeof reportDataSchema>;
export type DialectMapEntry = z.infer<typeof dialectMapEntrySchema>;
export type Idiom = z.infer<typeof idiomSchema>;

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

export enum TargetLanguage {
  English = 'ENGLISH',
  Portuguese = 'PORTUGUESE',
  Spanish = 'SPANISH',
  French = 'FRENCH',
  German = 'GERMAN',
  Japanese = 'JAPANESE',
  Russian = 'RUSSIAN'
}

export const albumCoverSchema = z.object({
  small: z.string().optional(),
  medium: z.string().optional(),
  big: z.string().optional(),
  xl: z.string().optional(),
}).optional().nullable();

export type AlbumCover = z.infer<typeof albumCoverSchema>;

// ---------------------------------------------------------------------------
// Form schemas
// ---------------------------------------------------------------------------

// Used by the Intake form and by createReportAction. The length limits apply only when creating an
// Analysis Report: `reportRecordSchema` has none, so existing longer reports keep opening.

/** Longest artist name and Track title accepted at Intake, in characters. */
export const INTAKE_NAME_MAX_LENGTH = 500;
/** Longest Verse Selection accepted at Intake, in characters. It goes whole into the AI prompt. */
export const VERSE_SELECTION_MAX_LENGTH = 20_000;

/** A limit as Portuguese-speaking users read it, e.g. 20000 as "20.000". */
const formatLimit = (limit: number) => limit.toLocaleString('pt-BR');

/**
 * Required text. Whitespace alone counts as empty, but a valid value is never trimmed: what is
 * stored is exactly what the user submitted, so the Verse Selection text format stays intact.
 */
function intakeText(maxLength: number, messages: { required: string; tooLong: string }) {
  return z
    .string(messages.required)
    .refine((value) => value.trim() !== '', { message: messages.required, abort: true })
    .max(maxLength, messages.tooLong);
}

export const intakeFormSchema = z.object({
  artist: intakeText(INTAKE_NAME_MAX_LENGTH, {
    required: 'Informe o artista',
    tooLong: `Nome do artista muito longo: o limite é de ${formatLimit(INTAKE_NAME_MAX_LENGTH)} caracteres`,
  }),
  trackTitle: intakeText(INTAKE_NAME_MAX_LENGTH, {
    required: 'Selecione uma faixa da lista',
    tooLong: `Título da faixa muito longo: o limite é de ${formatLimit(INTAKE_NAME_MAX_LENGTH)} caracteres`,
  }),
  targetLanguage: z.enum(TargetLanguage, {
    message: 'Selecione um idioma válido',
  }),
  artifactData: intakeText(VERSE_SELECTION_MAX_LENGTH, {
    required: 'Selecione um trecho da letra',
    tooLong: `O trecho selecionado é muito longo: o limite é de ${formatLimit(VERSE_SELECTION_MAX_LENGTH)} caracteres. Escolha um trecho menor`,
  }),
  albumCover: albumCoverSchema,
});

export type IntakeFormData = z.infer<typeof intakeFormSchema>;

// ---------------------------------------------------------------------------
// Full envelope schema
// ---------------------------------------------------------------------------

export const reportRecordSchema = z.object({
  id: z.string(),
  userId: z.string(),
  status: z.enum(['pending', 'generating', 'complete', 'error']),
  artist: z.string(),
  trackTitle: z.string(),
  targetLanguage: z.enum(TargetLanguage),
  artifactData: z.string(),
  albumCover: albumCoverSchema,
  reportData: reportDataSchema.nullable(),
  chatHistory: z.any().nullable().optional(),
  createdAt: z.date(),
  generationStartedAt: z.date().nullable().optional(),
});

export type ReportRecord = z.infer<typeof reportRecordSchema>;
