// Self-scheduling heartbeat: while any event is still collecting RSVPs (or has emails left to send),
// the app calls its own /api/tick?heartbeat=1 about once a minute. It stops by itself when nothing is pending,
// so reminders and the final headcount go out on time without an external cron service.
//
// Each beat runs inside ONE background task (no nested background tasks):
//   respond at once -> tick -> wait until ~55 s after the beat started -> call the next beat.
import { after } from 'next/server';
import { sql, ensureSchema, dbConfigured } from './db';
import { tick } from './engine';

const BEAT_MS = 55_000;
const CLAIM_SECONDS = 150; // a chain that hasn't renewed for this long is considered dead and can be restarted

export async function hasPendingWork(): Promise<boolean> {
  if (!dbConfigured()) return false;
  await ensureSchema();
  const [r] = await sql()`SELECT
      EXISTS (SELECT 1 FROM runs WHERE status IN ('sending', 'open', 'closing')) OR
      EXISTS (SELECT 1 FROM guests g JOIN runs r ON r.id = g.run_id
              WHERE r.status = 'closed' AND g.final_notice_sent = false AND g.final_status IN ('ATTENDING', 'WAITLISTED')
                AND g.state NOT IN ('declined', 'opted_out')) AS pending`;
  return !!r?.pending;
}

async function claim(renew: boolean): Promise<boolean> {
  const s = sql();
  const rows = renew
    ? await s`INSERT INTO locks (name, until) VALUES ('heartbeat', now() + make_interval(secs => ${CLAIM_SECONDS}))
        ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until RETURNING name`
    : await s`INSERT INTO locks (name, until) VALUES ('heartbeat', now() + make_interval(secs => ${CLAIM_SECONDS}))
        ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until WHERE locks.until < now() RETURNING name`;
  return rows.length > 0;
}

async function callNextBeat(origin: string) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20_000);
    const r = await fetch(`${origin}/api/tick?heartbeat=1`, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) console.error('next heartbeat returned HTTP', r.status);
  } catch (e) {
    console.error('next heartbeat call failed:', (e as Error).message);
  }
}

/** Called from ordinary requests (upload, status, events list, cron): starts a chain if none is alive. */
export async function ensureHeartbeat(origin: string) {
  try {
    if (!(await hasPendingWork())) return;
    if (!(await claim(false))) return; // a chain is already alive
    after(() => callNextBeat(origin));
  } catch (e) {
    console.error('ensureHeartbeat failed:', (e as Error).message);
  }
}

/** Body of one heartbeat. Runs in the background after the heartbeat request has been answered. */
export function runBeat(origin: string) {
  const started = Date.now();
  after(async () => {
    try { await tick(40_000); } catch (e) { console.error('tick failed:', (e as Error).message); }
    try {
      if (!(await hasPendingWork())) return; // nothing left: let the chain end
      await claim(true);
      const waitMs = Math.max(2_000, BEAT_MS - (Date.now() - started));
      await new Promise((r) => setTimeout(r, waitMs));
      await callNextBeat(origin);
    } catch (e) {
      console.error('heartbeat scheduling failed:', (e as Error).message);
    }
  });
}
