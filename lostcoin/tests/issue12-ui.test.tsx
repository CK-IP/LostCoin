// Acceptance tests for issue #12 — screens (plan criteria 1–7, 9, 10–19).
//
// Screen contract:
// - Home: no visible "What’s left" heading or tagline; button "New Coin" (opens a form whose heading is "New Coin");
//   with a phone, an icon-only button named "Settings" (Lucide `settings` icon, no visible text).
// - Icons are Lucide icons rendered as <svg class="lucide lucide-<name>">.
// - Every back button is icon-only (Lucide `square-arrow-left`) and named "Back"; no button shows the text "Back".
// - Item screen: Back then an icon-only "Edit item" button (Lucide `settings`) in one row before the item-name
//   heading; actions "Spend", "Replenish" (solid) and "Edit" (class "secondary", records an adjust entry, shown
//   as "Edit" in the log).
// - Item form: "Type" select, optional "Group" text field (before "Name", with a <datalist> of existing groups),
//   "Amount" for the starting amount; reminders (phone only) as a <details> whose <summary> reads
//   "Reminders: none" or "Reminders: <choices>", holding checkboxes "1 day before" … "14 days before",
//   "1 month before".
// - Home cards: type icon first (credit repeat-2, pack playing-cards-fan, balance scale, subscription square-pen,
//   inventory blocks, maintenance engine), then the name; no type text.
// - Two or more items whose group matches (case-insensitive) show as one folder card: Lucide `folder` icon, the
//   group name, "N items", and "<first member in home order> <its status, first letter lower-case>". The folder
//   sits where that member would sort. Tapping it shows the folder screen: Back, the group name as heading,
//   an icon-only "Edit group" button (Lucide `settings`), and the member cards.
// - "Edit group" opens a form with "Group name" and "Save": renames the group on every member; blank ungroups.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { createItem, planEntry, type Item, type Kind } from '../src/domain/items';
import type { Native } from '../src/native/native';
import { openStore, type Store } from '../src/storage/store';

let store: Store;
let n = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
  store = await openStore(`issue12-ui-${Date.now()}-${n++}`);
});

afterEach(() => {
  store.close();
  vi.useRealTimers();
});

function phone() {
  let back: (() => void) | undefined;
  const native: Native = {
    replaceAlerts: vi.fn(async () => {}),
    notificationPermission: async () => 'granted',
    requestNotificationPermission: async () => 'granted',
    exactAlarms: async () => 'granted',
    openExactAlarmSetting: async () => {},
    onBackButton(handler) { back = handler; return () => { back = undefined; }; },
    onResume() { return () => {}; },
    exitApp: vi.fn(),
  };
  return { native, pressBack: () => act(() => back!()) };
}

const MONTHLY = { type: 'fixed', every: 1, unit: 'months', anchor: '2000-01-01' } as const;
const uber = (group = 'AMEX') => createItem({ kind: 'credit', name: 'Uber credit', start: 1500, schedule: MONTHLY, group });
const airline = (group = 'AMEX') => createItem({
  kind: 'credit', name: 'Airline credit', start: 20000, group,
  schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2026-03-01' },
});
const netflix = () => createItem({ kind: 'subscription', name: 'Netflix', price: 1599, nextChargeDate: '2027-02-01' });

async function save(...items: Item[]) {
  for (const item of items) await store.saveItem(item);
}

const icon = (el: Element, name: string) => el.querySelector(`svg.lucide-${name}`);
const heading = () => screen.getByRole('heading', { level: 1 });
const buttonNames = () => screen.getAllByRole('button').map((b) => b.textContent?.trim() ?? '');

function expectBackArrow() {
  const back = screen.getByRole('button', { name: 'Back' });
  expect(back.textContent?.trim()).toBe('');
  expect(icon(back, 'square-arrow-left')).not.toBeNull();
  expect(buttonNames()).not.toContain('Back');
}

describe('criteria 1–3 — home wording and the Settings gear', () => {
  it('shows no heading text or tagline, and "New Coin" in place of "Add item"', async () => {
    await save(netflix());
    render(<App store={store} />);
    await screen.findByRole('button', { name: /^Netflix/ });
    expect(screen.queryByText(/What.s left/)).not.toBeInTheDocument();
    expect(screen.queryByText(/keep in your head/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Add item')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'New Coin' }));
    expect(heading()).toHaveTextContent('New Coin');
    expect(screen.queryByText('Add item')).not.toBeInTheDocument();
    expectBackArrow();
  });

  it('shows Settings as a gear icon on the phone', async () => {
    const f = phone();
    render(<App store={store} native={f.native} />);
    const settings = await screen.findByRole('button', { name: 'Settings' });
    expect(settings.textContent?.trim()).toBe('');
    expect(icon(settings, 'settings')).not.toBeNull();
    await userEvent.setup().click(settings);
    expectBackArrow();
  });
});

describe('criterion 4 — form labels', () => {
  it('says "Type" and "Amount", not "Kind" and "Starting amount"', async () => {
    render(<App store={store} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'New Coin' }));
    expect(screen.getByLabelText('Type')).toBeInstanceOf(HTMLSelectElement);
    await userEvent.setup().selectOptions(screen.getByLabelText('Type'), 'balance');
    expect(screen.getByLabelText('Amount')).toBeInTheDocument();
    expect(screen.queryByText('Kind')).not.toBeInTheDocument();
    expect(screen.queryByText('Starting amount')).not.toBeInTheDocument();
  });
});

describe('criteria 5, 17, 18 — the item screen', () => {
  it('has Back and the Edit item gear in one row above the name, and Edit as the light button', async () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 2000 });
    await save(card);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /^Gift card/ }));

    expectBackArrow();
    const back = screen.getByRole('button', { name: 'Back' });
    const edit = screen.getByRole('button', { name: 'Edit item' });
    expect(edit.textContent?.trim()).toBe('');
    expect(icon(edit, 'settings')).not.toBeNull();
    expect(back.parentElement).toBe(edit.parentElement);
    expect(back.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(edit.compareDocumentPosition(heading()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading()).toHaveTextContent('Gift card');

    expect(screen.queryByRole('button', { name: 'Adjust' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveClass('secondary');
    expect(screen.getByRole('button', { name: 'Spend' })).not.toHaveClass('secondary');
    expect(screen.getByRole('button', { name: 'Replenish' })).not.toHaveClass('secondary');

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Amount'), '5');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(screen.getByTestId('remaining')).toHaveTextContent('$15.00'));
    const log = screen.getByRole('region', { name: 'Item log' });
    expect(within(log).getByText('Edit')).toBeInTheDocument();
    expect(within(log).queryByText('Adjust')).not.toBeInTheDocument();

    await user.click(edit);
    expect(heading()).toHaveTextContent('Edit item');
    expectBackArrow();
  });
});

describe('criteria 6, 7, 9 — the reminders dropdown', () => {
  const CHOICES = ['1 day before', '3 days before', '7 days before', '14 days before', '1 month before'];

  it('is a compact dropdown where several can be ticked and saved', async () => {
    const f = phone();
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    await user.selectOptions(screen.getByLabelText('Type'), 'maintenance');
    await user.type(screen.getByLabelText('Name'), 'Car inspection');
    await user.type(screen.getByLabelText('Next due'), '2027-03-15');

    const summary = screen.getByText('Reminders: none');
    expect(summary.tagName).toBe('SUMMARY');
    const details = summary.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    await user.click(summary);
    expect(within(details).getAllByRole('checkbox').map((c) => c.closest('div, label')?.textContent?.trim()))
      .toEqual(CHOICES);
    await user.click(within(details).getByLabelText('3 days before'));
    await user.click(within(details).getByLabelText('1 month before'));
    expect(summary).toHaveTextContent('Reminders: 3 days, 1 month');

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await store.listItems())[0]?.reminders).toEqual([3, 'month']));
  });

  it('shows an old 28-day reminder as "1 month before" and saves it as 1 month', async () => {
    const f = phone();
    const old = { ...createItem({ kind: 'maintenance', name: 'Car inspection', nextDue: '2027-03-15' }), reminders: [28] };
    await save(old as unknown as Item);
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: /^Car inspection/ }));
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    expect(screen.getByText('Reminders: 1 month')).toBeInTheDocument();
    expect(screen.getByLabelText('1 month before')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await store.listItems())[0].reminders).toEqual(['month']));
  });
});

describe('criteria 10, 11 — the Group field', () => {
  it('sits before Name and suggests existing groups once each, whatever their capital letters', async () => {
    await save(uber('amex'), airline('AMEX'), createItem({ kind: 'balance', name: 'Hotel card', start: 1, group: 'Hilton' }));
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    const group = screen.getByLabelText('Group');
    expect(group).not.toBeRequired();
    expect(group.compareDocumentPosition(screen.getByLabelText('Name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const list = document.getElementById(group.getAttribute('list') ?? '');
    expect(list?.tagName).toBe('DATALIST');
    const values = [...list!.querySelectorAll('option')].map((o) => o.value);
    expect(values.filter((v) => v.toLowerCase() === 'amex')).toHaveLength(1);
    expect(values).toContain('Hilton');
    expect(values).toHaveLength(2);
  });

  it('saves a group typed in other capitals with the spelling already in use', async () => {
    await save(uber('AMEX'));
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    await user.selectOptions(screen.getByLabelText('Type'), 'balance');
    await user.type(screen.getByLabelText('Group'), ' amex ');
    await user.type(screen.getByLabelText('Name'), 'Gift card');
    await user.type(screen.getByLabelText('Amount'), '10');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => {
      const gift = (await store.listItems()).find((i) => i.name === 'Gift card');
      expect(gift?.group).toBe('AMEX');
    });
  });
});

describe('criterion 19 — compact home cards with type icons', () => {
  const icons: Record<Kind, string> = {
    credit: 'repeat-2', pack: 'playing-cards-fan', balance: 'scale',
    subscription: 'square-pen', inventory: 'blocks', maintenance: 'engine',
  };
  const typeWords = /Recurring credit|Pack|Balance|Subscription|Inventory|Maintenance/;

  it('starts each card with its type icon and shows no type line', async () => {
    await save(
      createItem({ kind: 'credit', name: 'A credit', start: 100, schedule: MONTHLY }),
      createItem({ kind: 'pack', name: 'B classes', start: 10, unitLabel: 'classes' }),
      createItem({ kind: 'balance', name: 'C gift', start: 100 }),
      createItem({ kind: 'subscription', name: 'D stream', price: 999, nextChargeDate: '2027-01-05' }),
      createItem({ kind: 'inventory', name: 'E filters', start: 2, unitLabel: 'filters' }),
      createItem({ kind: 'maintenance', name: 'F car' }),
    );
    render(<App store={store} />);
    const names: Record<Kind, string> = {
      credit: 'A credit', pack: 'B classes', balance: 'C gift', subscription: 'D stream', inventory: 'E filters', maintenance: 'F car',
    };
    for (const kind of Object.keys(icons) as Kind[]) {
      const card = await screen.findByRole('button', { name: new RegExp(`^${names[kind]}`) });
      expect(card.querySelector('svg')).toHaveClass(`lucide-${icons[kind]}`);
      expect(card.textContent?.trim().startsWith(names[kind])).toBe(true);
      expect(card.textContent).not.toMatch(typeWords);
    }
  });
});

describe('criteria 12–16 — group folders', () => {
  it('shows two or more items in one group as one folder card, placed by its soonest member', async () => {
    await save(airline(), uber('amex'), netflix(), createItem({ kind: 'balance', name: 'Solo card', start: 100, group: 'Hilton' }));
    render(<App store={store} />);
    const folder = await screen.findByRole('button', { name: /^amex/i });
    expect(icon(folder, 'folder')).not.toBeNull();
    expect(folder).toHaveTextContent('2 items');
    expect(folder).toHaveTextContent('Uber credit resets 2027-01-01');
    expect(folder).not.toHaveTextContent('Airline credit');
    // Members are inside the folder, not on home; a lone group member shows as its own card.
    expect(screen.queryByRole('button', { name: /^Uber credit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Airline credit/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Solo card/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Hilton/ })).not.toBeInTheDocument();
    // Uber resets 2027-01-01, before Netflix's 2027-02-01 charge: the folder comes first.
    const order = screen.getAllByRole('button').map((b) => b.textContent ?? '');
    expect(order.findIndex((t) => /^\s*amex/i.test(t))).toBeLessThan(order.findIndex((t) => /^\s*Netflix/.test(t)));
  });

  it('opens a folder with Back, its name, the Edit group gear and its items; Back returns home', async () => {
    await save(airline(), uber());
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
    expect(heading()).toHaveTextContent('AMEX');
    expectBackArrow();
    const editGroup = screen.getByRole('button', { name: 'Edit group' });
    expect(editGroup.textContent?.trim()).toBe('');
    expect(icon(editGroup, 'settings')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Back' }).parentElement).toBe(editGroup.parentElement);
    expect(screen.getByRole('button', { name: /^Uber credit/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Airline credit/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: /^AMEX/ })).toBeInTheDocument();
  });

  it('goes back from an item to its folder, with the arrow and with the phone Back button', async () => {
    await save(airline(), uber());
    const f = phone();
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
    await user.click(screen.getByRole('button', { name: /^Uber credit/ }));
    expect(heading()).toHaveTextContent('Uber credit');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('AMEX');
    await user.click(screen.getByRole('button', { name: /^Airline credit/ }));
    f.pressBack();
    expect(heading()).toHaveTextContent('AMEX');
    f.pressBack();
    expect(await screen.findByRole('button', { name: /^AMEX/ })).toBeInTheDocument();
    expect(f.native.exitApp).not.toHaveBeenCalled();
  });

  it('renames the group on every item in the folder', async () => {
    const a = airline();
    const u = uber();
    const other = createItem({ kind: 'balance', name: 'Other', start: 1, group: 'Hilton' });
    await save(a, u, other);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
    await user.click(screen.getByRole('button', { name: 'Edit group' }));
    expectBackArrow();
    const field = screen.getByLabelText('Group name');
    expect(field).toHaveValue('AMEX');
    await user.clear(field);
    await user.type(field, 'Amex Platinum');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(heading()).toHaveTextContent('Amex Platinum'));
    const groups = Object.fromEntries((await store.listItems()).map((i) => [i.name, i.group]));
    expect(groups).toEqual({ 'Airline credit': 'Amex Platinum', 'Uber credit': 'Amex Platinum', Other: 'Hilton' });
  });

  it('a blank group name takes the items out of the group', async () => {
    await save(airline(), uber());
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
    await user.click(screen.getByRole('button', { name: 'Edit group' }));
    await user.clear(screen.getByLabelText('Group name'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /^Uber credit/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Airline credit/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^AMEX/ })).not.toBeInTheDocument();
    expect((await store.listItems()).every((i) => i.group === undefined)).toBe(true);
  });

  it('keeps entries working for an item opened from a folder', async () => {
    const u = uber();
    await save(airline(), u);
    await store.addEntry(planEntry(u, [], { type: 'spend', amount: 500, date: '2026-12-01' }).entry);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
    await user.click(screen.getByRole('button', { name: /^Uber credit/ }));
    expect(screen.getByTestId('remaining')).toHaveTextContent('$10.00');
  });
});
