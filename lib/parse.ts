// Reads and validates the Basil & Brass roster (one .xlsx file, one event).
// Pure module: no database or network, so it can be unit-tested.
import ExcelJS from 'exceljs';

export type Guest = {
  row: number;
  guest_id: string;
  name: string;
  email: string;
  vip: boolean;
};

export type EventInfo = {
  event_id: string;
  event_name: string;
  venue_capacity: number;
  host_email: string;
  reminder_gap_minutes: number;
  rsvp_window_minutes: number;
  caterer_email?: string;
};

export type ParseResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  event: Partial<EventInfo>;
  hostEmailValid: boolean;
  guests: Guest[];
};

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test((s || '').trim());

const GUEST_ALIASES: Record<string, string> = {
  guest_id: 'guest_id', id: 'guest_id', guestid: 'guest_id',
  name: 'name', guest_name: 'name', full_name: 'name',
  email: 'email', email_id: 'email', email_address: 'email', guest_email: 'email', e_mail: 'email',
  vip: 'vip', is_vip: 'vip', vip_status: 'vip',
};

const EVENT_ALIASES: Record<string, string> = {
  event_id: 'event_id', id: 'event_id', eventid: 'event_id',
  event_name: 'event_name', name: 'event_name',
  venue_capacity: 'venue_capacity', capacity: 'venue_capacity',
  host_email: 'host_email', host: 'host_email', host_email_id: 'host_email', email_of_host: 'host_email',
  reminder_gap_minutes: 'reminder_gap_minutes', reminder_gap: 'reminder_gap_minutes', reminder_minutes: 'reminder_gap_minutes',
  rsvp_window_minutes: 'rsvp_window_minutes', rsvp_window: 'rsvp_window_minutes', window_minutes: 'rsvp_window_minutes',
  caterer_email: 'caterer_email', caterer: 'caterer_email', catering_email: 'caterer_email', caterer_email_id: 'caterer_email',
};

const normHeader = (h: string) =>
  String(h ?? '').trim().toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export function cellText(v: any): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('text' in v && v.text != null) return cellText(v.text); // hyperlink cell
    if ('richText' in v) return (v.richText || []).map((r: any) => r.text).join('').trim();
    if ('result' in v) return cellText(v.result); // formula cell
    if ('hyperlink' in v) return String(v.hyperlink).replace(/^mailto:/i, '').trim();
  }
  return String(v).trim();
}

function sheetRows(ws: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const vals: string[] = [];
    for (let c = 1; c <= Math.max(row.cellCount, ws.columnCount); c++) vals.push(cellText(row.getCell(c).value));
    rows[rowNumber - 1] = vals;
  });
  return Array.from(rows, (r) => r || []);
}

function mapHeaders(header: string[], aliases: Record<string, string>) {
  const map: Record<string, number> = {};
  header.forEach((h, i) => {
    const key = aliases[normHeader(h)];
    if (key && map[key] === undefined) map[key] = i;
  });
  return map;
}

function parseVip(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'vip'].includes(v)) return true;
  if (['no', 'n', 'false', '0', '', '-'].includes(v)) return false;
  return null;
}

function parsePositive(raw: string): number | null {
  if (raw === '') return null;
  const n = Number(String(raw).replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function parseRoster(buf: Buffer | ArrayBuffer | Uint8Array, fileName = ''): Promise<ParseResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const result: ParseResult = { ok: false, errors, warnings, event: {}, hostEmailValid: false, guests: [] };

  if (!buf || (buf as any).byteLength === 0) {
    errors.push('The uploaded file is empty.');
    return result;
  }
  if (fileName && !/\.xlsx$/i.test(fileName)) {
    if (/\.(xls|csv|ods|numbers)$/i.test(fileName)) {
      errors.push(`"${fileName}" is not an .xlsx file. Please save it as Excel Workbook (.xlsx) using the provided template.`);
      return result;
    }
  }

  const wb = new ExcelJS.Workbook();
  try {
    const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf as ArrayBuffer);
    await wb.xlsx.load(bytes as any);
  } catch {
    errors.push('The file could not be read as an Excel (.xlsx) workbook. Please upload the filled-in template.');
    return result;
  }

  const sheets = wb.worksheets;
  const byName = (re: RegExp) => sheets.find((s) => re.test(s.name.trim()));
  let guestSheet = byName(/^guests?$/i) || byName(/guest/i);
  let eventSheet = byName(/^events?$/i) || byName(/event/i);
  // Fall back to recognising sheets by their headers.
  for (const s of sheets) {
    const header = (sheetRows(s)[0] || []).map(normHeader);
    if (!guestSheet && header.includes('guest_id')) guestSheet = s;
    if (!eventSheet && header.includes('event_id') && s !== guestSheet) eventSheet = s;
  }

  // ---------- Event sheet ----------
  if (!eventSheet) {
    errors.push('Missing sheet: "Event". The workbook must have an Event sheet with the event details.');
  } else {
    const rows = sheetRows(eventSheet).filter((r) => r.some((c) => c !== ''));
    if (rows.length < 2) {
      errors.push('The Event sheet has no event details row under the headers.');
    } else {
      const map = mapHeaders(rows[0], EVENT_ALIASES);
      const required = ['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes'];
      const missingCols = required.filter((k) => map[k] === undefined);
      if (missingCols.length) errors.push(`The Event sheet is missing column(s): ${missingCols.join(', ')}.`);
      if (rows.length > 2) warnings.push(`The Event sheet has ${rows.length - 1} rows; only the first one was used.`);
      const r = rows[1];
      const get = (k: string) => (map[k] === undefined ? '' : (r[map[k]] ?? '').trim());

      const event_id = get('event_id');
      const event_name = get('event_name');
      const hostRaw = get('host_email').replace(/^mailto:/i, '');
      const cap = parsePositive(get('venue_capacity'));
      const gap = parsePositive(get('reminder_gap_minutes'));
      const win = parsePositive(get('rsvp_window_minutes'));

      if (map.event_id !== undefined && !event_id) errors.push('The event has no event_id.');
      if (map.event_name !== undefined && !event_name) warnings.push('The event has no event_name.');
      if (map.host_email !== undefined) {
        if (!hostRaw) errors.push('The event has no host email (host_email is empty).');
        else if (!isEmail(hostRaw)) errors.push(`The host email "${hostRaw}" is not a valid email address.`);
      }
      if (map.venue_capacity !== undefined) {
        if (cap === null || !Number.isInteger(cap)) errors.push(`venue_capacity must be a whole number greater than 0 (got "${get('venue_capacity')}").`);
      }
      if (map.reminder_gap_minutes !== undefined && gap === null)
        errors.push(`reminder_gap_minutes must be a number of minutes greater than 0 (got "${get('reminder_gap_minutes')}").`);
      if (map.rsvp_window_minutes !== undefined && win === null)
        errors.push(`rsvp_window_minutes must be a number of minutes greater than 0 (got "${get('rsvp_window_minutes')}").`);
      if (gap && win && gap >= win) warnings.push('The reminder gap is not shorter than the RSVP window, so no reminders will go out before the window closes.');
      if (win && win > 120) warnings.push('The RSVP window is longer than two hours; the final headcount will arrive when the window closes.');

      // Optional: caterer gets a copy of the Final headcount (only when this column is filled in).
      const catRaw = get('caterer_email').replace(/^mailto:/i, '');
      if (catRaw && !isEmail(catRaw)) warnings.push(`caterer_email "${catRaw}" is not a valid email, so the caterer will not get a copy.`);
      result.event = {
        caterer_email: catRaw && isEmail(catRaw) ? catRaw.toLowerCase() : undefined,
        event_id, event_name,
        venue_capacity: cap ?? undefined,
        host_email: hostRaw,
        reminder_gap_minutes: gap ?? undefined,
        rsvp_window_minutes: win ?? undefined,
      };
      result.hostEmailValid = isEmail(hostRaw);
    }
  }

  // ---------- Guests sheet ----------
  if (!guestSheet) {
    errors.push('Missing sheet: "Guests". The workbook must have a Guests sheet listing every guest.');
  } else {
    const all = sheetRows(guestSheet);
    const header = all[0] || [];
    const map = mapHeaders(header, GUEST_ALIASES);
    const missingCols = ['guest_id', 'name', 'email', 'vip'].filter((k) => map[k] === undefined);
    if (missingCols.length) errors.push(`The Guests sheet is missing column(s): ${missingCols.join(', ')}.`);

    const seenIds = new Map<string, number>();
    const seenEmails = new Map<string, number>();
    for (let i = 1; i < all.length; i++) {
      const r = all[i] || [];
      if (!r.some((c) => c !== '')) continue; // skip blank rows
      const rowNo = i + 1;
      const get = (k: string) => (map[k] === undefined ? '' : (r[map[k]] ?? '').trim());
      const guest_id = get('guest_id');
      const name = get('name');
      const email = get('email').replace(/^mailto:/i, '').toLowerCase();
      const vipRaw = get('vip');
      const label = guest_id || `row ${rowNo}`;

      if (map.guest_id !== undefined && !guest_id) errors.push(`Guests row ${rowNo}: guest_id is missing.`);
      if (map.email !== undefined) {
        if (!email) errors.push(`Guest ${label} has no email address.`);
        else if (!isEmail(email)) errors.push(`Guest ${label} has an invalid email address: "${email}".`);
      }
      if (!name) warnings.push(`Guest ${label} has no name; they will be greeted as "Guest".`);
      const vip = parseVip(vipRaw);
      if (vip === null) errors.push(`Guest ${label}: vip must be Yes or No (got "${vipRaw}").`);

      if (guest_id) {
        if (seenIds.has(guest_id)) errors.push(`Duplicate guest_id ${guest_id} (rows ${seenIds.get(guest_id)} and ${rowNo}).`);
        else seenIds.set(guest_id, rowNo);
      }
      if (email && isEmail(email)) {
        if (seenEmails.has(email)) errors.push(`Duplicate email ${email} (rows ${seenEmails.get(email)} and ${rowNo}); each guest needs their own email.`);
        else seenEmails.set(email, rowNo);
      }
      result.guests.push({ row: rowNo, guest_id, name, email, vip: !!vip });
    }
    if (result.guests.length === 0) errors.push('The guest list is empty: the Guests sheet has no guests under the headers.');
  }

  result.ok = errors.length === 0;
  return result;
}
