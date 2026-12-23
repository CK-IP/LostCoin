import { Settings as SettingsIcon, SquareArrowLeft, Repeat2, PlayingCardsFan, Scale, SquarePen, Blocks, Engine, Folder } from 'lucide-react';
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
  REMINDER_OPTIONS,
  normalizeReminders,
  reminderLabel,
  groupKey,
  canonicalGroup,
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
import { plannedAlerts } from '../domain/reminders';
import type { ExactAlarm, Native, Permission } from '../native/native';
import { APPEARANCES, type Settings, type Store } from '../storage/store';
import './app.css';
import coinUrl from './coin.svg'; // small, so Vite inlines it: the top bar shows it offline too

const kindNames: Record<Kind, string> = {
  credit: 'Recurring credit',
  pack: 'Pack',
  balance: 'Balance',
  subscription: 'Subscription',
  inventory: 'Inventory',
  maintenance: 'Maintenance',
};
const actionNames: Record<EntryType, string> = { spend: 'Spend', replenish: 'Replenish', adjust: 'Edit', done: 'Mark done' };

type Screen = 'home' | 'add' | 'detail' | 'edit' | 'settings' | 'folder' | 'edit-group';
type Confirm = { type: 'delete' } | { type: 'negative'; entry: Entry } | { type: 'negative-edit'; item: Item };
type Logs = Record<string, Entry[]>;

function groupByItem(entries: Entry[]): Logs {
  const grouped: Logs = {};
  for (const e of entries) (grouped[e.itemId] ??= []).push(e);
  return grouped;
}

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

function ItemForm({ item, items, reminders, onSave, onCancel }: { item?: Item; items: Item[]; reminders: boolean; onSave: (item: Item) => Promise<void>; onCancel: () => void }) {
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
  const groupsId = useId();
  const [chosenReminders, setChosenReminders] = useState(() => normalizeReminders(item?.reminders ?? []));
  const errorRef = useRef<HTMLParagraphElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '');
    const optional = (key: string) => text(key) || undefined;
    setBusy(true);
    try {
      const values: Omit<Item, 'id'> = { kind, group: canonicalGroup(text('Group'), items.filter(other => other.id !== item?.id)), name: text('Name'), notes: text('Notes'), schedule: undefined, nextDue: undefined };
      if (reminders) values.reminders = chosenReminders;
      if (hasAmount(kind)) {
        values.start = parseAmount(kind, text('Amount'));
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
  const groups = [...new Map(items.filter(i => i.group).map(i => [groupKey(i.group), i.group!])).values()];
  return (
    <form onSubmit={submit} aria-label={item ? 'Edit item' : 'New Coin'}>
      <p className="hint">Required: name, plus amount and unit or subscription details where shown.</p>
      <div className="field">
        <label htmlFor={kindId}>Type</label>
        <select id={kindId} name="Type" value={kind} disabled={!!item} onChange={(e) => {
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
      <Field label="Group" list={groupsId} defaultValue={item?.group} />
      <datalist id={groupsId}>{groups.map(group => <option key={group} value={group} />)}</datalist>
      <Field label="Name" required defaultValue={item?.name} />
      {hasAmount(kind) && (
        <Field
          key={`start-${kind}`}
          label="Amount"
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
      {reminders && <fieldset className="reminders">
        <legend className="visually-hidden">Reminders</legend>
        <details>
          <summary>Reminders: {chosenReminders.length ? chosenReminders.map(reminderLabel).join(', ') : 'none'}</summary>
          {REMINDER_OPTIONS.map(day => (
            <div className="checkbox-field" key={day}>
              <input id={`${remindersId}-${day}`} type="checkbox"
                checked={chosenReminders.includes(day)} onChange={event => setChosenReminders(current =>
                  normalizeReminders(event.target.checked ? [...current, day] : current.filter(value => value !== day)))} />
              <label htmlFor={`${remindersId}-${day}`}>{reminderLabel(day)} before</label>
            </div>
          ))}
        </details>
      </fieldset>}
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

const appearanceLabels: Record<Settings['appearance'], string> = { system: 'System', light: 'Light', dark: 'Dark' };

// index.html reads the same localStorage key before the app loads, so the first paint has the right colours.
function applyAppearance(value: Settings['appearance']) {
  if (value === 'light' || value === 'dark') document.documentElement.setAttribute('data-theme', value);
  else document.documentElement.removeAttribute('data-theme');
  try {
    localStorage.setItem('lostcoin-appearance', value);
  } catch { /* Storage may be unavailable; the saved settings remain the source of truth. */ }
}

// Bumped whenever the user picks an appearance, so a slower start-up read does not overwrite the pick.
let appearanceChanges = 0;

function SettingsForm({ store, native, resumed, onSave }: { store: Store; native: Native; resumed: number; onSave: () => void }) {
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState<Permission>();
  const [exact, setExact] = useState<ExactAlarm>();

  async function refreshPermissions() {
    const [permission, exact] = await Promise.all([native.notificationPermission(), native.exactAlarms()]);
    setPermission(permission);
    setExact(exact);
  }

  useEffect(() => {
    let active = true;
    void store.getSettings().then(value => {
      if (active) setSettings(value);
    }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [store]);

  // Coming back from the phone's settings may have changed the permissions.
  useEffect(() => {
    void refreshPermissions().catch((e: Error) => setError(e.message));
  }, [native, resumed]);

  async function changeAppearance(appearance: Settings['appearance']) {
    const previous = settings?.appearance;
    const change = ++appearanceChanges;
    applyAppearance(appearance);
    setSettings(value => value && { ...value, appearance });
    setError('');
    try {
      await store.saveSettings({ appearance });
    } catch (e) {
      if (change !== appearanceChanges) return; // a newer pick superseded this one; keep it
      if (previous) {
        appearanceChanges++;
        applyAppearance(previous);
        setSettings(value => value && { ...value, appearance: previous });
      }
      setError((e as Error).message);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      await store.saveSettings({ alertTime: String(data.get('Alert time')) });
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
      <fieldset className="appearance">
        <legend>Appearance</legend>
        {APPEARANCES.map(appearance => <label key={appearance}>
          <input type="radio" name="appearance" value={appearance} checked={settings.appearance === appearance}
            onChange={() => { void changeAppearance(appearance); }} />
          {appearanceLabels[appearance]}
        </label>)}
      </fieldset>
      <form onSubmit={submit}>
        <Field label="Alert time" type="time" required defaultValue={settings.alertTime} />
        <button type="submit" disabled={busy}>Save settings</button>
        {saved && <p role="status">Settings saved.</p>}
      </form>
      {permission && permission !== 'granted' && <section>
        <h2>Notifications are off</h2>
        <button type="button" onClick={() => {
          void native.requestNotificationPermission().then(refreshPermissions).catch((e: Error) => setError(e.message));
        }}>Ask again</button>
        <p>In your phone's Settings, open Apps › LostCoin › Notifications and turn them on.</p>
      </section>}
      {exact === 'denied' && <section>
        <h2>Alerts may come late</h2>
        <button type="button" onClick={() => { void native.openExactAlarmSetting().catch((e: Error) => setError(e.message)); }}>Open Alarms &amp; reminders</button>
      </section>}
    </> : <p>Opening settings…</p>}
  </>;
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
    <dialog ref={ref} closedby={busy ? 'closerequest' : 'any'} aria-labelledby={id} onClose={onClose} onClick={(event) => {
      if ('closedBy' in HTMLDialogElement.prototype || busy || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) return;
      ref.current?.close();
    }}>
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

const typeIcons = { credit: Repeat2, pack: PlayingCardsFan, balance: Scale, subscription: SquarePen, inventory: Blocks, maintenance: Engine };

function ItemCard({ item, log, onOpen }: { item: Item; log: Entry[]; onOpen: (item: Item) => void }) {
  const Icon = typeIcons[item.kind];
  return <button type="button" className="item" data-expired={isExpired(item) ? 'true' : undefined} onClick={() => onOpen(item)}>
    <Icon aria-hidden="true" />
    <strong>{item.name}</strong>
    <span data-negative={isNegative(item, log) ? 'true' : undefined}>{summaryText(item, log)}</span>
    <small>{statusText(item, log)}</small>
  </button>;
}

function HomeList({ items, logs, loaded, onOpen, onFolder }: { items: Item[]; logs: Logs; loaded: boolean; onOpen: (item: Item) => void; onFolder?: (group: string) => void }) {
  if (!loaded) return <p>Opening your items…</p>;
  if (items.length === 0) return <section className="empty">
    <h2>Keep track of the things you have.</h2>
    <p>Add a credit, class pack, gift balance, subscription, supplies, or a task to maintain.</p>
  </section>;
  // One row per loose item, or per group of 2+ (placed where its first member sorts).
  const rows: Item[][] = [];
  const byGroup = new Map<string, Item[]>();
  for (const item of sortForHome(items, logs)) {
    const key = onFolder ? groupKey(item.group) : '';
    const row = key && byGroup.get(key);
    if (row) row.push(item);
    else {
      const fresh = [item];
      rows.push(fresh);
      if (key) byGroup.set(key, fresh);
    }
  }
  return <ul className="items" role="list">{rows.map(([first, ...rest]) => {
    if (!rest.length) return <li key={first.id}><ItemCard item={first} log={logs[first.id] ?? []} onOpen={onOpen} /></li>;
    const status = statusText(first, logs[first.id] ?? []);
    return <li key={`group-${groupKey(first.group)}`}><button type="button" className="item" onClick={() => onFolder?.(first.group!)}>
      <Folder aria-hidden="true" /><strong>{first.group}</strong><span>{rest.length + 1} items</span>
      <small>{first.name} {status.charAt(0).toLowerCase() + status.slice(1)}</small>
    </button></li>;
  })}</ul>;
}

function GroupForm({ group, onSave }: { group: string; onSave: (name: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form aria-label="Edit group" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const name = String(new FormData(event.currentTarget).get('Group name') ?? '');
    setBusy(true);
    try { await onSave(name); } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }}>
    <Field label="Group name" defaultValue={group} />
    {error && <p role="alert">{error}</p>}
    <button type="submit" disabled={busy}>Save</button>
  </form>;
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

export function App({ store, native }: { store: Store; native?: Native }) {
  const [items, setItems] = useState<Item[]>([]);
  const [logs, setLogs] = useState<Logs>({});
  const [screen, setScreen] = useState<Screen>('home');
  const [selected, setSelected] = useState<Item>();
  const [folder, setFolder] = useState<string>();
  const [action, setAction] = useState<EntryType>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reminderError, setReminderError] = useState('');
  const [resumed, setResumed] = useState(0);
  const [permission, setPermission] = useState<Permission>();
  const alertQueue = useRef(Promise.resolve());
  const backHandler = useRef(() => {});
  const heading = useRef<HTMLHeadingElement>(null);
  const directionId = useId();

  async function refresh() {
    const [allItems, allEntries] = await Promise.all([store.listItems(), store.listAllEntries()]);
    setItems(allItems);
    setLogs(groupByItem(allEntries));
    setLoaded(true);
  }

  useEffect(() => {
    void refresh().catch((e) => setError(e.message));
  }, [store]);

  useEffect(() => {
    let active = true;
    const changes = appearanceChanges;
    void store.getSettings().then(settings => {
      if (active && changes === appearanceChanges) applyAppearance(settings.appearance);
    }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [store]);

  async function refreshPermission() {
    if (native) setPermission(await native.notificationPermission());
  }

  function updateAlerts() {
    if (!native) return;
    // Re-read saved data when this update reaches the front of the queue.
    alertQueue.current = alertQueue.current.then(async () => {
      const [items, entries, settings] = await Promise.all([store.listItems(), store.listAllEntries(), store.getSettings()]);
      const logs = groupByItem(entries);
      await native.replaceAlerts(plannedAlerts(items.map(item => ({ item, entries: logs[item.id] ?? [] })), {
        now: Date.now(), alertTime: settings.alertTime, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }));
      setReminderError('');
    }).catch(() => setReminderError('Reminders could not be updated'));
  }

  useEffect(() => {
    if (!native) return;
    // Ask once at start (not on resume) when saved items have reminders but permission was never asked.
    void (async () => {
      try {
        const saved = await store.listItems();
        if (saved.some(item => item.reminders?.length) && await native.notificationPermission() === 'prompt') {
          await native.requestNotificationPermission();
        }
      } catch { /* the home screen reports what it can */ }
      await refreshPermission().catch(() => {});
      updateAlerts();
    })();
    const resume = native.onResume(() => {
      void refreshPermission().catch(() => {});
      updateAlerts();
      setResumed(value => value + 1);
    });
    const back = native.onBackButton(() => backHandler.current());
    return () => { resume(); back(); };
  }, [store, native]);

  const titles: Record<Screen, string> = {
    home: 'LostCoin',
    folder: folder ?? 'Group',
    'edit-group': 'Edit group',
    settings: 'Settings',
    add: 'New Coin',
    edit: 'Edit item',
    detail: selected?.name ?? 'Item',
  };
  const title = titles[screen];
  useEffect(() => {
    heading.current?.focus();
    document.title = `${title} | LostCoin`;
  }, [title]);

  const members = items.filter(item => groupKey(item.group) === groupKey(folder));
  const entries = selected ? logs[selected.id] ?? [] : [];

  function goHome() {
    setScreen('home');
    setSelected(undefined);
    setFolder(undefined);
    setAction(undefined);
    setError('');
  }

  function goBack() {
    if (screen === 'edit') setScreen('detail');
    else if (screen === 'edit-group' || (screen === 'detail' && folder)) {
      setScreen('folder');
      setAction(undefined);
      setSelected(undefined);
      setError('');
    } else goHome();
  }

  // Phone Back closes an open confirmation or entry form first, then goes back; on home it leaves the app.
  backHandler.current = () => {
    if (confirm) setConfirm(undefined);
    else if (action) setAction(undefined);
    else if (screen === 'home') native?.exitApp();
    else goBack();
  };

  // After a successful write the screen moves on first, so a failed reload can't invite a duplicate save.
  async function reloadAfterSave() {
    updateAlerts();
    try {
      await refresh();
    } catch {
      setError('Saved, but the list could not reload. Reload the page to see it.');
    }
  }

  async function commitItem(item: Item) {
    await store.saveItem(item);
    if (native && item.reminders?.length) {
      try {
        if (await native.notificationPermission() === 'prompt') await native.requestNotificationPermission();
        await refreshPermission();
      } catch { setReminderError('Reminders could not be updated'); }
    }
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
        <span className="brand"><img className="brand-coin" src={coinUrl} alt="" width="28" height="28" /> LostCoin</span>
        <span className="local">Saved on this device</span>
      </header>
      {screen !== 'home' && <div className="screen-nav">
        <button type="button" className="secondary icon-button" aria-label="Back" onClick={goBack}><SquareArrowLeft aria-hidden="true" /></button>
        {screen === 'detail' && <button type="button" className="secondary icon-button" aria-label="Edit item" onClick={() => { setAction(undefined); setScreen('edit'); }}><SettingsIcon aria-hidden="true" /></button>}
        {screen === 'folder' && <button type="button" className="secondary icon-button" aria-label="Edit group" onClick={() => setScreen('edit-group')}><SettingsIcon aria-hidden="true" /></button>}
      </div>}
      <h1 className={screen === 'home' ? 'visually-hidden' : undefined} ref={heading} tabIndex={-1}>{title}</h1>
      {error && <p role="alert">{error}</p>}
      {reminderError && <p role="alert">{reminderError}</p>}
      {screen === 'home' && permission && permission !== 'granted' && items.some(item => item.reminders?.length) && (
        <p role="alert">Notifications are off. Open Settings to turn them on.</p>
      )}

      {screen === 'home' && (
        <>
          <div className="actions">
            <button type="button" onClick={() => setScreen('add')}>New Coin</button>
            {native && <button type="button" className="secondary icon-button" aria-label="Settings" onClick={() => setScreen('settings')}><SettingsIcon aria-hidden="true" /></button>}
          </div>
          <HomeList
            items={items}
            logs={logs}
            loaded={loaded}
            onFolder={group => { setFolder(group); setScreen('folder'); }}
            onOpen={(item) => {
              setSelected(item);
              setScreen('detail');
            }}
          />
        </>
      )}

      {screen === 'folder' && <HomeList items={members} logs={logs} loaded={loaded} onOpen={item => { setSelected(item); setScreen('detail'); }} />}
      {screen === 'edit-group' && folder && <GroupForm group={folder} onSave={async name => {
        const renamed = canonicalGroup(name, items, folder);
        await store.saveItems(members.map(member => updateItem(member, { group: renamed })));
        setFolder(renamed || undefined);
        setScreen(renamed ? 'folder' : 'home');
        await reloadAfterSave();
      }} />}

      {screen === 'settings' && native && <SettingsForm store={store} native={native} resumed={resumed} onSave={updateAlerts} />}

      {(screen === 'add' || screen === 'edit') && (
        <ItemForm items={items} reminders={!!native} key={selected?.id ?? 'new'} item={screen === 'edit' ? selected : undefined} onSave={saveItem} onCancel={goBack} />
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
                className={type === 'adjust' ? 'secondary' : undefined}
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
