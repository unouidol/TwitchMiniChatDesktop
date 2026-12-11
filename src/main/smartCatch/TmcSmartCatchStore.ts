import path from 'node:path';
import { JsonFileStore } from '../storage/JsonFileStore';
import type { TmcBuddy } from '../../shared/smartCatch/TmcSmartCatch';
import type { TmcInventoryBall } from './readPcgInventory';

/**
 * Per-account Smart Catch data, kept on this computer (`tmc-smart-catch.json`).
 *
 * Like Android `InventoryBallStore`, the inventory is the last registered read
 * plus an optimistic count of balls thrown since: the counts shown are
 * `registered - thrown`, never below zero, and registering again resets the
 * thrown counts. A throw is counted when TMC sends the catch command, before
 * PCG confirms it. Android also adds balls bought from its shop menu; the
 * desktop has no shop menu yet, so nothing is added.
 */
export type TmcSmartCatchProfile = {
  readonly inventory: { readonly balls: readonly TmcInventoryBall[]; readonly registeredAtMs: number } | null;
  readonly thrown: Readonly<Record<string, number>>;
  readonly buddy: TmcBuddy | null;
};

/** Profiles are stored as a list, not an object keyed by id, so no id can collide with an object property. */
type Persisted = { readonly version: 1; readonly profiles: ReadonlyMap<string, TmcSmartCatchProfile> };

const EMPTY_PROFILE: TmcSmartCatchProfile = { inventory: null, thrown: {}, buddy: null };
const BALL_ID = /^[a-z0-9_]{1,64}$/;

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000;
const isTime = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 4 && value.every((item) => typeof item === 'string' && item.length <= 32);

/** Drops anything malformed in a stored profile instead of trusting the file. */
function readProfile(value: unknown): TmcSmartCatchProfile {
  if (!value || typeof value !== 'object') return EMPTY_PROFILE;
  const raw = value as Record<string, unknown>;
  let inventory: TmcSmartCatchProfile['inventory'] = null;
  const rawInventory = raw.inventory as { balls?: unknown; registeredAtMs?: unknown } | null | undefined;
  if (rawInventory && Array.isArray(rawInventory.balls) && isTime(rawInventory.registeredAtMs)) {
    const balls = rawInventory.balls.filter((ball): ball is TmcInventoryBall => !!ball && typeof ball === 'object'
      && BALL_ID.test(String((ball as TmcInventoryBall).ballId)) && typeof (ball as TmcInventoryBall).name === 'string'
      && isCount((ball as TmcInventoryBall).count));
    inventory = { balls, registeredAtMs: rawInventory.registeredAtMs };
  }
  const thrown: Record<string, number> = {};
  if (raw.thrown && typeof raw.thrown === 'object') {
    for (const [ballId, count] of Object.entries(raw.thrown as Record<string, unknown>)) {
      if (BALL_ID.test(ballId) && isCount(count)) thrown[ballId] = count;
    }
  }
  const rawBuddy = raw.buddy as Partial<TmcBuddy> | null | undefined;
  const buddy = rawBuddy && typeof rawBuddy.name === 'string' && isStringList(rawBuddy.types) && isTime(rawBuddy.updatedAtMs)
    && (rawBuddy.level === null || isCount(rawBuddy.level))
    ? { name: rawBuddy.name, types: rawBuddy.types, level: rawBuddy.level ?? null, updatedAtMs: rawBuddy.updatedAtMs } : null;
  return { inventory, thrown, buddy };
}

/** Counts shown in the panel, or null while no inventory was registered. */
export function displayCounts(profile: TmcSmartCatchProfile): Map<string, number> | null {
  if (!profile.inventory) return null;
  return new Map(profile.inventory.balls.map((ball) => [ball.ballId, Math.max(0, ball.count - (profile.thrown[ball.ballId] ?? 0))]));
}

export class TmcSmartCatchStore {
  private readonly file: JsonFileStore<unknown>;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(userDataPath: string) {
    this.file = new JsonFileStore<unknown>(path.join(userDataPath, 'tmc-smart-catch.json'), { version: 1, profiles: [] });
  }

  getProfile(profileId: string): Promise<TmcSmartCatchProfile> {
    const id = checkedProfileId(profileId);
    return this.serialize(async () => (await this.load()).profiles.get(id) ?? EMPTY_PROFILE);
  }

  /** Stores a new inventory read; it replaces the previous one and clears thrown counts. */
  saveInventory(profileId: string, balls: readonly TmcInventoryBall[], registeredAtMs: number): Promise<TmcSmartCatchProfile> {
    return this.update(profileId, (current) => ({ ...current, inventory: { balls, registeredAtMs }, thrown: {} }));
  }

  /** Counts one thrown ball, only while the shown count is above zero (Android `noteBallUsed`). */
  noteThrown(profileId: string, ballId: string): Promise<TmcSmartCatchProfile> {
    return this.update(profileId, (current) => {
      if ((displayCounts(current)?.get(ballId) ?? 0) <= 0) return current;
      return { ...current, thrown: { ...current.thrown, [ballId]: (current.thrown[ballId] ?? 0) + 1 } };
    });
  }

  saveBuddy(profileId: string, buddy: TmcBuddy): Promise<TmcSmartCatchProfile> {
    return this.update(profileId, (current) => ({ ...current, buddy }));
  }

  /** Forgets everything stored for profiles that are no longer accounts on this computer. */
  retainProfiles(profileIds: readonly string[]): Promise<void> {
    const keep = new Set(profileIds);
    return this.serialize(async () => {
      const store = await this.load();
      const kept = new Map([...store.profiles].filter(([id]) => keep.has(id)));
      if (kept.size !== store.profiles.size) await this.write(kept);
    });
  }

  private update(profileId: string, change: (current: TmcSmartCatchProfile) => TmcSmartCatchProfile): Promise<TmcSmartCatchProfile> {
    const id = checkedProfileId(profileId);
    return this.serialize(async () => {
      const store = await this.load();
      const current = store.profiles.get(id) ?? EMPTY_PROFILE;
      const next = change(current);
      if (next !== current) await this.write(new Map(store.profiles).set(id, next));
      return next;
    });
  }

  private async load(): Promise<Persisted> {
    const raw = await this.file.read() as { profiles?: unknown } | null;
    const profiles = new Map<string, TmcSmartCatchProfile>();
    if (raw && Array.isArray(raw.profiles)) {
      for (const item of raw.profiles as unknown[]) {
        const { profileId, profile } = (item && typeof item === 'object' ? item : {}) as { profileId?: unknown; profile?: unknown };
        if (isProfileId(profileId)) profiles.set(profileId, readProfile(profile));
      }
    }
    return { version: 1, profiles };
  }

  private write(profiles: ReadonlyMap<string, TmcSmartCatchProfile>): Promise<void> {
    return this.file.write({ version: 1, profiles: [...profiles].map(([profileId, profile]) => ({ profileId, profile })) });
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.pending.then(work, work);
    this.pending = run.catch(() => undefined);
    return run;
  }
}

const isProfileId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256;

function checkedProfileId(profileId: string): string {
  if (!isProfileId(profileId)) throw new Error('Invalid profile.');
  return profileId;
}
