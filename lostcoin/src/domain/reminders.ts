import {
  dueDate, effectiveSchedule, formatRemaining, hasAmount, isExpired,
  occurrence, occurrenceIndex, remaining, REMINDER_OPTIONS, normalizeReminders, reminderRank, Temporal, type Reminder, type Entry, type Item,
} from './items';

export { REMINDER_OPTIONS };

export const MAX_ALERTS = 400;

export interface PlannedAlert {
  id: number;
  at: number;
  title: string;
  body: string;
  itemId: string;
  date: string;
  daysBefore: Reminder;
}

export function plannedAlerts(
  list: readonly { item: Item; entries: readonly Entry[] }[],
  { now, alertTime, timeZone, limit = MAX_ALERTS }: { now: number; alertTime: string; timeZone: string; limit?: number },
): PlannedAlert[] {
  const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(timeZone).toPlainDate().toString();
  const alerts: Omit<PlannedAlert, 'id'>[] = [];
  for (const { item, entries } of list) {
    if (!item.reminders?.length) continue;
    const reminders = normalizeReminders(item.reminders);
    for (const { date, title } of dueDates(item, entries, today)) {
      const day = Temporal.PlainDate.from(date);
      for (const daysBefore of reminders) {
        const at = day.subtract(daysBefore === 'month' ? { months: 1 } : { days: daysBefore }, { overflow: 'constrain' })
          .toZonedDateTime({ timeZone, plainTime: alertTime }).epochMilliseconds;
        if (at <= now) continue;
        alerts.push({ at, title, itemId: item.id, date, daysBefore,
          body: `${daysBefore === 'month' ? 'In 1 month' : daysBefore === 1 ? 'Tomorrow' : `In ${daysBefore} days`} (${date})` });
      }
    }
  }
  const sorted = alerts.sort((a, b) => a.at - b.at || a.itemId.localeCompare(b.itemId) || reminderRank(a.daysBefore) - reminderRank(b.daysBefore) || a.date.localeCompare(b.date))
    .slice(0, limit);
  // Each alert keeps the same id in every plan; a clash is settled by walking to the next free id in key order.
  const withKey = sorted.map((alert) => ({ alert, key: `${alert.itemId}|${alert.date}|${alert.daysBefore}` }));
  const taken = new Set<number>();
  const ids = new Map<string, number>();
  for (const { key } of [...withKey].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    let id = stableId(key);
    while (taken.has(id)) id = id % ID_MAX + 1;
    taken.add(id);
    ids.set(key, id);
  }
  return withKey.map(({ alert, key }) => ({ ...alert, id: ids.get(key)! }));
}

const ID_MAX = 2147483647;

// FNV-1a over the key, folded into 1..2^31-1 (never 0).
function stableId(key: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(key)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return (hash % ID_MAX) + 1;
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
