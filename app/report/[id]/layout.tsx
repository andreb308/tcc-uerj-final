// The report page is a client component, so its route segment config lives here.
// `startReportGenerationAction` runs the Protocol (an AI call with web search) as a Server
// Action invoked from this page, so the function needs as long as the platform allows:
// 300 s is the Hobby plan's default and maximum with fluid compute
// (https://vercel.com/docs/functions/limitations, "Max duration").
// Keep GENERATION_STALE_AFTER_MS (lib/report-generation-timing.ts) above this value. It has to be
// a literal here: Next.js reads route segment config statically.
export const maxDuration = 300;

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
