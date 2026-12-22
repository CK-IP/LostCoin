// @vitest-environment node
// Acceptance tests for issue #10, milestone 3 — publishing the app file and the docs (plan criteria 19, 20, 20c, 21).
// The workflow's real run is checked on GitHub; these tests pin what the committed files say.
//
// Contract:
// - .github/workflows/android.yml ("Android app"):
//   on pull_request (no signing secrets used: a build check only) and on push to main;
//   Java 21 (actions/setup-java), Node 26; runs `sh lostcoin/test.sh`; builds with Gradle;
//   fails the build if the APK asks for the INTERNET permission (aapt2 dump permissions);
//   on main only: fails with a plain message when the signing secrets are missing, decodes
//   secrets.LOSTCOIN_KEYSTORE_BASE64 into $RUNNER_TEMP, signs with LOSTCOIN_KEYSTORE_PASSWORD, LOSTCOIN_KEY_ALIAS,
//   LOSTCOIN_KEY_PASSWORD, sets LOSTCOIN_VERSION_CODE from github.run_number, and publishes a GitHub release
//   tagged v<package version>-<run number> with LostCoin.apk attached (contents: write only for that job).
//   No step prints a secret.
// - README (lostcoin/README.md): install steps (download LostCoin.apk from the latest release, allow
//   "Install unknown apps" once, open the file), update steps (install the newer file over the old one; never
//   uninstall, which deletes your items), and backup (phone Settings › Google › Backup).
// - docs/domain.md: an Android app; reminders are phone notifications; no Google Calendar, no Google sign-in.
// - CLAUDE.md (repository root): the repo is public, so no secrets.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(__dirname, '..', '..');
const read = (...parts: string[]) => readFileSync(join(repo, ...parts), 'utf8');
const workflowPath = join(repo, '.github', 'workflows', 'android.yml');
const workflow = () => readFileSync(workflowPath, 'utf8');

// Splits the workflow into its jobs by their two-space-indented keys under `jobs:`.
function jobs(text: string): Record<string, string> {
  const body = text.slice(text.indexOf('\njobs:') + 6);
  const out: Record<string, string> = {};
  const parts = body.split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/);
  for (const part of parts) {
    const name = part.match(/^\s*([A-Za-z0-9_-]+):/)?.[1];
    if (name) out[name] = part;
  }
  return out;
}

describe('the Android app workflow', () => {
  it('exists and is named "Android app"', () => {
    expect(existsSync(workflowPath)).toBe(true);
    expect(workflow()).toMatch(/^name:\s*Android app\s*$/m);
  });

  it('runs on pull requests and on pushes to main', () => {
    const text = workflow();
    expect(text).toMatch(/\n\s+pull_request:/);
    expect(text).toMatch(/\n\s+push:\s*\n\s+branches:\s*\[\s*main\s*\]/);
  });

  it('uses Java 21, runs the full check, and builds with Gradle', () => {
    const text = workflow();
    expect(text).toMatch(/actions\/setup-java@/);
    expect(text).toMatch(/java-version:\s*['"]?21['"]?/);
    expect(text).toContain('sh lostcoin/test.sh');
    expect(text).toMatch(/gradlew[^\n]*assembleRelease/);
  });

  it('fails if the app file asks for the internet permission', () => {
    const text = workflow();
    expect(text).toMatch(/aapt2[^\n]*dump permissions/);
    expect(text).toContain('android.permission.INTERNET');
  });

  it('uses the signing secrets only in a job that never runs for pull requests', () => {
    const all = jobs(workflow());
    const withSecrets = Object.entries(all).filter(([, body]) => /secrets\.LOSTCOIN_/.test(body));
    expect(withSecrets.length).toBeGreaterThan(0);
    for (const [name, body] of withSecrets) {
      expect(body, name).toMatch(/if:\s*github\.event_name\s*==\s*'push'\s*&&\s*github\.ref\s*==\s*'refs\/heads\/main'/);
    }
    for (const name of ['LOSTCOIN_KEYSTORE_BASE64', 'LOSTCOIN_KEYSTORE_PASSWORD', 'LOSTCOIN_KEY_ALIAS', 'LOSTCOIN_KEY_PASSWORD']) {
      expect(workflow()).toContain(`secrets.${name}`);
    }
  });

  it('decodes the key into the runner temp folder, numbers the build, and stops with a plain message without secrets', () => {
    const text = workflow();
    expect(text).toMatch(/base64 (-d|--decode)[^\n]*RUNNER_TEMP/);
    expect(text).toMatch(/LOSTCOIN_VERSION_CODE:\s*\$\{\{\s*github\.run_number\s*\}\}/);
    expect(text).toMatch(/signing secrets are missing/i);
  });

  it('publishes a release with LostCoin.apk, tagged with the version and run number', () => {
    const text = workflow();
    expect(text).toContain('LostCoin.apk');
    expect(text).toMatch(/gh release create\s+["']?v\$\{?[A-Za-z_]+\}?-\$\{\{\s*github\.run_number\s*\}\}/);
    expect(text).toMatch(/contents:\s*write/);
  });

  it('never prints a secret', () => {
    for (const line of workflow().split('\n')) {
      if (/\b(echo|printf|cat)\b/.test(line)) expect(line, line).not.toMatch(/secrets\.|LOSTCOIN_[A-Z_]*PASSWORD/);
    }
  });
});

describe('the docs', () => {
  it('README explains install, update and backup', () => {
    const readme = read('lostcoin', 'README.md');
    expect(readme).toContain('LostCoin.apk');
    expect(readme).toMatch(/Install unknown apps/);
    expect(readme).toMatch(/releases\/latest/);
    expect(readme).toMatch(/newer file over the old one/i);
    expect(readme).toMatch(/uninstall/i);
    expect(readme).toMatch(/Settings › Google › Backup/);
  });

  it('domain rules describe an Android app with phone notifications and no Google', () => {
    const domain = read('docs', 'domain.md');
    expect(domain).toMatch(/Android app/);
    expect(domain).toMatch(/phone notification/i);
    expect(domain).not.toMatch(/Google Calendar is the main reminder channel/);
    expect(domain).not.toMatch(/because reminders come from Google Calendar/);
  });

  it('the project guide says the repo is public, so no secrets', () => {
    const guide = read('CLAUDE.md');
    expect(guide).not.toMatch(/Private, personal project/);
    expect(guide).toMatch(/public/i);
  });
});
