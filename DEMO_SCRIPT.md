# Demo video script (about 4 minutes)

Record your screen (Loom, OBS or the Windows Game Bar: `Win + Alt + R`), speak in your own words, and set the video to "Anyone with the link can view".

**Before you record:**
- Prepare a roster `demo.xlsx` from the template:
  - 4 guests, with your own second email as one guest and as the host
  - 1 VIP
  - capacity 3, reminder gap 1, window 4
- Open three tabs: the live app, your host inbox and one guest inbox.

---

**0:00 to 0:20: The problem**
> "Basil & Brass runs about 15 events a month. The headcount is wrong one time in three, and each time the caterer over-orders, which costs 40 to 60 thousand rupees. I built an AI RSVP desk that gets the headcount right without anyone chasing guests."

**0:20 to 0:45: The stack** (show the home page, scroll to "How it works")
> "The host uploads one Excel file. It's built with Next.js on Vercel. Data is in Neon Postgres, emails go out and come back through Gmail, and Google Gemini reads guests' replies in their own words."

**0:45 to 1:15: Exceptions first**
- Upload `tests/fixtures/invalid_guest_no_email.xlsx`.
- Point at the red box.
> "If the file is broken, say a guest has no email, the host is told exactly what's wrong and nothing goes out to guests."

**1:15 to 1:45: A valid upload**
- Upload `demo.xlsx`.
- Click "Open live dashboard".
> "Every guest gets one invitation. Every subject starts with the event ID, so the thread is easy to find."
- Show the invitation arriving in the guest inbox.

**1:45 to 2:45: AI reading replies**
- From the guest inbox, reply: "Maybe, let me check."
- On the dashboard, click "Check inbox now".
> "Gemini marked it unclear, so the system sent one clarifying email."
- Reply again: "Yes, coming with my wife, she is vegetarian."
- Check the inbox again.
> "Now it's attending with 2 seats and one vegetarian."
- Optionally, use "Type a guest's reply" for another guest: "Please stop emailing me."
> "That guest is never emailed again."

**2:45 to 3:30: Closing the window**
- Click "Close RSVPs now", or wait for the window to close.
> "VIPs get seats first, then others in reply order. Nobody goes over the venue capacity. Anyone who doesn't fit is told they're waitlisted. A VIP who never replied isn't counted, and the host gets an ESCALATION email."
- Show the host inbox:
  - "[EV-xx] Final headcount", with one line per guest, the total and the dietary counts
  - "[EV-xx] ESCALATION [Gxxx]"

**3:30 to 4:00: Wrap-up**
- Show the GitHub repo README testing table.
> "It's tested with 19 unit tests, 24 live smoke and exception checks, and a full end-to-end run. The system only ever talks to guests and the host, never the caterer."
