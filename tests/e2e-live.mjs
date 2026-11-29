// Live end-to-end test against the deployed app.
// Usage: node tests/e2e-live.mjs [baseUrl]
import ExcelJS from 'exceljs';

const BASE = process.argv[2] || 'https://basil-brass-rsvp.vercel.app';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const wb = new ExcelJS.Workbook();
const g = wb.addWorksheet('Guests');
[
  ['guest_id', 'name', 'email', 'vip'],
  ['G001', 'Asha VIP', 'asha.vip@example.com', 'Yes'],
  ['G002', 'Ravi Plusone', 'ravi@example.com', 'No'],
  ['G003', 'Silent Sam', 'sam@example.com', 'No'],
  ['G004', 'Vikram VIP Silent', 'vikram.vip@example.com', 'Yes'],
  ['G005', 'Maybe Meera', 'meera@example.com', 'No'],
  ['G006', 'Stop Sunil', 'sunil@example.com', 'No'],
  ['G007', 'Decline Divya', 'divya@example.com', 'No'],
  ['G008', 'Solo Sara', 'sara@example.com', 'No'],
].forEach((r) => g.addRow(r));
const e = wb.addWorksheet('Event');
e.addRow(['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes']);
e.addRow(['EV-TEST', 'E2E Test Dinner', 4, 'host@example.com', 1, 4]);
const buf = Buffer.from(await wb.xlsx.writeBuffer());

const fd = new FormData();
fd.append('file', new Blob([buf]), 'e2e.xlsx');
const up = await (await fetch(`${BASE}/api/events`, { method: 'POST', body: fd })).json();
log('UPLOAD', JSON.stringify({ ok: up.ok, invites_sent: up.invites_sent, guests: up.guests, errors: up.errors }));
if (!up.ok) process.exit(1);
const id = up.run_id;
log('dashboard:', up.status_url);

async function reply(guest_id, text) {
  const r = await (await fetch(`${BASE}/api/events/${id}/actions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'simulate', guest_id, text }) })).json();
  log('REPLY', guest_id, JSON.stringify(text), '->', r.ok ? `${r.result.intent} (${r.result.source}) ${r.result.summary}` : r.errors);
}

await reply('G002', 'Yes, coming with my wife. She is vegetarian.');
await reply('G008', 'Count me in, just me. Jain food please.');
await reply('G001', "Yes, I'll be there with two colleagues.");
await reply('G005', 'maybe, let me check');
await reply('G006', 'Please stop emailing me.');
await reply('G007', "Sorry, I can't make it.");
await reply('G005', 'still not sure, depends on work');
await reply('G007', 'Actually I can come after all!'); // declined guest: stays declined, gets no email

const closes = new Date(up.closes_at).getTime();
// No manual ticks: the app's own heartbeat must send reminders and close the window.
log('waiting for the window to close (no manual ticks)…');
await wait(Math.max(0, closes - Date.now()) + 150_000);

const s = await (await fetch(`${BASE}/api/events/${id}?tick=0`)).json();
log('STATUS', s.status, 'headcount', s.headcount);
console.log('\n' + (s.final_report || '(no report)') + '\n');

const out = s.emails.filter((m) => m.direction === 'out');
const count = (kind, gid) => out.filter((m) => m.kind === kind && (!gid || m.guest_id === gid)).length;
const errs = s.emails.filter((m) => m.direction === 'error');
const expectLines = ['G001 | ATTENDING | 3', 'G002 | WAITLISTED | 0', 'G003 | NO_REPLY | 0', 'G004 | NO_REPLY | 0', 'G005 | DECLINED | 0', 'G006 | DECLINED | 0', 'G007 | DECLINED | 0', 'G008 | ATTENDING | 1'];
const checks = [
  ['final lines match', JSON.stringify(s.final_lines) === JSON.stringify(expectLines)],
  ['headcount 4 (never over capacity)', s.headcount === 4],
  ['dietary counts only seated guests (jain: 1)', /jain: 1/.test(s.final_report || '') && !/vegetarian/.test(s.final_report || '')],
  ['8 invites', count('invite') === 8],
  ['G003 got exactly 2 reminders', count('reminder_1', 'G003') + count('reminder_2', 'G003') === 2],
  ['G004 (VIP) got 2 reminders', count('reminder_1', 'G004') + count('reminder_2', 'G004') === 2],
  ['no reminders to repliers', ['G001', 'G002', 'G005', 'G006', 'G007', 'G008'].every((x) => !out.some((m) => m.guest_id === x && /^reminder/.test(m.kind)))],
  ['exactly one clarifying email (G005)', count('clarify') === 1 && count('clarify', 'G005') === 1],
  ['decliner G007 never emailed after invite', out.filter((m) => m.guest_id === 'G007').every((m) => m.kind === 'invite')],
  ['opted-out G006 never emailed after invite', out.filter((m) => m.guest_id === 'G006').every((m) => m.kind === 'invite')],
  ['escalation for G004 only', count('escalation') === 1 && out.some((m) => m.kind === 'escalation' && m.subject === '[EV-TEST] ESCALATION [G004]')],
  ['one Final headcount email', count('final_headcount') === 1 && out.some((m) => m.subject === '[EV-TEST] Final headcount')],
  ['G002 told waitlisted', count('waitlisted', 'G002') === 1],
  ['seated guests confirmed', count('confirmed', 'G001') === 1 && count('confirmed', 'G008') === 1],
  ['every subject starts with [EV-TEST]', out.every((m) => m.subject.startsWith('[EV-TEST]'))],
  ['no send errors', errs.length === 0],
];
let pass = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (ok) pass++; }
console.log(`\n${pass}/${checks.length} checks passed`);
if (errs.length) console.log('Errors:', errs.map((x) => `${x.kind}: ${x.body}`).join('\n'));
console.log('Emails sent:', out.map((m) => `${m.kind}${m.guest_id ? ':' + m.guest_id : ''}`).join(', '));
