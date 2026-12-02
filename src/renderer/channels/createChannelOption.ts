import type { TmcChannelEntry } from '../../shared/channels/TmcChannelDirectory';

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** `Live · Pokémon · 1.2K viewers`, `Offline` or `Live state unknown`. */
function describeChannel(entry: TmcChannelEntry): string {
  if (entry.live === null) return 'Live state unknown';
  if (!entry.live) return 'Offline';
  const viewers = entry.viewers === null ? null : `${compact.format(entry.viewers)} viewers`;
  return ['Live', entry.game, viewers].filter(Boolean).join(' · ');
}

/** One selectable channel row for the switcher and the channel box suggestions. */
export function createChannelOption(entry: TmcChannelEntry, options: { readonly id: string; readonly current: boolean }): HTMLElement {
  const option = document.createElement('div');
  option.className = 'tmc-channel-option';
  option.id = options.id;
  option.setAttribute('role', 'option');
  option.setAttribute('aria-selected', 'false');
  option.dataset.tmcChannel = entry.login;
  option.dataset.current = options.current ? 'true' : 'false';
  const dot = document.createElement('span');
  dot.className = 'tmc-channel-dot';
  dot.dataset.live = entry.live === null ? 'unknown' : String(entry.live);
  dot.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span');
  name.className = 'tmc-channel-name';
  name.textContent = entry.displayName.toLowerCase() === entry.login ? entry.displayName : `${entry.displayName} (${entry.login})`;
  const detail = document.createElement('span');
  detail.className = 'tmc-channel-detail';
  detail.textContent = describeChannel(entry);
  if (entry.title) detail.title = entry.title;
  option.append(dot, name, detail);
  option.setAttribute('aria-label', `${entry.login}, ${detail.textContent}${options.current ? ', current channel' : ''}`);
  return option;
}

/** A non-selectable heading or note inside a channel list. */
export function createChannelListText(text: string, kind: 'group' | 'note'): HTMLElement {
  const element = document.createElement('div');
  element.className = kind === 'group' ? 'tmc-channel-group' : 'tmc-channel-note';
  element.setAttribute('role', 'presentation');
  element.textContent = text;
  return element;
}
