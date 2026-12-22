// @vitest-environment node
// Review round 2 for issue #10 — test written before the fix.
// Finding: the workflow's check job ran `npm --prefix lostcoin exec -- cap sync android` from the repository root.
// `npm exec` keeps the caller's folder, so Capacitor found no project ("android platform has not been added yet"),
// the pull-request check failed, and the release job (needs: check) never ran.
// Rule: every step that runs `cap sync` runs it inside lostcoin/ — either `npm --prefix lostcoin run android:sync`
// (npm run uses the package folder) or a step with `working-directory: lostcoin`.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const workflow = readFileSync(join(resolve(__dirname, '..', '..'), '.github', 'workflows', 'android.yml'), 'utf8');
const steps = workflow.split(/\n\s+- (?=name:|uses:|run:)/).slice(1);

describe('round 2 — Capacitor sync runs inside the app folder', () => {
  const syncSteps = steps.filter((step) => /cap sync|android:sync/.test(step));

  it('the workflow syncs the web app into Android in both jobs', () => {
    expect(syncSteps.length).toBeGreaterThanOrEqual(2);
  });

  it.each(syncSteps.map((step, i) => [i, step]))('sync step %i runs inside lostcoin/', (_, step) => {
    const viaNpmRun = /npm --prefix lostcoin run android:sync/.test(step as string);
    const inFolder = /working-directory:\s*lostcoin\b/.test(step as string);
    expect(viaNpmRun || inFolder, step as string).toBe(true);
    expect(step as string).not.toMatch(/npm --prefix lostcoin exec/);
  });
});
