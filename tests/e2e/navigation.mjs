import assert from 'node:assert/strict';
import path from 'node:path';
import { Key } from 'webdriverio';

const press = (browser, ...keys) => {
  let action = browser.action('key');
  for (const key of keys) action = action.down(key);
  for (const key of [...keys].reverse()) action = action.up(key);
  return action.perform();
};

/**
 * Arrows above the chat and their shortcuts move between accounts and between
 * the active account's favorite channels; plain keys leave text fields alone.
 */
export async function exerciseNavigation(browser, evidence) {
  const select = await browser.$('[data-tmc-account-select]');
  const label = await browser.$('#chatChannelLabel');
  const input = await browser.$('#channelInput');
  const open = await browser.$('#openChannelButton');
  const accountIs = (profileId) => browser.waitUntil(async () => (await select.getValue()) === profileId && await select.isEnabled(),
    { timeout: 20000, timeoutMsg: `account ${profileId} becomes active` });
  const channelIs = (channel) => browser.waitUntil(async () => (await label.getText()) === `#${channel}` && await open.isEnabled(),
    { timeout: 20000, timeoutMsg: `#${channel} opens` });
  const blur = () => browser.execute('document.activeElement?.blur()');

  const startAccount = await select.getValue();
  const otherAccount = startAccount === 'A' ? 'B' : 'A';
  const startChannel = (await label.getText()).slice(1);

  // Buttons.
  await browser.$('[data-tmc-nav="nextAccount"]').waitForEnabled();
  await browser.$('[data-tmc-nav="nextAccount"]').click();
  await accountIs(otherAccount);
  await browser.$('[data-tmc-nav="previousAccount"]').click();
  await accountIs(startAccount);

  // Plain arrows act only when no text field has the keyboard.
  await blur();
  await browser.keys('ArrowRight');
  await accountIs(otherAccount);
  await browser.$('#messageInput').click();
  await browser.keys('ArrowLeft');
  await browser.pause(300);
  assert.equal(await select.getValue(), otherAccount, 'A plain arrow in the message field moves the caret, not the account');
  await press(browser, Key.Alt, Key.ArrowLeft);
  await accountIs(startAccount);

  // Favorite channels of the active account, in their saved order. The fixture
  // serves two channels; favorite both and remember which ones were added here.
  const favoriteNames = () => browser.execute("return Array.from(document.querySelectorAll('[data-tmc-favorite-channels] button'), (button) => button.textContent.trim().replace(/^#/, ''))");
  const added = [];
  for (const channel of ['fixture-channel', 'fixture-other']) {
    await input.setValue(channel);
    await open.click();
    await channelIs(channel);
    if ((await favoriteNames()).includes(channel)) continue;
    await browser.$('[data-tmc-toggle-favorite-channel]').click();
    await browser.waitUntil(async () => (await favoriteNames()).includes(channel));
    added.push(channel);
  }
  const favorites = await favoriteNames();
  const position = favorites.indexOf('fixture-other');
  assert.ok(position >= 0, `favorites list the new channels: ${favorites.join(', ')}`);
  const before = favorites[(position - 1 + favorites.length) % favorites.length];
  await blur();
  await browser.keys('ArrowUp');
  await channelIs(before);
  await browser.$('[data-tmc-nav="nextChannel"]').click();
  await channelIs('fixture-other');
  await browser.waitUntil(async () => (await browser.$('[data-tmc-nav-channel-label]').getText()) === `${position + 1} of ${favorites.length}`);

  // The switcher lists favorites first; this account's sign-in predates the follows permission.
  await browser.$('[data-tmc-channel-switcher-open]').click();
  const switcher = await browser.$('[data-tmc-channel-switcher-list]');
  await switcher.waitForDisplayed();
  await browser.waitUntil(async () => (await switcher.getText()).includes('Sign in again with this account to list followed channels.'),
    { timeout: 10000, timeoutMsg: 'The followed group explains the missing permission' });
  const listed = await browser.execute("return Array.from(document.querySelectorAll('[data-tmc-channel-switcher-list] [role=option]'), (option) => option.dataset.tmcChannel)");
  assert.deepEqual(listed, favorites, 'Favorites first, in saved order');
  await browser.saveScreenshot(path.join(evidence, 'channel-switcher.png'));
  await browser.keys('ArrowUp');
  await browser.keys('Enter');
  await channelIs(before);
  assert.equal(await switcher.isDisplayed(), false);

  // Channel box: own channels and Twitch results, live first.
  await input.setValue('fixture');
  await browser.$('[data-tmc-channel-suggestions] [data-tmc-channel="fixture_search_off"]').waitForExist({ timeout: 10000 });
  const suggested = await browser.execute("return Array.from(document.querySelectorAll('[data-tmc-channel-suggestions] [role=option]'), (option) => [option.dataset.tmcChannel, option.querySelector('.tmc-channel-dot').dataset.live])");
  assert.deepEqual(suggested[0], ['fixture_search_live', 'true'], `Live results come first: ${JSON.stringify(suggested)}`);
  assert.deepEqual(suggested.at(-1), ['fixture_search_off', 'false']);
  assert.ok(suggested.some(([login]) => login === 'fixture-other'), 'Own channels are suggested');
  await browser.saveScreenshot(path.join(evidence, 'channel-suggestions.png'));
  await browser.$('[data-tmc-channel-suggestions] [data-tmc-channel="fixture-other"]').click();
  await channelIs('fixture-other');
  assert.equal(await browser.$('[data-tmc-channel-suggestions]').isDisplayed(), false);

  // Remapping: a new key for "next channel" takes over, and defaults come back.
  await browser.$('[data-tmc-shortcuts] summary').click();
  await browser.$('[data-tmc-shortcut-action="nextChannel"][data-tmc-shortcut-slot="0"]').click();
  await press(browser, Key.Alt, 'j');
  await browser.waitUntil(async () => (await browser.$('[data-tmc-shortcuts-status]').getText()) === 'Saved on this device.');
  assert.equal(await browser.$('[data-tmc-shortcut-action="nextChannel"][data-tmc-shortcut-slot="0"]').getText(), 'Alt + J');
  await browser.saveScreenshot(path.join(evidence, 'navigation-shortcuts.png'));
  await blur();
  await press(browser, Key.Alt, 'j');
  await channelIs(favorites[(position + 1) % favorites.length]);
  await browser.$('[data-tmc-shortcuts-reset]').click();
  await browser.waitUntil(async () => (await browser.$('[data-tmc-shortcuts-status]').getText()) === 'Defaults restored.');
  assert.equal(await browser.$('[data-tmc-shortcut-action="nextChannel"][data-tmc-shortcut-slot="0"]').getText(), '↓');
  await browser.$('[data-tmc-shortcuts] summary').click();

  // Leave the favorites and channel as they were.
  for (const channel of added) {
    await input.setValue(channel);
    await open.click();
    await channelIs(channel);
    await browser.$('[data-tmc-toggle-favorite-channel]').click();
    await browser.waitUntil(async () => !(await favoriteNames()).includes(channel));
  }
  await input.setValue(startChannel);
  await open.click();
  await channelIs(startChannel);
}
