import { JsonFileStore } from '../storage/JsonFileStore';
import { fetchDesktopRelease, isNewerRelease, stableVersion, type DesktopRelease } from './TmcReleaseClient';
import type { TmcUpdateChecks, TmcWelcomeSnapshot, TmcWelcomeReason } from '../../shared/app/TmcWelcome';

type WelcomeState = { seenVersion: string | null; noticedVersion: string | null; release: DesktopRelease | null; lastAttempt: number | null };
const empty: WelcomeState = { seenVersion: null, noticedVersion: null, release: null, lastAttempt: null };
/** At most one automatic release request per hour (one of GitHub's 60 unauthenticated requests per IP per hour). */
const CHECK_INTERVAL_MS = 3600000;
/** How often a running app looks whether its hourly check is due; sleep and clock changes only delay it. */
const DUE_POLL_MS = 300000;
/** Repeats a callback until the returned function is called. */
export type TmcWelcomeTimer = (callback: () => void, intervalMs: number) => () => void;
/** The background poll never keeps the process alive on its own. */
const intervalTimer: TmcWelcomeTimer = (callback, intervalMs) => { const handle = setInterval(callback, intervalMs); handle.unref(); return () => clearInterval(handle); };
function cachedRelease(value: unknown): DesktopRelease | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || !('version' in value) || typeof value.version !== 'string' || !stableVersion(value.version) ||
    !('downloadUrl' in value) || typeof value.downloadUrl !== 'string' ||
    !['', 'v'].some((prefix) => value.downloadUrl === `https://github.com/unouidol/TwitchMiniChatDesktop/releases/download/${prefix}${value.version}/TMC-desktop-Setup.exe`)) throw new Error('Invalid cached desktop release');
  return { version: value.version, downloadUrl: value.downloadUrl };
}

/** Account-independent welcome/update state. All mutations have one serialized owner. */
export class TmcWelcomeService {
  private state: WelcomeState = { ...empty };
  private startup: TmcWelcomeReason = null;
  private checkState: TmcWelcomeSnapshot['checkState'] = 'never';
  private initialized: Promise<void> | null = null;
  private checking: Promise<TmcWelcomeSnapshot> | null = null;
  private stopped = false;
  private sequence = 0;
  private stopTimer: (() => void) | null = null;
  private readonly lifetime = new AbortController();
  constructor(private readonly store: JsonFileStore<unknown>, private readonly version: string,
    private readonly updateChecks: TmcUpdateChecks, private readonly changed: (value: TmcWelcomeSnapshot) => void,
    private readonly fetchRelease: (signal?: AbortSignal) => Promise<DesktopRelease | null> = (signal) => fetchDesktopRelease(fetch, signal), private readonly now = Date.now,
    private readonly timer: TmcWelcomeTimer = intervalTimer) {}

  private initialize(): Promise<void> {
    return this.initialized ||= (async () => {
      const value = await this.store.read();
      if (value !== null) {
        if (!value || typeof value !== 'object' || !('seenVersion' in value) || !('noticedVersion' in value) ||
          !('release' in value) || !('lastAttempt' in value)) throw new Error('Welcome preferences unreadable');
        for (const entry of [value.seenVersion, value.noticedVersion]) if (entry !== null && (typeof entry !== 'string' || entry.length > 64)) throw new Error('Invalid welcome version');
        if (value.lastAttempt !== null && (typeof value.lastAttempt !== 'number' || !Number.isSafeInteger(value.lastAttempt) || value.lastAttempt < 0)) throw new Error('Invalid welcome check time');
        const release = cachedRelease(value.release);
        this.state = { seenVersion: typeof value.seenVersion === 'string' ? value.seenVersion : null,
          noticedVersion: typeof value.noticedVersion === 'string' ? value.noticedVersion : null,
          release,
          lastAttempt: typeof value.lastAttempt === 'number' ? value.lastAttempt : null };
      }
      const available = this.state.release && isNewerRelease(this.state.release.version, this.version) ? this.state.release.version : null;
      this.startup = !this.state.seenVersion ? 'first' : available && available !== this.state.noticedVersion ? 'available'
        : this.state.seenVersion !== this.version && isNewerRelease(this.version.replace(/-.*/, ''), this.state.seenVersion) ? 'updated' : null;
      const next = { ...this.state, seenVersion: this.version, noticedVersion: this.startup === 'available' ? available : this.state.noticedVersion };
      await this.store.write(next); this.state = next;
    })();
  }
  private snapshot(startup: TmcWelcomeReason = null): TmcWelcomeSnapshot {
    const release = this.state.release;
    const available = release && isNewerRelease(release.version, this.version) ? release : null;
    return { sequence: ++this.sequence, installedVersion: this.version, updateChecks: this.updateChecks, availableVersion: available?.version || null,
      downloadUrl: available?.downloadUrl || null, lastAttempt: this.state.lastAttempt, checkState: this.checkState, startup };
  }
  async start(): Promise<TmcWelcomeSnapshot> {
    await this.initialize();
    const value = this.snapshot(this.startup); this.startup = null;
    if (this.updateChecks === 'automatic') {
      this.checkIfDue();
      // An app left open still learns about a release within about an hour.
      if (!this.stopTimer && !this.stopped) this.stopTimer = this.timer(() => this.checkIfDue(), DUE_POLL_MS);
    }
    return value;
  }
  private checkIfDue(): void {
    if (this.stopped || !(this.state.lastAttempt === null || this.state.lastAttempt > this.now() || this.now() - this.state.lastAttempt >= CHECK_INTERVAL_MS)) return;
    void this.check().catch(() => console.warn('[TMC Welcome] Could not store update check.'));
  }
  async getState(): Promise<TmcWelcomeSnapshot> { await this.initialize(); return this.snapshot(); }
  check(): Promise<TmcWelcomeSnapshot> {
    if (this.checking) return this.checking;
    const operation = (async () => {
      await this.initialize();
      if (this.stopped || this.updateChecks === 'off') return this.snapshot();
      if (this.state.lastAttempt !== null && this.now() >= this.state.lastAttempt && this.now() - this.state.lastAttempt < 60000) return this.snapshot();
      const next = { ...this.state, lastAttempt: this.now() };
      await this.store.write(next); this.state = next;
      this.checkState = 'checking'; this.changed(this.snapshot());
      try {
        const release = await this.fetchRelease(this.lifetime.signal);
        if (this.stopped) return this.snapshot();
        // A newer release found while the app runs is announced once, like one found at startup.
        const announce = release && isNewerRelease(release.version, this.version) && release.version !== this.state.noticedVersion ? release.version : null;
        const updated = { ...this.state, release, noticedVersion: announce ?? this.state.noticedVersion };
        await this.store.write(updated); this.state = updated;
        this.checkState = release ? 'checked' : 'unpublished';
        if (announce) {
          if (!this.stopped) this.changed(this.snapshot('available'));
          return this.snapshot();
        }
      } catch { this.checkState = 'failed'; }
      if (!this.stopped) this.changed(this.snapshot());
      return this.snapshot();
    })();
    this.checking = operation;
    void operation.finally(() => { this.checking = null; }).catch(() => undefined);
    return operation;
  }
  dispose(): void { this.stopped = true; this.stopTimer?.(); this.stopTimer = null; this.lifetime.abort(); }
}
