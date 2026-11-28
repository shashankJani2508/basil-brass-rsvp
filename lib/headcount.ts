// Seat allocation and the "Final headcount" report. Pure functions, unit-tested.

export type GuestState =
  | 'queued'      // invite not yet sent
  | 'awaiting'    // invited, no reply yet
  | 'attending'   // said yes (party_size = guest + plus-ones)
  | 'declined'    // said no
  | 'opted_out'   // asked to be left alone
  | 'clarifying'  // replied unclearly, clarifying email sent
  | 'unclear';    // still unclear after clarification -> not attending

export type DietaryItem = { requirement: string; people: number };

export type GuestRecord = {
  guest_id: string;
  name?: string;
  vip: boolean;
  row_no: number;
  state: GuestState;
  party_size: number;
  reply_order: number | null;
  dietary: DietaryItem[];
};

export type FinalStatus = 'ATTENDING' | 'DECLINED' | 'WAITLISTED' | 'NO_REPLY';

export type FinalLine = { guest_id: string; status: FinalStatus; seats: number; vip: boolean };

export type Allocation = {
  lines: FinalLine[];
  headcount: number;
  dietary: Record<string, number>;
  escalations: string[]; // VIP guest_ids who never replied
};

/**
 * Seats attending parties within capacity.
 * VIPs first (in reply order), then everyone else in reply order.
 * A party that does not fit is waitlisted; later parties that still fit are seated.
 */
export function allocate(guests: GuestRecord[], capacity: number): Allocation {
  const attending = guests.filter((g) => g.state === 'attending' && g.party_size > 0);
  const order = (g: GuestRecord) => (g.reply_order ?? Number.MAX_SAFE_INTEGER);
  const queue = [
    ...attending.filter((g) => g.vip).sort((a, b) => order(a) - order(b)),
    ...attending.filter((g) => !g.vip).sort((a, b) => order(a) - order(b)),
  ];

  let left = capacity;
  const seated = new Set<string>();
  for (const g of queue) {
    if (g.party_size <= left) {
      seated.add(g.guest_id);
      left -= g.party_size;
    }
  }

  const dietary: Record<string, number> = {};
  const escalations: string[] = [];
  const lines: FinalLine[] = [...guests]
    .sort((a, b) => a.row_no - b.row_no)
    .map((g) => {
      let status: FinalStatus;
      let seats = 0;
      if (g.state === 'attending') {
        if (seated.has(g.guest_id)) {
          status = 'ATTENDING';
          seats = g.party_size;
          for (const d of g.dietary || []) {
            const key = normaliseDiet(d.requirement);
            if (!key) continue;
            const people = Math.max(1, Math.min(Number(d.people) || 1, g.party_size));
            dietary[key] = (dietary[key] || 0) + people;
          }
        } else status = 'WAITLISTED';
      } else if (g.state === 'awaiting' || g.state === 'queued') {
        status = 'NO_REPLY';
        if (g.vip) escalations.push(g.guest_id);
      } else {
        // declined, opted out, or still unclear after the clarifying email -> not attending
        status = 'DECLINED';
      }
      return { guest_id: g.guest_id, status, seats, vip: g.vip };
    });

  const headcount = lines.reduce((s, l) => s + l.seats, 0);
  return { lines, headcount, dietary, escalations };
}

export function normaliseDiet(s: string): string {
  const v = String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!v || /^(none|no|nil|n\/a|na|nothing|no restrictions?|no dietary requirements?)$/.test(v)) return '';
  if (/jain/.test(v)) return 'jain';
  if (/vegan/.test(v)) return 'vegan';
  if (/(eggetarian|egg ?only)/.test(v)) return 'eggetarian';
  if (/(non[- ]?veg)/.test(v)) return 'non-vegetarian';
  if (/(vegetarian|\bveg\b|veggie)/.test(v)) return 'vegetarian';
  if (/(gluten|coeliac|celiac)/.test(v)) return 'gluten-free';
  if (/(lactose|dairy)/.test(v)) return 'dairy-free';
  if (/(peanut|nut)/.test(v)) return 'nut allergy';
  if (/(shellfish|seafood|prawn|shrimp)/.test(v)) return 'shellfish allergy';
  if (/halal/.test(v)) return 'halal';
  if (/kosher/.test(v)) return 'kosher';
  if (/(diabet|sugar[- ]?free|no sugar)/.test(v)) return 'diabetic';
  if (/(no onion|no garlic|onion|garlic)/.test(v)) return 'no onion/garlic';
  return v;
}

export function formatFinalReport(eventId: string, eventName: string, capacity: number, a: Allocation): string {
  const guestLines = a.lines.map((l) => `${l.guest_id} | ${l.status} | ${l.seats}`);
  const dietEntries = Object.entries(a.dietary).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  const counts = (s: FinalStatus) => a.lines.filter((l) => l.status === s).length;
  return [
    ...guestLines,
    '',
    `Total headcount (including plus-ones): ${a.headcount}`,
    '',
    'Dietary requirements:',
    ...(dietEntries.length ? dietEntries.map(([k, v]) => `${k}: ${v}`) : ['None reported']),
    '',
    `Event: ${eventId}${eventName ? ' - ' + eventName : ''}`,
    `Venue capacity: ${capacity} | Seats filled: ${a.headcount}`,
    `Guests: ${counts('ATTENDING')} attending, ${counts('DECLINED')} declined, ${counts('WAITLISTED')} waitlisted, ${counts('NO_REPLY')} no reply`,
  ].join('\n');
}
