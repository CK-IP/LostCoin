import {
  dueDate, effectiveSchedule, formatRemaining, hasAmount, isExpired,
  occurrence, occurrenceIndex, remaining, REMINDER_DAYS, Temporal, type Entry, type Item,
} from './items';

export { REMINDER_DAYS };

export function reminderMinutes(date: string, days: readonly number[], alertTime: string, timeZone: string): number[] {
  const eventDate = Temporal.PlainDate.from(date);
  const start = eventDate.toZonedDateTime({ timeZone, plainTime: '00:00' });
  return days.map(day => {
    const alert = eventDate.subtract({ days: day }).toZonedDateTime({ timeZone, plainTime: alertTime });
    return Math.min(40320, alert.until(start, { largestUnit: 'minutes' }).total('minutes'));
  });
}

export interface PlannedEvent {
  id: string;
  date: string;
  summary: string;
  reminderMinutes: number[];
}

export function plannedEvents(
  item: Item,
  entries: readonly Entry[],
  { today, alertTime, timeZone }: { today: string; alertTime: string; timeZone: string },
): PlannedEvent[] {
  if (isExpired(item, today)) return [];
  const first = dueDate(item, entries, today);
  if (!first) return [];
  const dates = new Set([first]);
  const schedule = effectiveSchedule(item);
  const end = Temporal.PlainDate.from(today).add({ months: 12 }).toString();
  const keepsExpiration = !!item.expiration && item.expiration > first && item.expiration <= end;
  if (schedule?.type === 'fixed') {
    // Repeats start no earlier than today (the overdue first event stays); one slot is kept for the expiration.
    const from = Temporal.PlainDate.from(first > today ? first : today).subtract({ days: 1 }).toString();
    let index = occurrenceIndex(schedule, from) + 1;
    const limit = keepsExpiration ? 11 : 12;
    while (dates.size < limit) {
      const date = occurrence(schedule, index++).toString();
      if (date > end || (item.expiration && date > item.expiration)) break;
      dates.add(date);
    }
  }
  if (keepsExpiration) dates.add(item.expiration!);
  // Whole dollar amounts read naturally in a reminder; fractional dollars keep their usual formatting.
  const amount = (value: number) => formatRemaining(item, value).replace(/\.00$/, '');
  return [...dates].sort().slice(0, 12).map((date, index) => {
    const detail = (() => {
      if (item.kind === 'subscription') return `charges: ${amount(item.price ?? 0)}`;
      const verb = date === item.expiration ? 'expires' : item.kind === 'credit' && schedule?.type === 'fixed' ? 'resets' : 'due';
      return index === 0 && hasAmount(item.kind) ? `${verb}: ${amount(remaining(item, entries, today))} left` : verb;
    })();
    return {
      id: `lc${item.id.toLowerCase().replace(/[^0-9a-v]/g, '')}${date.replace(/-/g, '')}`,
      date,
      summary: `⚠️ ${item.name} ${detail}`,
      reminderMinutes: reminderMinutes(date, item.reminders ?? [], alertTime, timeZone),
    };
  });
}
