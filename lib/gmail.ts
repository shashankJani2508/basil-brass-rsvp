// Gmail connection: SMTP to send, IMAP to read guest replies. Uses a Gmail App Password,
// so it works from any server (Vercel or local) without owning a domain.
import nodemailer from 'nodemailer';

export function gmailConfigured() {
  return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

const user = () => (process.env.GMAIL_USER || '').trim();
const pass = () => (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
const fromName = () => process.env.MAIL_FROM_NAME || 'Basil & Brass Events';

let transport: any = null;
function getTransport() {
  if (!gmailConfigured()) throw new Error('Gmail is not configured: set GMAIL_USER and GMAIL_APP_PASSWORD.');
  if (!transport) {
    transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      pool: true,
      maxConnections: 3,
      auth: { user: user(), pass: pass() },
    });
  }
  return transport;
}

export type OutMail = { to: string; subject: string; text: string; inReplyTo?: string | null };

export async function sendMail(m: OutMail): Promise<{ messageId: string }> {
  const info = await getTransport().sendMail({
    from: { name: fromName(), address: user() },
    replyTo: user(),
    to: m.to,
    subject: m.subject,
    text: m.text,
    ...(m.inReplyTo ? { inReplyTo: m.inReplyTo, references: [m.inReplyTo] } : {}),
  });
  return { messageId: info.messageId };
}

export type InMail = {
  messageId: string;
  from: string;
  subject: string;
  text: string;
  inReplyTo: string | null;
  references: string[];
  date: Date;
};

/**
 * Reads messages since `since` from the Inbox (and Spam, in case a reply was filtered there)
 * that `accept` (sender + subject) and that were not processed before (`isKnown`).
 */
export async function fetchReplies(
  since: Date,
  accept: (from: string, subject: string) => boolean,
  isKnown: (ids: string[]) => Promise<Set<string>>,
): Promise<InMail[]> {
  if (!gmailConfigured()) return [];
  const { ImapFlow } = await import('imapflow');
  const { simpleParser } = await import('mailparser');
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: user(), pass: pass() }, logger: false });
  const me = user().toLowerCase();
  const out: InMail[] = [];
  await client.connect();
  try {
    for (const box of ['INBOX', '[Gmail]/Spam']) {
      let lock: any;
      try { lock = await client.getMailboxLock(box); } catch { continue; }
      try {
        const day = new Date(since.getTime() - 24 * 3600 * 1000);
        const uids = (await client.search({ since: day }, { uid: true })) || [];
        if (!uids.length) continue;
        const candidates: { uid: number; messageId: string }[] = [];
        for await (const msg of client.fetch(uids, { envelope: true, uid: true }, { uid: true })) {
          const from = msg.envelope?.from?.[0]?.address?.toLowerCase() || '';
          const subject = msg.envelope?.subject || '';
          const mid = msg.envelope?.messageId || `${box}-uid-${msg.uid}`;
          if (!from || /^(mailer-daemon|postmaster)@/.test(from)) continue; // bounces (own sent mail is filtered by Message-ID)
          if (accept(from, subject)) candidates.push({ uid: msg.uid, messageId: mid });
        }
        if (!candidates.length) continue;
        const known = await isKnown(candidates.map((c) => c.messageId));
        for (const c of candidates.filter((x) => !known.has(x.messageId)).slice(0, 60)) {
          const msg = await client.fetchOne(String(c.uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;
          const parsed: any = await simpleParser(msg.source as Buffer);
          const refs = parsed.references ? (Array.isArray(parsed.references) ? parsed.references : [parsed.references]) : [];
          out.push({
            messageId: parsed.messageId || c.messageId,
            from: (parsed.from?.value?.[0]?.address || '').toLowerCase(),
            subject: parsed.subject || '',
            text: parsed.text || (parsed.html ? String(parsed.html).replace(/<[^>]+>/g, ' ') : ''),
            inReplyTo: parsed.inReplyTo || null,
            references: refs,
            date: parsed.date || new Date(),
          });
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }
  out.sort((a, b) => a.date.getTime() - b.date.getTime());
  return out;
}

/** Checks that the Gmail inbox can be opened over IMAP (the path used to read guest replies). */
export async function verifyInbox(): Promise<{ ok: boolean; messages?: number; error?: string }> {
  if (!gmailConfigured()) return { ok: false, error: 'Gmail not configured' };
  try {
    const { ImapFlow } = await import('imapflow');
    const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: user(), pass: pass() }, logger: false });
    await client.connect();
    try {
      const st: any = await client.status('INBOX', { messages: true });
      return { ok: true, messages: st?.messages };
    } finally {
      await client.logout().catch(() => {});
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function verifyGmail(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getTransport().verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Privacy-safe summary of recent inbox mail (sender domains and counts only), for diagnosing missed replies. */
export async function inboxSummary(hours = 6) {
  const { ImapFlow } = await import('imapflow');
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: user(), pass: pass() }, logger: false });
  const me = user().toLowerCase();
  const summary: any = {};
  await client.connect();
  try {
    for (const box of ['INBOX', '[Gmail]/Spam']) {
      let lock: any;
      try { lock = await client.getMailboxLock(box); } catch (e) { summary[box] = 'cannot open: ' + (e as Error).message; continue; }
      try {
        const since = new Date(Date.now() - hours * 3600 * 1000);
        const uids = (await client.search({ since }, { uid: true })) || [];
        const domains: Record<string, number> = {};
        let eventSubjects = 0, total = 0;
        if (uids.length) {
          for await (const msg of client.fetch(uids, { envelope: true, uid: true }, { uid: true })) {
            total++;
            const from = msg.envelope?.from?.[0]?.address?.toLowerCase() || '';
            const d = from === me ? '(this gmail)' : from.split('@')[1] || '(none)';
            domains[d] = (domains[d] || 0) + 1;
            if (/\[EV-/i.test(msg.envelope?.subject || '')) eventSubjects++;
          }
        }
        summary[box] = { total, with_event_id_in_subject: eventSubjects, sender_domains: domains };
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return summary;
}
