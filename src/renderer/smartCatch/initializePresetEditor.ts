import { MAX_PURCHASE_QUANTITY, canBuyBall, displayedCount } from '../../shared/smartCatch/TmcSmartCatch';
import {
  MAX_SAVED_PRESETS, newEmptyPreset, presetMatchesSearch, type TmcCatchPreset,
} from '../../shared/smartCatch/TmcCatchPresets';
import type { TmcPresetEditorState } from '../../shared/smartCatch/TmcSmartCatchModels';
import { TMC_LOCAL_DIALOG_CHANGED_EVENT } from '../dialogs/TmcLocalDialog';
import type { TmcRendererPreloadApi } from '../TmcRendererPreloadApi';
import { createBuyControls } from './createBuyControls';

/**
 * Moves one preset in the full list. Reordering is refused while a search is
 * active, because visible positions then do not match the saved order
 * (Android `CatchPresetEditAdapter.moveItem`). Exported for tests. @testseam
 */
export function movePreset(list: readonly TmcCatchPreset[], from: number, to: number, searchActive: boolean): TmcCatchPreset[] {
  if (searchActive || from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Catch preset editor, the desktop version of Android's `CatchPresetSettingsBottomSheet`:
 * search, enable all, one row per preset (drag handle, enabled, label, command,
 * count, `Buy` for Poké/Great/Ultra, remove), `Add`, `Pokébuddy`, `Restore`
 * (asks first, then saves at once, as Android) and `Save`. Closing with unsaved
 * changes asks Save / Discard / Cancel. The list is validated again in main on save.
 */
export function initializePresetEditor(tmc: TmcRendererPreloadApi, getProfileId: () => string | null,
  getChannel: () => string | null): { open: () => void; dispose: () => void } {
  const dialog = document.createElement('dialog');
  dialog.className = 'tmc-preset-editor';
  dialog.dataset.tmcPresetEditor = '';
  dialog.setAttribute('aria-labelledby', 'tmc-preset-editor-title');

  let profileId: string | null = null;
  let presets: TmcCatchPreset[] = [];
  let savedSnapshot = '';
  let counts: ReadonlyMap<string, number> | null = null;
  let query = '';
  let busy = false;
  let dragFrom: number | null = null;
  const quantities = new Map<string, string>();

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (text: string, className = 'tmc-button tmc-button-secondary tmc-smart-catch-small'): HTMLButtonElement => {
    const node = make('button', className, text);
    node.type = 'button';
    return node;
  };

  const header = make('div', 'tmc-preset-editor-header');
  const title = make('h2', '', 'Catch presets');
  title.id = 'tmc-preset-editor-title';
  const close = button('×', 'tmc-auth-close');
  close.setAttribute('aria-label', 'Close catch presets');
  header.append(title, close);
  const tools = make('div', 'tmc-preset-editor-tools');
  const search = make('input', 'tmc-preset-editor-search');
  search.type = 'search';
  search.placeholder = 'Search presets';
  search.setAttribute('aria-label', 'Search presets');
  const enableAllLabel = make('label', 'tmc-chat-checkbox');
  const enableAll = make('input', '');
  enableAll.type = 'checkbox';
  enableAllLabel.append(enableAll, ' Enable all');
  tools.append(search, enableAllLabel);
  const list = make('div', 'tmc-preset-editor-list');
  const countLine = make('div', 'tmc-smart-catch-note');
  const status = make('div', 'tmc-smart-catch-status');
  status.setAttribute('role', 'status');
  const actions = make('div', 'tmc-preset-editor-actions');
  const add = button('Add');
  const buddy = button('Pokébuddy');
  buddy.title = 'Sends !pokebuddy: PCG answers with your buddy, used for Friend Ball';
  const restore = button('Restore presets');
  const save = button('Save', 'tmc-button tmc-smart-catch-small');
  actions.append(add, buddy, restore, save);
  const confirmBox = make('div', 'tmc-preset-editor-confirm');
  confirmBox.hidden = true;
  dialog.append(header, tools, list, countLine, actions, status, confirmBox);
  document.body.append(dialog);

  const dirty = (): boolean => JSON.stringify(presets) !== savedSnapshot;
  const notifyDialog = (): void => { window.dispatchEvent(new Event(TMC_LOCAL_DIALOG_CHANGED_EVENT)); };

  function load(state: TmcPresetEditorState): void {
    presets = state.presets.map((preset) => ({ ...preset }));
    savedSnapshot = JSON.stringify(presets);
    counts = state.counts ? new Map(Object.entries(state.counts)) : null;
  }

  function update(index: number, change: Partial<TmcCatchPreset>): void {
    presets[index] = { ...presets[index], ...change };
    renderMeta();
  }

  function renderMeta(): void {
    countLine.textContent = `${presets.length} / ${MAX_SAVED_PRESETS} presets`;
    enableAll.checked = presets.length > 0 && presets.every((preset) => preset.enabled);
    add.disabled = busy || presets.length >= MAX_SAVED_PRESETS;
    for (const control of [buddy, restore, save]) control.disabled = busy;
  }

  function render(): void {
    const searchActive = query.trim().length > 0;
    const rows = presets.map((preset, index) => ({ preset, index }))
      .filter(({ preset }) => presetMatchesSearch(preset, query));
    list.replaceChildren(...rows.map(({ preset, index }) => {
      const row = make('div', 'tmc-preset-editor-row');
      row.dataset.index = String(index);
      const handle = button('⠿', 'tmc-preset-editor-handle');
      handle.title = searchActive ? 'Clear the search to reorder' : 'Drag to reorder (or use the arrow keys)';
      handle.setAttribute('aria-label', `Move ${preset.label || 'preset'}`);
      handle.disabled = searchActive;
      row.draggable = !searchActive;
      handle.addEventListener('keydown', (event) => {
        const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : null;
        if (to === null) return;
        event.preventDefault();
        presets = movePreset(presets, index, to, searchActive);
        render();
        list.querySelector<HTMLButtonElement>(`[data-index="${Math.max(0, Math.min(to, presets.length - 1))}"] .tmc-preset-editor-handle`)?.focus();
      });
      row.addEventListener('dragstart', (event) => {
        dragFrom = index;
        event.dataTransfer?.setData('text/plain', String(index));
        row.classList.add('tmc-preset-editor-dragging');
      });
      row.addEventListener('dragend', () => { dragFrom = null; render(); });
      row.addEventListener('dragover', (event) => {
        if (dragFrom === null || dragFrom === index) return;
        event.preventDefault();
        presets = movePreset(presets, dragFrom, index, searchActive);
        dragFrom = index;
        render();
      });
      const enabled = make('input', '');
      enabled.type = 'checkbox';
      enabled.checked = preset.enabled;
      enabled.setAttribute('aria-label', 'Enabled');
      enabled.addEventListener('change', () => update(index, { enabled: enabled.checked }));
      const label = make('input', 'tmc-preset-editor-label');
      label.value = preset.label;
      label.placeholder = 'Label';
      label.maxLength = 40;
      label.addEventListener('input', () => update(index, { label: label.value }));
      const command = make('input', 'tmc-preset-editor-command');
      command.value = preset.command;
      command.placeholder = '!pokecatch …';
      command.maxLength = 200;
      command.addEventListener('input', () => update(index, { command: command.value }));
      const count = make('span', 'tmc-smart-catch-count');
      const shown = preset.ballId ? displayedCount(preset.ballId, counts) : null;
      count.textContent = shown === null ? '-' : String(shown);
      if (shown === 0) count.classList.add('tmc-preset-editor-empty');
      const remove = button('Remove');
      remove.addEventListener('click', () => {
        presets.splice(index, 1);
        render();
      });
      row.append(handle, enabled, label, command, count);
      if (canBuyBall(preset.ballId) && preset.ballId) {
        const ballId = preset.ballId;
        row.append(createBuyControls(preset.label || 'balls', quantities.get(preset.id) ?? '1', busy,
          (value) => quantities.set(preset.id, value), (value) => void buy(ballId, value)));
      }
      row.append(remove);
      return row;
    }));
    if (rows.length === 0) list.replaceChildren(make('div', 'tmc-smart-catch-note', searchActive ? 'No preset matches the search.' : 'No preset saved'));
    renderMeta();
  }

  async function run(label: string, action: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    busy = true;
    status.textContent = label;
    renderMeta();
    try {
      await action();
      return true;
    } catch {
      status.textContent = 'That did not work. Check that live chat is connected and try again.';
      return false;
    } finally {
      busy = false;
      renderMeta();
    }
  }

  async function buy(ballId: string, raw: string): Promise<void> {
    const quantity = Number(raw);
    const channel = getChannel();
    if (!profileId) return;
    if (!channel) { status.textContent = 'Open a channel first.'; return; }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PURCHASE_QUANTITY) {
      status.textContent = `Enter a quantity from 1 to ${MAX_PURCHASE_QUANTITY}.`;
      return;
    }
    const id = profileId;
    if (await run('Sending purchase…', () => tmc.smartCatch.buyBall({ profileId: id, channel, ballId, quantity }))) {
      status.textContent = `Purchase sent in #${channel}.`;
      await refreshCounts();
    }
  }

  async function refreshCounts(): Promise<void> {
    if (!profileId || !dialog.open) return;
    try {
      const state = await tmc.smartCatch.getPresets(profileId);
      counts = state.counts ? new Map(Object.entries(state.counts)) : null;
      if (!list.contains(document.activeElement)) render();
    } catch {
      // Counts are informative; the editor keeps working without them.
    }
  }

  async function saveNow(): Promise<boolean> {
    if (!profileId) return false;
    const id = profileId;
    const snapshot = presets.map((preset) => ({ ...preset }));
    const ok = await run('Saving…', () => tmc.smartCatch.savePresets({ profileId: id, presets: snapshot }));
    if (ok) {
      // Reload what main kept, so blank rows and trimmed text show as saved.
      try { load(await tmc.smartCatch.getPresets(id)); } catch { savedSnapshot = JSON.stringify(presets); }
      status.textContent = 'Presets saved.';
      render();
    } else {
      status.textContent = 'The presets were not saved.';
    }
    return ok;
  }

  function ask(text: string, choices: readonly { label: string; primary?: boolean; run: () => void }[]): void {
    confirmBox.replaceChildren(make('p', '', text), ...choices.map((choice) => {
      const node = button(choice.label, choice.primary ? 'tmc-button tmc-smart-catch-small' : undefined);
      node.addEventListener('click', () => { confirmBox.hidden = true; choice.run(); });
      return node;
    }));
    confirmBox.hidden = false;
    confirmBox.querySelector('button')?.focus();
  }

  function finishClose(): void {
    confirmBox.hidden = true;
    dialog.close();
    notifyDialog();
  }

  function requestClose(): void {
    if (!dirty()) { finishClose(); return; }
    ask('You have unsaved changes.', [
      { label: 'Save', primary: true, run: () => void saveNow().then((ok) => { if (ok) finishClose(); }) },
      { label: 'Discard', run: finishClose },
      { label: 'Cancel', run: () => undefined },
    ]);
  }

  search.addEventListener('input', () => { query = search.value; render(); });
  enableAll.addEventListener('change', () => {
    presets = presets.map((preset) => ({ ...preset, enabled: enableAll.checked }));
    render();
  });
  add.addEventListener('click', () => {
    if (presets.length >= MAX_SAVED_PRESETS) return;
    presets.push(newEmptyPreset(Date.now(), presets.length));
    query = '';
    search.value = '';
    render();
    list.querySelector<HTMLInputElement>('.tmc-preset-editor-row:last-child .tmc-preset-editor-label')?.focus();
  });
  buddy.addEventListener('click', () => {
    const channel = getChannel();
    if (!profileId) return;
    if (!channel) { status.textContent = 'Open a channel first.'; return; }
    const id = profileId;
    void run('Sending !pokebuddy…', () => tmc.smartCatch.requestBuddy({ profileId: id, channel }))
      .then((ok) => { if (ok) status.textContent = `!pokebuddy sent in #${channel}.`; });
  });
  restore.addEventListener('click', () => ask('Replace your presets with the defaults and your registered balls? This is saved at once.', [
    { label: 'Restore', primary: true, run: () => {
      if (!profileId) return;
      const id = profileId;
      void run('Restoring…', async () => { load(await tmc.smartCatch.restorePresets(id)); })
        .then((ok) => { status.textContent = ok ? 'Presets restored.' : 'The presets were not restored.'; render(); });
    } },
    { label: 'Cancel', run: () => undefined },
  ]));
  save.addEventListener('click', () => void saveNow());
  close.addEventListener('click', requestClose);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); requestClose(); });

  async function open(): Promise<void> {
    const id = getProfileId();
    if (!id || dialog.open) return;
    profileId = id;
    query = '';
    search.value = '';
    status.textContent = '';
    confirmBox.hidden = true;
    try {
      load(await tmc.smartCatch.getPresets(id));
    } catch {
      return;
    }
    render();
    dialog.showModal();
    notifyDialog();
  }

  const stopChanged = tmc.smartCatch.onChanged(() => void refreshCounts());
  return {
    open: () => void open(),
    dispose: () => {
      stopChanged();
      if (dialog.open) dialog.close();
      dialog.remove();
      notifyDialog();
    },
  };
}
