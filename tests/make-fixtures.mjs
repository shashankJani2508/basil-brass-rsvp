// Generates sample rosters (valid and invalid) in tests/fixtures for manual and live testing.
import ExcelJS from 'exceljs';
import { mkdirSync, writeFileSync } from 'node:fs';

const dir = new URL('./fixtures/', import.meta.url);
mkdirSync(dir, { recursive: true });

const GH = ['guest_id', 'name', 'email', 'vip'];
const EH = ['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes'];
const ER = ['EV-01', 'Annual Client Dinner', 60, 'host@example.com', 15, 45];

async function save(name, guests, event) {
  const wb = new ExcelJS.Workbook();
  if (guests) { const ws = wb.addWorksheet('Guests'); guests.forEach((r) => ws.addRow(r)); }
  if (event) { const ws = wb.addWorksheet('Event'); event.forEach((r) => ws.addRow(r)); }
  if (!guests && !event) wb.addWorksheet('Sheet1');
  writeFileSync(new URL(name, dir), Buffer.from(await wb.xlsx.writeBuffer()));
}

await save('invalid_missing_guests_sheet.xlsx', null, [EH, ER]);
await save('invalid_missing_event_sheet.xlsx', [GH, ['G001', 'Neha Joshi', 'neha.joshi@example.com', 'Yes']], null);
await save('invalid_empty_guest_list.xlsx', [GH], [EH, ER]);
await save('invalid_guest_no_email.xlsx', [GH, ['G001', 'Neha Joshi', '', 'Yes'], ['G002', 'Ravi Kumar', 'ravi@example.com', 'No']], [EH, ER]);
await save('invalid_no_host_email.xlsx', [GH, ['G001', 'Neha Joshi', 'neha.joshi@example.com', 'Yes']], [EH, ['EV-01', 'Annual Client Dinner', 60, '', 15, 45]]);
await save('invalid_bad_values.xlsx', [GH, ['G001', 'Neha', 'neha@', 'maybe'], ['G001', 'Dup', 'dup@example.com', 'No']], [EH, ['', 'X', 'sixty', 'host@example.com', 0, 'abc']]);
writeFileSync(new URL('invalid_not_excel.xlsx', dir), 'this is not an excel file');
console.log('fixtures written');
