const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const electronStub = { session: { fromPartition: () => ({}) }, webContents: { getAllWebContents: () => [] } };
mock.module('electron', { cache: true, exports: electronStub });

const sc = require('../.test-build/shared/smartCatch/TmcSmartCatch.js');
const { TmcPokemonCatalog, loadBundledPokemonCatalog } = require('../.test-build/main/smartCatch/TmcPokemonCatalog.js');
const { readInventoryAnswer, readPcgInventory } = require('../.test-build/main/smartCatch/readPcgInventory.js');
const { TmcSmartCatchStore, displayCounts } = require('../.test-build/main/smartCatch/TmcSmartCatchStore.js');
const { TmcSmartCatchService } = require('../.test-build/main/smartCatch/TmcSmartCatchService.js');
global.document = global.document || undefined;
const { describeSpawn, describeCount } = require('../.test-build/renderer/smartCatch/initializeSmartCatch.js');

const NOW = 1_800_000_000_000;
const spawn = (extra = {}) => ({ name: 'X', types: [], weightKg: null, baseSpeed: null, baseHp: null, evolvesTwice: null, seenAtMs: NOW, ...extra });
const score = (ballId, s, buddy = null, caught = null, now = NOW) => sc.scoreBall(ballId, s, buddy, caught, now);

test('scores match the Android recommender, rule by rule', () => {
  assert.deepEqual(score('auto_catch_basic', null), { score: 30, reasons: ['base_30'] });
  assert.equal(score('great_ball', null).score, 55);
  assert.equal(score('ultra_ball', null).score, 80);
  assert.equal(score('fast_ball', spawn({ baseSpeed: 100 })).score, 80);
  assert.equal(score('fast_ball', spawn({ baseSpeed: 99 })).score, 0);
  assert.equal(score('feather_ball', spawn({ weightKg: 9.9 })).score, 80);
  assert.equal(score('feather_ball', spawn({ weightKg: 10 })).score, 0);
  assert.equal(score('heavy_ball', spawn({ weightKg: 100.1 })).score, 80);
  assert.equal(score('heavy_ball', spawn({ weightKg: 100 })).score, 0);
  assert.equal(score('heal_ball', spawn({ baseHp: 100 })).score, 80);
  assert.equal(score('nest_ball', spawn({ evolvesTwice: true })).score, 90);
  assert.equal(score('nest_ball', spawn({ evolvesTwice: null })).score, 0);
  assert.equal(score('repeat_ball', spawn(), null, null).score, 0, 'unknown dex status never suggests Repeat');
  assert.equal(score('repeat_ball', spawn(), null, true).score, 75);
  assert.equal(score('net_ball', spawn({ types: ['Bug'] })).score, 80);
  assert.equal(score('cipher_ball', spawn({ types: ['Psychic', 'Fairy'] })).score, 80);
  assert.equal(score('net_ball', spawn({ types: ['Fire'] })).score, 0);
  assert.equal(score('friend_ball', spawn({ types: ['Water'] }), { types: ['Water'] }).score, 70);
  assert.equal(score('friend_ball', spawn({ types: ['Water'] }), { types: ['Fire'] }).score, 0);
  assert.equal(score('friend_ball', spawn({ types: ['Water'] }), null).score, 0);
  assert.equal(score('premier_ball', spawn()).score, 0);
});

test('Quick Ball fits the first 15 s and Timer Ball the last 15 s of the 90-second window', () => {
  const s = spawn();
  assert.equal(score('quick_ball', s, null, null, NOW + 14_999).score, 90);
  assert.equal(score('quick_ball', s, null, null, NOW + 15_000).score, 0);
  assert.equal(score('timer_ball', s, null, null, NOW + 74_999).score, 0);
  assert.equal(score('timer_ball', s, null, null, NOW + 75_000).score, 90);
  assert.equal(score('timer_ball', s, null, null, NOW + 90_000).score, 0);
});

test('rows: smart excludes standard, hidden and empty balls; standard always present', () => {
  const s = spawn({ types: ['Ice'], weightKg: 5 });
  const unknown = sc.buildSmartCatchRows(s, null, null, NOW);
  assert.deepEqual(unknown.smart.map((row) => row.ballId), ['quick_ball', 'feather_ball', 'frozen_ball']);
  assert.deepEqual(unknown.standard.map((row) => row.ballId), ['ultra_ball', 'great_ball', 'auto_catch_basic']);
  assert.equal(unknown.smart[0].highlight, 'quick');
  assert.equal(unknown.smart[0].count, null);
  const counts = new Map([['frozen_ball', 3], ['quick_ball', 0], ['premier_ball', 2]]);
  const known = sc.buildSmartCatchRows(s, null, counts, NOW);
  assert.deepEqual(known.smart.map((row) => row.ballId), ['frozen_ball'], 'balls at zero are not suggested');
  const basic = known.standard.find((row) => row.ballId === 'auto_catch_basic');
  assert.equal(basic.count, 2);
  assert.equal(basic.spends, 'premier_ball');
  assert.deepEqual(sc.buildSmartCatchRows(null, null, null, NOW).smart, []);
  assert.deepEqual(sc.buildSmartCatchRows(spawn({ types: ['Normal'] }), null, null, NOW + 20_000).smart[0].reasons, ['Normal type']);
});

test('chat parsers follow Android', () => {
  assert.equal(sc.parseSpawnMessage('TwitchLit A wild Vivillon (Fancy) appears TwitchLit Catch it using !pokecatch'), 'Vivillon (Fancy)');
  assert.equal(sc.parseSpawnMessage('\u0001ACTION A wild Pikachu appears!\u0001'), 'Pikachu');
  assert.equal(sc.parseSpawnMessage('Pikachu fled'), null);
  assert.deepEqual(sc.parseBuddyMessage('@Some_User Buddy: Lapras (Lvl 32) 👀 Avg IV: 21'), { login: 'some_user', name: 'Lapras', level: 32 });
  assert.equal(sc.parseBuddyMessage('Buddy: Lapras'), null);
  assert.equal(sc.ballIdFromName('Poke Ball'), 'poke_ball');
  assert.equal(sc.ballIdFromName('Poké Ball'), 'poke_ball');
  assert.equal(sc.ballIdFromName(' Great  Cherish Ball '), 'great_cherish_ball');
  assert.equal(sc.normalizePokemonName('Flabébé'), 'flabebe');
  assert.equal(sc.normalizePokemonName('Nidoran♀'), 'nidoran♀');
});

test('spawn merge keeps the earliest time of one spawn and ignores stale ones', () => {
  assert.equal(sc.shouldReplaceSpawn(null, { key: 'a', seenAtMs: NOW }, NOW), NOW);
  assert.equal(sc.shouldReplaceSpawn(null, { key: 'a', seenAtMs: NOW + 6_000 }, NOW), null, 'future');
  assert.equal(sc.shouldReplaceSpawn(null, { key: 'a', seenAtMs: NOW - 90_001 }, NOW), null, 'expired');
  assert.equal(sc.shouldReplaceSpawn({ key: 'a', seenAtMs: NOW - 10 }, { key: 'a', seenAtMs: NOW }, NOW), null, 'same spawn, later');
  assert.equal(sc.shouldReplaceSpawn({ key: 'a', seenAtMs: NOW }, { key: 'a', seenAtMs: NOW - 10 }, NOW), NOW - 10, 'same spawn, earlier');
  assert.equal(sc.shouldReplaceSpawn({ key: 'a', seenAtMs: NOW }, { key: 'b', seenAtMs: NOW - 10 }, NOW), null, 'older different spawn');
  assert.equal(sc.shouldReplaceSpawn({ key: 'a', seenAtMs: NOW - 20 }, { key: 'b', seenAtMs: NOW }, NOW), NOW, 'newer different spawn');
  assert.equal(sc.shouldReplaceSpawn({ key: 'a', seenAtMs: NOW - 100_000 }, { key: 'b', seenAtMs: NOW - 50 }, NOW), NOW - 50, 'expired current');
});

test('the catalog resolves canonical names and unique aliases, never ambiguous ones', () => {
  const catalog = new TmcPokemonCatalog([
    { name: 'Alpha', types: ['Fire'], weightKg: 1, baseSpeed: 1, baseHp: 1, evolvesTwice: false, aliases: ['shared', 'alpha one'] },
    { name: 'Beta', types: ['Water'], weightKg: null, baseSpeed: null, baseHp: null, evolvesTwice: null, aliases: ['shared'] },
  ]);
  assert.equal(catalog.find('ALPHA').name, 'Alpha');
  assert.equal(catalog.find('Alpha-One').name, 'Alpha');
  assert.equal(catalog.find('shared'), null);
  assert.equal(catalog.find('gamma'), null);
  assert.throws(() => new TmcPokemonCatalog([{ name: 'A', types: [] }]), /has no type/);
  const bundled = loadBundledPokemonCatalog();
  const bulbasaur = bundled.find('Bulbasaur');
  assert.deepEqual([bulbasaur.types, bulbasaur.weightKg, bulbasaur.evolvesTwice], [['Grass', 'Poison'], 6.9, true]);
});

test('an inventory answer from the page is validated, never trusted', () => {
  const ok = readInventoryAnswer({ status: 'ok', balls: [
    { name: 'Poke Ball', amount: '12' }, { name: 'Quick  Ball', amount: '3' }, { name: 'Rare Candy', amount: '9' }, { name: 'Net Ball', amount: 'x' },
  ] });
  assert.deepEqual(ok, { status: 'ok', balls: [
    { ballId: 'poke_ball', name: 'Poké Ball', count: 12 }, { ballId: 'quick_ball', name: 'Quick Ball', count: 3 },
  ] });
  assert.deepEqual(readInventoryAnswer({ status: 'no_ball_section' }), { status: 'no_ball_section' });
  assert.deepEqual(readInventoryAnswer({ status: 'ok', balls: [{ name: 'Rare Candy', amount: '1' }] }), { status: 'empty' });
  assert.deepEqual(readInventoryAnswer({ status: 'ok', balls: [{ name: 'Net Ball', amount: '1' }, { name: 'Net ball', amount: '2' }] }), { status: 'invalid' });
  assert.deepEqual(readInventoryAnswer({ status: 'ok', balls: new Array(65).fill({ name: 'Net Ball', amount: '1' }) }), { status: 'invalid' });
  assert.deepEqual(readInventoryAnswer({ status: 'ok', balls: [{ name: 5, amount: '1' }] }), { status: 'invalid' });
  assert.deepEqual(readInventoryAnswer(null), { status: 'invalid' });
});

test('the store counts throws against the registered inventory and resets them on a new registration', async (context) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tmc-smart-catch-'));
  context.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new TmcSmartCatchStore(dir);
  assert.equal(displayCounts(await store.getProfile('A')), null);
  await store.noteThrown('A', 'net_ball');
  assert.equal((await store.getProfile('A')).inventory, null, 'no inventory, nothing counted');
  await store.saveInventory('A', [{ ballId: 'net_ball', name: 'Net Ball', count: 1 }], NOW);
  await store.noteThrown('A', 'net_ball');
  await store.noteThrown('A', 'net_ball');
  assert.equal(displayCounts(await store.getProfile('A')).get('net_ball'), 0, 'never below zero');
  assert.deepEqual((await store.getProfile('A')).thrown, { net_ball: 1 });
  await store.noteBought('A', 'net_ball', 2);
  assert.equal(displayCounts(await store.getProfile('A')).get('net_ball'), 2, 'registered 1 - thrown 1 + bought 2');
  await store.saveInventory('A', [{ ballId: 'net_ball', name: 'Net Ball', count: 4 }], NOW + 1);
  assert.equal(displayCounts(await store.getProfile('A')).get('net_ball'), 4, 'a registration resets thrown and bought');
  await store.saveInventory('__proto__', [{ ballId: 'net_ball', name: 'Net Ball', count: 2 }], NOW);
  assert.equal(displayCounts(await new TmcSmartCatchStore(dir).getProfile('__proto__')).get('net_ball'), 2, 'any id is stored as data');
  await store.retainProfiles(['A']);
  assert.equal((await new TmcSmartCatchStore(dir).getProfile('__proto__')).inventory, null);
  await fs.writeFile(path.join(dir, 'tmc-smart-catch.json'), JSON.stringify({ profiles: [{ profileId: 'A', profile: { inventory: { balls: [{ ballId: 'BAD id', name: 'x', count: 1 }], registeredAtMs: NOW }, thrown: { net_ball: -1 } } }] }));
  const repaired = await new TmcSmartCatchStore(dir).getProfile('A');
  assert.deepEqual([repaired.inventory.balls, repaired.thrown, repaired.bought], [[], {}, {}], 'malformed entries are dropped');
});

test('the service reads only PCG bot messages and keeps a spawn for 90 seconds', async (context) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tmc-smart-catch-'));
  context.after(() => fs.rm(dir, { recursive: true, force: true }));
  let now = NOW;
  let changes = 0;
  let reads = 0;
  const service = new TmcSmartCatchService(loadBundledPokemonCatalog(), new TmcSmartCatchStore(dir),
    () => [{ profileId: 'A', username: 'Alpha' }],
    async () => { reads += 1; return { status: 'ok', balls: [{ ballId: 'poke_ball', name: 'Poké Ball', count: 0 }, { ballId: 'premier_ball', name: 'Premier Ball', count: 2 }] }; },
    () => { changes += 1; }, () => now);
  const msg = (username, text, timestampMs = now) => ({ id: String(Math.random()), channel: 'c', timestampMs, username, displayName: username, text, isSelf: false });
  await service.observeChatMessage(msg('someone', 'A wild Lapras appears'));
  assert.equal((await service.getState('A')).spawn, null, 'only the PCG bot announces spawns');
  await service.observeChatMessage(msg('PokemonCommunityGame', 'A wild Lapras appears'));
  const state = await service.getState('A');
  assert.equal(state.spawn.name, 'Lapras');
  assert.deepEqual(state.spawn.types, ['Water', 'Ice']);
  assert.ok(state.smart.some((row) => row.ballId === 'net_ball'));
  await service.observeChatMessage(msg('pokemoncommunitygame', '@alpha Buddy: Squirtle (Lvl 5)'));
  assert.ok((await service.getState('A')).smart.some((row) => row.ballId === 'friend_ball'), 'buddy shares Water');
  await service.observeChatMessage(msg('pokemoncommunitygame', '@stranger Buddy: Charmander'));
  assert.equal((await service.getState('A')).buddy.name, 'Squirtle', 'buddies of other users are ignored');
  await service.observeChatMessage(msg('pokemoncommunitygame', 'A wild Notapokemon appears'));
  assert.deepEqual([(await service.getState('A')).spawn.name, (await service.getState('A')).spawn.known], ['Notapokemon', false]);
  now += 90_000;
  assert.equal((await service.getState('A')).spawn, null);
  assert.equal(reads, 0, 'the inventory is never read on its own');
  assert.deepEqual(await service.registerInventory('A'), { status: 'ok' });
  assert.equal(service.commandFor('net_ball'), '!pokecatch net ball');
  assert.equal(service.commandFor('auto_catch_basic'), '!pokecatch');
  assert.equal(service.commandFor('../etc'), null);
  await service.noteThrown('A', 'auto_catch_basic');
  const basic = (await service.getState('A')).standard.find((row) => row.ballId === 'auto_catch_basic');
  assert.deepEqual([basic.count, basic.spends], [1, 'premier_ball'], 'the basic catch spent a Premier Ball');
  await service.noteBought('A', 'poke_ball', 5);
  const afterBuy = (await service.getState('A')).standard.find((row) => row.ballId === 'auto_catch_basic');
  assert.deepEqual([afterBuy.count, afterBuy.spends, afterBuy.canBuy], [5, 'poke_ball', true], 'bought Poké Balls are spent first again');
  assert.ok(changes >= 5);
});

test('purchases follow Android: Poké, Great and Ultra only, bounded quantity', () => {
  assert.deepEqual(sc.purchaseFor('auto_catch_basic', 3), { command: '!pokeshop poke ball 3', boughtBallId: 'poke_ball' });
  assert.deepEqual(sc.purchaseFor('ultra_ball', 999), { command: '!pokeshop ultra ball 999', boughtBallId: 'ultra_ball' });
  assert.equal(sc.purchaseFor('great_ball', 0), null);
  assert.equal(sc.purchaseFor('great_ball', 1000), null);
  assert.equal(sc.purchaseFor('great_ball', 1.5), null);
  assert.equal(sc.purchaseFor('net_ball', 1), null);
  assert.equal(sc.BUDDY_COMMAND, '!pokebuddy');
});

test('the inventory read requires two identical answers and reports a missing PCG page', async () => {
  const accountSession = {};
  electronStub.session.fromPartition = () => accountSession;
  electronStub.webContents.getAllWebContents = () => [];
  assert.deepEqual(await readPcgInventory('persist:x', async () => undefined), { status: 'no_pcg' });
  let answer = { status: 'ok', balls: [{ name: 'Net Ball', amount: '3' }] };
  const scripts = [];
  const pcgFrame = { url: 'https://abc.ext-twitch.tv/x/panel.html', executeJavaScript: async (code) => { scripts.push(code); return answer; } };
  // Frames that must not be read answer with a plausible inventory, so reading them would change the result.
  const decoy = async () => ({ status: 'ok', balls: [{ name: 'Master Ball', amount: '99' }] });
  const supervisor = { url: 'https://supervisor.ext-twitch.tv/', executeJavaScript: decoy };
  const twitchFrame = { url: 'https://www.twitch.tv/popout', executeJavaScript: decoy };
  const plainHttp = { url: 'http://abc.ext-twitch.tv/', executeJavaScript: decoy };
  const otherAccount = { isDestroyed: () => false, session: {}, mainFrame: { framesInSubtree: [{ ...pcgFrame, executeJavaScript: decoy }] } };
  electronStub.webContents.getAllWebContents = () => [otherAccount,
    { isDestroyed: () => false, session: accountSession, mainFrame: { framesInSubtree: [twitchFrame, supervisor, plainHttp, pcgFrame] } }];
  assert.deepEqual(await readPcgInventory('persist:x', async () => undefined), { status: 'ok', balls: [{ ballId: 'net_ball', name: 'Net Ball', count: 3 }] });
  assert.equal(scripts.length, 2, 'read twice, only in the PCG extension frame of this account');
  let reads = 0;
  pcgFrame.executeJavaScript = async () => ({ status: 'ok', balls: [{ name: 'Net Ball', amount: String(++reads) }] });
  assert.deepEqual(await readPcgInventory('persist:x', async () => undefined), { status: 'unstable' });
  answer = { status: 'no_ball_section' };
  pcgFrame.executeJavaScript = async () => answer;
  assert.deepEqual(await readPcgInventory('persist:x', async () => undefined), { status: 'no_ball_section' });
});

test('panel text', () => {
  const base = { profileId: 'A', inventoryRegisteredAtMs: null, buddy: null, smart: [], standard: [], nowMs: NOW };
  assert.equal(describeSpawn({ ...base, spawn: null }), 'No active spawn');
  assert.equal(describeSpawn({ ...base, spawn: { name: 'Lapras', types: ['Water', 'Ice'], known: true, seenAtMs: NOW, endsAtMs: NOW + 89_001 } }), 'Lapras · Water/Ice · 90s');
  assert.equal(describeSpawn({ ...base, spawn: { name: 'Foo', types: [], known: false, seenAtMs: NOW, endsAtMs: NOW } }), 'Foo · not in the Pokémon list · 0s');
  assert.equal(describeCount({ count: null }), '–');
  assert.equal(describeCount({ count: 2, spends: 'premier_ball' }), '×2 Premier');
  assert.equal(describeCount({ count: 7 }), '×7');
});
