// Smoke + exception + light performance tests against the deployed app. Sends NO emails to guests.
// Usage: node tests/smoke-live.mjs [baseUrl]
import { readFileSync, readdirSync } from 'node:fs';

const BASE = process.argv[2] || 'https://basil-brass-rsvp.vercel.app';
const fx = new URL('./fixtures/', import.meta.url);
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); ok ? pass++ : fail++; };
const upload = async (path, buf, filename = 'roster.xlsx', field = 'file') => {
  const fd = new FormData();
  fd.append(field, new Blob([buf]), filename);
  const t = Date.now();
  const r = await fetch(`${BASE}${path}`, { method: 'POST', body: fd });
  return { status: r.status, body: await r.json().catch(() => null), ms: Date.now() - t };
};

// --- Smoke ---
let r = await fetch(BASE);
const html = await r.text();
check('home page loads (200, no login wall)', r.status === 200 && /Basil &amp; Brass|Basil & Brass/.test(html) && !/log ?in to vercel/i.test(html));
r = await fetch(`${BASE}/api/health?deep=1`);
const h = await r.json();
check('database, Gmail and Gemini all live', h.db === 'ok' && h.gmail === 'ok' && String(h.gemini).startsWith('ok'), JSON.stringify(h));
r = await fetch(`${BASE}/BasilBrass_Input_Template.xlsx`);
check('template downloads', r.status === 200 && (await r.arrayBuffer()).byteLength > 1000);
r = await fetch(`${BASE}/api/events`);
check('events list API responds', r.status === 200 && (await r.json()).ok === true);

// --- Exceptions: every invalid fixture is rejected with a clear error and nothing sent ---
for (const f of readdirSync(fx).filter((n) => n.startsWith('invalid_')).sort()) {
  const res = await upload('/api/events', readFileSync(new URL(f, fx)), f);
  check(`rejects ${f}`, res.status === 400 && res.body?.ok === false && res.body.errors?.length > 0 && res.body.emails_sent_to_guests === 0, `-> ${res.body?.errors?.[0]}`);
}
let res = await fetch(`${BASE}/api/events`, { method: 'POST', body: new FormData() });
check('no file -> 400', res.status === 400);
res = await fetch(`${BASE}/api/events`, { method: 'POST' });
check('empty body -> 400', res.status === 400);
res = await fetch(`${BASE}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hello: 'world' }) });
check('JSON instead of a file -> clear 4xx', res.status >= 400 && res.status < 500 && (await res.json()).ok === false);
const big = await upload('/api/events', Buffer.alloc(6 * 1024 * 1024, 1), 'huge.xlsx');
check('6 MB file -> 413 (too large)', big.status === 413);
const csv = await upload('/api/events', Buffer.from('guest_id,name\nG1,A'), 'roster.csv');
check('.csv -> clear "not an .xlsx" error', csv.status === 400 && /xlsx/i.test(csv.body?.errors?.[0] || ''));
const otherField = await upload('/api/events', readFileSync(new URL('invalid_empty_guest_list.xlsx', fx)), 'x.xlsx', 'roster');
check('any form field name works', otherField.status === 400 && /empty/.test(otherField.body?.errors?.[0] || ''));
for (const p of ['/', '/api/upload']) {
  const alt = await upload(p, readFileSync(new URL('invalid_missing_event_sheet.xlsx', fx)), 'x.xlsx');
  check(`upload also accepted at POST ${p}`, alt.status === 400 && /Event/.test(alt.body?.errors?.[0] || ''));
}
res = await fetch(`${BASE}/api/events/00000000-0000-4000-8000-000000000000`);
check('unknown event id -> 404', res.status === 404);
res = await fetch(`${BASE}/api/events/not-a-uuid`);
check('malformed event id -> 404', res.status === 404);
res = await fetch(`${BASE}/events/not-a-uuid`);
check('dashboard for unknown id still renders (no crash)', res.status === 200);

// --- Performance: 10 uploads at once ---
const t = Date.now();
const many = await Promise.all(Array.from({ length: 10 }, () => upload('/api/events', readFileSync(new URL('invalid_guest_no_email.xlsx', fx)), 'x.xlsx')));
const total = Date.now() - t;
check('10 concurrent uploads all handled correctly', many.every((m) => m.status === 400), `${total} ms total, slowest ${Math.max(...many.map((m) => m.ms))} ms`);
r = await fetch(BASE);
check('app still up after the load', r.status === 200);

console.log(`\n${pass}/${pass + fail} live checks passed`);
process.exit(fail ? 1 : 0);
