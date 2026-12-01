'use client';
import { useCallback, useEffect, useState } from 'react';
import { StatusBadge, GuestStateBadge } from '../../ui';

const fmt = (d?: string | null) =>
  d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : '-';

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function Countdown({ to }: { to: string }) {
  const now = useNow();
  const left = Math.max(0, new Date(to).getTime() - now);
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  return <span className="mono">{left === 0 ? 'closing…' : `${m}m ${String(s).padStart(2, '0')}s`}</span>;
}

const KIND_LABEL: Record<string, string> = {
  invite: 'Invitation', reminder_1: 'Reminder 1', reminder_2: 'Reminder 2', clarify: 'Clarifying email', ack: 'RSVP acknowledged',
  confirmed: 'Seat confirmed', waitlisted: 'Waitlist notice', final_headcount: 'Final headcount → host', final_headcount_caterer: 'Final headcount copy → caterer', escalation: 'VIP escalation → host',
  host_started: 'Start notice → host', invalid_file: 'File problem → host', reply: 'Guest reply (email)', reply_simulated: 'Guest reply (typed in dashboard)', unmatched: 'Email about this event from an unknown sender (not counted)',
};

export default function EventDashboard({ id }: { id: string }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [simGuest, setSimGuest] = useState('');
  const [simText, setSimText] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (tick = true) => {
    try {
      const r = await fetch(`/api/events/${id}${tick ? '' : '?tick=0'}`, { cache: 'no-store' });
      const d = await r.json();
      if (!d.ok) setErr(d.errors?.[0] || 'Could not load this event.');
      else { setData(d); setErr(''); }
    } catch { setErr('Could not reach the server.'); }
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(() => load(), 20000);
    return () => clearInterval(t);
  }, [load]);

  async function act(action: string, extra: any = {}) {
    setBusy(action); setMsg(null);
    try {
      const r = await fetch(`/api/events/${id}/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
      const d = await r.json();
      if (!d.ok) setMsg({ ok: false, text: d.errors?.[0] || 'Action failed' });
      else if (action === 'simulate') { setMsg({ ok: true, text: `Reply understood as "${d.result.intent}" (${d.result.source === 'gemini' ? 'Gemini' : 'rules'}): ${d.result.summary || ''}` }); setSimText(''); }
      else if (action === 'tick') setMsg({ ok: true, text: `Checked: ${d.result.replies ?? 0} new repl${d.result.replies === 1 ? 'y' : 'ies'}, ${d.result.reminders ?? 0} reminder(s) sent.${d.result.inboxError ? ' Inbox error: ' + d.result.inboxError : ''}${d.result.skipped ? ' (' + d.result.skipped + ')' : ''}` });
      else setMsg({ ok: true, text: 'RSVPs closed. Final headcount sent to the host.' });
      await load(false);
    } catch { setMsg({ ok: false, text: 'Could not reach the server.' }); }
    setBusy('');
  }

  if (err && !data) return <main className="wrap"><div className="alert alert-error" style={{ marginTop: 40 }}><h3>{err}</h3><a href="/">← Back to upload</a></div></main>;
  if (!data) return <main className="wrap"><div className="skeleton" style={{ height: 90, marginTop: 40 }} /><div className="skeleton" style={{ height: 300, marginTop: 18 }} /></main>;

  const g: any[] = data.guests || [];
  const live = ['sending', 'open'].includes(data.status);
  const closed = data.status === 'closed' || data.status === 'closing';
  const count = (f: (x: any) => boolean) => g.filter(f).length;
  const seatsWanted = g.filter((x) => x.state === 'attending').reduce((s, x) => s + x.party_size, 0);
  const seats = closed ? (data.headcount ?? 0) : seatsWanted;
  const cap = data.venue_capacity || 0;
  const reminders = g.reduce((s, x) => s + (x.reminders_sent || 0), 0);
  const emailsOut = (data.emails || []).filter((e: any) => e.direction === 'out').length;

  return (
    <main className="wrap">
      <div className="dash-head">
        <div>
          <div className="row"><a href="/" className="small">← All events</a><span className="badge b-brass mono">[{data.event_id}]</span><StatusBadge status={data.status} /></div>
          <h1>{data.event_name || data.event_id}</h1>
          <div className="muted small">
            Host: {data.host_email || '-'} · Uploaded {fmt(data.created_at)} · Reminder gap {data.reminder_gap_minutes ?? '-'} min · RSVP window {data.rsvp_window_minutes ?? '-'} min
          </div>
        </div>
        {live && data.closes_at && (
          <div className="card" style={{ padding: '12px 16px' }}>
            <div className="small muted">RSVPs close in</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}><Countdown to={data.closes_at} /></div>
            <div className="small muted">{fmt(data.closes_at)}</div>
          </div>
        )}
        {closed && <div className="card" style={{ padding: '12px 16px' }}><div className="small muted">Closed</div><div style={{ fontWeight: 600 }}>{fmt(data.closed_at)}</div></div>}
      </div>

      {data.status === 'rejected' && (
        <div className="alert alert-error">
          <h3>✕ This file was rejected. Nothing was sent to guests.</h3>
          <ul>{(data.errors || []).map((e: string) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {(data.warnings || []).length > 0 && <div className="alert alert-warn"><b>Notes on the file:</b><ul>{data.warnings.map((w: string) => <li key={w}>{w}</li>)}</ul></div>}

      {data.status !== 'rejected' && (
        <>
          <div className="kpis" style={{ marginTop: 14 }}>
            <div className="kpi">
              <div className="label">{closed ? 'Final headcount' : 'Seats requested'}</div>
              <div className="value">{seats}<small> / {cap}</small></div>
              <div className="bar"><div style={{ width: `${cap ? Math.min(100, (seats / cap) * 100) : 0}%`, background: seats > cap ? 'var(--brass)' : undefined }} /></div>
            </div>
            <div className="kpi"><div className="label">Attending</div><div className="value">{closed ? count((x) => x.final_status === 'ATTENDING') : count((x) => x.state === 'attending')}</div></div>
            <div className="kpi"><div className="label">Declined / out</div><div className="value">{closed ? count((x) => x.final_status === 'DECLINED') : count((x) => ['declined', 'opted_out', 'unclear'].includes(x.state))}</div></div>
            <div className="kpi"><div className="label">{closed ? 'Waitlisted' : 'Awaiting reply'}</div><div className="value">{closed ? count((x) => x.final_status === 'WAITLISTED') : count((x) => ['queued', 'awaiting', 'clarifying'].includes(x.state))}</div></div>
            <div className="kpi"><div className="label">Emails sent</div><div className="value">{emailsOut}<small> · {reminders} reminders</small></div></div>
          </div>

          <div className="grid-main">
            <div className="stack">
              {closed && data.final_report && (
                <div className="card">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div><h2>Final headcount</h2><p className="sub" style={{ margin: 0 }}>Emailed to {data.host_email} as “[{data.event_id}] Final headcount”</p></div>
                    <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(data.final_report); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy'}</button>
                  </div>
                  <div className="mail" style={{ marginTop: 12 }}><pre className="report mono">{data.final_report}</pre></div>
                </div>
              )}

              <div>
                <div className="section-title" style={{ marginBottom: 10 }}><h2 style={{ fontSize: 22 }}>Guests</h2><span className="small muted">{g.length} on the list · refreshes every 20s</span></div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>ID</th><th>Guest</th><th>Status</th><th>Seats</th><th>Dietary</th><th>Reminders</th><th>Latest reply</th></tr></thead>
                    <tbody>
                      {g.map((x) => (
                        <tr key={x.id}>
                          <td className="mono">{x.guest_id}</td>
                          <td>{x.name || <span className="muted">-</span>} {x.vip && <span className="badge b-brass">VIP</span>}<div className="small muted">{x.email}</div></td>
                          <td><GuestStateBadge state={x.state} final={x.final_status} /></td>
                          <td>{closed ? x.final_seats : x.state === 'attending' ? x.party_size : 0}</td>
                          <td className="small">{(x.dietary || []).map((d: any) => `${d.requirement}${d.people > 1 ? ' ×' + d.people : ''}`).join(', ') || <span className="muted">-</span>}</td>
                          <td>{x.reminders_sent}{x.clarification_sent ? <div className="small muted">+ clarified</div> : null}</td>
                          <td><div className="reply">{x.last_summary ? <b style={{ color: 'var(--ink)' }}>{x.last_summary}</b> : null}{x.last_reply ? <div>“{x.last_reply.slice(0, 140)}{x.last_reply.length > 140 ? '…' : ''}”</div> : <span>-</span>}</div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="stack">
              {live && (
                <div className="card">
                  <h2>Controls</h2>
                  <p className="sub">The engine runs automatically every minute. These buttons just run it now.</p>
                  <div className="row">
                    <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => act('tick')}>{busy === 'tick' ? 'Checking…' : 'Check inbox now'}</button>
                    <button className="btn btn-danger btn-sm" disabled={!!busy} onClick={() => { if (confirm('Close RSVPs now and email the final headcount to the host?')) act('close'); }}>{busy === 'close' ? 'Closing…' : 'Close RSVPs now'}</button>
                  </div>
                  <label className="f" htmlFor="sg">Type a guest's reply (demo)</label>
                  <select id="sg" value={simGuest} onChange={(e) => setSimGuest(e.target.value)}>
                    <option value="">Choose guest…</option>
                    {g.filter((x) => !['opted_out'].includes(x.state)).map((x) => <option key={x.id} value={x.guest_id}>{x.guest_id} · {x.name}{x.vip ? ' (VIP)' : ''}</option>)}
                  </select>
                  <textarea style={{ marginTop: 8 }} placeholder='e.g. "Yes! Will bring my wife, she is vegetarian."' value={simText} onChange={(e) => setSimText(e.target.value)} />
                  <button className="btn btn-ghost btn-sm full" style={{ marginTop: 8 }} disabled={!!busy || !simGuest || !simText.trim()} onClick={() => act('simulate', { guest_id: simGuest, text: simText })}>{busy === 'simulate' ? 'Reading reply with Gemini…' : 'Process reply'}</button>
                  <p className="small muted" style={{ marginBottom: 0 }}>Goes through exactly the same AI reading as a reply that arrives by email.</p>
                  {msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`}>{msg.text}</div>}
                </div>
              )}

              <div className="card">
                <h2>Activity</h2>
                <p className="sub">Every email sent and received for this event, newest first.</p>
                {(data.emails || []).length === 0 ? <div className="empty">No activity yet.</div> : (
                  <ul className="timeline">
                    {data.emails.map((e: any) => (
                      <li key={e.id}>
                        <div className={`tl-icon ${e.direction === 'in' ? 'tl-in' : e.direction === 'error' ? 'tl-err' : 'tl-out'}`}>{e.direction === 'in' ? '↓' : e.direction === 'error' ? '!' : '↑'}</div>
                        <div>
                          <div className="small muted">{KIND_LABEL[e.kind] || e.kind}{e.guest_id ? ` · ${e.guest_id}` : ''} · {fmt(e.created_at)}</div>
                          {e.direction === 'error' ? <div style={{ color: 'var(--red)' }}>Send failed: {e.body}</div> : <div className="subj">{e.subject}</div>}
                          {e.direction === 'out' && <div className="small muted">to {e.to_addr}</div>}
                          {e.direction === 'in' && e.meta && <div className="small"><span className="badge b-blue">{e.meta.intent}</span> <span className="muted">{e.meta.summary} · read by {e.meta.source === 'gemini' ? 'Gemini' : 'rules'}</span></div>}
                          {e.direction !== 'error' && e.body && <details><summary>Show message</summary><pre>{e.body}</pre></details>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
