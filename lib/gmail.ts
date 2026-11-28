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
 * Reads inbox messages since `since` that come from one of `senders` and were not seen before.
 * `isKnown` filters out Message-IDs already processed.
 */
export async function fetchReplies(since: Date, senders: Set<string>, isKnown: (ids: string[]) => Promise<Set<string>>): Promise<InMail[]> {
  if (!gmailConfigured() || senders.size === 0) return [];
  const { ImapFlow } = await import('imapflow');
  const { simpleParser } = await import('mailparser');
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: user(), pass: pass() },
    logger: false,
  });
  const out: InMail[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const day = new Date(since.getTime() - 24 * 3600 * 1000);
      const uids = (await client.search({ since: day }, { uid: true })) || [];
      if (!uids.length) return out;
      const candidates: { uid: number; messageId: string }[] = [];
      for await (const msg of client.fetch(uids, { envelope: true, uid: true }, { uid: true })) {
        const from = msg.envelope?.from?.[0]?.address?.toLowerCase() || '';
        const mid = msg.envelope?.messageId || `uid-${msg.uid}`;
        if (from && senders.has(from)) candidates.push({ uid: msg.uid, messageId: mid });
      }
      if (!candidates.length) return out;
      const known = await isKnown(candidates.map((c) => c.messageId));
      const fresh = candidates.filter((c) => !known.has(c.messageId));
      for (const c of fresh.slice(0, 60)) {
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
  } finally {
    await client.logout().catch(() => {});
  }
  out.sort((a, b) => a.date.getTime() - b.date.getTime());
  return out;
}

export async function verifyGmail(): Promise<{ ok: boolean; error?: string }> {
  try {
    await getTransport().verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
