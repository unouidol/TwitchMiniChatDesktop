const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const shortcuts = require('../.test-build/shared/settings/TmcNavigationShortcuts.js');
const { TmcSettingsStore } = require('../.test-build/main/settings/TmcSettingsStore.js');

// initializeNavigation imports renderer modules that touch window at load time.
global.window = global.window || new EventTarget();
const { stepThrough } = require('../.test-build/renderer/navigation/initializeNavigation.js');

const key = (code, modifiers = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers });

test('stepping wraps around and enters the list from the matching end', () => {
  const favorites = ['alpha', 'bravo', 'charlie'];
  assert.equal(stepThrough(favorites, 'alpha', 1), 'bravo');
  assert.equal(stepThrough(favorites, 'charlie', 1), 'alpha');
  assert.equal(stepThrough(favorites, 'alpha', -1), 'charlie');
  assert.equal(stepThrough(favorites, 'elsewhere', 1), 'alpha', 'a channel outside favorites moves forward to the first');
  assert.equal(stepThrough(favorites, null, -1), 'charlie', 'and back to the last');
  assert.equal(stepThrough([], 'alpha', 1), null);
  assert.equal(stepThrough(['alpha'], 'alpha', 1), 'alpha', 'a single item steps to itself; the caller ignores it');
});

test('bindings come from the physical key with modifiers in a fixed order', () => {
  assert.equal(shortcuts.bindingFromKeyEvent(key('ArrowLeft')), 'ArrowLeft');
  assert.equal(shortcuts.bindingFromKeyEvent(key('ArrowUp', { altKey: true, ctrlKey: true })), 'Ctrl+Alt+ArrowUp');
  assert.equal(shortcuts.bindingFromKeyEvent(key('KeyJ', { shiftKey: true, metaKey: true })), 'Shift+Meta+KeyJ');
  assert.equal(shortcuts.bindingFromKeyEvent(key('AltLeft', { altKey: true })), null, 'a modifier alone is not a shortcut');
  assert.equal(shortcuts.bindingFromKeyEvent(key('')), null);
  assert.equal(shortcuts.isPlainBinding('ArrowLeft'), true);
  assert.equal(shortcuts.isPlainBinding('Shift+ArrowLeft'), true, 'Shift+arrow still selects text');
  assert.equal(shortcuts.isPlainBinding('Alt+ArrowLeft'), false);
  assert.equal(shortcuts.isPlainBinding('Shift+Meta+KeyJ'), false);
  assert.equal(shortcuts.describeBinding('Alt+ArrowLeft'), 'Alt + ←');
  assert.equal(shortcuts.describeBinding('Ctrl+KeyJ'), 'Ctrl + J');
  assert.equal(shortcuts.describeBinding('Numpad4'), 'Num 4');
});

test('a saved shortcut set must name every action once, with at most two valid, unique keys each', () => {
  const valid = { previousAccount: ['ArrowLeft'], nextAccount: [], previousChannel: ['Alt+KeyK'], nextChannel: ['Alt+KeyJ', 'PageDown'] };
  assert.equal(shortcuts.isNavigationShortcuts(shortcuts.DEFAULT_NAVIGATION_SHORTCUTS), true);
  assert.equal(shortcuts.isNavigationShortcuts(valid), true);
  for (const [reason, value] of [
    ['missing action', { previousAccount: [], nextAccount: [], previousChannel: [] }],
    ['unknown action', { ...valid, extra: [] }],
    ['duplicate key across actions', { ...valid, nextAccount: ['ArrowLeft'] }],
    ['three keys', { ...valid, nextAccount: ['KeyA', 'KeyB', 'KeyC'] }],
    ['modifier alone', { ...valid, nextAccount: ['ShiftLeft'] }],
    ['wrong modifier order', { ...valid, nextAccount: ['Alt+Ctrl+KeyA'] }],
    ['not a key code', { ...valid, nextAccount: ['left arrow'] }],
    ['not a list', { ...valid, nextAccount: 'ArrowRight' }],
    ['array', []],
  ]) assert.equal(shortcuts.isNavigationShortcuts(value), false, reason);
});

test('shortcuts persist, older settings get the defaults, and invalid ones are refused without changes', async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tmc-shortcuts-'));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'settings.json');
  await fs.writeFile(file, JSON.stringify({ currentChannel: 'example', chatAppearance: { fontSize: 18, density: 'compact', showTimestamps: false } }));
  const store = new TmcSettingsStore(root);
  assert.deepEqual((await store.loadSettings()).navigationShortcuts, shortcuts.DEFAULT_NAVIGATION_SHORTCUTS);
  const custom = { previousAccount: ['Alt+KeyH'], nextAccount: ['Alt+KeyL'], previousChannel: [], nextChannel: ['Alt+KeyJ'] };
  await store.setNavigationShortcuts(custom);
  await assert.rejects(store.setNavigationShortcuts({ ...custom, nextAccount: ['Alt+KeyH'] }), /Invalid keyboard shortcuts/);
  const restored = await new TmcSettingsStore(root).loadSettings();
  assert.deepEqual(restored.navigationShortcuts, custom);
  assert.deepEqual(restored.chatAppearance, { fontSize: 18, density: 'compact', showTimestamps: false }, 'other settings are kept');
  await fs.writeFile(file, JSON.stringify({ ...restored, navigationShortcuts: { previousAccount: 'broken' } }));
  assert.deepEqual((await store.loadSettings()).navigationShortcuts, shortcuts.DEFAULT_NAVIGATION_SHORTCUTS, 'a damaged entry falls back to the defaults');
});
