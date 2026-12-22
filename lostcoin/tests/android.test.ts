// @vitest-environment node
// Acceptance tests for issue #10, milestone 2 — the Android app project (plan criteria 9, 13, 15, 17, 20, 20c).
// Reads the committed project files; the built APK itself is checked on the simulator and in the release workflow.
//
// Contract:
// - lostcoin/capacitor.config.ts: appId 'io.github.ckip.lostcoin', appName 'LostCoin', webDir 'dist'.
// - lostcoin/android/: the Capacitor Android project, committed (generated build output and local.properties not).
//   AndroidManifest.xml: no INTERNET permission (removed with tools:node="remove" so libraries cannot add it back);
//   POST_NOTIFICATIONS, USE_EXACT_ALARM, SCHEDULE_EXACT_ALARM with android:maxSdkVersion="32";
//   android:allowBackup="true" (the person's choice: Android's own backup, switched in the phone's Settings).
//   app/build.gradle: applicationId 'io.github.ckip.lostcoin'; no Google services plugin or google-services.json;
//   release signing read only from environment variables (no passwords or key files in the repo).
//   Launcher icon: adaptive icon; the splash screen colour stays the dark green #083B30 (gold icon: issue #12).
// - No signing key, key store or key properties file is tracked anywhere; .gitignore blocks them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(__dirname, '..');
const repo = resolve(app, '..');
const android = join(app, 'android');
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8');
const tracked = () => execFileSync('git', ['-C', repo, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);

describe('the app settings', () => {
  it('names the app LostCoin with a fixed app id and serves the built web app', () => {
    const config = read(app, 'capacitor.config.ts');
    expect(config).toMatch(/appId:\s*['"]io\.github\.ckip\.lostcoin['"]/);
    expect(config).toMatch(/appName:\s*['"]LostCoin['"]/);
    expect(config).toMatch(/webDir:\s*['"]dist['"]/);
  });
});

describe('the Android manifest', () => {
  const manifest = () => read(android, 'app', 'src', 'main', 'AndroidManifest.xml');
  const permission = (name: string) =>
    manifest().match(new RegExp(`<uses-permission[^>]*android:name="android\\.permission\\.${name}"[^>]*>`, 'g')) ?? [];

  it('exists', () => {
    expect(existsSync(join(android, 'app', 'src', 'main', 'AndroidManifest.xml'))).toBe(true);
  });

  it('removes the internet permission, so the app cannot reach any internet service', () => {
    const internet = permission('INTERNET');
    expect(internet).toHaveLength(1);
    expect(internet[0]).toContain('tools:node="remove"');
    expect(manifest()).toContain('xmlns:tools="http://schemas.android.com/tools"');
  });

  it('asks for notifications and exact alarms (Android 12 setting limited to Android 12)', () => {
    expect(permission('POST_NOTIFICATIONS')).toHaveLength(1);
    expect(permission('USE_EXACT_ALARM')).toHaveLength(1);
    const exact = permission('SCHEDULE_EXACT_ALARM');
    expect(exact).toHaveLength(1);
    expect(exact[0]).toContain('android:maxSdkVersion="32"');
  });

  it("allows Android's own backup", () => {
    expect(manifest()).toMatch(/<application[^>]*android:allowBackup="true"/);
  });
});

describe('the Android build', () => {
  const gradle = () => read(android, 'app', 'build.gradle');

  it('uses the fixed app id', () => {
    expect(gradle()).toMatch(/applicationId\s+['"]io\.github\.ckip\.lostcoin['"]/);
  });

  it('has no Google services setup', () => {
    for (const text of [gradle(), read(android, 'build.gradle')]) {
      expect(text).not.toMatch(/google-services|com\.google\.gms|firebase/i);
    }
    expect(tracked().filter((f) => /google-services\.json$/.test(f))).toEqual([]);
  });

  it('reads release signing only from environment variables', () => {
    const text = gradle();
    expect(text).toMatch(/signingConfigs/);
    expect(text).toMatch(/System\.getenv\(\s*['"]LOSTCOIN_KEYSTORE_PASSWORD['"]\s*\)/);
    expect(text).not.toMatch(/storePassword\s+['"][^'"]+['"]/);
    expect(text).not.toMatch(/keyPassword\s+['"][^'"]+['"]/);
  });

  it('keeps the splash screen and status bar dark green', () => {
    const adaptive = read(android, 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26', 'ic_launcher.xml');
    expect(adaptive).toContain('<adaptive-icon');
    const background = read(android, 'app', 'src', 'main', 'res', 'values', 'ic_launcher_background.xml');
    expect(background.toUpperCase()).toContain('#083B30');
  });
});

describe('no secrets in the repo (the repo is public)', () => {
  it('tracks no signing key, key store or key properties file', () => {
    const offenders = tracked().filter((f) =>
      /\.(jks|keystore|p12|pfx|pem|key)$/i.test(f) || /(^|\/)(key|keystore|signing)\.properties$/i.test(f));
    expect(offenders).toEqual([]);
  });

  it('ignores key files so they cannot be added by accident', () => {
    const ignore = read(repo, '.gitignore');
    for (const pattern of ['*.jks', '*.keystore', 'key.properties', 'local.properties']) expect(ignore).toContain(pattern);
  });
});
