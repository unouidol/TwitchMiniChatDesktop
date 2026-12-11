import type { TmcSmartCatchRow } from '../../shared/smartCatch/TmcSmartCatch';
import type { TmcRegisterInventoryResult, TmcSmartCatchState } from '../../shared/smartCatch/TmcSmartCatchModels';
import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';

/** While open, the panel refreshes this often so Quick and Timer Ball follow the spawn's clock. */
const REFRESH_MS = 1000;

const REGISTER_MESSAGES: Readonly<Record<TmcRegisterInventoryResult['status'], string>> = {
  ok: 'Inventory registered.',
  no_pcg: 'Open PCG for this account first.',
  no_ball_section: 'Open the Inventory tab in PCG, then register again.',
  empty: 'No Poké Balls found on the Inventory tab.',
  unstable: 'The Inventory was still loading. Register again.',
  invalid: 'The Inventory could not be read. Nothing was saved.',
};

/** Text for the spawn header. Exported for tests. @testseam */
export function describeSpawn(state: TmcSmartCatchState): string {
  if (!state.spawn) return 'No active spawn';
  const seconds = Math.max(0, Math.ceil((state.spawn.endsAtMs - state.nowMs) / 1000));
  const types = state.spawn.known ? ` · ${state.spawn.types.join('/')}` : ' · not in the Pokémon list';
  return `${state.spawn.name}${types} · ${seconds}s`;
}

/** Count text shown on a row: "×12", or "–" before the inventory is registered. Exported for tests. @testseam */
export function describeCount(row: TmcSmartCatchRow): string {
  if (row.count === null) return '–';
  return `×${row.count}${row.spends === 'premier_ball' ? ' Premier' : ''}`;
}

/**
 * Smart Catch panel next to the chat buttons.
 *
 * It recommends and the user decides: one click on a ball sends that one
 * catch command in the current channel with the active account, as typing it
 * would. Nothing is sent from a spawn, a timer or a refresh, and a click is
 * ignored while the previous one is still being sent.
 */
export function initializeSmartCatch(tmc: TmcRendererPreloadApi, getChannel: () => string | null,
  getProfileId: () => string | null): { dispose: () => void } {
  const toggle = document.querySelector<HTMLButtonElement>('[data-tmc-smart-catch-toggle]');
  const panel = document.querySelector<HTMLElement>('[data-tmc-smart-catch-panel]');
  if (!toggle || !panel) return { dispose: () => undefined };
  const openToggle = toggle;
  const openPanel = panel;

  let timer: ReturnType<typeof setInterval> | null = null;
  let sending = false;
  let note = '';
  let requestSequence = 0;

  const header = element('div', 'tmc-smart-catch-spawn');
  const buddy = element('div', 'tmc-smart-catch-note');
  const smartGroup = element('div', 'tmc-smart-catch-rows');
  const standardGroup = element('div', 'tmc-smart-catch-rows');
  const inventory = element('div', 'tmc-smart-catch-note');
  const status = element('div', 'tmc-smart-catch-status');
  status.setAttribute('role', 'status');
  const register = element('button', 'tmc-button tmc-button-secondary');
  register.type = 'button';
  register.textContent = 'Register inventory';
  register.title = "Reads the Poké Balls shown on PCG's Inventory tab";
  openPanel.replaceChildren(header, buddy, heading('Suggested'), smartGroup, heading('Standard'), standardGroup, inventory, register, status);

  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  function heading(text: string): HTMLElement {
    const node = element('div', 'tmc-smart-catch-group');
    node.textContent = text;
    return node;
  }

  function renderRows(container: HTMLElement, rows: readonly TmcSmartCatchRow[], empty: string): void {
    if (rows.length === 0) {
      const none = element('div', 'tmc-smart-catch-note');
      none.textContent = empty;
      container.replaceChildren(none);
      return;
    }
    container.replaceChildren(...rows.map((row) => {
      const button = element('button', 'tmc-smart-catch-row');
      button.type = 'button';
      button.dataset.ballId = row.ballId;
      if (row.highlight) button.dataset.highlight = row.highlight;
      button.disabled = sending || row.count === 0;
      const name = element('span', 'tmc-smart-catch-name');
      name.textContent = row.label;
      const count = element('span', 'tmc-smart-catch-count');
      count.textContent = describeCount(row);
      const reason = element('span', 'tmc-smart-catch-reason');
      reason.textContent = row.reasons.join(' • ');
      button.append(name, count, reason);
      button.addEventListener('click', () => void throwBall(row.ballId, row.label));
      return button;
    }));
  }

  function render(state: TmcSmartCatchState): void {
    header.textContent = describeSpawn(state);
    buddy.textContent = state.buddy ? `Buddy: ${state.buddy.name}${state.buddy.types.length ? ` (${state.buddy.types.join('/')})` : ''}`
      : 'Buddy unknown: type !buddy in chat to use Friend Ball suggestions.';
    renderRows(smartGroup, state.smart, state.spawn ? 'No special ball fits this spawn.' : 'Suggestions appear when PCG announces a spawn in chat.');
    renderRows(standardGroup, state.standard, '');
    inventory.textContent = state.inventoryRegisteredAtMs === null ? 'Inventory not registered: counts unknown.'
      : `Inventory registered ${new Date(state.inventoryRegisteredAtMs).toLocaleString()}; counts drop as you throw.`;
    status.textContent = note;
  }

  async function refresh(): Promise<void> {
    const profileId = getProfileId();
    const sequence = ++requestSequence;
    if (!profileId) {
      header.textContent = 'Sign in to use Smart Catch.';
      return;
    }
    try {
      const state = await tmc.smartCatch.getState(profileId);
      if (sequence === requestSequence && state.profileId === getProfileId()) render(state);
    } catch {
      if (sequence === requestSequence) status.textContent = 'Smart Catch is not available right now.';
    }
  }

  async function throwBall(ballId: string, label: string): Promise<void> {
    const profileId = getProfileId();
    const channel = getChannel();
    if (sending || !profileId || !channel) {
      if (!channel) { note = 'Open a channel first.'; void refresh(); }
      return;
    }
    sending = true;
    note = `Sending ${label}…`;
    void refresh();
    try {
      await tmc.smartCatch.throwBall({ profileId, channel, ballId });
      note = `${label} sent in #${channel}.`;
    } catch {
      note = `${label} was not sent. Check that live chat is connected.`;
    } finally {
      sending = false;
      void refresh();
    }
  }

  register.addEventListener('click', async () => {
    const profileId = getProfileId();
    if (!profileId || register.disabled) return;
    register.disabled = true;
    note = 'Reading the Inventory…';
    void refresh();
    try {
      const result = await tmc.smartCatch.registerInventory(profileId);
      note = result.status === 'ok' ? `Inventory registered: ${result.ballTypes} kinds of ball.` : REGISTER_MESSAGES[result.status];
    } catch {
      note = REGISTER_MESSAGES.invalid;
    } finally {
      register.disabled = false;
      void refresh();
    }
  });

  function setOpen(open: boolean): void {
    openPanel.hidden = !open;
    openToggle.setAttribute('aria-expanded', String(open));
    if (timer) clearInterval(timer);
    timer = null;
    if (open) {
      note = '';
      void refresh();
      timer = setInterval(() => void refresh(), REFRESH_MS);
    }
  }

  openToggle.addEventListener('click', () => setOpen(openPanel.hidden));
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !openPanel.hidden) setOpen(false);
  };
  document.addEventListener('keydown', onKey);
  const stopChanged = tmc.smartCatch.onChanged(() => {
    if (!openPanel.hidden) void refresh();
  });
  return {
    dispose: () => {
      setOpen(false);
      stopChanged();
      document.removeEventListener('keydown', onKey);
    },
  };
}
