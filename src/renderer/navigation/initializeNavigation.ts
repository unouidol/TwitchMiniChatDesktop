import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';
import { TMC_ACCOUNT_CHANGED_EVENT } from '../accounts/initializeAccountSwitcher';
import { TMC_CHANNEL_CHANGED_EVENT, TMC_CHANNEL_STATE_CHANGED_EVENT } from '../chat/TmcChannelChatController';
import { TmcChannelSwitcher, type TmcSwitcherChat } from '../channels/TmcChannelSwitcher';
import {
  DEFAULT_NAVIGATION_SHORTCUTS, MAX_BINDINGS_PER_ACTION, TMC_NAVIGATION_ACTIONS,
  bindingFromKeyEvent, describeBinding, isPlainBinding,
  type TmcNavigationAction, type TmcNavigationShortcuts,
} from '../../shared/settings/TmcNavigationShortcuts';


const ACTION_LABELS: { readonly [action in TmcNavigationAction]: string } = {
  previousAccount: 'Previous account',
  nextAccount: 'Next account',
  previousChannel: 'Previous channel',
  nextChannel: 'Next channel',
};

/**
 * Focus inside these keeps plain keys for itself: text fields move the caret
 * and lists, menus and chat rows scroll or move their selection.
 */
const KEYBOARD_OWNERS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], ' +
  '#chatList, [role="listbox"], [role="menu"], [role="grid"], details[open]';

/**
 * The item after (direction 1) or before (-1) the current one, wrapping around.
 * When the current item is not in the list, moving forward starts at the first
 * item and moving back at the last.
 *
 * @testseam Read by tests/navigation.test.cjs through the compiled test build.
 */
export function stepThrough(items: readonly string[], current: string | null, direction: 1 | -1): string | null {
  if (!items.length) return null;
  const index = current === null ? -1 : items.indexOf(current);
  if (index === -1) return direction === 1 ? items[0] : items[items.length - 1];
  return items[(index + direction + items.length) % items.length];
}

/**
 * Wires the account/channel arrows above the chat, their keyboard shortcuts and
 * the panel where the shortcuts are changed.
 */
export function initializeNavigation(tmc: TmcRendererPreloadApi, chat: TmcSwitcherChat): { switcher: TmcChannelSwitcher; dispose: () => void } {
  const nav = document.querySelector<HTMLElement>('[data-tmc-navigation]');
  const accountSelect = document.querySelector<HTMLSelectElement>('[data-tmc-account-select]');
  const accountLabel = document.querySelector<HTMLElement>('[data-tmc-nav-account-label]');
  const channelLabel = document.querySelector<HTMLElement>('[data-tmc-nav-channel-label]');
  const list = document.querySelector<HTMLElement>('[data-tmc-shortcut-list]');
  const reset = document.querySelector<HTMLButtonElement>('[data-tmc-shortcuts-reset]');
  const status = document.querySelector<HTMLElement>('[data-tmc-shortcuts-status]');
  const switcherOpen = document.querySelector<HTMLButtonElement>('[data-tmc-channel-switcher-open]');
  const switcherList = document.querySelector<HTMLElement>('[data-tmc-channel-switcher-list]');
  const accountReminder = document.querySelector<HTMLElement>('[data-tmc-chat-account-reminder]');
  if (!nav || !accountSelect || !accountLabel || !accountReminder || !channelLabel || !list || !reset || !status || !switcherOpen || !switcherList) {
    throw new Error('Navigation markup is incomplete.');
  }
  const buttons = new Map<TmcNavigationAction, HTMLButtonElement>();
  for (const action of TMC_NAVIGATION_ACTIONS) {
    const button = nav.querySelector<HTMLButtonElement>(`[data-tmc-nav="${action}"]`);
    if (!button) throw new Error('Navigation markup is incomplete.');
    buttons.set(action, button);
  }

  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let shortcuts = DEFAULT_NAVIGATION_SHORTCUTS;
  let loaded = false;
  let saving = false;
  let capture: { readonly action: TmcNavigationAction; readonly slot: number } | null = null;

  // `render` is declared below; the switcher calls it after each refresh.
  const switcher = new TmcChannelSwitcher(tmc, chat, accountSelect, switcherOpen, switcherList, () => render());

  const accounts = (): string[] => Array.from(accountSelect.options, (option) => option.value).filter(Boolean);

  const run = (action: TmcNavigationAction): void => {
    if (action === 'previousAccount' || action === 'nextAccount') {
      if (accountSelect.disabled) return;
      const target = stepThrough(accounts(), accountSelect.value, action === 'nextAccount' ? 1 : -1);
      if (!target || target === accountSelect.value) return;
      // The switcher's change handler owns switching, as for a choice in the list.
      accountSelect.value = target;
      accountSelect.dispatchEvent(new Event('change'));
      return;
    }
    const current = chat.getCurrentChannel();
    const target = stepThrough(switcher.order(), current, action === 'nextChannel' ? 1 : -1);
    if (target && target !== current) void chat.switchToChannel(target);
  };

  const render = (): void => {
    const accountCount = accounts().length;
    const accountsUsable = !accountSelect.disabled && accountCount > 1;
    accountLabel.textContent = accountSelect.selectedOptions[0]?.textContent?.trim() || 'Account';
    // Shown right above the chat, so the account in use is visible while stepping with the arrows.
    const username = accountSelect.selectedOptions[0]?.dataset.username;
    accountReminder.hidden = !username;
    accountReminder.textContent = username ? `Chatting as ${username}` : '';
    const order = switcher.order();
    const current = chat.getCurrentChannel();
    const position = current === null ? -1 : order.indexOf(current);
    channelLabel.textContent = !order.length ? 'Channels' : position === -1 ? `Channels (${order.length})` : `${position + 1} of ${order.length}`;
    const channelsUsable = order.length > 1 || (order.length === 1 && position === -1);
    for (const [action, button] of buttons) {
      const usable = action.endsWith('Account') ? accountsUsable : channelsUsable;
      button.disabled = !usable;
      const keys = shortcuts[action].map(describeBinding).join(' or ');
      button.title = keys ? `${ACTION_LABELS[action]} (${keys})` : ACTION_LABELS[action];
    }
  };

  const renderShortcuts = (): void => {
    list.replaceChildren();
    for (const action of TMC_NAVIGATION_ACTIONS) {
      const row = document.createElement('div');
      row.className = 'tmc-shortcut-row';
      const label = document.createElement('span');
      label.textContent = ACTION_LABELS[action];
      row.appendChild(label);
      for (let slot = 0; slot < MAX_BINDINGS_PER_ACTION; slot++) {
        const key = document.createElement('button');
        key.type = 'button';
        key.className = 'tmc-shortcut-key';
        key.dataset.tmcShortcutAction = action;
        key.dataset.tmcShortcutSlot = String(slot);
        const capturing = capture?.action === action && capture.slot === slot;
        key.dataset.capturing = capturing ? 'true' : 'false';
        const binding = shortcuts[action][slot];
        key.textContent = capturing ? 'Press a key…' : binding ? describeBinding(binding) : 'Not set';
        key.setAttribute('aria-label', `${ACTION_LABELS[action]}, key ${slot + 1}: ${key.textContent}`);
        key.disabled = !loaded || saving;
        key.addEventListener('click', () => {
          capture = { action, slot };
          status.textContent = 'Press the new key. Escape cancels; Backspace clears.';
          renderShortcuts();
          list.querySelector<HTMLButtonElement>('[data-capturing="true"]')?.focus();
        });
        row.appendChild(key);
      }
      list.appendChild(row);
    }
    reset.disabled = !loaded || saving;
  };

  const save = async (next: TmcNavigationShortcuts, message: string): Promise<void> => {
    const previous = shortcuts;
    saving = true;
    shortcuts = next;
    renderShortcuts();
    render();
    status.textContent = 'Saving…';
    try {
      shortcuts = (await tmc.settings.setNavigationShortcuts(next)).navigationShortcuts;
      status.textContent = message;
    } catch {
      shortcuts = previous;
      status.textContent = 'Could not save. Your previous shortcuts are kept. Try again.';
    } finally {
      saving = false;
      if (!lifetime.signal.aborted) { renderShortcuts(); render(); }
    }
  };

  /** Sets or clears one key; a key already used by another action moves here. */
  const assign = (action: TmcNavigationAction, slot: number, binding: string | null): void => {
    const movedFrom: TmcNavigationAction[] = [];
    const build = (each: TmcNavigationAction): string[] => {
      if (each !== action) {
        const kept = shortcuts[each].filter((existing) => existing !== binding);
        if (kept.length !== shortcuts[each].length) movedFrom.push(each);
        return kept;
      }
      const updated = [...shortcuts[each]];
      if (binding === null) updated.splice(slot, 1);
      else updated[Math.min(slot, updated.length)] = binding;
      return [...new Set(updated)];
    };
    const next: TmcNavigationShortcuts = {
      previousAccount: build('previousAccount'), nextAccount: build('nextAccount'),
      previousChannel: build('previousChannel'), nextChannel: build('nextChannel'),
    };
    const message = binding === null ? 'Shortcut cleared.'
      : movedFrom.length ? `${describeBinding(binding)} moved from ${ACTION_LABELS[movedFrom[0]].toLowerCase()}.`
        : 'Saved on this device.';
    void save(next, message);
  };

  document.addEventListener('keydown', (event) => {
    if (capture) {
      event.preventDefault();
      event.stopPropagation();
      const target = capture;
      if (event.key === 'Escape') {
        capture = null;
        status.textContent = '';
        renderShortcuts();
        return;
      }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        capture = null;
        assign(target.action, target.slot, null);
        return;
      }
      const binding = bindingFromKeyEvent(event);
      if (!binding) return;
      capture = null;
      assign(target.action, target.slot, binding);
      return;
    }
    if (event.defaultPrevented || event.repeat || event.isComposing || document.querySelector('dialog[open]')) return;
    const binding = bindingFromKeyEvent(event);
    if (!binding) return;
    const action = TMC_NAVIGATION_ACTIONS.find((each) => shortcuts[each].includes(binding));
    if (!action) return;
    const focused = document.activeElement;
    if (isPlainBinding(binding) && focused instanceof Element && focused.closest(KEYBOARD_OWNERS)) return;
    event.preventDefault();
    run(action);
  }, { capture: true, signal: lifetime.signal });

  for (const [action, button] of buttons) button.addEventListener('click', () => run(action), listen);
  reset.addEventListener('click', () => { capture = null; void save(DEFAULT_NAVIGATION_SHORTCUTS, 'Defaults restored.'); }, listen);
  window.addEventListener(TMC_CHANNEL_CHANGED_EVENT, render, listen);
  // A different account or changed favorites/recent channels: read live states again.
  for (const name of [TMC_ACCOUNT_CHANGED_EVENT, TMC_CHANNEL_STATE_CHANGED_EVENT]) {
    window.addEventListener(name, () => { render(); void switcher.refresh(); }, listen);
  }
  // The switcher replaces options and toggles `disabled` while it loads or switches.
  const observer = new MutationObserver(render);
  observer.observe(accountSelect, { childList: true, attributes: true, attributeFilter: ['disabled'] });
  accountSelect.addEventListener('change', render, listen);

  renderShortcuts();
  render();
  void tmc.settings.get().then((settings) => {
    if (lifetime.signal.aborted) return;
    shortcuts = settings.navigationShortcuts;
    loaded = true;
    renderShortcuts();
    render();
  }).catch(() => {
    if (!lifetime.signal.aborted) status.textContent = 'Could not load keyboard shortcuts. Defaults are active; reopen the app to retry.';
  });

  void switcher.refresh();
  return { switcher, dispose: () => { observer.disconnect(); switcher.dispose(); lifetime.abort(); } };
}
