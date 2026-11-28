'use client';
import { useEffect, useState } from 'react';
import { StatusBadge } from './ui';

export default function RecentEvents() {
  const [events, setEvents] = useState<any[] | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/events', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => { if (alive) { if (d.ok) setEvents(d.events); else setErr(d.errors?.[0] || 'Could not load events'); } })
        .catch(() => alive && setErr('Could not load events'));
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (err) return <div className="empty">{err}</div>;
  if (!events) return <div className="skeleton" style={{ height: 120 }} />;
  if (!events.length) return <div className="table-wrap"><div className="empty">No events yet. Upload a guest list above to start.</div></div>;

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Event</th><th>Status</th><th>Guests</th><th>Headcount / capacity</th><th>Uploaded</th><th></th></tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <td><b>{e.event_id}</b><div className="muted small">{e.event_name}</div></td>
              <td><StatusBadge status={e.status} /></td>
              <td>{e.guests}</td>
              <td>{e.headcount ?? '-'} / {e.venue_capacity ?? '-'}</td>
              <td className="small muted">{new Date(e.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</td>
              <td><a href={`/events/${e.id}`}>Open →</a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
