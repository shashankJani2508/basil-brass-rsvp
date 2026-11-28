import { NextResponse } from 'next/server';
import { dbConfigured, ensureSchema } from '@/lib/db';
import { gmailConfigured, verifyGmail } from '@/lib/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const deep = new URL(req.url).searchParams.get('deep') === '1';
  let db: any = dbConfigured() ? 'configured' : 'missing DATABASE_URL';
  if (dbConfigured()) {
    try { await ensureSchema(); db = 'ok'; } catch (e) { db = 'error: ' + (e as Error).message; }
  }
  let gmail: any = gmailConfigured() ? 'configured' : 'missing GMAIL_USER / GMAIL_APP_PASSWORD';
  if (deep && gmailConfigured()) {
    const v = await verifyGmail();
    gmail = v.ok ? 'ok' : 'error: ' + v.error;
  }
  const gemini = process.env.GEMINI_API_KEY ? 'configured' : 'missing GEMINI_API_KEY (rule-based fallback in use)';
  return NextResponse.json({ ok: db === 'ok' && gmailConfigured(), app: 'Basil & Brass RSVP', db, gmail, gemini, time: new Date().toISOString() });
}
