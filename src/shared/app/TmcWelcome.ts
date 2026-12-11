export const TMC_PROJECT_LINKS = {
  website: 'https://tmc.ircminichat.party/',
  discord: 'https://discord.gg/E8yRUp2MBK',
  support: 'https://ko-fi.com/tmc_app',
} as const;
export type TmcUpdateChecks = 'automatic' | 'manual' | 'off';
export type TmcWelcomeReason = 'first' | 'updated' | 'available' | null;
export type TmcWelcomeSnapshot = {
  sequence: number;
  installedVersion: string;
  /**
   * `automatic`: the published app checks in the background and on request.
   * `manual`: unpackaged or prerelease builds check only on request.
   * `off`: the dev app never checks, like Android's dev flavor: the published
   * release installs as the other app, so it is not an update of this one.
   */
  updateChecks: TmcUpdateChecks;
  availableVersion: string | null;
  downloadUrl: string | null;
  checkState: 'never' | 'checking' | 'checked' | 'failed' | 'unpublished';
  lastAttempt: number | null;
  startup: TmcWelcomeReason;
};
export type TmcWelcomeApi = {
  start: () => Promise<TmcWelcomeSnapshot>;
  getState: () => Promise<TmcWelcomeSnapshot>;
  check: () => Promise<TmcWelcomeSnapshot>;
  onChanged: (listener: (value: TmcWelcomeSnapshot) => void) => () => void;
};
