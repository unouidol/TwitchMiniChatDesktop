import { MAX_PURCHASE_QUANTITY, type TmcSmartCatchRow } from '../../shared/smartCatch/TmcSmartCatch';
import type { TmcRegisterInventoryResult, TmcSmartCatchState } from '../../shared/smartCatch/TmcSmartCatchModels';
import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';
import { createBuyControls } from './createBuyControls';
import { initializePresetEditor } from './initializePresetEditor';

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

/** Count text shown on a row: the count, or "-" when unknown, as Android. Exported for tests. @testseam */
export function describeCount(row: Pick<TmcSmartCatchRow, 'count'>): string {
  return row.count === null ? '-' : String(row.count);
}

/**
 * Smart Catch panel above the composer, opened by the Poké Ball button.
 *
 * It recommends and the user decides: one click sends one command in the
 * current channel with the active account, as typing it would. A ball or a
 * preset throws, `Buy` sends `!pokeshop <ball> <quantity>`, `Pokébuddy` sends
 * `!pokebuddy`. Nothing is sent from a spawn, a timer or a refresh, and a click
 * is ignored while the previous command is still being sent.
 *
 * The panel overlays the bottom of the chat feed instead of shrinking it.
 * It closes with its × button, Escape, a click outside it, and after a
 * throw was sent (not after a purchase or Pokébuddy, which are usually followed
 * by another action in the panel).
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
  /** Quantities typed per row survive the panel's once-a-second refresh. */
  const quantities = new Map<string, string>();

  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  };
  const smallButton = (text: string, title: string): HTMLButtonElement => {
    const button = element('button', 'tmc-button tmc-button-secondary tmc-smart-catch-small');
    button.type = 'button';
    button.textContent = text;
    button.title = title;
    return button;
  };
  const heading = (text: string): HTMLElement => {
    const node = element('div', 'tmc-smart-catch-group');
    node.textContent = text;
    return node;
  };

  const register = smallButton('Register inventory', "Reads the Poké Balls shown on PCG's Inventory tab");
  const top = element('div', 'tmc-smart-catch-top');
  const header = element('div', 'tmc-smart-catch-spawn');
  const editButton = smallButton('Edit presets', 'Edit, enable and reorder your catch presets');
  const closeButton = element('button', 'tmc-auth-close');
  closeButton.type = 'button';
  closeButton.textContent = '×';
  closeButton.setAttribute('aria-label', 'Close Smart Catch');
  top.append(header, register, editButton, closeButton);
  const buddyLine = element('div', 'tmc-smart-catch-buddy');
  const buddy = element('span', 'tmc-smart-catch-note');
  const buddyButton = smallButton('Pokébuddy', 'Sends !pokebuddy: PCG answers with your buddy, used for Friend Ball');
  buddyLine.append(buddy, buddyButton);
  const smartHeading = heading('Smart presets');
  const smartGroup = element('div', 'tmc-smart-catch-rows');
  const presetGroup = element('div', 'tmc-smart-catch-rows');
  const inventory = element('div', 'tmc-smart-catch-note');
  const status = element('div', 'tmc-smart-catch-status');
  status.setAttribute('role', 'status');
  openPanel.replaceChildren(top, buddyLine, smartHeading, smartGroup, heading('User presets'), presetGroup, inventory, status);

  const editor = initializePresetEditor(tmc, getProfileId, getChannel);

  function renderRows(container: HTMLElement, rows: readonly TmcSmartCatchRow[], empty: string): void {
    // Typing a quantity must not lose focus to the once-a-second refresh.
    if (container.contains(document.activeElement)) return;
    if (rows.length === 0) {
      const none = element('div', 'tmc-smart-catch-note');
      none.textContent = empty;
      container.replaceChildren(none);
      return;
    }
    container.replaceChildren(...rows.map((row) => {
      const line = element('div', 'tmc-smart-catch-line');
      const button = element('button', 'tmc-smart-catch-row');
      button.type = 'button';
      button.dataset.kind = row.kind;
      button.dataset.key = row.key;
      if (row.highlight) button.dataset.highlight = row.highlight;
      button.disabled = sending;
      const name = element('span', 'tmc-smart-catch-name');
      name.textContent = row.label;
      const count = element('span', 'tmc-smart-catch-count');
      count.textContent = describeCount(row);
      const reason = element('span', 'tmc-smart-catch-reason');
      reason.textContent = row.subtitle;
      button.append(name, count, reason);
      button.addEventListener('click', () => void throwRow(row));
      line.append(button);
      if (row.isFriendBall) {
        const pokebuddy = smallButton('Pokébuddy', 'Sends !pokebuddy');
        pokebuddy.disabled = sending;
        pokebuddy.addEventListener('click', () => void requestBuddy());
        line.append(pokebuddy);
      }
      if (row.canBuy && row.ballId) {
        const ballId = row.ballId;
        const quantityKey = `${row.kind}:${row.key}`;
        line.append(createBuyControls(row.label, quantities.get(quantityKey) ?? '1', sending,
          (value) => quantities.set(quantityKey, value), (value) => void buyBall(ballId, row.label, value)));
      }
      return line;
    }));
  }

  function render(state: TmcSmartCatchState): void {
    header.textContent = describeSpawn(state);
    buddy.textContent = state.buddy ? `Buddy: ${state.buddy.name}${state.buddy.types.length ? ` (${state.buddy.types.join('/')})` : ''}`
      : 'Buddy unknown: Friend Ball is suggested once PCG tells TMC your buddy.';
    buddyButton.disabled = sending;
    smartHeading.hidden = state.smart.length === 0;
    smartGroup.hidden = state.smart.length === 0;
    renderRows(smartGroup, state.smart, '');
    renderRows(presetGroup, state.presets, state.hasSavedPresets ? 'No enabled user presets' : 'No preset saved');
    inventory.textContent = state.inventoryRegisteredAtMs === null ? 'Inventory not registered: counts unknown.'
      : `Inventory registered ${new Date(state.inventoryRegisteredAtMs).toLocaleString()}; counts follow what you throw and buy here.`;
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

  /** Sends one command the user clicked, with the shared busy guard and a status line. Resolves true when sent. */
  async function sendOnce(label: string, done: string, send: (profileId: string, channel: string) => Promise<void>): Promise<boolean> {
    const profileId = getProfileId();
    const channel = getChannel();
    if (sending || !profileId) return false;
    if (!channel) {
      note = 'Open a channel first.';
      void refresh();
      return false;
    }
    sending = true;
    note = `Sending ${label}…`;
    void refresh();
    try {
      await send(profileId, channel);
      note = `${done} in #${channel}.`;
      return true;
    } catch {
      note = `${label} was not sent. Check that live chat is connected.`;
      return false;
    } finally {
      sending = false;
      void refresh();
    }
  }

  async function throwRow(row: TmcSmartCatchRow): Promise<void> {
    const sent = await sendOnce(row.label, `${row.label} sent`,
      (profileId, channel) => tmc.smartCatch.throwBall({ profileId, channel, kind: row.kind, key: row.key }));
    if (sent) setOpen(false);
  }

  async function buyBall(ballId: string, label: string, rawQuantity: string): Promise<void> {
    const quantity = Number(rawQuantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PURCHASE_QUANTITY) {
      note = `Enter a quantity from 1 to ${MAX_PURCHASE_QUANTITY}.`;
      void refresh();
      return;
    }
    await sendOnce(`${quantity} × ${label}`, `Purchase of ${quantity} × ${label} sent`,
      (profileId, channel) => tmc.smartCatch.buyBall({ profileId, channel, ballId, quantity }));
  }

  async function requestBuddy(): Promise<void> {
    await sendOnce('!pokebuddy', '!pokebuddy sent', (profileId, channel) => tmc.smartCatch.requestBuddy({ profileId, channel }));
  }

  buddyButton.addEventListener('click', () => void requestBuddy());
  editButton.addEventListener('click', () => {
    setOpen(false);
    editor.open();
  });
  closeButton.addEventListener('click', () => setOpen(false));

  register.addEventListener('click', async () => {
    const profileId = getProfileId();
    if (!profileId || register.disabled) return;
    register.disabled = true;
    note = 'Reading the Inventory…';
    void refresh();
    try {
      note = REGISTER_MESSAGES[(await tmc.smartCatch.registerInventory(profileId)).status];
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
  // The editor also opens from the Poké Ball button's context menu, as Android's long press.
  openToggle.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    setOpen(false);
    editor.open();
  });
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !openPanel.hidden) setOpen(false);
  };
  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target;
    if (openPanel.hidden || !(target instanceof Node)) return;
    if (openPanel.contains(target) || openToggle.contains(target)) return;
    setOpen(false);
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onPointerDown, true);
  const stopChanged = tmc.smartCatch.onChanged(() => {
    if (!openPanel.hidden) void refresh();
  });
  return {
    dispose: () => {
      setOpen(false);
      stopChanged();
      editor.dispose();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    },
  };
}
