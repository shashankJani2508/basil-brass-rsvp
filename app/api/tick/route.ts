import { NextRequest, NextResponse } from 'next/server';
import { tick } from '@/lib/engine';
import { ensureHeartbeat, runBeat } from '@/lib/heartbeat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// The engine: sends queued invites, reads replies, sends reminders, closes windows and emails the host.
// Driven by the app's own heartbeat while events are open; any external cron may also call it.
async function run(req: NextRequest) {
  const origin = req.nextUrl.origin;

  if (req.nextUrl.searchParams.get('heartbeat') === '1') {
    runBeat(origin); // answer at once, work in the background, then call the next beat
    return NextResponse.json({ ok: true, heartbeat: 'accepted' });
  }

  try {
    const result = await tick(45_000);
    await ensureHeartbeat(origin);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
