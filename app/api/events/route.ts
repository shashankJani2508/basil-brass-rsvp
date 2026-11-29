import { NextRequest, NextResponse, after } from 'next/server';
import { parseRoster } from '@/lib/parse';
import { startRun, listRuns, tick } from '@/lib/engine';
import { dbConfigured } from '@/lib/db';
import { ensureHeartbeat } from '@/lib/heartbeat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MAX_BYTES = 5 * 1024 * 1024;

function fail(status: number, errors: string[], extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, status: 'rejected', error: errors.join(' '), errors, message: errors[0], emails_sent_to_guests: 0, ...extra }, { status });
}

/**
 * Upload one event roster (.xlsx).
 * Accepts multipart/form-data (any file field, e.g. "file") or the raw .xlsx bytes as the request body.
 */
export async function POST(req: NextRequest) {
  const started = Date.now();
  let buf: Buffer | null = null;
  let fileName = '';
  try {
    const ct = req.headers.get('content-type') || '';
    if (ct.includes('multipart/form-data')) {
      const form = await req.formData();
      let file: File | null = null;
      for (const [, v] of form.entries()) {
        if (typeof v === 'object' && v && 'arrayBuffer' in v) { file = v as File; break; }
      }
      if (!file) return fail(400, ['No file was uploaded. Attach the roster as an .xlsx file in a form field named "file".']);
      fileName = file.name || 'upload.xlsx';
      if (file.size > MAX_BYTES) return fail(413, [`The file is too large (${Math.round(file.size / 1024)} KB). The limit is 5 MB.`]);
      buf = Buffer.from(await file.arrayBuffer());
    } else {
      const ab = await req.arrayBuffer();
      if (ab.byteLength > MAX_BYTES) return fail(413, ['The file is too large. The limit is 5 MB.']);
      buf = Buffer.from(ab);
      fileName = req.headers.get('x-file-name') || 'upload.xlsx';
    }
  } catch {
    return fail(400, ['The upload could not be read. Send the roster as multipart/form-data with a field named "file".']);
  }

  if (!buf || buf.length === 0) return fail(400, ['The uploaded file is empty.']);

  const parsed = await parseRoster(buf, fileName);
  try {
    // Answer quickly (automated tests may time out on long requests): send what fits in ~8 s,
    // then keep sending the rest in the background; the every-minute engine finishes anything left.
    const res = await startRun(parsed, fileName, started + 8_000);
    if (res.ok === false) {
      const bad = res as any;
      return fail(bad.status === 422 ? 400 : bad.status, bad.errors, {
        event_id: bad.eventId,
        run_id: bad.runId,
        host_notified: bad.hostNotified,
        warnings: bad.warnings,
        status_url: bad.runId ? `/events/${bad.runId}` : null,
      });
    }
    const origin = req.nextUrl.origin;
    if (res.invitesSent < res.guests) after(() => tick(50_000).then(() => undefined).catch(() => undefined));
    await ensureHeartbeat(origin);
    return NextResponse.json(
      {
        ok: true,
        status: 'accepted',
        message: `RSVPs started for ${res.eventId}: ${res.guests} guests are being invited (${res.invitesSent} sent so far). The final headcount will be emailed to the host when the RSVP window closes.`,
        run_id: res.runId,
        event_id: res.eventId,
        guests: res.guests,
        invites_sent: res.invitesSent,
        closes_at: res.closesAt,
        warnings: res.warnings,
        status_url: `${origin}/events/${res.runId}`,
        api_url: `${origin}/api/events/${res.runId}`,
      },
      { status: 200 },
    );
  } catch (e) {
    console.error(e);
    return fail(500, [`Something went wrong on our side: ${(e as Error).message}. No further emails were sent.`]);
  }
}

export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ ok: true, events: [], note: 'Database not connected yet' });
  try {
    // Opportunistic tick: keeps reminders and closing on time whenever anyone uses the app.
    await tick(8_000).catch(() => null);
    await ensureHeartbeat(req.nextUrl.origin);
    const events = await listRuns(20);
    return NextResponse.json({ ok: true, events });
  } catch (e) {
    return NextResponse.json({ ok: false, errors: [(e as Error).message] }, { status: 500 });
  }
}
