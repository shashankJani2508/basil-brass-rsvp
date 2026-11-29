import { neon } from '@neondatabase/serverless';

let _sql: ReturnType<typeof neon> | null = null;
let schemaReady: Promise<void> | null = null;

export function dbConfigured() {
  return !!process.env.DATABASE_URL;
}

export function sql() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set: connect a Neon database in Vercel.');
  if (!_sql) _sql = neon(process.env.DATABASE_URL);
  return _sql as any;
}

/** Creates tables on first use, so no separate migration step is needed. */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const s = sql();
      await s`CREATE TABLE IF NOT EXISTS runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id text NOT NULL,
        event_name text,
        venue_capacity int,
        host_email text,
        reminder_gap_minutes numeric,
        rsvp_window_minutes numeric,
        status text NOT NULL,
        errors jsonb NOT NULL DEFAULT '[]',
        warnings jsonb NOT NULL DEFAULT '[]',
        file_name text,
        created_at timestamptz NOT NULL DEFAULT now(),
        first_email_at timestamptz,
        closes_at timestamptz,
        closed_at timestamptz,
        headcount int,
        dietary jsonb,
        final_report text,
        host_notified boolean NOT NULL DEFAULT false
      )`;
      await s`CREATE TABLE IF NOT EXISTS guests (
        id serial PRIMARY KEY,
        run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        row_no int NOT NULL,
        guest_id text NOT NULL,
        name text,
        email text NOT NULL,
        vip boolean NOT NULL DEFAULT false,
        state text NOT NULL DEFAULT 'queued',
        party_size int NOT NULL DEFAULT 0,
        dietary jsonb NOT NULL DEFAULT '[]',
        reply_order bigint,
        last_reply text,
        last_reply_at timestamptz,
        last_summary text,
        invited_at timestamptz,
        last_sent_at timestamptz,
        reminders_sent int NOT NULL DEFAULT 0,
        clarification_sent boolean NOT NULL DEFAULT false,
        final_status text,
        final_seats int,
        final_notice_sent boolean NOT NULL DEFAULT false,
        first_message_id text
      )`;
      await s`ALTER TABLE runs ADD COLUMN IF NOT EXISTS caterer_email text`;
      await s`CREATE INDEX IF NOT EXISTS guests_run_idx ON guests(run_id)`;
      await s`CREATE INDEX IF NOT EXISTS guests_email_idx ON guests(lower(email))`;
      await s`CREATE TABLE IF NOT EXISTS emails (
        id serial PRIMARY KEY,
        run_id uuid REFERENCES runs(id) ON DELETE CASCADE,
        guest_pk int,
        direction text NOT NULL,
        kind text NOT NULL,
        to_addr text,
        from_addr text,
        subject text,
        body text,
        message_id text,
        meta jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      )`;
      await s`CREATE INDEX IF NOT EXISTS emails_run_idx ON emails(run_id)`;
      await s`CREATE UNIQUE INDEX IF NOT EXISTS emails_in_msgid ON emails(message_id) WHERE direction = 'in'`;
      await s`CREATE TABLE IF NOT EXISTS locks (name text PRIMARY KEY, until timestamptz NOT NULL)`;
      await s`CREATE SEQUENCE IF NOT EXISTS reply_order_seq`;
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

/** A lock row so overlapping ticks (cron + page polling) never send the same email twice. */
export async function tryLock(name: string, seconds: number): Promise<boolean> {
  const s = sql();
  const rows = await s`
    INSERT INTO locks (name, until) VALUES (${name}, now() + make_interval(secs => ${seconds}))
    ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until
    WHERE locks.until < now()
    RETURNING name`;
  return rows.length > 0;
}

export async function unlock(name: string) {
  await sql()`UPDATE locks SET until = now() - interval '1 second' WHERE name = ${name}`;
}
