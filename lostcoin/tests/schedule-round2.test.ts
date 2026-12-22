// Review round 2 test for issue #2: the edit form must show the preset an item was saved with.
import { choiceFromSchedule, createItem, scheduleFromChoice, type Kind, type ScheduleChoice } from '../src/domain/items';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 10, 12, 0, 0)); // 2027-02-10
});
afterEach(() => vi.useRealTimers());

const base: ScheduleChoice = { repeat: 'none', rolling: false, yearlyReset: 'calendar', interval: 'months' };

describe('round 2 — presets round-trip through save and edit', () => {
  const presets: ScheduleChoice['repeat'][] = ['monthly', 'quarterly', 'twice-a-year', 'yearly'];
  const kinds: Kind[] = ['maintenance', 'inventory', 'credit'];

  for (const kind of kinds) {
    for (const repeat of presets) {
      it(`${kind} ${repeat} (calendar) reopens as ${repeat}, calendar`, () => {
        const schedule = scheduleFromChoice(kind, { ...base, repeat });
        const item = createItem({ kind, name: 'X', start: 1, unitLabel: 'things', schedule });
        const choice = choiceFromSchedule(item);
        expect(choice.repeat).toBe(repeat);
        expect(choice.yearlyReset).toBe('calendar');
      });
    }
  }

  it('a yearly anniversary still reopens as anniversary with its date', () => {
    const schedule = scheduleFromChoice('credit', { ...base, repeat: 'yearly', yearlyReset: 'anniversary', anniversary: '2020-08-15' });
    const choice = choiceFromSchedule(createItem({ kind: 'credit', name: 'X', start: 1, schedule }));
    expect(choice).toMatchObject({ repeat: 'yearly', yearlyReset: 'anniversary', anniversary: '2020-08-15' });
  });

  it('a custom schedule still reopens as custom', () => {
    const schedule = scheduleFromChoice('credit', { ...base, repeat: 'custom', every: 10, interval: 'days', startsOn: '2027-01-01' });
    const choice = choiceFromSchedule(createItem({ kind: 'credit', name: 'X', start: 1, schedule }));
    expect(choice).toMatchObject({ repeat: 'custom', every: 10, interval: 'days', startsOn: '2027-01-01' });
  });
});
