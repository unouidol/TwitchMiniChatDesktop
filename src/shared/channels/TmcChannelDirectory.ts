/** One channel in the switcher or in search results. */
export type TmcChannelEntry = {
  readonly login: string;
  readonly displayName: string;
  /** null when the live state could not be read. */
  readonly live: boolean | null;
  readonly title: string | null;
  readonly game: string | null;
  readonly viewers: number | null;
};

/**
 * The active account's channels for the switcher: favorites in saved order (live
 * or not), then followed channels that are live, then recently visited channels
 * that are live and in neither group.
 */
export type TmcChannelDirectory = {
  readonly profileId: string;
  readonly favorites: readonly TmcChannelEntry[];
  readonly followedLive: readonly TmcChannelEntry[];
  readonly recentLive: readonly TmcChannelEntry[];
  /** `needs-sign-in`: the sign-in predates the follows permission. */
  readonly follows: 'available' | 'needs-sign-in' | 'unavailable';
  /** `unavailable`: live states could not be read; favorites are listed without them. */
  readonly status: 'ready' | 'unavailable';
};

export type TmcChannelSearchResult = {
  readonly profileId: string;
  readonly query: string;
  /** Live channels first, then offline, each in Twitch's relevance order. */
  readonly channels: readonly TmcChannelEntry[];
  readonly status: 'ready' | 'unavailable';
};

/** Twitch logins: what the streams and search endpoints accept and return. */
export function isChannelLogin(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_]{1,25}$/.test(value);
}

/** Search text: letters, digits, underscores and spaces, 2 to 25 characters once trimmed. */
export function readChannelSearchQuery(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const query = value.trim().replace(/^#/, '');
  return /^[A-Za-z0-9_ ]{2,25}$/.test(query) ? query : null;
}

/** The channels the switcher arrows step through, in order. */
export function switcherOrder(directory: Pick<TmcChannelDirectory, 'favorites' | 'followedLive' | 'recentLive'>): string[] {
  return [...directory.favorites, ...directory.followedLive, ...directory.recentLive].map((entry) => entry.login);
}
