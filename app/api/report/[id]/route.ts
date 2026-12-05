import { NextResponse } from 'next/server';
import { getPublicReportAction } from '@/app/actions/report';

// ---------------------------------------------------------------------------
// GET /api/report/[id] — Read an Analysis Report (shared view)
// ---------------------------------------------------------------------------
// Read-only: returns the shared view of the report to anyone with its ID, whatever its status.
// It never writes to the database or starts the Protocol; the Owner starts generation from the
// report page through `startReportGenerationAction`.
// ---------------------------------------------------------------------------

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: 'Missing report ID' }, { status: 400 });
    }

    const report = await getPublicReportAction(id);

    if (!report) {
      return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    }

    return NextResponse.json(report);
  } catch (error) {
    console.error('Error fetching report:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
