// Builds demo/BasilBrass_Demo_EV-DEMO.xlsx: a valid 5-guest roster for the demo video.
import ExcelJS from 'exceljs';
const wb = new ExcelJS.Workbook();

const g = wb.addWorksheet('Guests');
g.addRow(['guest_id', 'name', 'email', 'vip']);
[
  ['G001', 'Aarav Mehta', 'aarav.mehta@example.com', 'Yes'],
  ['G002', 'Priya Sharma', 'priya.sharma@example.com', 'No'],
  ['G003', 'Rohan Iyer', 'rohan.iyer@example.com', 'No'],
  ['G004', 'Kavya Nair', 'kavya.nair@example.com', 'Yes'],
  ['G005', 'Ishaan Gupta', 'ishaan.gupta@example.com', 'No'],
].forEach((r) => g.addRow(r));

const e = wb.addWorksheet('Event');
e.addRow(['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes', 'caterer_email']);
e.addRow(['EV-DEMO', 'Basil & Brass Demo Dinner', 4, 'host@example.com', 1, 5, '']);

const d = wb.addWorksheet('Demo replies');
d.addRow(['step', 'guest', 'type this reply (dashboard or real email)', 'what the app does']);
[
  [1, 'G002 Priya', 'Yes, coming with my husband. We are both vegetarian.', 'Attending, 2 seats, vegetarian x2'],
  [2, 'G001 Aarav (VIP)', "Yes, I'll bring my wife and son.", 'Attending, 3 seats'],
  [3, 'G005 Ishaan', 'Maybe, let me check my schedule.', 'Unclear -> sends ONE clarifying email'],
  [4, 'G005 Ishaan', 'Yes, just me. I eat Jain food.', 'Attending, 1 seat, jain'],
  [5, 'G003 Rohan', "Sorry, I can't make it.", 'Declined -> never emailed again'],
  [6, 'G004 Kavya (VIP)', '(no reply)', 'Gets reminders; at close -> ESCALATION [G004]'],
  ['', '', 'Then click "Close RSVPs now"', 'VIP G001 seated first (3), G002 waitlisted (2 does not fit), G005 seated (1)'],
  ['', '', 'Expected Final headcount', 'G001|ATTENDING|3, G002|WAITLISTED|0, G003|DECLINED|0, G004|NO_REPLY|0, G005|ATTENDING|1, total 4, jain: 1'],
].forEach((r) => d.addRow(r));
[g, e, d].forEach((ws) => { ws.getRow(1).font = { bold: true }; ws.columns.forEach((c) => (c.width = 28)); });
d.getColumn(3).width = 52; d.getColumn(4).width = 70;

await wb.xlsx.writeFile(new URL('./BasilBrass_Demo_EV-DEMO.xlsx', import.meta.url));
console.log('written');
