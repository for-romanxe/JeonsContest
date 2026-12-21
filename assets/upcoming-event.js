export function upcomingEvent(events, now) {
  const opening = events.find(event => event.id === 'season1-registration-open');
  const closing = events.find(event => event.id === 'season1-registration-close');
  if (opening && closing && now >= Date.parse(opening.start) && now < Date.parse(closing.start)) {
    return { status: 'registration', event: opening, closing };
  }
  const ordered = events.filter(event => Number.isFinite(Date.parse(event.start)))
    .slice().sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const current = ordered.find(event => event.end && Date.parse(event.start) <= now && now < Date.parse(event.end));
  if (current) return { status: 'current', event: current };
  const next = ordered.find(event => Date.parse(event.start) > now);
  return next ? { status: 'upcoming', event: next } : { status: 'complete' };
}
