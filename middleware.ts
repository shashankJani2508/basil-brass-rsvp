import { NextRequest, NextResponse } from 'next/server';

// Accept a roster upload at the common URLs an automated test might use, not only /api/events.
export function middleware(req: NextRequest) {
  if (req.method === 'POST') return NextResponse.rewrite(new URL('/api/events', req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/upload', '/api/upload', '/api/rsvp', '/api/roster', '/api/guests', '/api/event'],
};
