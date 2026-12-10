import { createHash } from 'node:crypto';
import type { TmcAuthSession } from '../auth/TmcAuthSessionStore';
import type { TmcAccountChannelState } from '../../shared/channels/TmcAccountChannelModels';
import {
  isChannelLogin, type TmcChannelDirectory, type TmcChannelEntry, type TmcChannelSearchResult,
} from '../../shared/channels/TmcChannelDirectory';
import { trimToNewest } from '../../shared/collections/trimToNewest';

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** Live states change slowly enough that the switcher can reuse them for a while. */
const DIRECTORY_TTL_MS = 30000;
const SEARCH_TTL_MS = 60000;
const MAX_CACHE_ENTRIES = 64;
const FOLLOWS_SCOPE = 'user:read:follows';

type Fetch = typeof fetch;
type Cached<T> = { readonly value: T; readonly expires: number };

/**
 * Reads, for the active account only, which saved and followed channels are live
 * and searches Twitch channels. Public stream metadata only; the access token
 * stays in this process, and results never cross to another account.
 */
export class TmcChannelDirectoryService {
  private readonly directories = new Map<string, Cached<TmcChannelDirectory>>();
  private readonly searches = new Map<string, Cached<TmcChannelSearchResult>>();
  private readonly pendingDirectories = new Map<string, Promise<TmcChannelDirectory>>();
  private readonly pendingSearches = new Map<string, Promise<TmcChannelSearchResult>>();

  constructor(
    private readonly getActiveSession: () => TmcAuthSession | null,
    private readonly getChannelState: (profileId: string) => Promise<TmcAccountChannelState>,
    private readonly fetchJson: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async getDirectory(profileId: string): Promise<TmcChannelDirectory> {
    const session = this.sessionFor(profileId);
    const state = await this.getChannelState(profileId);
    this.assertCurrent(session);
    const favorites = state.favoriteChannels;
    const recent = state.recentChannels;
    const key = `${this.identity(session)}:${favorites.join(',')}|${recent.join(',')}`;
    const value = await this.cached(this.directories, this.pendingDirectories, key, DIRECTORY_TTL_MS, () => this.loadDirectory(session, favorites, recent));
    this.assertCurrent(session);
    return value;
  }

  async search(profileId: string, query: string): Promise<TmcChannelSearchResult> {
    const session = this.sessionFor(profileId);
    const key = `${this.identity(session)}:${query.toLowerCase()}`;
    const value = await this.cached(this.searches, this.pendingSearches, key, SEARCH_TTL_MS, () => this.loadSearch(session, query));
    this.assertCurrent(session);
    return value;
  }

  private async loadDirectory(session: TmcAuthSession, favorites: readonly string[], recent: readonly string[]): Promise<TmcChannelDirectory> {
    const unknown = (login: string): TmcChannelEntry => ({ login, displayName: login, live: null, title: null, game: null, viewers: null });
    try {
      return await this.request(session, async (get, scopes) => {
        const logins = [...new Set([...favorites, ...recent])].filter(isChannelLogin).slice(0, 100);
        const live = new Map<string, TmcChannelEntry>();
        if (logins.length) {
          const query = new URLSearchParams([...logins.map((login) => ['user_login', login]), ['first', '100']]);
          for (const entry of readStreams(await get(`https://api.twitch.tv/helix/streams?${query}`))) live.set(entry.login, entry);
        }
        const follows = scopes.includes(FOLLOWS_SCOPE) ? 'available' : 'needs-sign-in';
        const followed = follows === 'available'
          ? readStreams(await get(`https://api.twitch.tv/helix/streams/followed?${new URLSearchParams({ user_id: session.userId, first: '100' })}`))
          : [];
        const favoriteSet = new Set(favorites);
        const followedLive = followed.filter((entry) => !favoriteSet.has(entry.login));
        const listed = new Set([...favorites, ...followedLive.map((entry) => entry.login)]);
        return {
          profileId: session.profileId,
          favorites: favorites.map((login) => live.get(login) ?? (isChannelLogin(login) ? { ...unknown(login), live: false } : unknown(login))),
          followedLive,
          recentLive: recent.filter((login) => !listed.has(login)).flatMap((login) => live.get(login) ?? []),
          follows,
          status: 'ready',
        };
      });
    } catch {
      console.warn('[TMC Channels] Live states unavailable; favorites are listed without them.');
      return { profileId: session.profileId, favorites: favorites.map(unknown), followedLive: [], recentLive: [], follows: 'unavailable', status: 'unavailable' };
    }
  }

  private async loadSearch(session: TmcAuthSession, query: string): Promise<TmcChannelSearchResult> {
    try {
      return await this.request(session, async (get) => {
        const result = await get(`https://api.twitch.tv/helix/search/channels?${new URLSearchParams({ query, first: '20' })}`);
        if (!Array.isArray(result.data) || result.data.length > 100) throw new Error('Invalid Twitch search response.');
        const channels: TmcChannelEntry[] = [];
        const seen = new Set<string>();
        for (const item of result.data) {
          if (!object(item) || !isChannelLogin(item.broadcaster_login) || typeof item.is_live !== 'boolean') throw new Error('Invalid Twitch search result.');
          if (seen.has(item.broadcaster_login)) continue;
          seen.add(item.broadcaster_login);
          channels.push({ login: item.broadcaster_login, displayName: readText(item.display_name) ?? item.broadcaster_login,
            live: item.is_live, title: readText(item.title), game: readText(item.game_name), viewers: null });
        }
        return { profileId: session.profileId, query, status: 'ready',
          channels: [...channels.filter((entry) => entry.live), ...channels.filter((entry) => !entry.live)] };
      });
    } catch {
      console.warn('[TMC Channels] Channel search unavailable.');
      return { profileId: session.profileId, query, channels: [], status: 'unavailable' };
    }
  }

  /** Validates the token for its client id and scopes, then runs Helix reads with a shared timeout. */
  private async request<T>(session: TmcAuthSession,
    work: (get: (url: string) => Promise<Record<string, unknown>>, scopes: readonly string[]) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const json = async (url: string, clientId?: string): Promise<Record<string, unknown>> => {
      const response = await this.fetchJson(url, { redirect: 'error', signal: controller.signal, headers: clientId
        ? { Authorization: `Bearer ${session.accessToken}`, 'Client-Id': clientId }
        : { Authorization: `OAuth ${session.accessToken}` } });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Twitch channel lookup unavailable.');
      }
      const value: unknown = await response.json();
      this.assertCurrent(session);
      if (!object(value)) throw new Error('Invalid Twitch response.');
      return value;
    };
    try {
      const validation = await json('https://id.twitch.tv/oauth2/validate');
      if (validation.user_id !== session.userId || typeof validation.client_id !== 'string' || !validation.client_id ||
          validation.client_id.length > 128 || !Array.isArray(validation.scopes) ||
          !validation.scopes.every((scope): scope is string => typeof scope === 'string')) throw new Error('Invalid Twitch identity.');
      const clientId = validation.client_id;
      return await work((url) => json(url, clientId), validation.scopes);
    } finally { clearTimeout(timer); }
  }

  /** One request per key at a time; results, failures included, are reused until they expire. */
  private async cached<T>(cache: Map<string, Cached<T>>, pending: Map<string, Promise<T>>, key: string, ttl: number,
    load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && hit.expires > this.now()) return hit.value;
    const running = pending.get(key);
    if (running) return running;
    const loading = load().then((value) => {
      cache.delete(key);
      cache.set(key, { value, expires: this.now() + ttl });
      trimToNewest(cache, MAX_CACHE_ENTRIES);
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, loading);
    return loading;
  }

  private sessionFor(profileId: string): TmcAuthSession {
    const session = this.getActiveSession();
    if (!session || session.profileId !== profileId) throw new Error('Channel account changed.');
    return session;
  }

  private identity(session: TmcAuthSession): string {
    return `${session.profileId}:${createHash('sha256').update(`${session.userId}:${session.accessToken}`).digest('hex')}`;
  }

  private assertCurrent(session: TmcAuthSession): void {
    const current = this.getActiveSession();
    if (!current || current.profileId !== session.profileId || current.userId !== session.userId || current.accessToken !== session.accessToken) {
      throw new Error('Channel account changed.');
    }
  }
}

function readText(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 300 ? value : null;
}

/** Entries for live streams in a Helix `streams` or `streams/followed` page, in Twitch's order (by viewers). */
function readStreams(page: Record<string, unknown>): TmcChannelEntry[] {
  if (!Array.isArray(page.data) || page.data.length > 100) throw new Error('Invalid Twitch streams response.');
  return page.data.map((item): TmcChannelEntry => {
    if (!object(item) || !isChannelLogin(item.user_login) || item.type !== 'live') throw new Error('Invalid Twitch stream.');
    const viewers = typeof item.viewer_count === 'number' && Number.isSafeInteger(item.viewer_count) && item.viewer_count >= 0 ? item.viewer_count : null;
    return { login: item.user_login, displayName: readText(item.user_name) ?? item.user_login, live: true,
      title: readText(item.title), game: readText(item.game_name), viewers };
  });
}
