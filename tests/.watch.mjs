const id = process.argv[2]; const base = 'https://basil-brass-rsvp.vercel.app';
const seen = new Set(); const end = Date.now() + 11 * 60_000;
while (Date.now() < end) {
  try {
    const s = await (await fetch(`${base}/api/events/${id}?tick=0`)).json();
    for (const e of [...s.emails].reverse()) {
      if (seen.has(e.id)) continue; seen.add(e.id);
      const t = new Date(e.created_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });
      console.log(t, e.direction.toUpperCase(), e.kind, e.direction === 'in' ? `from=${e.from_addr} meta=${JSON.stringify(e.meta)} text=${JSON.stringify((e.body || '').slice(0, 80))}` : (e.subject || e.body));
    }
    const g = s.guests[0];
    if (s.status === 'closed') { console.log('CLOSED', g.guest_id, g.state, g.party_size, JSON.stringify(g.dietary), '\n' + s.final_report); break; }
  } catch (e) { console.log('poll error', e.message); }
  await new Promise((r) => setTimeout(r, 20_000));
}
