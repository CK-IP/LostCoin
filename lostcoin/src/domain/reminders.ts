import {
  dueDate, effectiveSchedule, formatRemaining, hasAmount, isExpired,
  occurrence, occurrenceIndex, remaining, REMINDER_DAYS, Temporal, type Entry, type Item,
} from './items';

export { REMINDER_DAYS };

export const MAX_ALERTS = 400;

export interface PlannedAlert {
  id: number;
  at: number;
  title: string;
  body: string;
  itemId: string;
  date: string;
  daysBefore: number;
}

export function plannedAlerts(
  list: readonly { item: Item; entries: readonly Entry[] }[],
  { now, alertTime, timeZone, limit = MAX_ALERTS }: { now: number; alertTime: string; timeZone: string; limit?: number },
): PlannedAlert[] {
  const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(timeZone).toPlainDate().toString();
  const alerts: Omit<PlannedAlert, 'id'>[] = [];
  for (const { item, entries } of list) {
    if (!item.reminders?.length) continue;
    for (const { date, title } of dueDates(item, entries, today)) {
      const day = Temporal.PlainDate.from(date);
      for (const daysBefore of item.reminders) {
        const at = day.subtract({ days: daysBefore })
          .toZonedDateTime({ timeZone, plainTime: alertTime }).epochMilliseconds;
        if (at <= now) continue;
        alerts.push({ at, title, itemId: item.id, date, daysBefore,
          body: `${daysBefore === 1 ? 'Tomorrow' : `In ${daysBefore} days`} (${date})` });
      }
    }
  }
  return alerts.sort((a, b) => a.at - b.at || a.itemId.localeCompare(b.itemId) || a.daysBefore - b.daysBefore || a.date.localeCompare(b.date))
    .slice(0, limit).map((alert, index) => ({ ...alert, id: index + 1 }));
}

function dueDates(
  item: Item,
  entries: readonly Entry[],
  today: string,
): { date: string; title: string }[] {
  if (isExpired(item, today)) return [];
  const first = dueDate(item, entries, today);
  const end = Temporal.PlainDate.from(today).add({ months: 12 }).toString();
  if (!first || first > end) return [];
  const dates = new Set([first]);
  const schedule = effectiveSchedule(item);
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
  function detail(date: string, first: boolean) {
    if (item.kind === 'subscription') return `charges: ${amount(item.price ?? 0)}`;
    let verb = 'due';
    if (date === item.expiration) verb = 'expires';
    else if (item.kind === 'credit' && schedule?.type === 'fixed') verb = 'resets';
    return first && hasAmount(item.kind) ? `${verb}: ${amount(remaining(item, entries, today))} left` : verb;
  }
  return [...dates].sort().map((date, index) => ({ date, title: `⚠️ ${item.name} ${detail(date, index === 0)}` }));
}
