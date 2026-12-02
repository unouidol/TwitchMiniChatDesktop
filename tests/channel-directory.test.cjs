const assert = require('node:assert/strict');
const { test } = require('node:test');
const { TmcChannelDirectoryService } = require('../.test-build/main/channels/TmcChannelDirectoryService.js');
const { switcherOrder, readChannelSearchQuery } = require('../.test-build/shared/channels/TmcChannelDirectory.js');

global.window = global.window || new EventTarget();
const { mergeSuggestions } = require('../.test-build/renderer/channels/initializeChannelSuggestions.js');

const stream = (login, viewers, extra = {}) => ({ user_login: login, user_name: login.toUpperCase(), type: 'live', title: `${login} title`,
  game_name: 'Pokémon', viewer_count: viewers, ...extra });

function setup({ scopes = ['user:read:follows'], live = [], followed = [], search = [], fail = null } = {}) {
  let session = { profileId: 'A', userId: '11', username: 'alpha', accessToken: 'token-A' };
  const state = { profileId: 'A', lastChannel: null, favoriteChannels: ['fav_live', 'fav_off', 'fixture-hyphen'],
    recentChannels: ['recent_live', 'followed_one', 'fav_live', 'recent_off'] };
  const calls = [];
  const fetchJson = async (url, init) => {
    const parsed = new URL(url);
    calls.push(parsed.pathname + parsed.search);
    if (fail && parsed.pathname.includes(fail)) return { ok: false, status: 500, body: { cancel: async () => {} } };
    let body;
    if (parsed.pathname === '/oauth2/validate') {
      assert.equal(init.headers.Authorization, `OAuth ${session.accessToken}`);
      body = { user_id: session.userId, client_id: 'client', scopes };
    } else {
      assert.equal(init.headers['Client-Id'], 'client');
      if (parsed.pathname === '/helix/streams') body = { data: live.filter((item) => parsed.searchParams.getAll('user_login').includes(item.user_login)) };
      else if (parsed.pathname === '/helix/streams/followed') {
        assert.equal(parsed.searchParams.get('user_id'), '11');
        body = { data: followed };
      } else if (parsed.pathname === '/helix/search/channels') body = { data: search };
      else throw new Error(`unexpected ${parsed.pathname}`);
    }
    return { ok: true, json: async () => body };
  };
  let now = 1000;
  const service = new TmcChannelDirectoryService(() => session, async () => state, fetchJson, () => now);
  return { service, calls, state, switchTo: (next) => { session = next; }, advance: (ms) => { now += ms; } };
}

test('favorites keep their order and live state; followed and visited channels follow only when live', async () => {
  const { service, calls } = setup({
    live: [stream('fav_live', 10), stream('recent_live', 5), stream('followed_one', 900)],
    followed: [stream('followed_one', 900), stream('fav_live', 10), stream('followed_two', 3)],
  });
  const directory = await service.getDirectory('A');
  assert.deepEqual(directory.favorites.map((entry) => [entry.login, entry.live]), [['fav_live', true], ['fav_off', false], ['fixture-hyphen', null]]);
  assert.deepEqual(directory.followedLive.map((entry) => entry.login), ['followed_one', 'followed_two'], 'favorites are not repeated; Twitch order (viewers) kept');
  assert.deepEqual(directory.recentLive.map((entry) => entry.login), ['recent_live'], 'visited, live, and neither favorite nor followed');
  assert.equal(directory.follows, 'available');
  assert.equal(directory.status, 'ready');
  assert.deepEqual(switcherOrder(directory), ['fav_live', 'fav_off', 'fixture-hyphen', 'followed_one', 'followed_two', 'recent_live']);
  assert.equal(directory.favorites[0].displayName, 'FAV_LIVE');
  assert.equal(directory.favorites[0].viewers, 10);
  const streamsCall = calls.find((call) => call.startsWith('/helix/streams?'));
  assert.ok(!streamsCall.includes('fixture-hyphen'), 'names Twitch cannot have are not sent');
  await service.getDirectory('A');
  assert.equal(calls.filter((call) => call === '/oauth2/validate').length, 1, 'a second read within 30 s is served from the cache');
});

test('without the follows permission the followed group asks for a new sign-in', async () => {
  const { service, calls } = setup({ scopes: ['user:read:emotes'], live: [stream('recent_live', 5)] });
  const directory = await service.getDirectory('A');
  assert.equal(directory.follows, 'needs-sign-in');
  assert.deepEqual(directory.followedLive, []);
  assert.deepEqual(directory.recentLive.map((entry) => entry.login), ['recent_live']);
  assert.ok(!calls.some((call) => call.startsWith('/helix/streams/followed')));
});

test('a failed read lists favorites without live states and is retried after the cache expires', async () => {
  const { service, calls, advance } = setup({ fail: '/helix/streams' });
  const directory = await service.getDirectory('A');
  assert.equal(directory.status, 'unavailable');
  assert.deepEqual(directory.favorites.map((entry) => entry.live), [null, null, null]);
  assert.deepEqual([directory.followedLive, directory.recentLive], [[], []]);
  await service.getDirectory('A');
  assert.equal(calls.filter((call) => call === '/oauth2/validate').length, 1, 'failures are not retried at once');
  advance(30001);
  await service.getDirectory('A');
  assert.equal(calls.filter((call) => call === '/oauth2/validate').length, 2);
});

test('a result for an account that is no longer active is refused', async () => {
  const { service, switchTo } = setup({ live: [stream('fav_live', 1)] });
  await assert.rejects(service.getDirectory('B'), /Channel account changed/);
  const pending = service.getDirectory('A');
  switchTo({ profileId: 'B', userId: '22', username: 'bravo', accessToken: 'token-B' });
  await assert.rejects(pending, /Channel account changed/);
});

test('search puts live channels first and keeps Twitch order within each group', async () => {
  const { service, calls } = setup({ search: [
    { broadcaster_login: 'poke_off', display_name: 'Poke_Off', is_live: false, title: '', game_name: '' },
    { broadcaster_login: 'poke_live', display_name: 'Poke_Live', is_live: true, title: 'catching', game_name: 'Pokémon' },
    { broadcaster_login: 'poke_two', display_name: 'Poke_Two', is_live: true, title: '', game_name: '' },
    { broadcaster_login: 'poke_live', display_name: 'dup', is_live: true },
  ] });
  const result = await service.search('A', 'poke');
  assert.deepEqual(result.channels.map((entry) => [entry.login, entry.live]), [['poke_live', true], ['poke_two', true], ['poke_off', false]]);
  assert.ok(calls.includes('/helix/search/channels?query=poke&first=20'));
  assert.equal(readChannelSearchQuery(' #Poke '), 'Poke');
  for (const bad of ['p', 'a'.repeat(26), 'poké', 'a/b', 3]) assert.equal(readChannelSearchQuery(bad), null, String(bad));
});

test('suggestions list live channels first, own channels before other results, without duplicates', () => {
  const entry = (login, live) => ({ login, displayName: login, live, title: null, game: null, viewers: null });
  const local = [entry('poke_fav', false), entry('poke_followed', true), entry('other', true), entry('poke_unknown', null)];
  const remote = [entry('poke_live', true), entry('poke_fav', false), entry('poke_unknown', true), entry('poke_off', false)];
  assert.deepEqual(mergeSuggestions(local, remote, '#Poke').map((each) => [each.login, each.live]), [
    ['poke_followed', true], ['poke_unknown', true], ['poke_live', true], ['poke_fav', false], ['poke_off', false],
  ]);
  assert.deepEqual(mergeSuggestions(local, remote, '  '), []);
});
