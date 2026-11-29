import UploadPanel from './UploadPanel';
import RecentEvents from './RecentEvents';

const SAMPLE = `G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount (including plus-ones): 2

Dietary requirements:
vegetarian: 2`;

export default function Home() {
  return (
    <main className="wrap">
      <div className="hero">
        <div>
          <span className="eyebrow">● Basil &amp; Brass Events · Pune</span>
          <h1>The right headcount, <em>without chasing a single guest.</em></h1>
          <p className="lede">
            Upload one guest list. The system emails every guest, sends reminders, and reads replies written in plain words
            ("will bring my wife", "maybe, let me check") with Google Gemini. It keeps to the venue capacity, seats VIPs first,
            and emails the host one <b>Final headcount</b> with a dietary summary.
          </p>
          <div className="chips">
            <span className="chip"><b>0</b> manual follow-ups</span>
            <span className="chip">Reminders <b>≤ 2</b> per guest</span>
            <span className="chip">VIPs seated <b>first</b></span>
            <span className="chip">Capacity <b>never</b> exceeded</span>
            <span className="chip">Caterer <b>never</b> contacted</span>
          </div>
        </div>
        <UploadPanel />
      </div>

      <section className="block" id="how">
        <div className="section-title"><h2>How it works</h2></div>
        <div className="steps">
          <div className="step"><div className="n">1</div><h3>Upload &amp; validate</h3><p>The roster is checked first. If a sheet is missing, the guest list is empty, or a guest or host email is missing, the host is told exactly what's wrong and no guest is emailed.</p></div>
          <div className="step"><div className="n">2</div><h3>Invite everyone once</h3><p>Each guest gets one email asking: are you coming, are you bringing anyone, and any dietary needs? Every subject starts with the event ID, e.g. [EV-01].</p></div>
          <div className="step"><div className="n">3</div><h3>Read replies with AI</h3><p>Gemini reads each reply in the guest's own words. Unclear answers get one clarifying email. Guests who stay silent get up to two reminders, sent at the event's gap.</p></div>
          <div className="step"><div className="n">4</div><h3>Close &amp; report</h3><p>When the window closes, seats are allocated (VIPs first, then in reply order). The host gets the Final headcount, plus an ESCALATION email for each VIP who never replied.</p></div>
        </div>
      </section>

      <section className="block" id="rules">
        <div className="two">
          <div className="card">
            <h2>Rules the system follows</h2>
            <p className="sub">Taken straight from the agency's brief.</p>
            <ul className="rules">
              <li>Every guest is emailed once at the start, asking about attendance, plus-ones and dietary needs.</li>
              <li>Non-responders get a reminder after the event's reminder gap, with no more than two reminders in all.</li>
              <li>Anyone who declines, or asks to be left alone, is never emailed again.</li>
              <li>A "maybe" or unclear reply gets one clarifying email. If it's still unclear, the guest is counted as not attending.</li>
              <li>Plus-ones take seats, and guests plus plus-ones never exceed the venue capacity.</li>
              <li>When seats run out, VIPs are seated first and then others in reply order. Everyone who doesn't fit is told clearly they're on the waitlist.</li>
              <li>A VIP with no reply at close is left out of the headcount and escalated to the host straight away.</li>
              <li>The system talks only to guests and the host, never the caterer.</li>
            </ul>
          </div>
          <div className="card">
            <h2>What the host receives</h2>
            <p className="sub">One email when the RSVP window closes.</p>
            <div className="mail">
              <div className="mail-head"><b>Subject:</b> [EV-01] Final headcount</div>
              <pre className="mono">{SAMPLE}</pre>
            </div>
            <div className="mail" style={{ marginTop: 12 }}>
              <div className="mail-head"><b>Subject:</b> [EV-01] ESCALATION [G004]</div>
              <pre>VIP guest G004 has not replied and RSVPs have closed. They are not counted in the headcount. It's the host's call.</pre>
            </div>
          </div>
        </div>
      </section>

      <section className="block" id="events">
        <div className="section-title"><h2>Recent events</h2><span className="muted small">Open one to see live RSVPs, every email and the final report</span></div>
        <RecentEvents />
      </section>

      <section className="block" id="api">
        <div className="two">
          <div>
            <div className="section-title"><h2>Input format</h2></div>
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead><tr><th>Sheet "Guests"</th><th>Example</th></tr></thead>
                <tbody>
                  <tr><td>guest_id</td><td className="mono">G001</td></tr>
                  <tr><td>name</td><td>Neha Joshi</td></tr>
                  <tr><td>email</td><td>neha.joshi@example.com</td></tr>
                  <tr><td>vip</td><td>Yes / No</td></tr>
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Sheet "Event" (one row)</th><th>Example</th></tr></thead>
                <tbody>
                  <tr><td>event_id</td><td className="mono">EV-01</td></tr>
                  <tr><td>event_name</td><td>Annual Client Dinner</td></tr>
                  <tr><td>venue_capacity</td><td>60</td></tr>
                  <tr><td>host_email</td><td>host@example.com</td></tr>
                  <tr><td>reminder_gap_minutes</td><td>15</td></tr>
                  <tr><td>rsvp_window_minutes</td><td>45</td></tr>
                  <tr><td>caterer_email <span className="muted small">(optional)</span></td><td>kitchen@caterer.com</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <div className="section-title"><h2>API</h2></div>
            <pre className="code">{`# Start RSVPs for one event (multipart upload)
curl -X POST https://<this-site>/api/events \\
  -F "file=@BasilBrass_Input_Template.xlsx"

# 201 → { "ok": true, "run_id": "...", "event_id": "EV-01",
#         "invites_sent": 1, "closes_at": "...", "status_url": "..." }
# 422 → { "ok": false, "errors": ["Guest G002 has no email address."],
#         "host_notified": true, "emails_sent_to_guests": 0 }

# Live status and the final report
curl https://<this-site>/api/events/<run_id>

# Engine heartbeat (scheduler calls this every minute)
curl https://<this-site>/api/tick`}</pre>
          </div>
        </div>
      </section>
    </main>
  );
}
