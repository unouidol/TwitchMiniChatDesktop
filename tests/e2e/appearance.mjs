import assert from 'node:assert/strict';
import path from 'node:path';
import { settledNativeViews } from './native-layout.mjs';

const ROW = '[data-tmc-message-id="flood-appearance-0"]';

/** Sends one live message to the open fixture channel and waits for its row. */
async function liveRow(browser, fixture, prefix) {
  await browser.waitUntil(async () => (await browser.$('[data-tmc-live-status]').getText()) === 'Live: connected', { timeout: 20000 });
  fixture.sendFloodMessages(prefix, 1);
  await browser.$(`[data-tmc-message-id="${prefix}-0"]`).waitForExist();
}

export async function exerciseAppearance(browser, fixture, evidence, readNativeViews) {
  const nativeBefore = await settledNativeViews(browser, readNativeViews);
  const sentBefore = fixture.sentMessages.length;
  const account = await browser.$('[data-tmc-account-select]').getValue();
  const channel = await browser.$('#channelInput').getValue();
  const draft = await browser.$('#messageInput').getValue();
  // Switching channel adds no system rows, so the test brings its own chat row.
  await liveRow(browser, fixture, 'flood-appearance');
  await browser.$('[data-tmc-chat-appearance] summary').click();
  const font = await browser.$('#chatFontSize');
  const density = await browser.$('#chatDensity');
  await font.waitForEnabled();
  await browser.execute(`window.appearanceRow = document.querySelector('${ROW}')`);
  for (const size of ['14', '20', '18']) {
    await font.selectByAttribute('value', size);
    await font.waitForEnabled();
    assert.equal(await browser.execute(`return getComputedStyle(document.querySelector('${ROW}')).fontSize`), `${size}px`);
  }
  const normalPadding = await browser.execute(`return parseFloat(getComputedStyle(document.querySelector('${ROW}')).paddingTop)`);
  await density.selectByAttribute('value', 'compact');
  await density.waitForEnabled();
  assert.ok(await browser.execute(`return parseFloat(getComputedStyle(document.querySelector('${ROW}')).paddingTop)`) < normalPadding);
  assert.equal(await browser.execute(`return window.appearanceRow === document.querySelector('${ROW}')`), true, 'Appearance never rebuilds chat or its controls');
  assert.equal(await browser.$('[data-tmc-account-select]').getValue(), account);
  assert.equal(await browser.$('#channelInput').getValue(), channel);
  assert.equal(await browser.$('#messageInput').getValue(), draft);
  assert.equal(fixture.sentMessages.length, sentBefore);
  assert.deepEqual(await settledNativeViews(browser, readNativeViews), nativeBefore);
  await browser.saveScreenshot(path.join(evidence, 'chat-appearance.png'));
  await browser.$('[data-tmc-chat-appearance] summary').click();
  await browser.execute('delete window.appearanceRow');
}

export async function verifyAppearanceRestart(browser, fixture) {
  await browser.waitUntil(async () => (await browser.$('#chatFontSize').isEnabled()));
  assert.equal(await browser.$('#chatFontSize').getValue(), '18');
  assert.equal(await browser.$('#chatDensity').getValue(), 'compact');
  assert.equal(await browser.$('#chatTimestamps').isSelected(), false);
  assert.equal(await browser.execute('return document.querySelector("#chatList").dataset.timestamps'), 'hidden');
  await liveRow(browser, fixture, 'flood-appearance');
  assert.equal(await browser.execute(`return getComputedStyle(document.querySelector('${ROW}')).fontSize`), '18px');
}
