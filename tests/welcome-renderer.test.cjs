const assert = require('node:assert/strict');
const { test } = require('node:test');
const { initializeWelcome } = require('../.test-build/renderer/welcome/initializeWelcome.js');
const { TMC_LOCAL_DIALOG_CHANGED_EVENT } = require('../.test-build/renderer/dialogs/TmcLocalDialog.js');
class Element extends EventTarget {
  dataset = {}; hidden = false; open = false; textContent = '';
  focus() {} querySelectorAll() { return []; } showModal() { this.open = true; }
}
test('a failed startup modal attempt makes no automatic retry loop and restores native visibility through its event', async (context) => {
  const elements = new Map(['dialog', 'open', 'close', 'check', 'download', 'status', 'version', 'error', 'update-notice'].map((name) => [`[data-tmc-welcome-${name}]`, new Element()]));
  const eventWindow = new EventTarget();
  globalThis.window = eventWindow;
  globalThis.document = Object.assign(new EventTarget(), { querySelector: (selector) => elements.get(selector) || null, activeElement: null });
  context.after(() => { delete globalThis.window; delete globalThis.document; });
  let attempts = 0, changed = 0;
  eventWindow.addEventListener(TMC_LOCAL_DIALOG_CHANGED_EVENT, () => changed++);
  const snapshot = { sequence: 1, installedVersion: '1.0.0', updateChecks: 'manual', availableVersion: null, downloadUrl: null,
    checkState: 'never', lastAttempt: null, startup: 'first' };
  const api = { welcome: { start: async () => snapshot, onChanged: () => () => {}, getState: async () => snapshot },
    pcg: { hideView: async () => { attempts++; throw new Error('Native view unavailable'); } }, player: { occlude: async () => {} } };
  const owner = initializeWelcome(api); context.after(() => owner.dispose());
  await new Promise(setImmediate); await new Promise(setImmediate);
  assert.equal(attempts, 1); assert.equal(changed, 1);
  assert.equal(elements.get('[data-tmc-welcome-error]').hidden, false);
  eventWindow.dispatchEvent(new Event(TMC_LOCAL_DIALOG_CHANGED_EVENT)); await new Promise(setImmediate);
  assert.equal(attempts, 1, 'Failed startup is consumed; only the menu may retry');
});

test('a release found while the app runs opens the page once focus leaves the message field', async (context) => {
  const elements = new Map(['dialog', 'open', 'close', 'check', 'download', 'status', 'version', 'error', 'update-notice'].map((name) => [`[data-tmc-welcome-${name}]`, new Element()]));
  const eventWindow = new EventTarget();
  const messageField = { closest: (selector) => (selector.includes('textarea') ? messageField : null) };
  globalThis.window = eventWindow;
  globalThis.Element = Object;
  globalThis.document = Object.assign(new EventTarget(), { querySelector: (selector) => elements.get(selector) || null, activeElement: messageField });
  context.after(() => { delete globalThis.window; delete globalThis.document; delete globalThis.Element; });
  const base = { installedVersion: '1.0.0', updateChecks: 'automatic', checkState: 'checked', lastAttempt: 1 };
  let announce;
  const latest = { ...base, sequence: 3, availableVersion: '2.0.0', downloadUrl: 'https://example.test', startup: null };
  const api = { welcome: { start: async () => ({ ...base, sequence: 1, availableVersion: null, downloadUrl: null, startup: null }),
    onChanged: (listener) => { announce = listener; return () => {}; }, getState: async () => latest },
    pcg: { hideView: async () => {} }, player: { occlude: async () => {} } };
  const owner = initializeWelcome(api); context.after(() => owner.dispose());
  await new Promise(setImmediate);
  const dialog = elements.get('[data-tmc-welcome-dialog]');
  announce({ ...base, sequence: 2, availableVersion: '2.0.0', downloadUrl: 'https://example.test', startup: 'available' });
  await new Promise(setImmediate);
  assert.equal(dialog.open, false, 'Typing is not interrupted');
  assert.equal(elements.get('[data-tmc-welcome-update-notice]').hidden, false);
  assert.match(elements.get('[data-tmc-welcome-update-notice]').textContent, /TMC desktop 2\.0\.0 is available/);
  document.activeElement = null;
  document.dispatchEvent(new Event('focusout'));
  await new Promise((resolve) => setTimeout(resolve, 5)); await new Promise(setImmediate);
  assert.equal(dialog.open, true, 'The page opens once the field loses focus');
  dialog.open = false;
  announce({ ...latest, sequence: 4, startup: null });
  document.dispatchEvent(new Event('focusout'));
  await new Promise((resolve) => setTimeout(resolve, 5)); await new Promise(setImmediate);
  assert.equal(dialog.open, false, 'Later updates without an announcement do not reopen it');
});
