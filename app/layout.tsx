import type { Metadata } from 'next';
import { Fraunces, Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const serif = Fraunces({ subsets: ['latin'], variable: '--font-serif', weight: ['500', '600', '700'], style: ['normal', 'italic'] });
const sans = Inter({ subsets: ['latin'], variable: '--font-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'Basil & Brass RSVP Desk',
  description: 'Upload a guest list, and the system emails every guest, chases replies, reads free-text answers with AI, applies venue capacity and VIP priority, and emails the host a final headcount and dietary summary.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <nav className="nav">
          <div className="wrap">
            <a href="/" className="brand">
              <span className="brand-mark">B&amp;B</span>
              <span>
                Basil &amp; Brass
                <small>RSVP Desk</small>
              </span>
            </a>
            <div className="nav-links">
              <a href="/#how">How it works</a>
              <a href="/#rules">Rules</a>
              <a href="/#events">Events</a>
              <a href="/#api">API</a>
              <a href="/BasilBrass_Input_Template.xlsx">Template</a>
            </div>
          </div>
        </nav>
        {children}
        <footer>
          <div className="wrap row" style={{ justifyContent: 'space-between' }}>
            <span>Basil &amp; Brass Events, Pune · RSVP Desk</span>
            <span>Emails via Gmail · Replies read by Google Gemini · Data in Neon Postgres · Hosted on Vercel</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
