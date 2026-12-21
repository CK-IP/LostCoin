import { Temporal as PolyfillTemporal } from 'temporal-polyfill';

const Temporal = (globalThis as typeof globalThis & { Temporal?: typeof PolyfillTemporal }).Temporal ?? PolyfillTemporal;
export type Kind = 'credit' | 'pack' | 'balance' | 'subscription' | 'inventory' | 'maintenance';
export type EntryType = 'spend' | 'replenish' | 'adjust' | 'done';
export interface Item {
  id: string;
  kind: Kind;
  name: string;
  start?: number;
  unitLabel?: string;
  price?: number;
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
  remainingAfter: number;
}
export const ITEM_FIELDS = ['id', 'kind', 'name', 'start', 'unitLabel', 'price', 'nextChargeDate', 'expiration', 'nextDue', 'notes'] as const;
export const ENTRY_FIELDS = ['id', 'itemId', 'type', 'amount', 'date', 'note', 'remainingAfter'] as const;
export const kinds: Kind[] = ['credit', 'pack', 'balance', 'subscription', 'inventory', 'maintenance'];
export const hasAmount = (kind: Kind) => !['subscription', 'maintenance'].includes(kind);
export const isMoney = (kind: Kind) => ['credit', 'balance', 'subscription'].includes(kind);
export const today = () => Temporal.Now.plainDateISO().toString();
function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a date in YYYY-MM-DD format.');
  return Temporal.PlainDate.from(value).toString();
}
function integer(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number.`);
}
function cleanItem(input: Omit<Item, 'id'>, id: string): Item {
  if (!kinds.includes(input.kind)) throw new Error('Choose a kind.');
  if (!input.name?.trim()) throw new Error('Name is required.');
  const item: Item = { id, kind: input.kind, name: input.name.trim() };
  if (input.expiration && !hasAmount(input.kind)) throw new Error('This kind cannot expire.');
  if (input.nextDue && input.kind === 'subscription') throw new Error('Use the next charge date for subscriptions.');
  if (hasAmount(input.kind)) {
    integer(input.start, 'Starting amount');
    item.start = input.start;
    if (['pack', 'inventory'].includes(input.kind)) {
      if (!input.unitLabel?.trim()) throw new Error('Unit is required.');
      item.unitLabel = input.unitLabel.trim();
    }
    if (input.expiration) item.expiration = calendarDate(input.expiration);
  }
  if (input.kind === 'subscription') {
    integer(input.price, 'Price');
    if (input.price < 0) throw new Error('Price cannot be negative.');
    if (!input.nextChargeDate) throw new Error('Next charge date is required.');
    item.price = input.price;
    item.nextChargeDate = calendarDate(input.nextChargeDate);
  } else if (input.nextDue) item.nextDue = calendarDate(input.nextDue);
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
  return kind === 'subscription' ? [] : kind === 'maintenance' ? ['done'] : ['spend', 'replenish', 'adjust'];
}
function delta(entry: Entry): number {
  return entry.type === 'done' ? 0 : (entry.type === 'spend' ? -1 : 1) * (entry.amount ?? 0);
}
export function remaining(item: Item, entries: readonly Entry[]): number {
  return (item.start ?? 0) + entries.filter(e => e.itemId === item.id).reduce((total, e) => total + delta(e), 0);
}
export function planEntry(item: Item, entries: readonly Entry[], input: { type: EntryType; amount?: number; date?: string; note?: string }) {
  if (!allowedActions(item.kind).includes(input.type)) throw new Error('This action is not allowed for this kind.');
  const entry: Entry = { id: crypto.randomUUID(), itemId: item.id, type: input.type, date: calendarDate(input.date ?? today()), remainingAfter: 0 };
  if (input.type !== 'done') {
    integer(input.amount, 'Amount');
    if (input.type !== 'adjust' && input.amount <= 0) throw new Error('Amount must be greater than zero.');
    entry.amount = input.amount;
  }
  if (input.note !== undefined) entry.note = input.note;
  const remainingAfter = remaining(item, entries) + delta(entry);
  if (!Number.isSafeInteger(remainingAfter)) throw new Error('Amount is too large.');
  entry.remainingAfter = remainingAfter;
  return { entry, remainingAfter, goesNegative: remainingAfter < 0 };
}
export function lastDone(entries: readonly Entry[]): string | null {
  return entries.filter(e => e.type === 'done').map(e => e.date).sort((a, b) => Temporal.PlainDate.compare(b, a))[0] ?? null;
}
export function dueDate(item: Item): string | null {
  return [item.expiration, item.nextDue, item.nextChargeDate].filter((d): d is string => !!d).sort(Temporal.PlainDate.compare)[0] ?? null;
}
export function sortForHome(items: readonly Item[]): Item[] {
  return [...items].sort((a, b) => {
    const ad = dueDate(a), bd = dueDate(b);
    return (ad && bd ? Temporal.PlainDate.compare(ad, bd) : ad ? -1 : bd ? 1 : 0) || a.name.localeCompare(b.name);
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
export function formatRemaining(item: Item, amount: number): string {
  if (isMoney(item.kind)) return `${amount < 0 ? '-' : ''}$${(Math.abs(amount) / 100).toFixed(2)}`;
  return `${amount}${item.unitLabel ? ` ${item.unitLabel}` : ''}`;
}
