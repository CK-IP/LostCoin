import { Temporal as PolyfillTemporal } from 'temporal-polyfill';

// Native Temporal where the browser has it, otherwise the locally bundled polyfill.
const Temporal =
  (globalThis as typeof globalThis & { Temporal?: typeof PolyfillTemporal }).Temporal ?? PolyfillTemporal;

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
  start?: number; // cents for money kinds, a whole count for pack/inventory
  unitLabel?: string;
  price?: number; // cents (subscription)
  nextChargeDate?: string;
  expiration?: string;
  nextDue?: string;
  notes?: string;
  schedule?: Schedule;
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
export const ITEM_FIELDS = ['id', 'kind', 'name', 'start', 'unitLabel', 'price', 'nextChargeDate', 'expiration', 'nextDue', 'notes', 'schedule'] as const;
export const ENTRY_FIELDS = ['id', 'itemId', 'type', 'amount', 'date', 'note', 'remainingAfter'] as const;

// What each kind has. Forms and validation both read from this table.
interface KindRules {
  amount: boolean; // has a starting amount, spend/replenish/adjust, and may expire
  money: boolean; // amounts are dollars (cents) rather than counts
  unit: boolean; // needs a unit label such as "classes"
  nextDue: boolean; // may have a manually entered next due date
}
const RULES: Record<Kind, KindRules> = {
  credit: { amount: true, money: true, unit: false, nextDue: true },
  pack: { amount: true, money: false, unit: true, nextDue: true },
  balance: { amount: true, money: true, unit: false, nextDue: true },
  subscription: { amount: false, money: true, unit: false, nextDue: false },
  inventory: { amount: true, money: false, unit: true, nextDue: true },
  maintenance: { amount: false, money: false, unit: false, nextDue: true },
};
export const hasAmount = (kind: Kind) => RULES[kind].amount;
export const isMoney = (kind: Kind) => RULES[kind].money;
export const usesUnit = (kind: Kind) => RULES[kind].unit;
export const takesNextDue = (kind: Kind) => RULES[kind].nextDue;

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
  const schedule: Schedule | undefined = input.schedule ?? (kind === 'subscription'
    ? { type: 'fixed', every: 1, unit: 'months', anchor: item.nextChargeDate }
    : undefined);
  if (schedule) {
    if (kind === 'pack' || kind === 'balance') throw new Error('This kind cannot repeat.');
    if (!['fixed', 'rolling'].includes(schedule.type)) throw new Error('Choose fixed or rolling.');
    if (schedule.type === 'rolling' && kind !== 'inventory' && kind !== 'maintenance') {
      throw new Error('This kind requires a fixed schedule.');
    }
    integer(schedule.every, 'Every');
    if (schedule.every < 1) throw new Error('Every must be at least 1.');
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

export function lastDone(entries: readonly Entry[]): string | null {
  return (
    entries
      .filter((e) => e.type === 'done')
      .map((e) => e.date)
      .sort((a, b) => Temporal.PlainDate.compare(b, a))[0] ?? null
  );
}

// Every occurrence is calculated from the original anchor, preserving its day.
function occurrence(schedule: Schedule, index: number) {
  return Temporal.PlainDate.from(schedule.anchor!).add(
    { [schedule.unit]: index * schedule.every }, { overflow: 'constrain' },
  );
}

// Index of the occurrence on or immediately before the given day (including negatives).
function occurrenceIndex(schedule: Schedule, on: string): number {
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

function effectiveSchedule(item: Item): Schedule | undefined {
  return item.schedule ?? (item.kind === 'subscription' && item.nextChargeDate
    ? { type: 'fixed', every: 1, unit: 'months', anchor: item.nextChargeDate }
    : undefined);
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
    .filter((e) => e.itemId === item.id && e.type === (item.kind === 'maintenance' ? 'done' : 'spend') && e.date <= on)
    .map((e) => e.date).sort(Temporal.PlainDate.compare);
  if (schedule.type === 'rolling') {
    const latest = dates.at(-1);
    return latest
      ? Temporal.PlainDate.from(latest).add({ [schedule.unit]: schedule.every }, { overflow: 'constrain' }).toString()
      : item.nextDue ?? null;
  }
  let index = 0;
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
  return [item.expiration, scheduled, !schedule ? item.nextDue : undefined]
    .filter((date): date is string => !!date).sort(Temporal.PlainDate.compare)[0] ?? null;
}

export function overdueSince(item: Item, entries: readonly Entry[] = [], on = today()): string | null {
  if (isExpired(item, on) || (item.kind !== 'inventory' && item.kind !== 'maintenance')) return null;
  const due = dueDate(item, entries, on);
  return due && Temporal.PlainDate.compare(on, due) > 0 ? due : null;
}

export function isOverdue(item: Item, entries: readonly Entry[] = [], on = today()): boolean {
  return overdueSince(item, entries, on) !== null;
}

export function statusText(item: Item, entries: readonly Entry[] = [], on = today()): string {
  if (isExpired(item, on)) return 'Expired';
  const overdue = overdueSince(item, entries, on);
  if (overdue) return `Overdue since ${overdue}`;
  const due = dueDate(item, entries, on);
  if (!due) return 'No due date';
  if (item.kind === 'subscription') return `Next charge ${due}`;
  if (item.kind === 'credit' && due === currentPeriod(item, on)?.resets) return `Resets ${due}`;
  return `Due ${due}`;
}

export function sortForHome(items: readonly Item[], logs: Record<string, readonly Entry[]> = {}, on = today()): Item[] {
  const rank = (item: Item) => {
    if (isExpired(item, on)) return 3;
    if (isOverdue(item, logs[item.id], on)) return 0;
    return dueDate(item, logs[item.id], on) ? 1 : 2;
  };
  return [...items].sort((a, b) => {
    const order = rank(a) - rank(b);
    if (order) return order;
    const ad = dueDate(a, logs[a.id], on);
    const bd = dueDate(b, logs[b.id], on);
    return (ad && bd ? Temporal.PlainDate.compare(ad, bd) : 0) || a.name.localeCompare(b.name);
  });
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
