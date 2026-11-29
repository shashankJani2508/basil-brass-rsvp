import { NextRequest, NextResponse } from 'next/server';
import { getRunView, tick } from '@/lib/engine';
import { dbConfigured } from '@/lib/db';
import { scheduleHeartbeat } from '@/lib/heartbeat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ ok: false, errors: ['Unknown event run id.'] }, { status: 404 });
  if (!dbConfigured()) return NextResponse.json({ ok: false, errors: ['Database not connected.'] }, { status: 503 });
  try {
    if (req.nextUrl.searchParams.get('tick') !== '0') await tick(20_000).catch(() => null);
    await scheduleHeartbeat(req.nextUrl.origin);
    const view = await getRunView(id);
    if (!view) return NextResponse.json({ ok: false, errors: ['Event run not found.'] }, { status: 404 });
    const { run, guests, emails } = view;
    return NextResponse.json({
      ok: true,
      run_id: run.id,
      event_id: run.event_id,
      event_name: run.event_name,
      status: run.status,
      venue_capacity: run.venue_capacity,
      host_email: run.host_email,
      reminder_gap_minutes: Number(run.reminder_gap_minutes),
      rsvp_window_minutes: Number(run.rsvp_window_minutes),
      created_at: run.created_at,
      closes_at: run.closes_at,
      closed_at: run.closed_at,
      errors: run.errors,
      warnings: run.warnings,
      headcount: run.headcount,
      dietary: run.dietary,
      final_report: run.final_report,
      final_lines: run.final_report ? guests.map((g: any) => `${g.guest_id} | ${g.final_status} | ${g.final_seats}`) : null,
      guests,
      emails,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, errors: [(e as Error).message] }, { status: 500 });
  }
}
