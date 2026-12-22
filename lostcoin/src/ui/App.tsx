import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import {
  allowedActions,
  allowsRolling,
  amountInputText,
  canRepeat,
  choiceFromSchedule,
  createItem,
  isExpired,
  statusText,
  formatRemaining,
  hasAmount,
  isMoney,
  isNegative,
  kinds,
  afterEntry,
  parseAmount,
  planEntry,
  remaining,
  REMINDER_DAYS,
  repeatOptions,
  scheduleFromChoice,
  sortForHome,
  summaryText,
  today,
  updateItem,
  usesManualDue,
  usesUnit,
  type Entry,
  type EntryType,
  type Item,
  type Kind,
  type Schedule,
  type ScheduleChoice,
} from '../domain/items';
import type { Settings, Store } from '../storage/store';
import { accessExpired, disconnectKey, finishConnect, redirectUri, silentFailedKey, startConnect } from '../calendar/google';
import { disconnectGoogle, finishDisconnect, syncCalendar, type SyncStatus } from '../calendar/sync';
import './app.css';

const kindNames: Record<Kind, string> = {
  credit: 'Recurring credit',
  pack: 'Pack',
  balance: 'Balance',
  subscription: 'Subscription',
  inventory: 'Inventory',
  maintenance: 'Maintenance',
};
const statusNames: Record<SyncStatus, string> = {
  synced: 'synced',
  reconnect: 'reconnect needed',
  offline: 'waiting for a connection',
  blocked: 'Google refused access — check that the Google Calendar API is turned on and you are a test user',
  'not-connected': 'not connected',
};
const couldNotDelete = 'Disconnected. The LostCoin calendar could not be deleted. Delete it in Google Calendar (Settings → the LostCoin calendar → Remove calendar).';
const actionNames: Record<EntryType, string> = { spend: 'Spend', replenish: 'Replenish', adjust: 'Adjust', done: 'Mark done' };

type Screen = 'home' | 'add' | 'detail' | 'edit' | 'settings';
type Confirm = { type: 'delete' | 'disconnect' } | { type: 'negative'; entry: Entry } | { type: 'negative-edit'; item: Item };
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

function SelectField({ label, value, options, onChange }: {
  label: string; value: string; options: readonly string[]; onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <select id={id} name={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
  </div>;
}

function ItemForm({ item, onSave, onCancel }: { item?: Item; onSave: (item: Item) => Promise<void>; onCancel: () => void }) {
  const [kind, setKind] = useState<Kind>(item?.kind ?? 'credit');
  const [choice, setChoice] = useState<ScheduleChoice>(() => choiceFromSchedule(item));
  const choose = (change: Partial<ScheduleChoice>) => setChoice((current) => ({ ...current, ...change }));
  const repeats = canRepeat(kind) && choice.repeat !== 'none';
  const rolling = repeats && allowsRolling(kind) && choice.rolling;
  const anchorFromUser = repeats && !rolling && kind !== 'subscription'; // subscriptions anchor on their charge date
  const showsNextDue = usesManualDue(kind, repeats ? { type: rolling ? 'rolling' : 'fixed' } : undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const kindId = useId();
  const remindersId = useId();
  const errorRef = useRef<HTMLParagraphElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '');
    const optional = (key: string) => text(key) || undefined;
    setBusy(true);
    try {
      const values: Omit<Item, 'id'> = { kind, name: text('Name'), notes: text('Notes'), schedule: undefined, nextDue: undefined };
      values.reminders = data.getAll('reminders').map(Number);
      if (hasAmount(kind)) {
        values.start = parseAmount(kind, text('Starting amount'));
        values.expiration = optional('Expiration');
      }
      if (usesUnit(kind)) values.unitLabel = text('Unit');
      if (kind === 'subscription') {
        values.price = parseAmount(kind, text('Price'));
        values.nextChargeDate = text('Next charge date');
      }
      values.schedule = scheduleFromChoice(
        kind,
        { ...choice, every: Number(text('Every')), anniversary: text('Anniversary date'), startsOn: text('Starts on') },
        values.nextChargeDate,
        item,
      );
      if (showsNextDue) values.nextDue = optional('Next due');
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
        <select id={kindId} name="Kind" value={kind} disabled={!!item} onChange={(e) => {
          const next = e.target.value as Kind;
          setKind(next);
          choose({ repeat: repeatOptions(next)[0] });
        }}>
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
      {canRepeat(kind) && (
        <SelectField
          label="Repeats"
          value={choice.repeat}
          options={repeatOptions(kind)}
          onChange={(value) => choose({ repeat: value as ScheduleChoice['repeat'] })}
        />
      )}
      {repeats && allowsRolling(kind) && (
        <SelectField
          label="Counts from"
          value={choice.rolling ? 'rolling' : 'fixed'}
          options={['fixed', 'rolling']}
          onChange={(value) => choose({ rolling: value === 'rolling' })}
        />
      )}
      {anchorFromUser && choice.repeat === 'yearly' && (
        <>
          <SelectField
            label="Yearly reset"
            value={choice.yearlyReset}
            options={['calendar', 'anniversary']}
            onChange={(value) => choose({ yearlyReset: value as ScheduleChoice['yearlyReset'] })}
          />
          {choice.yearlyReset === 'anniversary' && (
            <Field label="Anniversary date" type="date" required defaultValue={choice.anniversary} />
          )}
        </>
      )}
      {repeats && choice.repeat === 'custom' && (
        <>
          <Field label="Every" type="number" min={1} max={1000} step={1} required defaultValue={choice.every ?? 1} />
          <SelectField
            label="Interval"
            value={choice.interval}
            options={['days', 'weeks', 'months']}
            onChange={(value) => choose({ interval: value as Schedule['unit'] })}
          />
          {anchorFromUser && <Field label="Starts on" type="date" required defaultValue={choice.startsOn} />}
        </>
      )}
      {hasAmount(kind) && <Field label="Expiration" type="date" defaultValue={item?.expiration} />}
      {showsNextDue && <Field label="Next due" type="date" defaultValue={item?.nextDue} />}
      <fieldset className="reminders">
        <legend>Reminders</legend>
        {REMINDER_DAYS.map(day => (
          <div className="checkbox-field" key={day}>
            <input id={`${remindersId}-${day}`} type="checkbox" name="reminders" value={day} defaultChecked={item?.reminders?.includes(day) ?? false} />
            <label htmlFor={`${remindersId}-${day}`}>{day} {day === 1 ? 'day' : 'days'} before</label>
          </div>
        ))}
      </fieldset>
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

function SettingsForm({ store, navigate, status, onSave }: { store: Store; navigate: (url: string) => void; status: SyncStatus; onSave: () => void }) {
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectMessage, setDisconnectMessage] = useState('');
  const address = redirectUri();

  useEffect(() => {
    let active = true;
    void store.getSettings().then(value => {
      if (active) setSettings(value);
    }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [store, status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      const changes = {
        alertTime: String(data.get('Alert time')),
        googleAccountEmail: String(data.get('Google account email') ?? '').trim() || undefined,
        // The app ID is locked while connected (a disabled field sends nothing).
        ...(settings?.connected ? {} : { googleClientId: String(data.get('Google app ID') ?? '').trim() || undefined }),
      };
      await store.saveSettings(changes);
      setSettings(await store.getSettings());
      setSaved(true);
      onSave();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {settings ? <>
      <form onSubmit={submit}>
        <Field label="Alert time" type="time" required defaultValue={settings.alertTime} />
        <Field label="Google app ID" type="text" autoCorrect="off" autoCapitalize="none" spellCheck={false} defaultValue={settings.googleClientId} disabled={settings.connected} />
        {settings.connected && <p className="hint">Disconnect Google first to change the app ID.</p>}
        <Field label="Google account email" type="email" autoComplete="email" autoCorrect="off" autoCapitalize="none" spellCheck={false} defaultValue={settings.googleAccountEmail} />
        <p className="hint">Optional. If your phone has more than one Google account, type the one LostCoin uses.</p>
        <button type="submit" disabled={busy}>Save settings</button>
        {saved && <p role="status">Settings saved.</p>}
      </form>
      <section>
        <h2>Google</h2>
        <p className="calendar-status">Calendar: {statusNames[status]}</p>
        {settings.connected ? <>
          <p>Connected to Google Calendar</p>
          {accessExpired(settings) && <button type="button" onClick={() => void startConnect(store, navigate).catch((e: Error) => setError(e.message))}>Reconnect Google</button>}
          <button type="button" onClick={() => setDisconnecting(true)}>Disconnect Google</button>
        </> : settings.googleClientId
          ? <button type="button" onClick={() => void startConnect(store, navigate).catch((e: Error) => setError(e.message))}>Connect Google</button>
          : <p>Google setup not finished</p>}
        {disconnectMessage && <p role="status">{disconnectMessage}</p>}
        {disconnecting && <Confirmation type="disconnect" busy={busy} onClose={() => setDisconnecting(false)} onConfirm={() => {
          if (busy) return;
          setBusy(true);
          void disconnectGoogle(store, navigate).then(async ({ calendarDeleted, redirected }) => {
            setSettings(await store.getSettings());
            if (redirected) return;
            setDisconnectMessage(calendarDeleted ? 'Disconnected.' : couldNotDelete);
            onSave();
          }).catch((e: Error) => setError(e.message)).finally(() => { setBusy(false); setDisconnecting(false); });
        }} />}
      </section>
    </> : <p>Opening settings…</p>}
    <p className="setup-address">Web address for Google setup: <span>{address}</span></p>
  </>;
}

const negativeText = {
  title: 'This takes it below zero',
  body: 'Keep this entry and show the true negative remaining amount?',
  button: 'Confirm',
};
const confirmText = {
  disconnect: {
    title: 'Disconnect Google?',
    body: "LostCoin stops updating your calendar and deletes its LostCoin calendar on this device's Google account. Your items stay here.",
    button: 'Disconnect',
  },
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
        <button type="button" autoFocus className="secondary" disabled={busy} onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={onConfirm}>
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
      {sortForHome(items, logs).map((item) => {
        const log = logs[item.id] ?? [];
        return (
          <li key={item.id}>
            <button type="button" className="item" data-expired={isExpired(item) ? 'true' : undefined} onClick={() => onOpen(item)}>
              <span className="eyebrow">{kindNames[item.kind]}</span>
              <strong>{item.name}</strong>
              <span data-negative={isNegative(item, log) ? 'true' : undefined}>{summaryText(item, log)}</span>
              <small>{statusText(item, log)}</small>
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

const defaultNavigate = (url: string) => window.location.assign(url);

// Typed loosely so a Vitest mock (which is also constructable) can be passed in tests.
type Navigate = (url: string) => void;
export function App({ store, navigate: navigateProp = defaultNavigate }: { store: Store; navigate?: Navigate | (new (...args: any[]) => unknown) }) {
  const navigate = navigateProp as Navigate;
  const [items, setItems] = useState<Item[]>([]);
  const [logs, setLogs] = useState<Logs>({});
  const [screen, setScreen] = useState<Screen>('home');
  const [selected, setSelected] = useState<Item>();
  const [action, setAction] = useState<EntryType>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [calendarStatus, setCalendarStatus] = useState<SyncStatus>('not-connected');
  const [notice, setNotice] = useState('');
  const currentScreen = useRef(screen);
  currentScreen.current = screen;
  const mounted = useRef(false);
  const endedDisconnect = useRef(false);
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

  async function sync(renew = false) {
    try {
      const settings = await store.getSettings();
      if (renew && settings.connected && accessExpired(settings) && navigator.onLine && !sessionStorage.getItem(silentFailedKey)) {
        // Check-and-set with no await between, so a second wake-up sees it.
        sessionStorage.setItem(silentFailedKey, 'true');
        await startConnect(store, navigate, { silent: true });
        return;
      }
      const status = await syncCalendar(store);
      if (mounted.current) setCalendarStatus(status);
    } catch { /* Sync must never interfere with local saves. */ }
  }

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void refresh().catch((e) => { if (active) setError(e.message); });
    void (async () => {
      const result = await finishConnect(store, location.hash);
      if (result === 'none' && sessionStorage.getItem(disconnectKey) !== null) {
        // Back was pressed on Google: end the pending disconnect like a cancelled one.
        sessionStorage.removeItem(disconnectKey);
        endedDisconnect.current = true;
        await store.saveSettings({ connected: false, accessToken: undefined, accessExpiresAt: undefined, calendarId: undefined, calendarTimeZone: undefined });
      }
      if (result === 'none' && endedDisconnect.current) {
        if (active) { endedDisconnect.current = false; setNotice(couldNotDelete); }
        return;
      }
      if (result !== 'none') history.replaceState(null, '', location.pathname + location.search);
      if (result === 'disconnecting') {
        const { calendarDeleted } = await finishDisconnect(store);
        if (active) setNotice(calendarDeleted ? 'Disconnected.' : couldNotDelete);
        return;
      }
      if (result === 'disconnect-failed') {
        if (active) setNotice(couldNotDelete);
        return;
      }
      if (!active) return;
      // A silent renewal was already tried this session without a usable reply: ask the person instead.
      if (sessionStorage.getItem(silentFailedKey) && result !== 'connected') setCalendarStatus('reconnect');
      await sync(true);
    })().catch(() => {});
    const online = () => { void sync(currentScreen.current === 'home'); };
    const visible = () => { if (document.visibilityState === 'visible') void sync(currentScreen.current === 'home'); };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', visible);
    // Reconcile date changes and retry failures while the app remains open.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void sync(); }, 60_000);
    return () => {
      active = false;
      mounted.current = false;
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(timer);
    };
  }, [store, navigate]);

  const titles: Record<Screen, string> = {
    home: 'What’s left',
    add: 'Add item',
    edit: 'Edit item',
    detail: selected?.name ?? 'Item',
    settings: 'Settings',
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
    void sync();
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
    // Marking a one-time due item done clears its date; keep the open item in step with what was saved.
    const updated = selected ? afterEntry(selected, entry) : undefined;
    if (updated && updated !== selected) {
      await store.saveItem(updated);
      setSelected(updated);
    }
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
        <button type="button" className="secondary back" onClick={goBack}>
          Back
        </button>
      )}
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {screen === 'home' && (
        <>
          <p className="intro">A little less to keep in your head.</p>
          {calendarStatus === 'reconnect' && <div className="calendar-status">
            <p>Google Calendar needs you to reconnect.</p>
            <button type="button" onClick={() => void startConnect(store, navigate).catch(() => {})}>Reconnect Google</button>
          </div>}
          <div className="actions">
            <button type="button" onClick={() => setScreen('add')}>Add item</button>
            <button type="button" className="secondary" onClick={() => setScreen('settings')}>Settings</button>
          </div>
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

      {screen === 'settings' && <SettingsForm store={store} navigate={navigate} status={calendarStatus} onSave={() => void sync()} />}

      {(screen === 'add' || screen === 'edit') && (
        <ItemForm key={selected?.id ?? 'new'} item={screen === 'edit' ? selected : undefined} onSave={saveItem} onCancel={goBack} />
      )}

      {screen === 'detail' && selected && (
        <>
          <section className="overview" data-expired={isExpired(selected) ? 'true' : undefined}>
            <span className="eyebrow">{kindNames[selected.kind]}</span>
            <p className="total" data-testid="remaining" data-negative={isNegative(selected, entries) ? 'true' : undefined}>
              {summaryText(selected, entries)}
            </p>
            <p>{statusText(selected, entries)}</p>
            <dl>
              {selected.expiration && (
                <>
                  <dt>Expiration</dt>
                  <dd>{selected.expiration}</dd>
                </>
              )}
            </dl>
            {selected.notes && <p className="notes">{selected.notes}</p>}
          </section>

          <div className="actions">
            {allowedActions(selected.kind).map((type) => (
              <button
                type="button"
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
              type="button"
              className="secondary"
              onClick={() => {
                setAction(undefined);
                setScreen('edit');
              }}
            >
              Edit item
            </button>
            <button type="button" className="danger" onClick={() => setConfirm({ type: 'delete' })}>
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
