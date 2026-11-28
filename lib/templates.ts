// Every email the system sends. Every subject starts with the event ID, e.g. "[EV-01] ...".

export type Ctx = { eventId: string; eventName: string; guestName?: string; closesAt?: Date | null };

const tag = (id: string) => `[${id || 'NO-EVENT-ID'}]`;
const hello = (n?: string) => `Hi ${n && n.trim() ? n.trim().split(/\s+/)[0] : 'there'},`;
const ist = (d?: Date | null) =>
  d ? d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : 'soon';
const sign = '\n\nWarm regards,\nBasil & Brass Events, Pune';

export const QUESTIONS = `Please reply to this email and tell us:
1. Will you be attending? (yes / no)
2. Are you bringing anyone? If so, how many people?
3. Do you or your guests have any dietary requirements? (e.g. vegetarian, Jain, vegan, allergies)`;

export function invite(c: Ctx) {
  return {
    subject: `${tag(c.eventId)} You're invited: ${c.eventName} - please RSVP`,
    text: `${hello(c.guestName)}

You are invited to ${c.eventName}.

${QUESTIONS}

Just reply in your own words, for example "Yes, I'll come with my wife, she is vegetarian."
Please reply by ${ist(c.closesAt)}, when RSVPs close.
If you'd rather not receive emails about this event, reply "stop" and we won't email you again.${sign}`,
  };
}

export function reminder(c: Ctx, n: number) {
  return {
    subject: `${tag(c.eventId)} Reminder${n > 1 ? ' ' + n : ''}: please RSVP for ${c.eventName}`,
    text: `${hello(c.guestName)}

We haven't heard back from you about ${c.eventName}, and we'd love to know if you can make it.

${QUESTIONS}

RSVPs close at ${ist(c.closesAt)}.${n >= 2 ? ' This is our last reminder.' : ''}
Reply "stop" if you'd rather not receive emails about this event.${sign}`,
  };
}

export function clarify(c: Ctx) {
  return {
    subject: `${tag(c.eventId)} Quick check: are you coming to ${c.eventName}?`,
    text: `${hello(c.guestName)}

Thank you for your reply. We weren't able to tell for sure whether you'll be joining us at ${c.eventName}, and we need a firm number for the venue and the caterer.

Could you reply with a clear YES or NO, and if yes:
- how many people you are bringing (if any), and
- any dietary requirements?

RSVPs close at ${ist(c.closesAt)}. If we don't get a clear answer by then, we'll have to count you as not attending.${sign}`,
  };
}

export function acknowledge(c: Ctx, partySize: number, dietary: string) {
  const plus = partySize - 1;
  return {
    subject: `${tag(c.eventId)} RSVP received: ${c.eventName}`,
    text: `${hello(c.guestName)}

Thank you! We've noted that you're coming to ${c.eventName}${plus > 0 ? ` with ${plus} guest${plus > 1 ? 's' : ''} (${partySize} seats in total)` : ' (1 seat)'}.
Dietary requirements noted: ${dietary || 'none'}.

Seats are confirmed when RSVPs close at ${ist(c.closesAt)}. You'll get a final confirmation then.
If anything changes, just reply to this email.${sign}`,
  };
}

export function confirmed(c: Ctx, seats: number) {
  return {
    subject: `${tag(c.eventId)} Your seat is confirmed: ${c.eventName}`,
    text: `${hello(c.guestName)}

Good news: your place at ${c.eventName} is confirmed for ${seats} ${seats === 1 ? 'person' : 'people'}.
We look forward to seeing you there.${sign}`,
  };
}

export function waitlisted(c: Ctx) {
  return {
    subject: `${tag(c.eventId)} You are on the waitlist: ${c.eventName}`,
    text: `${hello(c.guestName)}

Thank you for your RSVP to ${c.eventName}. Unfortunately the venue is now full, so you are ON THE WAITLIST and do not have a confirmed seat yet.

If a seat becomes free, the host will contact you directly. We're sorry we can't confirm your place right now.${sign}`,
  };
}

export function finalHeadcount(c: Ctx, report: string) {
  return {
    subject: `${tag(c.eventId)} Final headcount`,
    text: `Final headcount for ${c.eventName} (RSVPs closed ${ist(new Date())}).

${report}

Statuses: ATTENDING = seat confirmed (number = seats incl. plus-ones), DECLINED = not attending (including guests still unclear after a clarifying email), WAITLISTED = wanted to come but the venue was full, NO_REPLY = never replied.${sign}`,
  };
}

export function escalation(c: Ctx, guestId: string, name: string, email: string) {
  return {
    subject: `${tag(c.eventId)} ESCALATION [${guestId}]`,
    text: `VIP guest ${guestId} (${name || 'no name'}, ${email}) has not replied, and RSVPs for ${c.eventName} have now closed.

They have been invited and sent reminders, but they are NOT counted in the final headcount.
This is your call: please contact them directly and adjust the numbers if needed.${sign}`,
  };
}

export function invalidFile(eventId: string, fileName: string, errors: string[]) {
  return {
    subject: `${tag(eventId)} Guest list problem: nothing was sent to guests`,
    text: `Hi,

We couldn't process the guest list you uploaded${fileName ? ` ("${fileName}")` : ''}, so NO emails have been sent to any guest.

Here's what needs fixing:
${errors.map((e) => `- ${e}`).join('\n')}

Please correct the file (use the provided template) and upload it again.${sign}`,
  };
}

export function hostStarted(c: Ctx, total: number, capacity: number, warnings: string[]) {
  return {
    subject: `${tag(c.eventId)} RSVPs started: ${c.eventName}`,
    text: `Hi,

We've started collecting RSVPs for ${c.eventName}: ${total} guests are being invited for a venue capacity of ${capacity}.
RSVPs close at ${ist(c.closesAt)}. You'll then get one email titled "${tag(c.eventId)} Final headcount", plus a separate ESCALATION email for any VIP who hasn't replied.
${warnings.length ? `\nNotes on your file:\n${warnings.map((w) => `- ${w}`).join('\n')}\n` : ''}
Nobody on your team needs to chase guests: reminders and follow-ups are automatic.${sign}`,
  };
}
