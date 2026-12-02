import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';
import { readChannelSearchQuery, type TmcChannelEntry } from '../../shared/channels/TmcChannelDirectory';
import { createChannelListText, createChannelOption } from './createChannelOption';
import type { TmcChannelSwitcher } from './TmcChannelSwitcher';

/** Typing pauses this long before Twitch is searched. */
const SEARCH_DELAY_MS = 250;
const MAX_SUGGESTIONS = 12;

/**
 * Live channels first, then the rest; within each, your own channels (favorites,
 * followed, visited) before other Twitch results, without duplicates.
 *
 * @testseam Read by tests/channel-suggestions.test.cjs through the compiled test build.
 */
export function mergeSuggestions(local: readonly TmcChannelEntry[], remote: readonly TmcChannelEntry[], text: string): TmcChannelEntry[] {
  const needle = text.trim().replace(/^#/, '').toLowerCase();
  if (!needle) return [];
  const byLogin = new Map<string, TmcChannelEntry>();
  const matches = local.filter((entry) => entry.login.includes(needle) || entry.displayName.toLowerCase().includes(needle));
  for (const entry of [...matches, ...remote]) {
    const known = byLogin.get(entry.login);
    // Keep the first position, but prefer the entry that knows the live state.
    if (!known || (known.live === null && entry.live !== null)) byLogin.set(entry.login, entry);
  }
  const ordered = [...byLogin.values()];
  return [...ordered.filter((entry) => entry.live === true), ...ordered.filter((entry) => entry.live !== true)].slice(0, MAX_SUGGESTIONS);
}

/**
 * Suggestions under the channel box: matching channels the account already uses
 * and Twitch search results, live first. Arrow keys move, Enter opens, Escape closes.
 */
export function initializeChannelSuggestions(tmc: TmcRendererPreloadApi, switcher: TmcChannelSwitcher): { dispose: () => void } {
  const input = document.querySelector<HTMLInputElement>('#channelInput');
  const form = document.querySelector<HTMLFormElement>('#channelForm');
  const list = document.querySelector<HTMLElement>('[data-tmc-channel-suggestions]');
  const accountSelect = document.querySelector<HTMLSelectElement>('[data-tmc-account-select]');
  if (!input || !form || !list || !accountSelect) throw new Error('Channel suggestion markup is incomplete.');

  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let remote: TmcChannelEntry[] = [];
  let remoteFor = '';
  let searching = false;
  let unavailable = false;
  let selected = -1;

  const options = (): HTMLElement[] => Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
  /** -1 selects nothing, so Enter opens exactly what was typed. */
  const select = (index: number): void => {
    const all = options();
    selected = index >= 0 && index < all.length ? index : -1;
    all.forEach((option, each) => option.setAttribute('aria-selected', each === selected ? 'true' : 'false'));
    const active = all[selected];
    if (active) { input.setAttribute('aria-activedescendant', active.id); active.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const close = (): void => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    selected = -1;
  };
  const render = (): void => {
    const text = input.value;
    const query = readChannelSearchQuery(text);
    const entries = mergeSuggestions(switcher.knownChannels(), query && remoteFor === query ? remote : [], text);
    const nodes: HTMLElement[] = entries.map((entry, index) => createChannelOption(entry, { id: `channelSuggestion${index}`, current: false }));
    if (query && searching && !entries.length) nodes.push(createChannelListText('Searching Twitch…', 'note'));
    else if (query && unavailable && remoteFor !== query) nodes.push(createChannelListText('Twitch search is unavailable right now.', 'note'));
    else if (query && !searching && !entries.length) nodes.push(createChannelListText('No matching channel.', 'note'));
    list.replaceChildren(...nodes);
    const show = nodes.length > 0 && document.activeElement === input;
    list.hidden = !show;
    input.setAttribute('aria-expanded', show ? 'true' : 'false');
    select(-1);
  };
  const search = async (): Promise<void> => {
    const query = readChannelSearchQuery(input.value);
    const profileId = accountSelect.value;
    const mine = ++sequence;
    if (!query || !profileId) { searching = false; render(); return; }
    searching = true;
    render();
    try {
      const result = await tmc.accountChannels.search({ profileId, query });
      if (mine !== sequence || lifetime.signal.aborted || accountSelect.value !== profileId) return;
      unavailable = result.status === 'unavailable';
      remote = [...result.channels];
      remoteFor = query;
    } catch {
      if (mine !== sequence || lifetime.signal.aborted) return;
      unavailable = true;
    }
    searching = false;
    render();
  };
  const open = (channel: string): void => {
    input.value = channel;
    close();
    form.requestSubmit();
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    render();
    timer = setTimeout(() => void search(), SEARCH_DELAY_MS);
  }, listen);
  input.addEventListener('focus', render, listen);
  input.addEventListener('blur', close, listen);
  input.addEventListener('keydown', (event) => {
    if (list.hidden) return;
    const count = options().length;
    if (event.key === 'ArrowDown') select(selected + 1 < count ? selected + 1 : 0);
    else if (event.key === 'ArrowUp') select(selected > 0 ? selected - 1 : count - 1);
    else if (event.key === 'Escape') close();
    else if (event.key === 'Enter') {
      const channel = options()[selected]?.dataset.tmcChannel;
      if (!channel) return;
      open(channel);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, listen);
  // Keep focus in the box so a click on a suggestion is not lost to blur.
  list.addEventListener('pointerdown', (event) => event.preventDefault(), listen);
  list.addEventListener('click', (event) => {
    const channel = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tmc-channel]')?.dataset.tmcChannel : undefined;
    if (channel) open(channel);
  }, listen);
  form.addEventListener('submit', close, listen);

  return { dispose: () => { clearTimeout(timer); lifetime.abort(); } };
}
