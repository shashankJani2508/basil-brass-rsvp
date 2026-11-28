# Basil & Brass RSVP Desk

**Getting the headcount right at Basil & Brass.** The host uploads one guest list. The system emails every guest, chases replies,
reads free-text answers with Google Gemini, applies venue capacity and VIP priority, and emails the host a **Final headcount**
with a dietary summary. Nobody on the team chases a single guest, and the system never contacts the caterer.

Mid-term build for *AI with Mihirr Sose* (Mesa School of Business, Term 2).

## Stack

| Layer | Tool |
|---|---|
| App + API | Next.js 15 (App Router) on **Vercel** |
| Database | **Neon** Postgres (`@neondatabase/serverless`) |
| Email out | **Gmail** SMTP (App Password, via Nodemailer) |
| Email in (guest replies) | **Gmail** IMAP (ImapFlow + mailparser) |
| Understanding replies | **Google Gemini** (`@google/genai`, JSON schema output), with a rule-based fallback |
| Scheduler | `/api/tick` every minute (cron-job.org), a daily Vercel cron, plus a tick on every dashboard visit or API status call |

## Input

One `.xlsx` file per event ([template](public/BasilBrass_Input_Template.xlsx)):

- **Guests** sheet: `guest_id`, `name`, `email`, `vip` (Yes/No)
- **Event** sheet (one row): `event_id`, `event_name`, `venue_capacity`, `host_email`, `reminder_gap_minutes`, `rsvp_window_minutes`

Upload it on the home page, or through the API:

```bash
curl -X POST https://<app>/api/events -F "file=@BasilBrass_Input_Template.xlsx"
```

| Response | Meaning |
|---|---|
| `201 { ok: true, run_id, event_id, invites_sent, closes_at, status_url }` | Accepted; invitations are going out |
| `422 { ok: false, errors: [...], host_notified, emails_sent_to_guests: 0 }` | The file has problems; the host is emailed the list and **no guest is emailed** |
| `400` / `413` | No file, empty file, or a file that is too large |

`GET /api/events/<run_id>` returns live status, every guest's state, every email sent or received, and the final report.

## How the brief's rules are implemented

| Rule | Where |
|---|---|
| Every guest is emailed once at the start, asking about attendance, plus-ones and dietary needs | `lib/engine.ts` → `sendInvites`, `lib/templates.ts` → `invite` |
| Reminder after the event's gap, **max 2** | `sendReminders` (`reminders_sent < 2`, `last_sent_at + gap <= now`) |
| Declined or "leave me alone" → never emailed again | `handleReply`: states `declined` / `opted_out`, so no further sends |
| "Maybe" or unclear → **one** clarifying email; still unclear → not attending | `handleReply`: `clarifying` → `unclear` (reported as `DECLINED`) |
| Plus-ones take seats; capacity is never exceeded | `lib/headcount.ts` → `allocate` |
| VIPs are seated first, then others in reply order; those who don't fit are told they're waitlisted | `allocate` + the `waitlisted` email |
| A VIP with no reply at close isn't counted and is escalated at once | `finalizeRun` sends `[EV-01] ESCALATION [G004]` before the headcount |
| Every subject starts with the event ID | `lib/templates.ts` (`[EV-01] …`) |
| Invalid file → the host is told what's wrong, nothing goes to guests | `lib/parse.ts` validation + `invalidFile` email |
| Never contacts the caterer | The only recipients are guests and `host_email` |

### Final headcount email (`[EV-01] Final headcount`)

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount (including plus-ones): 2

Dietary requirements:
vegetarian: 2
```

`ATTENDING n` = confirmed seats, including plus-ones. `DECLINED` = said no, opted out, or still unclear after the clarifying email.
`WAITLISTED` = wanted to come, but the venue was full. `NO_REPLY` = never replied.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in DATABASE_URL, GMAIL_USER, GMAIL_APP_PASSWORD, GEMINI_API_KEY
npm run dev
npm test                     # unit tests: parsing, validation, seating, report format, reply reading
```

Tables are created automatically on first use.

## Live

- App: https://basil-brass-rsvp.vercel.app
- Health check: https://basil-brass-rsvp.vercel.app/api/health
