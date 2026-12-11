import path from 'node:path';

/** `dev` is a separate app beside the published one, like Android's dev flavor. */
type TmcBuildFlavor = 'stable' | 'dev';

/** What a build is, fixed at build time (`build/buildIdentity.mjs`). */
export type TmcBuildIdentity = {
  readonly flavor: TmcBuildFlavor;
  /** Short commit the build was made from, or null when the build did not say. */
  readonly commit: string | null;
};

/**
 * Validates the identity the bundle carries. Vite replaces the two
 * `process.env` reads in {@link TMC_BUILD} with literals; compiled without Vite
 * (unit tests), they read the environment, which normally holds neither.
 * @testseam
 */
export function readBuildIdentity(flavor: unknown, commit: unknown): TmcBuildIdentity {
  if (flavor !== undefined && flavor !== null && flavor !== '' && flavor !== 'stable' && flavor !== 'dev') {
    throw new Error('Invalid TMC build flavor.');
  }
  if (commit !== undefined && commit !== null && commit !== '' && (typeof commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(commit))) {
    throw new Error('Invalid TMC build commit.');
  }
  return { flavor: flavor === 'dev' ? 'dev' : 'stable', commit: typeof commit === 'string' && commit ? commit.slice(0, 7) : null };
}

export const TMC_BUILD: TmcBuildIdentity = readBuildIdentity(process.env.TMC_BUILD_FLAVOR, process.env.TMC_BUILD_COMMIT);

/** Name the dev app shows in its window and its profile folder. */
const DEV_APP_NAME = 'TMC desktop Dev';
/** Profile folder of the dev app, beside the published app's `twitchminichatdesktop`. */
const DEV_PROFILE_FOLDER = 'twitchminichatdesktop-dev';

/** The version the app reports: Android's dev flavor appends `-dev` too. */
export function reportedVersion(identity: TmcBuildIdentity, version: string): string {
  return identity.flavor === 'dev' ? `${version}-dev` : version;
}

type TmcAppIdentityTarget = {
  setName: (name: string) => void;
  getPath: (name: 'appData') => string;
  setPath: (name: 'userData', value: string) => void;
};

/**
 * Gives the dev app its own name and profile, so its accounts, PCG storage and
 * settings never touch the published app's. Must run before anything reads
 * `userData`. The stable app keeps the default name and profile.
 */
export function applyBuildIdentity(identity: TmcBuildIdentity, target: TmcAppIdentityTarget): void {
  if (identity.flavor !== 'dev') return;
  target.setName(DEV_APP_NAME);
  target.setPath('userData', path.join(target.getPath('appData'), DEV_PROFILE_FOLDER));
}
