import { NextRequest, NextResponse, after } from 'next/server';
import { tick } from '@/lib/engine';
import { scheduleHeartbeat } from '@/lib/heartbeat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// The engine heartbeat: sends queued invites, reads replies, sends reminders, closes windows and emails the host.
// Called by the app's own self-scheduling heartbeat while events are open, and optionally by any external cron.
async function run(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const isHeartbeat = req.nextUrl.searchParams.get('heartbeat') === '1';

  if (isHeartbeat) {
    // Answer the caller at once; do the work (and schedule the next beat) after responding.
    after(async () => {
      try { await tick(40_000); } catch (e) { console.error('tick failed:', (e as Error).message); }
      await scheduleHeartbeat(origin, true);
    });
    return NextResponse.json({ ok: true, heartbeat: 'accepted' });
  }

  try {
    const result = await tick(45_000);
    await scheduleHeartbeat(origin);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
