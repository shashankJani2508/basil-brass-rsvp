// Self-scheduling heartbeat: while any event is still collecting RSVPs (or has emails left to send),
// the app calls its own /api/tick about once a minute. It stops by itself when nothing is pending,
// so reminders and the final headcount go out on time without an external cron service.
import { after } from 'next/server';
import { sql, ensureSchema, dbConfigured } from './db';

const GAP_MS = 55_000;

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

/** Claims the heartbeat slot. `renew` is used by the running chain itself to extend its claim. */
async function claim(renew: boolean): Promise<boolean> {
  const s = sql();
  if (renew) {
    await s`INSERT INTO locks (name, until) VALUES ('heartbeat', now() + interval '150 seconds')
      ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until`;
    return true;
  }
  const rows = await s`INSERT INTO locks (name, until) VALUES ('heartbeat', now() + interval '150 seconds')
    ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until WHERE locks.until < now() RETURNING name`;
  return rows.length > 0;
}

/**
 * Schedules the next heartbeat (after the current response is sent).
 * Without `renew`, it only starts a chain if none is already alive.
 */
export async function scheduleHeartbeat(origin: string, renew = false) {
  try {
    if (!(await hasPendingWork())) return;
    if (!(await claim(renew))) return;
    const startedAt = Date.now();
    after(async () => {
      const waitMs = Math.max(5_000, GAP_MS - (Date.now() - startedAt));
      await new Promise((r) => setTimeout(r, waitMs));
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15_000);
        await fetch(`${origin}/api/tick?heartbeat=1`, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
      } catch (e) {
        console.error('heartbeat call failed:', (e as Error).message);
      }
    });
  } catch (e) {
    console.error('scheduleHeartbeat failed:', (e as Error).message);
  }
}
