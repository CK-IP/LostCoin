import { Temporal as PolyfillTemporal } from 'temporal-polyfill';
import {
  dueDate, effectiveSchedule, formatRemaining, hasAmount, isExpired,
  occurrence, occurrenceIndex, remaining, type Entry, type Item,
} from './items';

const Temporal =
  (globalThis as typeof globalThis & { Temporal?: typeof PolyfillTemporal }).Temporal ?? PolyfillTemporal;

export const REMINDER_DAYS = [1, 3, 7, 14, 28] as const;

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
  if (schedule?.type === 'fixed') {
    let index = occurrenceIndex(schedule, first) + 1;
    while (dates.size < 12) {
      const date = occurrence(schedule, index++).toString();
      if (date > end || (item.expiration && date > item.expiration)) break;
      dates.add(date);
    }
    if (item.expiration && item.expiration > first && item.expiration <= end) dates.add(item.expiration);
  }
  // Whole dollar amounts read naturally in a reminder; fractional dollars keep their usual formatting.
  const amount = (value: number) => formatRemaining(item, value).replace(/\.00$/, '');
  return [...dates].sort().slice(0, 12).map((date, index) => {
    const expires = date === item.expiration;
    let detail = expires ? 'expires' : item.kind === 'credit' && schedule?.type === 'fixed' ? 'resets' : 'due';
    if (item.kind === 'subscription') detail = `charges: ${amount(item.price ?? 0)}`;
    else if (index === 0 && hasAmount(item.kind)) detail += `: ${amount(remaining(item, entries, today))} left`;
    return {
      id: `lc${item.id.toLowerCase().replace(/[^0-9a-v]/g, '')}${date.replace(/-/g, '')}`,
      date,
      summary: `⚠️ ${item.name} ${detail}`,
      reminderMinutes: reminderMinutes(date, item.reminders ?? [], alertTime, timeZone),
    };
  });
}
