import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';
import { switcherOrder, type TmcChannelDirectory, type TmcChannelEntry } from '../../shared/channels/TmcChannelDirectory';
import { createChannelListText, createChannelOption } from './createChannelOption';

/** The chat controller operations the switcher needs. */
export type TmcSwitcherChat = {
  readonly getCurrentChannel: () => string | null;
  readonly getFavoriteChannels: () => readonly string[];
  readonly getRecentChannels: () => readonly string[];
  readonly switchToChannel: (channel: string) => Promise<void>;
};

/** Live states are refreshed this often while the window is visible (Chatterino polls every 30 s). */
const REFRESH_MS = 60000;

const unknownEntry = (login: string): TmcChannelEntry => ({ login, displayName: login, live: null, title: null, game: null, viewers: null });

/**
 * Owns the active account's channel directory and the switcher popup: favorites
 * first (live or not), then followed channels that are live, then recently
 * visited channels that are live. The arrows step through the same order.
 */
export class TmcChannelSwitcher {
  private directory: TmcChannelDirectory | null = null;
  private sequence = 0;
  private selected = -1;
  private readonly lifetime = new AbortController();
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly tmc: TmcRendererPreloadApi,
    private readonly chat: TmcSwitcherChat,
    private readonly accountSelect: HTMLSelectElement,
    private readonly opener: HTMLButtonElement,
    private readonly popup: HTMLElement,
    private readonly changed: () => void,
  ) {
    const listen = { signal: this.lifetime.signal };
    opener.addEventListener('click', () => (popup.hidden ? this.open() : this.close()), listen);
    popup.addEventListener('pointerdown', (event) => event.preventDefault(), listen);
    popup.addEventListener('click', (event) => {
      const option = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tmc-channel]') : null;
      if (option?.dataset.tmcChannel) this.choose(option.dataset.tmcChannel);
    }, listen);
    popup.addEventListener('keydown', (event) => this.handleKey(event), listen);
    document.addEventListener('pointerdown', (event) => {
      if (!popup.hidden && event.target instanceof Node && !popup.contains(event.target) && !opener.contains(event.target)) this.close();
    }, listen);
    this.timer = setInterval(() => { if (document.visibilityState === 'visible') void this.refresh(); }, REFRESH_MS);
  }

  /** Channels in switcher order; favorites alone until live states have been read. */
  order(): string[] {
    return switcherOrder(this.view());
  }

  /** Every channel the switcher knows, for the channel box suggestions. */
  knownChannels(): TmcChannelEntry[] {
    const view = this.view();
    const listed = new Set(switcherOrder(view));
    return [...view.favorites, ...view.followedLive, ...view.recentLive,
      ...this.chat.getRecentChannels().filter((login) => !listed.has(login)).map((login) => ({ ...unknownEntry(login), live: false }))];
  }

  /** Reads live states for the account selected now; a slower answer for another account is dropped. */
  async refresh(): Promise<void> {
    const profileId = this.accountSelect.value;
    const sequence = ++this.sequence;
    if (!profileId) {
      this.directory = null;
      this.update();
      return;
    }
    try {
      const directory = await this.tmc.accountChannels.getDirectory(profileId);
      if (sequence !== this.sequence || this.lifetime.signal.aborted || this.accountSelect.value !== profileId) return;
      this.directory = directory;
    } catch {
      if (sequence !== this.sequence || this.lifetime.signal.aborted) return;
      this.directory = null;
    }
    this.update();
  }

  open(): void {
    this.opener.setAttribute('aria-expanded', 'true');
    this.popup.hidden = false;
    this.render();
    const current = this.chat.getCurrentChannel();
    this.select(Math.max(0, this.options().findIndex((option) => option.dataset.tmcChannel === current)));
    this.popup.focus();
    void this.refresh();
  }

  close(): void {
    if (this.popup.hidden) return;
    this.popup.hidden = true;
    this.opener.setAttribute('aria-expanded', 'false');
    this.popup.removeAttribute('aria-activedescendant');
    if (this.popup.contains(document.activeElement) || document.activeElement === this.popup) this.opener.focus();
  }

  dispose(): void {
    clearInterval(this.timer);
    this.lifetime.abort();
  }

  /** The directory for the current account, or favorites with unknown live states until it is read. */
  private view(): Pick<TmcChannelDirectory, 'favorites' | 'followedLive' | 'recentLive'> {
    const favorites = this.chat.getFavoriteChannels();
    const directory = this.directory;
    if (directory && directory.profileId === this.accountSelect.value &&
        directory.favorites.length === favorites.length && directory.favorites.every((entry, index) => entry.login === favorites[index])) return directory;
    return { favorites: favorites.map(unknownEntry), followedLive: directory?.profileId === this.accountSelect.value ? directory.followedLive : [], recentLive: [] };
  }

  private update(): void {
    if (!this.popup.hidden) {
      const selected = this.options()[this.selected]?.dataset.tmcChannel;
      this.render();
      const index = this.options().findIndex((option) => option.dataset.tmcChannel === selected);
      this.select(index === -1 ? 0 : index);
    }
    this.changed();
  }

  private render(): void {
    const view = this.view();
    const current = this.chat.getCurrentChannel();
    const nodes: HTMLElement[] = [];
    let index = 0;
    const group = (title: string, entries: readonly TmcChannelEntry[], empty: string | null): void => {
      if (!entries.length && empty === null) return;
      nodes.push(createChannelListText(title, 'group'));
      if (!entries.length && empty) nodes.push(createChannelListText(empty, 'note'));
      for (const entry of entries) nodes.push(createChannelOption(entry, { id: `channelSwitcherOption${index++}`, current: entry.login === current }));
    };
    group('Favorites', view.favorites, 'No favorite channels yet. Use “Favorite current” in the sidebar.');
    const follows = this.directory?.follows;
    group('Followed · live', view.followedLive, follows === 'needs-sign-in'
      ? 'Sign in again with this account to list followed channels.'
      : follows === 'available' ? 'No followed channel is live.' : null);
    group('Recently visited · live', view.recentLive, null);
    if (this.directory?.status === 'unavailable') nodes.push(createChannelListText('Live states could not be read. Try again in a minute.', 'note'));
    this.popup.replaceChildren(...nodes);
  }

  private options(): HTMLElement[] {
    return Array.from(this.popup.querySelectorAll<HTMLElement>('[role="option"]'));
  }

  private select(index: number): void {
    const options = this.options();
    this.selected = options.length ? Math.min(Math.max(index, 0), options.length - 1) : -1;
    options.forEach((option, each) => option.setAttribute('aria-selected', each === this.selected ? 'true' : 'false'));
    const active = options[this.selected];
    if (active) {
      this.popup.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else this.popup.removeAttribute('aria-activedescendant');
  }

  private handleKey(event: KeyboardEvent): void {
    const count = this.options().length;
    if (event.key === 'ArrowDown') this.select((this.selected + 1) % Math.max(count, 1));
    else if (event.key === 'ArrowUp') this.select((this.selected - 1 + count) % Math.max(count, 1));
    else if (event.key === 'Home') this.select(0);
    else if (event.key === 'End') this.select(count - 1);
    else if (event.key === 'Enter') {
      const channel = this.options()[this.selected]?.dataset.tmcChannel;
      if (channel) this.choose(channel);
    } else if (event.key === 'Escape') this.close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  private choose(channel: string): void {
    this.close();
    if (channel !== this.chat.getCurrentChannel()) void this.chat.switchToChannel(channel);
  }
}
