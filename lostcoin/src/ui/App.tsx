import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import {
  allowedActions,
  amountInputText,
  createItem,
  dueDate,
  formatRemaining,
  hasAmount,
  isMoney,
  isNegative,
  kinds,
  parseAmount,
  planEntry,
  remaining,
  sortForHome,
  summaryText,
  takesNextDue,
  today,
  updateItem,
  usesUnit,
  type Entry,
  type EntryType,
  type Item,
  type Kind,
} from '../domain/items';
import type { Store } from '../storage/store';
import './app.css';

const kindNames: Record<Kind, string> = {
  credit: 'Recurring credit',
  pack: 'Pack',
  balance: 'Balance',
  subscription: 'Subscription',
  inventory: 'Inventory',
  maintenance: 'Maintenance',
};
const actionNames: Record<EntryType, string> = { spend: 'Spend', replenish: 'Replenish', adjust: 'Adjust', done: 'Mark done' };

type Screen = 'home' | 'add' | 'detail' | 'edit';
type Confirm = { type: 'delete' } | { type: 'negative'; entry: Entry } | { type: 'negative-edit'; item: Item };
type Logs = Record<string, Entry[]>;

// A labelled field; the label text is also the form field name.
function Field({ label, multiline, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; multiline?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} name={label} rows={3} defaultValue={props.defaultValue as string | undefined} />
      ) : (
        <input id={id} name={label} {...props} />
      )}
    </div>
  );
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
    const optional = (key: string) => text(key) || undefined;
    setBusy(true);
    try {
      const values: Omit<Item, 'id'> = { kind, name: text('Name'), notes: text('Notes') };
      if (hasAmount(kind)) {
        values.start = parseAmount(kind, text('Starting amount'));
        values.expiration = optional('Expiration');
      }
      if (usesUnit(kind)) values.unitLabel = text('Unit');
      if (kind === 'subscription') {
        values.price = parseAmount(kind, text('Price'));
        values.nextChargeDate = text('Next charge date');
      }
      if (takesNextDue(kind)) values.nextDue = optional('Next due');
      await onSave(item ? updateItem(item, values) : createItem(values));
    } catch (e) {
      setError((e as Error).message);
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  const inputMode = isMoney(kind) ? 'decimal' : 'numeric';
  return (
    <form onSubmit={submit} aria-label={item ? 'Edit item' : 'Add item'}>
      <p className="hint">Required: name, plus amount and unit or subscription details where shown.</p>
      <div className="field">
        <label htmlFor={kindId}>Kind</label>
        <select id={kindId} name="Kind" value={kind} disabled={!!item} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {kindNames[k]}
            </option>
          ))}
        </select>
      </div>
      <Field label="Name" required defaultValue={item?.name} />
      {hasAmount(kind) && (
        <Field
          key={`start-${kind}`}
          label="Starting amount"
          inputMode={inputMode}
          required
          defaultValue={amountInputText(kind, item?.start)}
        />
      )}
      {usesUnit(kind) && <Field label="Unit" required defaultValue={item?.unitLabel} />}
      {kind === 'subscription' && (
        <>
          <Field label="Price" inputMode="decimal" required defaultValue={amountInputText(kind, item?.price)} />
          <Field label="Next charge date" type="date" required defaultValue={item?.nextChargeDate} />
        </>
      )}
      {hasAmount(kind) && <Field label="Expiration" type="date" defaultValue={item?.expiration} />}
      {takesNextDue(kind) && <Field label="Next due" type="date" defaultValue={item?.nextDue} />}
      <Field label="Notes" multiline defaultValue={item?.notes} />
      {error && (
        <p role="alert" tabIndex={-1} ref={errorRef}>
          {error}
        </p>
      )}
      <div className="actions">
        <button disabled={busy} type="submit">
          Save
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const negativeText = {
  title: 'This takes it below zero',
  body: 'Keep this entry and show the true negative remaining amount?',
  button: 'Confirm',
};
const confirmText = {
  negative: negativeText,
  'negative-edit': { ...negativeText, body: 'Save this change and show the true negative remaining amount?' },
  delete: {
    title: 'Delete this item?',
    body: 'The item and its entire log will be permanently removed.',
    button: 'Delete',
  },
};

function Confirmation({ type, busy, onConfirm, onClose }: { type: Confirm['type']; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const text = confirmText[type];
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}>
      <h1 id={id}>{text.title}</h1>
      <p>{text.body}</p>
      <div className="actions">
        <button autoFocus className="secondary" disabled={busy} onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button disabled={busy} onClick={onConfirm}>
          {text.button}
        </button>
      </div>
    </dialog>
  );
}

function HomeList({ items, logs, loaded, onOpen }: { items: Item[]; logs: Logs; loaded: boolean; onOpen: (item: Item) => void }) {
  if (!loaded) return <p>Opening your items…</p>;
  if (items.length === 0) {
    return (
      <section className="empty">
        <h2>Keep track of the things you have.</h2>
        <p>Add a credit, class pack, gift balance, subscription, supplies, or a task to maintain.</p>
      </section>
    );
  }
  return (
    <ul className="items" role="list">
      {sortForHome(items).map((item) => {
        const log = logs[item.id] ?? [];
        const due = dueDate(item);
        return (
          <li key={item.id}>
            <button className="item" onClick={() => onOpen(item)}>
              <span className="eyebrow">{kindNames[item.kind]}</span>
              <strong>{item.name}</strong>
              <span data-negative={isNegative(item, log) ? 'true' : undefined}>{summaryText(item, log)}</span>
              <small>{due ? `Due ${due}` : 'No due date'}</small>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LogTable({ item, entries }: { item: Item; entries: Entry[] }) {
  if (entries.length === 0) return <p className="hint">No entries yet.</p>;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Item log">
      <table>
        <caption>Entries in the order added</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Entry</th>
            <th scope="col">Amount</th>
            <th scope="col">Remaining-after</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{e.date}</td>
              <td>
                {actionNames[e.type]}
                {e.note && <small>{e.note}</small>}
              </td>
              <td>{e.amount === undefined ? '—' : formatRemaining(item, e.amount)}</td>
              <td data-negative={e.remainingAfter < 0 ? 'true' : undefined}>
                {e.type === 'done' ? '—' : formatRemaining(item, e.remainingAfter)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function App({ store }: { store: Store }) {
  const [items, setItems] = useState<Item[]>([]);
  const [logs, setLogs] = useState<Logs>({});
  const [screen, setScreen] = useState<Screen>('home');
  const [selected, setSelected] = useState<Item>();
  const [action, setAction] = useState<EntryType>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const directionId = useId();

  async function refresh() {
    const [allItems, allEntries] = await Promise.all([store.listItems(), store.listAllEntries()]);
    const grouped: Logs = {};
    for (const e of allEntries) (grouped[e.itemId] ??= []).push(e);
    setItems(allItems);
    setLogs(grouped);
    setLoaded(true);
  }

  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
  }, [store]);

  const titles: Record<Screen, string> = {
    home: 'What’s left',
    add: 'Add item',
    edit: 'Edit item',
    detail: selected?.name ?? 'Item',
  };
  const title = titles[screen];
  useEffect(() => {
    heading.current?.focus();
    document.title = `${title} | LostCoin`;
  }, [title]);

  const entries = selected ? logs[selected.id] ?? [] : [];

  function goHome() {
    setScreen('home');
    setSelected(undefined);
    setAction(undefined);
    setError('');
  }

  function goBack() {
    if (screen === 'edit') setScreen('detail');
    else goHome();
  }

  // After a successful write the screen moves on first, so a failed reload can't invite a duplicate save.
  async function reloadAfterSave() {
    try {
      await refresh();
    } catch {
      setError('Saved, but the list could not reload. Reload the page to see it.');
    }
  }

  async function commitItem(item: Item) {
    await store.saveItem(item);
    setConfirm(undefined);
    if (screen === 'edit') {
      setSelected(item);
      setScreen('detail');
    } else goHome();
    await reloadAfterSave();
  }

  async function saveItem(item: Item) {
    // Warn when this edit is what drops the current total below zero.
    if (screen === 'edit' && selected) {
      const after = remaining(item, entries);
      if (after < 0 && after < remaining(selected, entries)) {
        setConfirm({ type: 'negative-edit', item });
        return;
      }
    }
    await commitItem(item);
  }

  async function commitEntry(entry: Entry) {
    await store.addEntry(entry);
    setAction(undefined);
    setConfirm(undefined);
    await reloadAfterSave();
  }

  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !action || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      let amount = action === 'done' ? undefined : parseAmount(selected.kind, String(data.get('Amount')));
      if (action === 'adjust' && amount !== undefined) {
        if (amount <= 0) throw new Error('Amount must be greater than zero.');
        if (data.get('Direction') !== 'increase') amount = -amount;
      }
      const plan = planEntry(selected, entries, {
        type: action,
        amount,
        date: String(data.get('Date')),
        note: String(data.get('Note') ?? ''),
      });
      if (plan.goesNegative) setConfirm({ type: 'negative', entry: plan.entry });
      else await commitEntry(plan.entry);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAction() {
    if (busy || !confirm) return;
    setBusy(true);
    try {
      if (confirm.type === 'negative') {
        await commitEntry(confirm.entry);
      } else if (confirm.type === 'negative-edit') {
        await commitItem(confirm.item);
      } else if (selected) {
        await store.deleteItem(selected.id);
        setConfirm(undefined);
        goHome();
        await reloadAfterSave();
      }
    } catch (e) {
      setError((e as Error).message);
      setConfirm(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <span className="brand">◒ LostCoin</span>
        <span className="local">Saved on this device</span>
      </header>
      {screen !== 'home' && (
        <button className="secondary back" onClick={goBack}>
          Back
        </button>
      )}
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {error && <p role="alert">{error}</p>}

      {screen === 'home' && (
        <>
          <p className="intro">A little less to keep in your head.</p>
          <button onClick={() => setScreen('add')}>Add item</button>
          <HomeList
            items={items}
            logs={logs}
            loaded={loaded}
            onOpen={(item) => {
              setSelected(item);
              setScreen('detail');
            }}
          />
        </>
      )}

      {(screen === 'add' || screen === 'edit') && (
        <ItemForm key={selected?.id ?? 'new'} item={screen === 'edit' ? selected : undefined} onSave={saveItem} onCancel={goBack} />
      )}

      {screen === 'detail' && selected && (
        <>
          <section className="overview">
            <span className="eyebrow">{kindNames[selected.kind]}</span>
            <p className="total" data-testid="remaining" data-negative={isNegative(selected, entries) ? 'true' : undefined}>
              {summaryText(selected, entries)}
            </p>
            <dl>
              {selected.expiration && (
                <>
                  <dt>Expiration</dt>
                  <dd>{selected.expiration}</dd>
                </>
              )}
              {selected.nextDue && (
                <>
                  <dt>Next due</dt>
                  <dd>{selected.nextDue}</dd>
                </>
              )}
              {selected.nextChargeDate && (
                <>
                  <dt>Next charge date</dt>
                  <dd>{selected.nextChargeDate}</dd>
                </>
              )}
            </dl>
            {selected.notes && <p className="notes">{selected.notes}</p>}
          </section>

          <div className="actions">
            {allowedActions(selected.kind).map((type) => (
              <button
                key={type}
                onClick={() => {
                  setAction(type);
                  setError('');
                }}
              >
                {actionNames[type]}
              </button>
            ))}
          </div>

          {action && (
            <form className="entry-form" aria-label={actionNames[action]} onSubmit={submitEntry}>
              <h2>{actionNames[action]}</h2>
              {action === 'adjust' && (
                <div className="field">
                  <label htmlFor={directionId}>Direction</label>
                  <select id={directionId} name="Direction" defaultValue="decrease">
                    <option value="decrease">Decrease (correction)</option>
                    <option value="increase">Increase (refund)</option>
                  </select>
                </div>
              )}
              {action !== 'done' && <Field label="Amount" inputMode={isMoney(selected.kind) ? 'decimal' : 'numeric'} required />}
              <Field label="Date" type="date" required defaultValue={today()} />
              <Field label="Note" multiline />
              <button type="submit" disabled={busy}>
                Save entry
              </button>
            </form>
          )}

          {selected.kind !== 'subscription' && (
            <section>
              <h2>Log</h2>
              <LogTable item={selected} entries={entries} />
            </section>
          )}

          <div className="actions footer-actions">
            <button
              className="secondary"
              onClick={() => {
                setAction(undefined);
                setScreen('edit');
              }}
            >
              Edit item
            </button>
            <button className="danger" onClick={() => setConfirm({ type: 'delete' })}>
              Delete item
            </button>
          </div>
        </>
      )}

      {confirm && (
        <Confirmation type={confirm.type} busy={busy} onConfirm={() => void confirmAction()} onClose={() => setConfirm(undefined)} />
      )}
    </main>
  );
}
