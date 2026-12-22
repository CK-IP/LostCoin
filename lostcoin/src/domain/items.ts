import { Temporal as PolyfillTemporal } from 'temporal-polyfill';

// Native Temporal where the browser has it, otherwise the locally bundled polyfill.
export const Temporal =
  (globalThis as typeof globalThis & { Temporal?: typeof PolyfillTemporal }).Temporal ?? PolyfillTemporal;

// Reminder choices: calendar days or one constrained calendar month before the due date.
export const REMINDER_OPTIONS = [1, 3, 7, 14, 'month'] as const;
export type Reminder = (typeof REMINDER_OPTIONS)[number];
export const reminderRank = (reminder: Reminder): number => reminder === 'month' ? 31 : reminder;
// Older phone records used 28 days for the month choice.
export function normalizeReminders(values: readonly (number | string)[]): Reminder[] {
  const normalized = Array.isArray(values) ? values.map(value => value === 28 ? 'month' : value) : [undefined];
  if (normalized.some(value => !(REMINDER_OPTIONS as readonly unknown[]).includes(value))) {
    throw new Error('Choose reminders from 1, 3, 7, 14 days or 1 month.');
  }
  return [...new Set(normalized as Reminder[])].sort((a, b) => reminderRank(a) - reminderRank(b));
}
export const reminderLabel = (reminder: Reminder) => reminder === 'month' ? '1 month' : `${reminder} ${reminder === 1 ? 'day' : 'days'}`;

// Group names match trimmed and ignoring capital letters.
export const groupKey = (group?: string) => group?.trim().toLowerCase() ?? '';
// The spelling already used by another item for this group (other than in `except`), else the name as typed.
export function canonicalGroup(name: string, items: readonly Item[], except?: string): string {
  const key = groupKey(name);
  return items.find(item => groupKey(item.group) === key && key !== groupKey(except))?.group ?? name.trim();
}

export const kinds = ['credit', 'pack', 'balance', 'subscription', 'inventory', 'maintenance'] as const;
export type Kind = (typeof kinds)[number];
export type EntryType = 'spend' | 'replenish' | 'adjust' | 'done';

export interface Schedule {
  type: 'fixed' | 'rolling';
  every: number;
  unit: 'days' | 'weeks' | 'months';
  anchor?: string;
}

export interface Item {
  id: string;
  kind: Kind;
  name: string;
  group?: string;
  start?: number; // cents for money kinds, a whole count for pack/inventory
  unitLabel?: string;
  price?: number; // cents (subscription)
  nextChargeDate?: string;
  expiration?: string;
  nextDue?: string;
  notes?: string;
  schedule?: Schedule;
  reminders?: (number | 'month')[]; // Saving validates numbers and migrates legacy phone records.
}

export interface Entry {
  id: string;
  itemId: string;
  type: EntryType;
  amount?: number;
  date: string;
  note?: string;
  remainingAfter: number; // remaining at the time the entry was logged; never recalculated
}

// Only these fields are ever stored (no card numbers, accounts or logins).
export const ITEM_FIELDS = ['id', 'kind', 'name', 'group', 'start', 'unitLabel', 'price', 'nextChargeDate', 'expiration', 'nextDue', 'notes', 'schedule', 'reminders'] as const;
export const ENTRY_FIELDS = ['id', 'itemId', 'type', 'amount', 'date', 'note', 'remainingAfter'] as const;

// What each kind has. Forms and validation both read from this table.
interface KindRules {
  amount: boolean; // has a starting amount, spend/replenish/adjust, and may expire
  money: boolean; // amounts are dollars (cents) rather than counts
  unit: boolean; // needs a unit label such as "classes"
  nextDue: boolean; // may have a manually entered next due date
  // none: never repeats; fixed: fixed dates only; any: fixed or rolling (and can be overdue);
  // required: always repeats on fixed dates (defaults to monthly)
  repeat: 'none' | 'fixed' | 'any' | 'required';
}
const RULES: Record<Kind, KindRules> = {
  credit: { amount: true, money: true, unit: false, nextDue: true, repeat: 'fixed' },
  pack: { amount: true, money: false, unit: true, nextDue: true, repeat: 'none' },
  balance: { amount: true, money: true, unit: false, nextDue: true, repeat: 'none' },
  subscription: { amount: false, money: true, unit: false, nextDue: false, repeat: 'required' },
  inventory: { amount: true, money: false, unit: true, nextDue: true, repeat: 'any' },
  maintenance: { amount: false, money: false, unit: false, nextDue: true, repeat: 'any' },
};
export const hasAmount = (kind: Kind) => RULES[kind].amount;
export const isMoney = (kind: Kind) => RULES[kind].money;
export const usesUnit = (kind: Kind) => RULES[kind].unit;
export const takesNextDue = (kind: Kind) => RULES[kind].nextDue;
export const canRepeat = (kind: Kind) => RULES[kind].repeat !== 'none';
export const mustRepeat = (kind: Kind) => RULES[kind].repeat === 'required';
export const allowsRolling = (kind: Kind) => RULES[kind].repeat === 'any'; // these kinds can also be overdue
// Where the entry log moves a due date forward: a "done" for maintenance, a spend (one used up) for inventory.
const DUE_ENTRY: Partial<Record<Kind, EntryType>> = { maintenance: 'done', inventory: 'spend' };

// Schedule presets shown on the form. Calendar presets are anchored on this Jan 1.
export const CALENDAR_ANCHOR = '2000-01-01';
export type Repeat = 'none' | 'monthly' | 'quarterly' | 'twice-a-year' | 'yearly' | 'custom';
const PRESET_MONTHS: Partial<Record<Repeat, number>> = { monthly: 1, quarterly: 3, 'twice-a-year': 6, yearly: 12 };
const monthlyFrom = (anchor?: string): Schedule => ({ type: 'fixed', every: 1, unit: 'months', anchor });

export function repeatOptions(kind: Kind): Repeat[] {
  const presets: Repeat[] = ['monthly', 'quarterly', 'twice-a-year', 'yearly', 'custom'];
  return mustRepeat(kind) ? presets : ['none', ...presets];
}

// A manually typed next due date applies only when no fixed schedule decides the date.
export const usesManualDue = (kind: Kind, schedule?: Pick<Schedule, 'type'>) =>
  takesNextDue(kind) && (!schedule || schedule.type === 'rolling');

export interface ScheduleChoice {
  repeat: Repeat;
  rolling: boolean;
  yearlyReset: 'calendar' | 'anniversary';
  anniversary?: string;
  every?: number;
  interval: Schedule['unit'];
  startsOn?: string;
}

// Only the choice fields that matter for the chosen repeat, so two choices compare equal exactly when they describe
// the same schedule.
function choiceKey(kind: Kind, c: ScheduleChoice): string {
  if (c.repeat === 'none') return 'none';
  if (c.rolling && allowsRolling(kind)) return JSON.stringify([c.repeat, 'rolling', c.every, c.interval]);
  if (c.repeat === 'custom') return JSON.stringify([c.repeat, c.every, c.interval, c.startsOn || undefined]);
  if (c.repeat === 'yearly' && c.yearlyReset === 'anniversary') return JSON.stringify([c.repeat, 'anniversary', c.anniversary || undefined]);
  return c.repeat;
}

// Form choices -> stored schedule. An edit that leaves the schedule unchanged keeps the saved one exactly
// (a changed subscription charge date counts as a change). Otherwise it is built fresh; subscriptions are
// anchored on their next charge date.
export function scheduleFromChoice(
  kind: Kind,
  choice: ScheduleChoice,
  nextChargeDate?: string,
  previous?: Item,
): Schedule | undefined {
  if (
    previous?.schedule &&
    previous.kind === kind &&
    (kind !== 'subscription' || nextChargeDate === previous.nextChargeDate) &&
    choiceKey(kind, choice) === choiceKey(kind, choiceFromSchedule(previous))
  ) {
    return previous.schedule;
  }
  if (!canRepeat(kind) || choice.repeat === 'none') return undefined;
  const custom = choice.repeat === 'custom';
  const schedule: Schedule = {
    type: choice.rolling && allowsRolling(kind) ? 'rolling' : 'fixed',
    every: custom ? choice.every ?? 0 : PRESET_MONTHS[choice.repeat]!,
    unit: custom ? choice.interval : 'months',
  };
  if (schedule.type === 'fixed') {
    if (kind === 'subscription') schedule.anchor = nextChargeDate;
    else if (custom) schedule.anchor = choice.startsOn;
    else if (choice.repeat === 'yearly' && choice.yearlyReset === 'anniversary') schedule.anchor = choice.anniversary;
    else if (allowsRolling(kind)) schedule.anchor = nextCalendarStart(schedule);
    else schedule.anchor = CALENDAR_ANCHOR;
  }
  return schedule;
}

// Calendar presets for tasks start at the next series date on or after today, so a new item is not overdue.
function nextCalendarStart(schedule: Schedule): string {
  const series = { ...schedule, anchor: CALENDAR_ANCHOR };
  const index = occurrenceIndex(series, today());
  const date = occurrence(series, index).toString();
  return date >= today() ? date : occurrence(series, index + 1).toString();
}

// A months schedule starts on a calendar boundary when its anchor is the 1st of a month that begins a period
// (Jan for yearly, Jan/Jul for twice-a-year, and so on).
function isCalendarAligned(schedule: Schedule): boolean {
  if (!schedule.anchor) return false;
  const { month, day } = Temporal.PlainDate.from(schedule.anchor);
  return day === 1 && (month - 1) % schedule.every === 0;
}

// Stored schedule -> form choices (the inverse of scheduleFromChoice).
export function choiceFromSchedule(item?: Item): ScheduleChoice {
  const schedule = item?.schedule;
  const choice: ScheduleChoice = {
    repeat: item && mustRepeat(item.kind) ? 'monthly' : 'none',
    rolling: schedule?.type === 'rolling',
    yearlyReset: 'calendar',
    interval: schedule?.unit ?? 'months',
  };
  if (!schedule) return choice;
  const preset = (Object.keys(PRESET_MONTHS) as Repeat[]).find((key) => PRESET_MONTHS[key] === schedule.every);
  if (schedule.unit === 'months' && preset) {
    if (schedule.type === 'rolling' || item?.kind === 'subscription' || isCalendarAligned(schedule)) return { ...choice, repeat: preset };
    if (preset === 'yearly') return { ...choice, repeat: 'yearly', yearlyReset: 'anniversary', anniversary: schedule.anchor };
  }
  return { ...choice, repeat: 'custom', every: schedule.every, startsOn: schedule.anchor };
}

export function today(): string {
  const date = new Date();
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a date in YYYY-MM-DD format.');
  return Temporal.PlainDate.from(value).toString();
}

function integer(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number.`);
}

function cleanItem(input: Omit<Item, 'id'>, id: string): Item {
  const { kind } = input;
  if (!kinds.includes(kind)) throw new Error('Choose a kind.');
  if (!input.name?.trim()) throw new Error('Name is required.');
  if (input.expiration && !hasAmount(kind)) throw new Error('This kind cannot expire.');
  if (input.nextDue && !takesNextDue(kind)) throw new Error('Use the next charge date for subscriptions.');

  const item: Item = { id, kind, name: input.name.trim() };
  if (input.group?.trim()) item.group = input.group.trim();
  if (input.reminders !== undefined) {
    const reminders = normalizeReminders(input.reminders);
    if (reminders.length) item.reminders = reminders;
  }
  if (hasAmount(kind)) {
    integer(input.start, 'Starting amount');
    if (input.start < 0) throw new Error('Starting amount cannot be negative.');
    item.start = input.start;
    if (input.expiration) item.expiration = calendarDate(input.expiration);
  }
  if (usesUnit(kind)) {
    if (!input.unitLabel?.trim()) throw new Error('Unit is required.');
    item.unitLabel = input.unitLabel.trim();
  }
  if (kind === 'subscription') {
    integer(input.price, 'Price');
    if (input.price < 0) throw new Error('Price cannot be negative.');
    if (!input.nextChargeDate) throw new Error('Next charge date is required.');
    item.price = input.price;
    item.nextChargeDate = calendarDate(input.nextChargeDate);
  }
  if (input.nextDue) item.nextDue = calendarDate(input.nextDue);
  const schedule = input.schedule ?? (mustRepeat(kind) ? monthlyFrom(item.nextChargeDate) : undefined);
  if (schedule) {
    if (!canRepeat(kind)) throw new Error('This kind cannot repeat.');
    if (!['fixed', 'rolling'].includes(schedule.type)) throw new Error('Choose fixed or rolling.');
    if (schedule.type === 'rolling' && !allowsRolling(kind)) throw new Error('This kind requires a fixed schedule.');
    integer(schedule.every, 'Every');
    if (schedule.every < 1) throw new Error('Every must be at least 1.');
    if (schedule.every > 1000) throw new Error('Every must be 1000 or less.');
    if (!['days', 'weeks', 'months'].includes(schedule.unit)) throw new Error('Choose an interval.');
    item.schedule = { type: schedule.type, every: schedule.every, unit: schedule.unit };
    if (schedule.type === 'fixed') {
      if (!schedule.anchor) throw new Error('A fixed schedule needs an anchor date.');
      item.schedule.anchor = calendarDate(schedule.anchor);
    }
  }
  if (input.notes !== undefined) item.notes = input.notes;
  return item;
}

export function createItem(input: Omit<Item, 'id'>): Item {
  return cleanItem(input, crypto.randomUUID());
}

export function updateItem(item: Item, changes: Partial<Omit<Item, 'id'>>): Item {
  return cleanItem({ ...item, ...changes }, item.id);
}

export function allowedActions(kind: Kind): EntryType[] {
  if (hasAmount(kind)) return ['spend', 'replenish', 'adjust'];
  return kind === 'maintenance' ? ['done'] : [];
}

function delta(entry: Entry): number {
  switch (entry.type) {
    case 'spend':
      return -(entry.amount ?? 0);
    case 'replenish':
    case 'adjust': // adjust amounts are signed: -500 corrects down, +1000 is a refund
      return entry.amount ?? 0;
    case 'done':
      return 0;
  }
}

export function remaining(item: Item, entries: readonly Entry[] = [], on = today()): number {
  if (isExpired(item, on)) return 0;
  const period = item.kind === 'credit' ? currentPeriod(item, on) : null;
  return (item.start ?? 0) + entries
    .filter((e) => e.itemId === item.id && (!period || (e.date >= period.start && e.date <= period.end)))
    .reduce((total, e) => total + delta(e), 0);
}

export function isNegative(item: Item, entries: readonly Entry[]): boolean {
  return hasAmount(item.kind) && remaining(item, entries) < 0;
}

export function planEntry(
  item: Item,
  entries: readonly Entry[],
  input: { type: EntryType; amount?: number; date?: string; note?: string },
) {
  if (!allowedActions(item.kind).includes(input.type)) throw new Error('This action is not allowed for this kind.');
  let amount: number | undefined;
  if (input.type !== 'done') {
    integer(input.amount, 'Amount');
    if (input.type !== 'adjust' && input.amount <= 0) throw new Error('Amount must be greater than zero.');
    amount = input.amount;
  }
  const date = calendarDate(input.date || today());
  if (isExpired(item, date)) throw new Error('This entry is dated after expiration.');
  const before = remaining(item, entries, date);
  const entry: Entry = {
    id: crypto.randomUUID(),
    itemId: item.id,
    type: input.type,
    date,
    remainingAfter: 0,
  };
  if (amount !== undefined) entry.amount = amount;
  if (input.note !== undefined) entry.note = input.note;
  entry.remainingAfter = before + delta(entry);
  if (!Number.isSafeInteger(entry.remainingAfter)) throw new Error('Amount is too large.');
  // Warn only when this entry is what takes (or keeps pushing) the amount below zero.
  const goesNegative = entry.remainingAfter < 0 && entry.remainingAfter < before;
  return { entry, remainingAfter: entry.remainingAfter, goesNegative };
}

// The item as it should be saved after an entry: a done/spend clears a one-time "Next due" (no schedule).
export function afterEntry(item: Item, entry: Entry): Item {
  if (item.schedule || !allowsRolling(item.kind) || !item.nextDue || entry.type !== DUE_ENTRY[item.kind]) return item;
  const { nextDue: _cleared, ...rest } = item;
  return rest;
}

export function lastDone(entries: readonly Entry[]): string | null {
  return (
    entries
      .filter((e) => e.type === 'done')
      .map((e) => e.date)
      .sort((a, b) => Temporal.PlainDate.compare(b, a))[0] ?? null
  );
}

// Every occurrence is calculated from the original anchor, preserving its day.
export function occurrence(schedule: Schedule, index: number) {
  return Temporal.PlainDate.from(schedule.anchor!).add(
    { [schedule.unit]: index * schedule.every }, { overflow: 'constrain' },
  );
}

// Index of the occurrence on or immediately before the given day (including negatives).
export function occurrenceIndex(schedule: Schedule, on: string): number {
  const anchor = Temporal.PlainDate.from(schedule.anchor!);
  const date = Temporal.PlainDate.from(on);
  const distance = schedule.unit === 'months'
    ? (date.year - anchor.year) * 12 + date.month - anchor.month
    : anchor.until(date, { largestUnit: 'days' }).days / (schedule.unit === 'weeks' ? 7 : 1);
  let index = Math.floor(distance / schedule.every);
  while (Temporal.PlainDate.compare(occurrence(schedule, index), date) > 0) index--;
  while (Temporal.PlainDate.compare(occurrence(schedule, index + 1), date) <= 0) index++;
  return index;
}

// Items saved before schedules existed: a subscription still charges monthly from its next charge date.
export function effectiveSchedule(item: Item): Schedule | undefined {
  return item.schedule ?? (mustRepeat(item.kind) && item.nextChargeDate ? monthlyFrom(item.nextChargeDate) : undefined);
}

export function currentPeriod(item: Item, on = today()): { start: string; end: string; resets: string } | null {
  const schedule = effectiveSchedule(item);
  if (!schedule || schedule.type !== 'fixed') return null;
  const index = occurrenceIndex(schedule, on);
  const next = occurrence(schedule, index + 1);
  return { start: occurrence(schedule, index).toString(), end: next.subtract({ days: 1 }).toString(), resets: next.toString() };
}

export function isExpired(item: Item, on = today()): boolean {
  return !!item.expiration && Temporal.PlainDate.compare(on, item.expiration) > 0;
}

function taskDue(item: Item, entries: readonly Entry[], schedule: Schedule, on: string): string | null {
  const dates = entries
    .filter((e) => e.itemId === item.id && e.type === DUE_ENTRY[item.kind] && e.date <= on)
    .map((e) => e.date).sort(Temporal.PlainDate.compare);
  if (schedule.type === 'rolling') {
    const latest = dates.at(-1);
    return latest
      ? Temporal.PlainDate.from(latest).add({ [schedule.unit]: schedule.every }, { overflow: 'constrain' }).toString()
      : item.nextDue ?? null;
  }
  // Never done: due at the latest date already reached (but not before the anchor).
  let index = dates.length ? 0 : Math.max(0, occurrenceIndex(schedule, on));
  for (const date of dates) {
    if (Temporal.PlainDate.compare(date, occurrence(schedule, index - 1)) > 0) {
      index = Math.max(index + 1, occurrenceIndex(schedule, date) + 1);
    }
  }
  return occurrence(schedule, index).toString();
}

export function dueDate(item: Item, entries: readonly Entry[] = [], on = today()): string | null {
  const schedule = effectiveSchedule(item);
  let scheduled: string | null = null;
  if (schedule) {
    if (item.kind === 'credit') scheduled = currentPeriod(item, on)?.resets ?? null;
    else if (item.kind === 'subscription') {
      const index = Math.max(0, occurrenceIndex(schedule, on));
      const date = occurrence(schedule, index).toString();
      scheduled = date >= on ? date : occurrence(schedule, index + 1).toString();
    } else scheduled = taskDue(item, entries, schedule, on);
  }
  return [item.expiration, scheduled, !schedule ? item.nextDue : undefined] // rolling uses nextDue inside taskDue
    .filter((date): date is string => !!date).sort(Temporal.PlainDate.compare)[0] ?? null;
}

export function overdueSince(item: Item, entries: readonly Entry[] = [], on = today()): string | null {
  return overdueFrom(item, dueDate(item, entries, on), on);
}

function overdueFrom(item: Item, due: string | null, on: string): string | null {
  if (!allowsRolling(item.kind) || isExpired(item, on)) return null;
  return due && Temporal.PlainDate.compare(on, due) > 0 ? due : null;
}

export function isOverdue(item: Item, entries: readonly Entry[] = [], on = today()): boolean {
  return overdueSince(item, entries, on) !== null;
}

export function statusText(item: Item, entries: readonly Entry[] = [], on = today()): string {
  if (isExpired(item, on)) return 'Expired';
  const due = dueDate(item, entries, on);
  const overdue = overdueFrom(item, due, on);
  if (overdue) return `Overdue since ${overdue}`;
  if (!due) return 'No due date';
  if (item.kind === 'subscription') return `Next charge ${due}`;
  if (item.kind === 'credit' && due === currentPeriod(item, on)?.resets) return `Resets ${due}`;
  return `Due ${due}`;
}

export function sortForHome(items: readonly Item[], logs: Record<string, readonly Entry[]> = {}, on = today()): Item[] {
  // Work out each item's due date and group once: overdue, then dated, then undated, then expired.
  const rows = items.map((item) => {
    const due = dueDate(item, logs[item.id], on);
    const rank = isExpired(item, on) ? 3 : overdueFrom(item, due, on) ? 0 : due ? 1 : 2;
    return { item, due, rank };
  });
  rows.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.due && b.due ? Temporal.PlainDate.compare(a.due, b.due) : 0) ||
      a.item.name.localeCompare(b.item.name),
  );
  return rows.map((row) => row.item);
}

export function parseMoney(text: string): number {
  const value = text.trim().replace(/\$/g, '').replace(/,/g, '');
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(value)) throw new Error('Enter an amount with at most two decimal places.');
  const [whole, fraction = ''] = value.replace(/^[+-]/, '').split('.');
  const cents = (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) * (value.startsWith('-') ? -1 : 1);
  integer(cents, 'Amount');
  return cents;
}

// Text typed into an amount field -> cents (money kinds) or a whole count.
export function parseAmount(kind: Kind, text: string): number {
  if (isMoney(kind)) return parseMoney(text);
  if (!/^[+-]?\d+$/.test(text.trim())) throw new Error('Enter a whole number.');
  return Number(text);
}

// An amount as it appears in an edit field: "19.99" for money, "10" for counts.
export function amountInputText(kind: Kind, amount?: number): string {
  if (amount === undefined) return '';
  return isMoney(kind) ? (amount / 100).toFixed(2) : String(amount);
}

export function formatRemaining(item: Item, amount: number): string {
  if (isMoney(item.kind)) return `${amount < 0 ? '-' : ''}$${amountInputText(item.kind, Math.abs(amount))}`;
  return `${amount}${item.unitLabel ? ` ${item.unitLabel}` : ''}`;
}

// The one-line status shown for an item: what's left, the price, or when it was last done.
export function summaryText(item: Item, entries: readonly Entry[]): string {
  if (item.kind === 'subscription') return formatRemaining(item, item.price ?? 0);
  if (item.kind === 'maintenance') return `Last done: ${lastDone(entries) ?? 'Never'}`;
  return formatRemaining(item, remaining(item, entries));
}
