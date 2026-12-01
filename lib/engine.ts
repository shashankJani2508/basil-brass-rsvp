// The RSVP engine: start a run, send invites, read replies, remind, clarify, close and report.
import { randomUUID } from 'crypto';
import { sql, ensureSchema, tryLock, unlock, dbConfigured } from './db';
import { sendMail, fetchReplies, gmailConfigured } from './gmail';
import { interpretReply, cleanReply } from './interpret';
import { allocate, formatFinalReport, type GuestRecord, type DietaryItem } from './headcount';
import * as T from './templates';
import type { ParseResult } from './parse';

const MAX_REMINDERS = 2;

type Run = any;
type GuestRow = any;

const ctxOf = (run: Run, g?: GuestRow): T.Ctx => ({
  eventId: run.event_id,
  eventName: run.event_name || run.event_id,
  guestName: g?.name,
  closesAt: run.closes_at ? new Date(run.closes_at) : null,
});

const dietText = (d: DietaryItem[]) => (d || []).map((x) => (x.people > 1 ? `${x.requirement} (${x.people})` : x.requirement)).join(', ');

async function deliver(run: Run, guest: GuestRow | null, kind: string, to: string, mail: { subject: string; text: string }, inReplyTo?: string | null) {
  const { messageId } = await sendMail({ to, subject: mail.subject, text: mail.text, inReplyTo });
  await sql()`INSERT INTO emails (run_id, guest_pk, direction, kind, to_addr, subject, body, message_id)
    VALUES (${run.id}, ${guest?.id ?? null}, 'out', ${kind}, ${to}, ${mail.subject}, ${mail.text}, ${messageId})`;
  return messageId;
}

async function logError(runId: string, guestPk: number | null, kind: string, err: unknown) {
  try {
    await sql()`INSERT INTO emails (run_id, guest_pk, direction, kind, body) VALUES (${runId}, ${guestPk}, 'error', ${kind}, ${String((err as Error)?.message || err).slice(0, 500)})`;
  } catch {}
}

// ---------------------------------------------------------------- start a run
export type StartResult =
  | { ok: true; runId: string; eventId: string; guests: number; invitesSent: number; closesAt: string; warnings: string[] }
  | { ok: false; status: number; eventId: string | null; errors: string[]; warnings: string[]; hostNotified: boolean; runId: string | null };

export async function startRun(parsed: ParseResult, fileName: string, deadline: number): Promise<StartResult> {
  const ev = parsed.event;
  const eventId = ev.event_id || null;

  if (!parsed.ok) {
    // A bad file is always reported, even if the database or Gmail is unavailable.
    let run: Run = { id: null, event_id: eventId || 'NO-EVENT-ID' };
    try {
      if (dbConfigured()) {
        await ensureSchema();
        [run] = await sql()`INSERT INTO runs (event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes, status, errors, warnings, file_name)
          VALUES (${eventId || '(missing)'}, ${ev.event_name || null}, ${ev.venue_capacity ?? null}, ${ev.host_email || null}, ${ev.reminder_gap_minutes ?? null}, ${ev.rsvp_window_minutes ?? null},
          'rejected', ${JSON.stringify(parsed.errors)}::jsonb, ${JSON.stringify(parsed.warnings)}::jsonb, ${fileName})
          RETURNING *`;
      }
    } catch (e) {
      console.error('Could not store rejected run:', (e as Error).message);
    }
    let hostNotified = false;
    if (parsed.hostEmailValid && gmailConfigured()) {
      const mail = T.invalidFile(eventId || 'NO-EVENT-ID', fileName, parsed.errors);
      try {
        if (run.id) {
          await deliver(run, null, 'invalid_file', ev.host_email!, mail);
          await sql()`UPDATE runs SET host_notified = true WHERE id = ${run.id}`;
        } else {
          await sendMail({ to: ev.host_email!, subject: mail.subject, text: mail.text });
        }
        hostNotified = true;
      } catch (e) {
        if (run.id) await logError(run.id, null, 'invalid_file', e);
      }
    }
    return { ok: false, status: 422, eventId, errors: parsed.errors, warnings: parsed.warnings, hostNotified, runId: run.id };
  }

  if (!dbConfigured()) {
    return { ok: false, status: 503, eventId, errors: ['Server setup incomplete: the Neon database (DATABASE_URL) is not connected.'], warnings: parsed.warnings, hostNotified: false, runId: null };
  }
  await ensureSchema();

  if (!gmailConfigured()) {
    return { ok: false, status: 503, eventId, errors: ['Server setup incomplete: Gmail (GMAIL_USER / GMAIL_APP_PASSWORD) is not configured, so no emails can be sent.'], warnings: parsed.warnings, hostNotified: false, runId: null };
  }

  const s = sql();
  const [run] = await s`INSERT INTO runs (event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes, status, warnings, file_name, first_email_at, closes_at, caterer_email)
    VALUES (${ev.event_id}, ${ev.event_name || ev.event_id}, ${ev.venue_capacity}, ${ev.host_email}, ${ev.reminder_gap_minutes}, ${ev.rsvp_window_minutes},
    'sending', ${JSON.stringify(parsed.warnings)}::jsonb, ${fileName}, now(), now() + make_interval(secs => ${Math.round(ev.rsvp_window_minutes! * 60)}), ${ev.caterer_email || null})
    RETURNING *`;
  const g = parsed.guests;
  await s`INSERT INTO guests (run_id, row_no, guest_id, name, email, vip)
    SELECT ${run.id}::uuid, * FROM unnest(${g.map((x) => x.row)}::int[], ${g.map((x) => x.guest_id)}::text[], ${g.map((x) => x.name)}::text[], ${g.map((x) => x.email)}::text[], ${g.map((x) => x.vip)}::bool[])`;

  try {
    await deliver(run, null, 'host_started', run.host_email, T.hostStarted(ctxOf(run), g.length, run.venue_capacity, parsed.warnings));
  } catch (e) {
    await logError(run.id, null, 'host_started', e);
  }
  const invitesSent = await sendInvites(run, deadline);
  return { ok: true, runId: run.id, eventId: run.event_id, guests: g.length, invitesSent, closesAt: new Date(run.closes_at).toISOString(), warnings: parsed.warnings };
}

async function sendInvites(run: Run, deadline: number): Promise<number> {
  const s = sql();
  const queued: GuestRow[] = await s`SELECT * FROM guests WHERE run_id = ${run.id} AND state = 'queued' ORDER BY row_no`;
  let sent = 0;
  for (const g of queued) {
    if (Date.now() > deadline) break;
    // Claim the guest first, so two overlapping runs (upload + scheduler) can never both send this invite.
    const claimed: any[] = await s`UPDATE guests SET state = 'awaiting', invited_at = now(), last_sent_at = now()
      WHERE id = ${g.id} AND state = 'queued' RETURNING id`;
    if (!claimed.length) continue;
    try {
      const mid = await deliver(run, g, 'invite', g.email, T.invite(ctxOf(run, g)));
      await s`UPDATE guests SET first_message_id = ${mid}, last_sent_at = now() WHERE id = ${g.id}`;
      sent++;
    } catch (e) {
      // Stays "awaiting", so reminders retry; an undeliverable address simply ends as NO_REPLY.
      await logError(run.id, g.id, 'invite', e);
    }
  }
  const [{ n }] = await s`SELECT count(*)::int AS n FROM guests WHERE run_id = ${run.id} AND state = 'queued'`;
  if (n === 0) await s`UPDATE runs SET status = 'open' WHERE id = ${run.id} AND status = 'sending'`;
  return sent;
}

// ---------------------------------------------------------------- replies
export async function handleReply(run: Run, guest: GuestRow, rawText: string): Promise<{ intent: string; summary: string; source: string }> {
  const s = sql();
  const prior = guest.state as string;
  const lastQuestion = prior === 'clarifying' ? 'A clarifying email asking for a clear yes or no.' : 'Will you attend, are you bringing anyone, any dietary requirements?';
  const r = await interpretReply(rawText, {
    guestName: guest.name || 'Guest',
    eventName: run.event_name,
    currentState: prior,
    currentPlusOnes: Math.max(0, (guest.party_size || 1) - 1),
    currentDietary: guest.dietary || [],
    lastQuestion,
  });
  const snippet = String(rawText).slice(0, 1000);
  const windowOpen = new Date(run.closes_at).getTime() > Date.now();
  const mayEmail = prior !== 'declined' && prior !== 'opted_out' && windowOpen;

  if (prior === 'opted_out' || prior === 'declined') { // final: never emailed again, never re-seated
    await s`UPDATE guests SET last_reply = ${snippet}, last_reply_at = now() WHERE id = ${guest.id}`;
    return { intent: prior === 'declined' ? 'ignored (already declined)' : 'ignored (opted out)', summary: r.summary, source: r.source };
  }

  switch (r.intent) {
    case 'opt_out':
      await s`UPDATE guests SET state = 'opted_out', party_size = 0, last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary} WHERE id = ${guest.id}`;
      break;
    case 'declined':
      await s`UPDATE guests SET state = 'declined', party_size = 0, dietary = '[]'::jsonb, last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary} WHERE id = ${guest.id}`;
      break;
    case 'attending': {
      const party = 1 + r.plus_ones;
      const [u] = await s`UPDATE guests SET state = 'attending', party_size = ${party}, dietary = ${JSON.stringify(r.dietary)}::jsonb,
          reply_order = COALESCE(reply_order, nextval('reply_order_seq')), last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary}
        WHERE id = ${guest.id} RETURNING *`;
      if (mayEmail && process.env.SEND_ACKS !== "0") { // reply to every guest who answers (set SEND_ACKS=0 to turn off)
        try { await deliver(run, u, 'ack', u.email, T.acknowledge(ctxOf(run, u), party, dietText(r.dietary)), u.first_message_id); }
        catch (e) { await logError(run.id, u.id, 'ack', e); }
      }
      break;
    }
    case 'unclear':
      if (prior === 'clarifying') {
        await s`UPDATE guests SET state = 'unclear', party_size = 0, last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary} WHERE id = ${guest.id}`;
      } else if (!guest.clarification_sent && mayEmail) {
        await s`UPDATE guests SET state = 'clarifying', clarification_sent = true, last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary}, last_sent_at = now() WHERE id = ${guest.id}`;
        try { await deliver(run, guest, 'clarify', guest.email, T.clarify(ctxOf(run, guest)), guest.first_message_id); }
        catch (e) { await logError(run.id, guest.id, 'clarify', e); }
      } else if (prior === 'awaiting' || prior === 'queued') {
        await s`UPDATE guests SET state = 'unclear', party_size = 0, last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary} WHERE id = ${guest.id}`;
      } else {
        await s`UPDATE guests SET last_reply = ${snippet}, last_reply_at = now(), last_summary = ${r.summary} WHERE id = ${guest.id}`;
      }
      break;
    default:
      await s`UPDATE guests SET last_reply = ${snippet}, last_reply_at = now() WHERE id = ${guest.id}`;
  }
  return { intent: r.intent, summary: r.summary, source: r.source };
}

async function processInbox(deadline: number) {
  const s = sql();
  // Include runs whose window just passed: replies sent before the close must still count.
  const rows: any[] = await s`SELECT g.*, r.event_id AS r_event_id, r.created_at AS r_created_at, r.closes_at AS r_closes_at FROM guests g JOIN runs r ON r.id = g.run_id
    WHERE r.status IN ('sending', 'open')`;
  if (!rows.length) return 0;
  const byEmail = new Map<string, any[]>();
  for (const g of rows) {
    const k = g.email.toLowerCase();
    byEmail.set(k, [...(byEmail.get(k) || []), g]);
  }
  const since = new Date(Math.min(...rows.map((g) => new Date(g.r_created_at).getTime())));
  const tags = [...new Set(rows.map((g) => `[${String(g.r_event_id).toLowerCase()}]`))];
  // Accept mail from any guest address, or any mail whose subject carries an open event's ID (e.g. a reply
  // sent from a slightly different address); the latter is matched to a guest by ID or name below.
  const accept = (from: string, subject: string) => byEmail.has(from) || tags.some((t) => subject.toLowerCase().includes(t));
  const replies = await fetchReplies(since, accept, async (ids) => {
    // Already processed replies, plus our own sent messages (in case one lands in the inbox).
    const known: any[] = await s`SELECT message_id FROM emails WHERE direction IN ('in', 'out') AND message_id = ANY(${ids})`;
    return new Set(known.map((k) => k.message_id));
  });

  let handled = 0;
  for (const m of replies) {
    if (Date.now() > deadline) break;
    // Mail from the app's own address counts only if it is a genuine reply, not a copy of one of our own emails
    // (ours always carry the signature outside any quoted part).
    if (m.from === (process.env.GMAIL_USER || '').trim().toLowerCase() && cleanReply(m.text).includes('Basil & Brass Events, Pune')) continue;
    let cands = byEmail.get(m.from) || [];
    if (!cands.length) {
      // Fallback: sender isn't on the list, but the subject names an open event. Find the guest by ID or full name.
      const subj = m.subject.toLowerCase();
      const text = `${m.subject}\n${m.text}`.toLowerCase();
      const pool = rows.filter((g) => subj.includes(`[${String(g.r_event_id).toLowerCase()}]`));
      const byId = pool.filter((g) => new RegExp(`\\b${String(g.guest_id).toLowerCase().replace(/[^a-z0-9]/g, '\\$&')}\\b`).test(text));
      const byName = pool.filter((g) => g.name && g.name.trim().length > 3 && text.includes(g.name.trim().toLowerCase()));
      cands = byId.length === 1 ? byId : byName.length === 1 ? byName : [];
      if (!cands.length) {
        // Could not tell who wrote it: record it once (visible in Activity) and move on.
        const run = pool[0]?.run_id;
        if (run) await s`INSERT INTO emails (run_id, direction, kind, from_addr, subject, body, message_id)
          VALUES (${run}, 'in', 'unmatched', ${m.from}, ${m.subject}, ${m.text.slice(0, 2000)}, ${m.messageId}) ON CONFLICT DO NOTHING`;
        continue;
      }
    }
    let guest = cands[0];
    if (cands.length > 1) {
      const refs = [m.inReplyTo, ...m.references].filter(Boolean) as string[];
      const viaThread: any[] = refs.length ? await s`SELECT run_id FROM emails WHERE direction = 'out' AND message_id = ANY(${refs})` : [];
      guest =
        cands.find((c) => viaThread.some((v) => v.run_id === c.run_id)) ||
        cands.find((c) => m.subject.includes(`[${c.r_event_id}]`)) ||
        [...cands].sort((a, b) => new Date(b.r_created_at).getTime() - new Date(a.r_created_at).getTime())[0];
    }
    // Never count a reply that belongs to a different event: its subject names another (known) event ID,
    // or it answers an email we sent for another event.
    const tagInSubject = (m.subject.match(/\[([^\]\s]{1,40})\]/) || [])[1];
    let otherEvent = false;
    if (tagInSubject && tagInSubject.toLowerCase() !== String(guest.r_event_id).toLowerCase()) {
      const known: any[] = await s`SELECT 1 FROM runs WHERE lower(event_id) = ${tagInSubject.toLowerCase()} LIMIT 1`;
      otherEvent = known.length > 0;
    }
    if (!otherEvent) {
      const refs = [m.inReplyTo, ...m.references].filter(Boolean) as string[];
      if (refs.length) {
        const src: any[] = await s`SELECT DISTINCT run_id FROM emails WHERE direction = 'out' AND message_id = ANY(${refs})`;
        otherEvent = src.length > 0 && !src.some((r) => r.run_id === guest.run_id);
      }
    }
    if (otherEvent) {
      await s`INSERT INTO emails (run_id, direction, kind, from_addr, subject, body, message_id)
        VALUES (${null}, 'in', 'other_event', ${m.from}, ${m.subject}, ${m.text.slice(0, 2000)}, ${m.messageId}) ON CONFLICT DO NOTHING`;
      continue;
    }
    // Ignore mail that arrived before this guest was invited (e.g. an old thread).
    if (guest.invited_at && m.date.getTime() < new Date(guest.invited_at).getTime() - 5 * 60_000) continue; // allow small clock differences
    // Replies sent after the RSVP window closed don't count.
    if (m.date.getTime() > new Date(guest.r_closes_at).getTime() + 30_000) continue;
    const ins: any[] = await s`INSERT INTO emails (run_id, guest_pk, direction, kind, from_addr, subject, body, message_id)
      VALUES (${guest.run_id}, ${guest.id}, 'in', 'reply', ${m.from}, ${m.subject}, ${m.text.slice(0, 5000)}, ${m.messageId})
      ON CONFLICT DO NOTHING RETURNING id`;
    if (!ins.length) continue;
    const [run] = await s`SELECT * FROM runs WHERE id = ${guest.run_id}`;
    const [fresh] = await s`SELECT * FROM guests WHERE id = ${guest.id}`;
    const res = await handleReply(run, fresh, m.text);
    await s`UPDATE emails SET meta = ${JSON.stringify(res)}::jsonb WHERE id = ${ins[0].id}`;
    handled++;
  }
  return handled;
}

// ---------------------------------------------------------------- reminders
async function sendReminders(deadline: number) {
  const s = sql();
  const due: any[] = await s`SELECT g.*, r.id AS rid FROM guests g JOIN runs r ON r.id = g.run_id
    WHERE r.status IN ('sending', 'open') AND r.closes_at > now()
      AND g.state = 'awaiting' AND g.reminders_sent < ${MAX_REMINDERS}
      AND g.last_sent_at + make_interval(secs => (r.reminder_gap_minutes * 60)::float8) <= now()
    ORDER BY g.last_sent_at`;
  let sent = 0;
  const runs = new Map<string, Run>();
  for (const g of due) {
    if (Date.now() > deadline) break;
    if (!runs.has(g.rid)) runs.set(g.rid, (await s`SELECT * FROM runs WHERE id = ${g.rid}`)[0]);
    const run = runs.get(g.rid);
    const n = g.reminders_sent + 1;
    // Claim the reminder first so a parallel tick can't send it twice.
    const claimed: any[] = await s`UPDATE guests SET reminders_sent = ${n}, last_sent_at = now() WHERE id = ${g.id} AND reminders_sent = ${g.reminders_sent} AND state = 'awaiting' RETURNING id`;
    if (!claimed.length) continue;
    try { await deliver(run, g, `reminder_${n}`, g.email, T.reminder(ctxOf(run, g), n), g.first_message_id); sent++; }
    catch (e) { await logError(run.id, g.id, `reminder_${n}`, e); }
  }
  return sent;
}

// ---------------------------------------------------------------- closing
export async function finalizeRun(run: Run): Promise<void> {
  const s = sql();
  const guests: GuestRow[] = await s`SELECT * FROM guests WHERE run_id = ${run.id} ORDER BY row_no`;
  const records: GuestRecord[] = guests.map((g) => ({
    guest_id: g.guest_id, name: g.name, vip: g.vip, row_no: g.row_no, state: g.state,
    party_size: g.party_size, reply_order: g.reply_order === null ? null : Number(g.reply_order), dietary: g.dietary || [],
  }));
  const a = allocate(records, run.venue_capacity);
  const report = formatFinalReport(run.event_id, run.event_name, run.venue_capacity, a);

  const byId = new Map(a.lines.map((l) => [l.guest_id, l]));
  await s`UPDATE guests AS g SET final_status = v.st, final_seats = v.seats
    FROM unnest(${guests.map((g) => g.id)}::int[], ${guests.map((g) => byId.get(g.guest_id)!.status)}::text[], ${guests.map((g) => byId.get(g.guest_id)!.seats)}::int[]) AS v(id, st, seats)
    WHERE g.id = v.id`;
  await s`UPDATE runs SET status = 'closing', closed_at = COALESCE(closed_at, now()), headcount = ${a.headcount}, dietary = ${JSON.stringify(a.dietary)}::jsonb, final_report = ${report} WHERE id = ${run.id}`;

  // Host emails: escalations first (straight away), then the one Final headcount email.
  const sentKinds: any[] = await s`SELECT kind, guest_pk FROM emails WHERE run_id = ${run.id} AND direction = 'out' AND kind IN ('escalation', 'final_headcount')`;
  for (const gid of a.escalations) {
    const g = guests.find((x) => x.guest_id === gid)!;
    if (sentKinds.some((k) => k.kind === 'escalation' && k.guest_pk === g.id)) continue;
    await deliver(run, g, 'escalation', run.host_email, T.escalation(ctxOf(run), gid, g.name, g.email));
  }
  if (!sentKinds.some((k) => k.kind === 'final_headcount')) {
    await deliver(run, null, 'final_headcount', run.host_email, T.finalHeadcount(ctxOf(run), report));
  }
  // Optional copy for the caterer: only when the roster gave a caterer_email. The caterer only receives the number.
  if (run.caterer_email && run.caterer_email.toLowerCase() !== String(run.host_email).toLowerCase()) {
    const done: any[] = await s`SELECT 1 FROM emails WHERE run_id = ${run.id} AND direction = 'out' AND kind = 'final_headcount_caterer' LIMIT 1`;
    if (!done.length) await deliver(run, null, 'final_headcount_caterer', run.caterer_email, T.finalHeadcount(ctxOf(run), report));
  }
  await s`UPDATE runs SET status = 'closed', host_notified = true WHERE id = ${run.id}`;
}

async function closeDueRuns(deadline: number) {
  const s = sql();
  const due: Run[] = await s`SELECT * FROM runs WHERE status IN ('sending', 'open', 'closing') AND closes_at <= now() ORDER BY closes_at`;
  for (const run of due) {
    if (Date.now() > deadline) break;
    try { await finalizeRun(run); } catch (e) { await logError(run.id, null, 'finalize', e); }
  }
  return due.length;
}

async function sendFinalNotices(deadline: number) {
  const s = sql();
  const rows: any[] = await s`SELECT g.*, g.run_id AS rid FROM guests g JOIN runs r ON r.id = g.run_id
    WHERE r.status = 'closed' AND g.final_notice_sent = false AND g.final_status IN ('ATTENDING', 'WAITLISTED') AND g.state NOT IN ('declined', 'opted_out')
    ORDER BY r.closed_at, g.row_no LIMIT 200`;
  const runs = new Map<string, Run>();
  for (const g of rows) {
    if (Date.now() > deadline) break;
    if (!runs.has(g.rid)) runs.set(g.rid, (await s`SELECT * FROM runs WHERE id = ${g.rid}`)[0]);
    const run = runs.get(g.rid);
    const claimed: any[] = await s`UPDATE guests SET final_notice_sent = true WHERE id = ${g.id} AND final_notice_sent = false RETURNING id`;
    if (!claimed.length) continue;
    const mail = g.final_status === 'ATTENDING' ? T.confirmed(ctxOf(run, g), g.final_seats) : T.waitlisted(ctxOf(run, g));
    try { await deliver(run, g, g.final_status === 'ATTENDING' ? 'confirmed' : 'waitlisted', g.email, mail, g.first_message_id); }
    catch (e) { await logError(run.id, g.id, 'final_notice', e); }
  }
}

// ---------------------------------------------------------------- tick
export async function tick(budgetMs = 45_000) {
  const started = Date.now();
  const deadline = started + budgetMs;
  if (!dbConfigured()) return { ok: false, reason: 'DATABASE_URL not set' };
  await ensureSchema();
  if (!(await tryLock('tick', Math.ceil(budgetMs / 1000) + 15))) return { ok: true, skipped: 'another tick is running' };
  const out: any = { ok: true };
  try {
    const sending: Run[] = await sql()`SELECT * FROM runs WHERE status = 'sending' AND closes_at > now()`;
    out.invites = 0;
    for (const run of sending) out.invites += await sendInvites(run, deadline);
    if (gmailConfigured()) {
      try { out.replies = await processInbox(deadline); } catch (e) { out.inboxError = (e as Error).message; console.error("inbox read failed:", out.inboxError); }
    }
    out.reminders = await sendReminders(deadline);
    out.closed = await closeDueRuns(deadline + 10_000);
    await sendFinalNotices(deadline + 10_000);
  } finally {
    await unlock('tick');
  }
  out.ms = Date.now() - started;
  return out;
}

// ---------------------------------------------------------------- views
export async function getRunView(id: string) {
  await ensureSchema();
  const s = sql();
  const [run] = await s`SELECT * FROM runs WHERE id = ${id}`;
  if (!run) return null;
  const guests = await s`SELECT id, row_no, guest_id, name, email, vip, state, party_size, dietary, reply_order, last_reply, last_reply_at, last_summary,
      invited_at, reminders_sent, clarification_sent, final_status, final_seats FROM guests WHERE run_id = ${id} ORDER BY row_no`;
  const emails = await s`SELECT e.id, e.direction, e.kind, e.to_addr, e.from_addr, e.subject, e.body, e.meta, e.created_at, g.guest_id
      FROM emails e LEFT JOIN guests g ON g.id = e.guest_pk WHERE e.run_id = ${id} ORDER BY e.created_at DESC, e.id DESC LIMIT 300`;
  return { run, guests, emails };
}

export async function listRuns(limit = 15) {
  await ensureSchema();
  return sql()`SELECT r.id, r.event_id, r.event_name, r.status, r.venue_capacity, r.headcount, r.created_at, r.closes_at,
      (SELECT count(*)::int FROM guests g WHERE g.run_id = r.id) AS guests
    FROM runs r ORDER BY r.created_at DESC LIMIT ${limit}`;
}

/** Demo helper: run a typed reply through exactly the same pipeline as an emailed one. */
export async function simulateReply(runId: string, guestId: string, text: string) {
  await ensureSchema();
  const s = sql();
  const [run] = await s`SELECT * FROM runs WHERE id = ${runId}`;
  if (!run) throw new Error('Event not found');
  if (!['sending', 'open'].includes(run.status) || new Date(run.closes_at).getTime() <= Date.now()) throw new Error('RSVPs for this event are closed');
  const [guest] = await s`SELECT * FROM guests WHERE run_id = ${runId} AND guest_id = ${guestId}`;
  if (!guest) throw new Error(`Guest ${guestId} not found`);
  const [ins] = await s`INSERT INTO emails (run_id, guest_pk, direction, kind, from_addr, subject, body, message_id)
    VALUES (${runId}, ${guest.id}, 'in', 'reply_simulated', ${guest.email}, ${'Re: [' + run.event_id + '] (typed in dashboard)'}, ${text}, ${'sim-' + randomUUID()}) RETURNING id`;
  const res = await handleReply(run, guest, text);
  await s`UPDATE emails SET meta = ${JSON.stringify(res)}::jsonb WHERE id = ${ins.id}`;
  return res;
}

export async function closeNow(runId: string) {
  await ensureSchema();
  await sql()`UPDATE runs SET closes_at = now() WHERE id = ${runId} AND status IN ('sending', 'open')`;
  return tick(40_000);
}
