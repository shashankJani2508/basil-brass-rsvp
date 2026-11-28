'use client';
import { useRef, useState } from 'react';

type Result =
  | { ok: true; message: string; run_id: string; event_id: string; guests: number; invites_sent: number; closes_at: string; warnings: string[]; status_url: string }
  | { ok: false; errors: string[]; message: string; event_id?: string | null; host_notified?: boolean; warnings?: string[]; status_url?: string | null };

export default function UploadPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | any>(null);

  function pick(f: File | null | undefined) {
    setRes(null);
    setFile(f || null);
  }

  async function submit() {
    if (!file) {
      setRes({ ok: false, errors: ['Please choose the filled-in .xlsx roster first.'], message: '' });
      return;
    }
    setBusy(true);
    setRes(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/events', { method: 'POST', body: fd });
      const data = await r.json().catch(() => ({ ok: false, errors: [`The server returned an unexpected response (HTTP ${r.status}).`] }));
      setRes(data);
      if (data.ok) setFile(null);
    } catch {
      setRes({ ok: false, errors: ['Could not reach the server. Check your connection and try again.'], message: '' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" id="upload">
      <h2>Upload the guest list</h2>
      <p className="sub">One .xlsx file per event, with a <b>Guests</b> sheet and an <b>Event</b> sheet.</p>

      <div
        className={`drop ${over ? 'over' : ''}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click(); }}
        aria-label="Choose the roster file"
      >
        <div className="icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4" /><path d="m6 10 6-6 6 6" /><path d="M4 20h16" /></svg>
        </div>
        <strong>Drop the roster here or click to browse</strong>
        <span>Excel workbook (.xlsx), up to 5 MB</span>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      {file && (
        <div className="file-pill">
          <span>📄 {file.name} <span className="muted small">({Math.max(1, Math.round(file.size / 1024))} KB)</span></span>
          <button className="btn btn-ghost btn-sm" onClick={() => pick(null)}>Remove</button>
        </div>
      )}

      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn btn-primary" onClick={submit} disabled={busy} style={{ flex: 1 }}>
          {busy ? (<><span className="dot pulse" /> Checking file and sending invitations…</>) : 'Start RSVPs'}
        </button>
        <a className="btn btn-ghost" href="/BasilBrass_Input_Template.xlsx" download>Download template</a>
      </div>

      {res && res.ok && (
        <div className="alert alert-ok">
          <h3>✓ RSVPs started for {res.event_id}</h3>
          <div>{res.invites_sent} of {res.guests} invitations sent. RSVPs close at {new Date(res.closes_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST, and then the host gets the final headcount by email.</div>
          {res.warnings?.length > 0 && <ul>{res.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div style={{ marginTop: 10 }}><a className="btn btn-primary btn-sm" href={`/events/${res.run_id}`}>Open live dashboard →</a></div>
        </div>
      )}

      {res && !res.ok && (
        <div className="alert alert-error" role="alert">
          <h3>✕ The file can't be used. Nothing was sent to guests.</h3>
          <ul>{res.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          {'host_notified' in res && res.host_notified && <div style={{ marginTop: 8 }}>The host has been emailed this list of problems.</div>}
          {res.warnings && res.warnings.length > 0 && <div style={{ marginTop: 8 }} className="small">Also noted: {res.warnings.join(' ')}</div>}
        </div>
      )}
    </div>
  );
}
