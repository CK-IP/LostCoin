import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { allowedActions, createItem, dueDate, formatRemaining, hasAmount, isMoney, kinds, lastDone, parseMoney, planEntry, remaining, sortForHome, today, updateItem, type Entry, type EntryType, type Item, type Kind } from '../domain/items';
import type { Store } from '../storage/store';
import './app.css';

const kindNames: Record<Kind, string> = { credit: 'Recurring credit', pack: 'Pack', balance: 'Balance', subscription: 'Subscription', inventory: 'Inventory', maintenance: 'Maintenance' };
const actionNames: Record<EntryType, string> = { spend: 'Spend', replenish: 'Replenish', adjust: 'Adjust', done: 'Mark done' };
function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} name={label} {...props} /></div>;
}
function NoteField({ label, defaultValue }: { label: string; defaultValue?: string }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><textarea id={id} name={label} defaultValue={defaultValue} rows={3} /></div>;
}
function numeric(text: string, kind: Kind) {
  if (isMoney(kind)) return parseMoney(text);
  if (!/^[+-]?\d+$/.test(text.trim())) throw new Error('Enter a whole number.');
  return Number(text);
}
function ItemForm({ item, onSave, onCancel }: { item?: Item; onSave: (item: Item) => Promise<void>; onCancel: () => void }) {
  const [kind, setKind] = useState<Kind>(item?.kind ?? 'credit');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const kindId = useId();
  const errorRef = useRef<HTMLParagraphElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '');
    setBusy(true);
    try {
      const values = { kind, name: text('Name'), notes: text('Notes'),
        ...(hasAmount(kind) ? { start: numeric(text('Starting amount'), kind), unitLabel: text('Unit'), expiration: text('Expiration') || undefined } : {}),
        ...(kind === 'subscription' ? { price: parseMoney(text('Price')), nextChargeDate: text('Next charge date') } : { nextDue: text('Next due') || undefined }),
      };
      await onSave(item ? updateItem(item, values) : createItem(values));
    } catch (e) { setError((e as Error).message); requestAnimationFrame(() => errorRef.current?.focus()); }
    finally { setBusy(false); }
  }
  const amountText = (amount?: number) => amount === undefined ? '' : isMoney(kind) ? (amount / 100).toFixed(2) : String(amount);
  return <form onSubmit={submit} aria-label={item ? 'Edit item' : 'Add item'}>
    <p className="hint">Required: name, plus amount and unit or subscription details where shown.</p>
    <div className="field"><label htmlFor={kindId}>Kind</label><select id={kindId} name="Kind" value={kind} disabled={!!item} onChange={e => setKind(e.target.value as Kind)}>{kinds.map(k => <option key={k} value={k}>{kindNames[k]}</option>)}</select></div>
    <Field label="Name" required defaultValue={item?.name} />
    {hasAmount(kind) && <Field key={`start-${kind}`} label="Starting amount" inputMode={isMoney(kind) ? 'decimal' : 'numeric'} required defaultValue={amountText(item?.start)} />}
    {['pack', 'inventory'].includes(kind) && <Field label="Unit" required defaultValue={item?.unitLabel} />}
    {kind === 'subscription' && <><Field label="Price" inputMode="decimal" required defaultValue={amountText(item?.price)} /><Field label="Next charge date" type="date" required defaultValue={item?.nextChargeDate} /></>}
    {hasAmount(kind) && <Field label="Expiration" type="date" defaultValue={item?.expiration} />}
    {kind !== 'subscription' && <Field label="Next due" type="date" defaultValue={item?.nextDue} />}
    <NoteField label="Notes" defaultValue={item?.notes} />
    {error && <p role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
    <div className="actions"><button disabled={busy} type="submit">Save</button><button type="button" className="secondary" onClick={onCancel}>Cancel</button></div>
  </form>;
}
function Confirmation({ type, busy, onConfirm, onClose }: { type: 'negative' | 'delete'; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-labelledby={id} onClose={onClose}>
    <h1 id={id}>{type === 'negative' ? 'This takes it below zero' : 'Delete this item?'}</h1>
    <p>{type === 'negative' ? 'Keep this entry and show the true negative remaining amount?' : 'The item and its entire log will be permanently removed.'}</p>
    <div className="actions"><button autoFocus className="secondary" disabled={busy} onClick={() => ref.current?.close()}>Cancel</button><button disabled={busy} onClick={onConfirm}>{type === 'negative' ? 'Confirm' : 'Delete'}</button></div>
  </dialog>;
}
export function App({ store }: { store: Store }) {
  const [items, setItems] = useState<Item[]>([]);
  const [logs, setLogs] = useState<Record<string, Entry[]>>({});
  const [screen, setScreen] = useState<'home' | 'add' | 'detail' | 'edit'>('home');
  const [selected, setSelected] = useState<Item>();
  const [action, setAction] = useState<EntryType>();
  const [pending, setPending] = useState<Entry>();
  const [confirmation, setConfirmation] = useState<'negative' | 'delete'>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  async function refresh() {
    const all = await store.listItems();
    const pairs = await Promise.all(all.map(async item => [item.id, await store.listEntries(item.id)] as const));
    setItems(all); setLogs(Object.fromEntries(pairs)); setLoaded(true);
  }
  useEffect(() => { void refresh().catch(e => setError(e.message)); }, [store]);
  useEffect(() => {
    heading.current?.focus();
    document.title = `${screen === 'home' ? 'What’s left' : screen === 'add' ? 'Add item' : screen === 'edit' ? 'Edit item' : selected?.name ?? 'Item'} | LostCoin`;
  }, [screen, selected?.id, selected?.name]);
  const entries = selected ? logs[selected.id] ?? [] : [];
  function goHome() { setScreen('home'); setSelected(undefined); setAction(undefined); setError(''); }
  function summary(item: Item) {
    const log = logs[item.id] ?? [];
    return item.kind === 'subscription' ? formatRemaining(item, item.price!) : item.kind === 'maintenance' ? `Last done: ${lastDone(log) ?? 'Never'}` : formatRemaining(item, remaining(item, log));
  }
  async function saveItem(item: Item) {
    await store.saveItem(item); await refresh();
    if (screen === 'edit') { setSelected(item); setScreen('detail'); } else goHome();
  }
  async function commitEntry(entry: Entry) {
    await store.addEntry(entry); await refresh(); setAction(undefined); setPending(undefined); setConfirmation(undefined);
  }
  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !action || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      const plan = planEntry(selected, entries, { type: action, ...(action === 'done' ? {} : { amount: numeric(String(data.get('Amount')), selected.kind) }), date: String(data.get('Date')), note: String(data.get('Note') ?? '') });
      if (plan.goesNegative && (action === 'spend' || action === 'adjust')) { setPending(plan.entry); setConfirmation('negative'); }
      else await commitEntry(plan.entry);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      if (confirmation === 'delete' && selected) { await store.deleteItem(selected.id); await refresh(); setConfirmation(undefined); goHome(); }
      else if (pending) await commitEntry(pending);
    } catch (e) { setError((e as Error).message); setConfirmation(undefined); }
    finally { setBusy(false); }
  }
  return <main>
    <header><span className="brand">◒ LostCoin</span><span className="local">Saved on this device</span></header>
    {screen !== 'home' && <button className="secondary back" onClick={() => { if (screen === 'edit') setScreen('detail'); else goHome(); }}>Back</button>}
    <h1 ref={heading} tabIndex={-1}>{screen === 'home' ? 'What’s left' : screen === 'add' ? 'Add item' : screen === 'edit' ? 'Edit item' : selected?.name}</h1>
    {error && <p role="alert">{error}</p>}
    {screen === 'home' && <><p className="intro">A little less to keep in your head.</p><button onClick={() => setScreen('add')}>Add item</button>
      {!loaded ? <p>Opening your items…</p> : items.length === 0 ? <section className="empty"><h2>Keep track of the things you have.</h2><p>Add a credit, class pack, gift balance, subscription, supplies, or a task to maintain.</p></section> : <ul className="items" role="list">{sortForHome(items).map(item => <li key={item.id}><button className="item" onClick={() => { setSelected(item); setScreen('detail'); }}><span className="eyebrow">{kindNames[item.kind]}</span><strong>{item.name}</strong><span data-negative={hasAmount(item.kind) && remaining(item, logs[item.id] ?? []) < 0 ? 'true' : undefined}>{summary(item)}</span><small>{dueDate(item) ? `Due ${dueDate(item)}` : 'No due date'}</small></button></li>)}</ul>}</>}
    {(screen === 'add' || screen === 'edit') && <ItemForm key={selected?.id ?? 'new'} item={screen === 'edit' ? selected : undefined} onSave={saveItem} onCancel={() => screen === 'edit' ? setScreen('detail') : goHome()} />}
    {screen === 'detail' && selected && <>
      <section className="overview"><span className="eyebrow">{kindNames[selected.kind]}</span><p className="total" data-testid="remaining" data-negative={hasAmount(selected.kind) && remaining(selected, entries) < 0 ? 'true' : undefined}>{summary(selected)}</p>
        <dl>{selected.expiration && <><dt>Expiration</dt><dd>{selected.expiration}</dd></>}{selected.nextDue && <><dt>Next due</dt><dd>{selected.nextDue}</dd></>}{selected.nextChargeDate && <><dt>Next charge date</dt><dd>{selected.nextChargeDate}</dd></>}</dl>{selected.notes && <p className="notes">{selected.notes}</p>}
      </section>
      <div className="actions">{allowedActions(selected.kind).map(type => <button key={type} onClick={() => { setAction(type); setError(''); }}>{actionNames[type]}</button>)}</div>
      {action && <form className="entry-form" aria-label={actionNames[action]} onSubmit={submitEntry}><h2>{actionNames[action]}</h2>{action !== 'done' && <Field label="Amount" inputMode={isMoney(selected.kind) ? 'decimal' : 'numeric'} required /> }<Field label="Date" type="date" required defaultValue={today()} /><NoteField label="Note" /><button type="submit" disabled={busy}>Save entry</button></form>}
      {selected.kind !== 'subscription' && <section><h2>Log</h2>{entries.length === 0 ? <p className="hint">No entries yet.</p> : <div className="table-wrap" tabIndex={0} role="region" aria-label="Item log"><table><caption>Entries in the order added</caption><thead><tr><th scope="col">Date</th><th scope="col">Entry</th><th scope="col">Amount</th><th scope="col">Remaining-after</th></tr></thead><tbody>{entries.map(e => <tr key={e.id}><td>{e.date}</td><td>{actionNames[e.type]}{e.note && <small>{e.note}</small>}</td><td>{e.amount === undefined ? '—' : formatRemaining(selected, e.amount)}</td><td data-negative={e.remainingAfter < 0 ? 'true' : undefined}>{e.type === 'done' ? '—' : formatRemaining(selected, e.remainingAfter)}</td></tr>)}</tbody></table></div>}</section>}
      <div className="actions footer-actions"><button className="secondary" onClick={() => { setAction(undefined); setScreen('edit'); }}>Edit item</button><button className="danger" onClick={() => setConfirmation('delete')}>Delete item</button></div>
    </>}
    {confirmation && <Confirmation type={confirmation} busy={busy} onConfirm={() => void confirm()} onClose={() => { setConfirmation(undefined); setPending(undefined); }} />}
  </main>;
}
