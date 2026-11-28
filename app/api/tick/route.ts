import { NextResponse } from 'next/server';
import { tick } from '@/lib/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Called every minute by a scheduler (cron-job.org / GitHub Actions / Vercel cron):
// sends queued invites, reads replies, sends reminders, closes windows and emails the host.
async function run() {
  try {
    return NextResponse.json(await tick(45_000));
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
export const GET = run;
export const POST = run;
