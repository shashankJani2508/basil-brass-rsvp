import { NextRequest, NextResponse } from 'next/server';
import { simulateReply, closeNow, tick } from '@/lib/engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Dashboard actions: check inbox now, close the RSVP window now, or type a guest reply (demo).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: any = {};
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, errors: ['Body must be JSON.'] }, { status: 400 }); }
  try {
    switch (body.action) {
      case 'tick':
        return NextResponse.json({ ok: true, result: await tick(40_000) });
      case 'close':
        return NextResponse.json({ ok: true, result: await closeNow(id) });
      case 'simulate': {
        const text = String(body.text || '').trim();
        if (!body.guest_id) return NextResponse.json({ ok: false, errors: ['Choose a guest.'] }, { status: 400 });
        if (!text) return NextResponse.json({ ok: false, errors: ['Type the guest\'s reply.'] }, { status: 400 });
        return NextResponse.json({ ok: true, result: await simulateReply(id, String(body.guest_id), text.slice(0, 3000)) });
      }
      default:
        return NextResponse.json({ ok: false, errors: ['Unknown action.'] }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ ok: false, errors: [(e as Error).message] }, { status: 400 });
  }
}
