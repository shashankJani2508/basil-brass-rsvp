export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string, boolean?]> = {
    sending: ['Sending invites', 'b-blue', true],
    open: ['Collecting RSVPs', 'b-green', true],
    closing: ['Closing', 'b-amber', true],
    closed: ['Closed: headcount sent', 'b-grey'],
    rejected: ['Rejected: file problem', 'b-red'],
  };
  const [label, cls, live] = map[status] || [status, 'b-grey'];
  return <span className={`badge ${cls}`}><span className={`dot ${live ? 'pulse' : ''}`} />{label}</span>;
}

export function GuestStateBadge({ state, final }: { state: string; final?: string | null }) {
  if (final) {
    const cls = { ATTENDING: 'b-green', DECLINED: 'b-red', WAITLISTED: 'b-amber', NO_REPLY: 'b-grey' }[final] || 'b-grey';
    return <span className={`badge ${cls}`}>{final}</span>;
  }
  const map: Record<string, [string, string]> = {
    queued: ['Invite queued', 'b-grey'],
    awaiting: ['Awaiting reply', 'b-grey'],
    attending: ['Attending', 'b-green'],
    declined: ['Declined', 'b-red'],
    opted_out: ['Opted out', 'b-red'],
    clarifying: ['Asked to clarify', 'b-amber'],
    unclear: ['Unclear → not attending', 'b-red'],
  };
  const [label, cls] = map[state] || [state, 'b-grey'];
  return <span className={`badge ${cls}`}>{label}</span>;
}
