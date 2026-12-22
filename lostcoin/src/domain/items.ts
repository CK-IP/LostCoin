import { Temporal as PolyfillTemporal } from 'temporal-polyfill';

// Native Temporal where the browser has it, otherwise the locally bundled polyfill.
const Temporal =
  (globalThis as typeof globalThis & { Temporal?: typeof PolyfillTemporal }).Temporal ?? PolyfillTemporal;

export const kinds = ['credit', 'pack', 'balance', 'subscription', 'inventory', 'maintenance'] as const;
export type Kind = (typeof kinds)[number];
export type EntryType = 'spend' | 'replenish' | 'adjust' | 'done';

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
export const ITEM_FIELDS = ['id', 'kind', 'name', 'start', 'unitLabel', 'price', 'nextChargeDate', 'expiration', 'nextDue', 'notes'] as const;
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

export const today = () => Temporal.Now.plainDateISO().toString();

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

export function remaining(item: Item, entries: readonly Entry[]): number {
  return (item.start ?? 0) + entries.filter((e) => e.itemId === item.id).reduce((total, e) => total + delta(e), 0);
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
  const before = remaining(item, entries);
  const entry: Entry = {
    id: crypto.randomUUID(),
    itemId: item.id,
    type: input.type,
    date: calendarDate(input.date || today()),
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

export function dueDate(item: Item): string | null {
  return (
    [item.expiration, item.nextDue, item.nextChargeDate]
      .filter((d): d is string => !!d)
      .sort(Temporal.PlainDate.compare)[0] ?? null
  );
}

export function sortForHome(items: readonly Item[]): Item[] {
  return [...items].sort((a, b) => {
    const ad = dueDate(a);
    const bd = dueDate(b);
    if (ad && bd) return Temporal.PlainDate.compare(ad, bd) || a.name.localeCompare(b.name);
    if (ad) return -1;
    if (bd) return 1;
    return a.name.localeCompare(b.name);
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
