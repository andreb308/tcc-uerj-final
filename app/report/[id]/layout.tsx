// The report page is a client component, so its route segment config lives here.
// `startReportGenerationAction` runs the Protocol (an AI call with web search) as a Server
// Action invoked from this page, so the function needs more than the platform's default time.
export const maxDuration = 60;

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
