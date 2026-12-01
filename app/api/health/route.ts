import { NextResponse } from 'next/server';
import { dbConfigured, ensureSchema, sql } from '@/lib/db';
import { gmailConfigured, verifyGmail, verifyInbox, inboxSummary } from '@/lib/gmail';
import { interpretReply } from '@/lib/interpret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const deep = new URL(req.url).searchParams.get('deep') === '1';
  let db: any = dbConfigured() ? 'configured' : 'missing DATABASE_URL';
  if (dbConfigured()) {
    try { await ensureSchema(); db = 'ok'; } catch (e) { db = 'error: ' + (e as Error).message; }
  }
  // When the engine last finished a run (scheduler check). The tick lock is released by setting it 1 s in the past.
  let last_engine_run_seconds_ago: number | null = null;
  if (db === 'ok') {
    try {
      const [l] = await sql()`SELECT EXTRACT(EPOCH FROM (now() - until))::int AS ago FROM locks WHERE name = 'tick'`;
      if (l) last_engine_run_seconds_ago = Math.max(0, l.ago);
    } catch {}
  }
  let gmail: any = gmailConfigured() ? 'configured' : 'missing GMAIL_USER / GMAIL_APP_PASSWORD';
  if (deep && gmailConfigured()) {
    const v = await verifyGmail();
    const u = (process.env.GMAIL_USER || '').trim();
    const p = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    // Shape only, never the values: helps spot a password typed into GMAIL_USER, or a normal password instead of an app password.
    const shape = {
      user_looks_like_email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(u),
      user_domain: u.includes('@') ? u.split('@')[1].toLowerCase() : null,
      password_length: p.length,
      password_letters_only: /^[a-z]+$/i.test(p),
    };
    gmail = v.ok ? 'ok' : { error: String(v.error || '').split('\n')[0], ...shape };
  }
  let inbox: any = deep ? 'not checked' : undefined;
  if (deep && gmailConfigured()) {
    const i = await verifyInbox();
    inbox = i.ok ? 'ok: can read replies' : 'error: ' + i.error;
    if (i.ok && new URL(req.url).searchParams.get('inbox') === '1') {
      try { inbox = { status: inbox, last_6_hours: await inboxSummary(6) }; } catch (e) { inbox = { status: inbox, summary_error: (e as Error).message }; }
    }
  }
  let gemini: any = process.env.GEMINI_API_KEY ? 'configured' : 'missing GEMINI_API_KEY (rule-based fallback in use)';
  if (deep && process.env.GEMINI_API_KEY) {
    const r = await interpretReply('Yes! Coming with my wife, she is vegetarian.', { guestName: 'Test', eventName: 'Health check', currentState: 'awaiting', currentPlusOnes: 0, currentDietary: [], lastQuestion: 'Will you attend?' });
    gemini = r.source === 'gemini' ? 'ok: ' + r.intent + ', plus_ones=' + r.plus_ones : 'error: Gemini did not answer, rule-based fallback used';
  }
  return NextResponse.json({ ok: db === 'ok' && gmailConfigured(), app: 'Basil & Brass RSVP', db, gmail, inbox, gemini, last_engine_run_seconds_ago, time: new Date().toISOString() });
}
