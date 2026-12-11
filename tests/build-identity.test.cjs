const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { readBuildIdentity, applyBuildIdentity, reportedVersion, TMC_BUILD } = require('../.test-build/main/config/TmcBuildIdentity.js');

test('a build without a flavor is the published app and keeps its profile', () => {
  assert.deepEqual(TMC_BUILD, { flavor: 'stable', commit: null });
  for (const flavor of [undefined, null, '', 'stable']) assert.equal(readBuildIdentity(flavor, null).flavor, 'stable');
  const calls = [];
  applyBuildIdentity(readBuildIdentity('stable', 'abcdef1'), { setName: (name) => calls.push(name), getPath: () => '/appdata', setPath: (...args) => calls.push(args) });
  assert.deepEqual(calls, [], 'stable changes neither name nor profile');
  assert.equal(reportedVersion(TMC_BUILD, '1.1.3'), '1.1.3');
});

test('the dev app has its own name, profile and version suffix', () => {
  const identity = readBuildIdentity('dev', '0123456789abcdef0123456789abcdef01234567');
  assert.deepEqual(identity, { flavor: 'dev', commit: '0123456' });
  const calls = [];
  applyBuildIdentity(identity, { setName: (name) => calls.push(['name', name]), getPath: (name) => { assert.equal(name, 'appData'); return '/appdata'; },
    setPath: (name, value) => calls.push([name, value]) });
  assert.deepEqual(calls, [['name', 'TMC desktop Dev'], ['userData', path.join('/appdata', 'twitchminichatdesktop-dev')]]);
  assert.equal(reportedVersion(identity, '1.1.3'), '1.1.3-dev');
});

test('an unknown flavor or commit is refused instead of building an app of unknown identity', () => {
  for (const flavor of ['Dev', 'beta', 1]) assert.throws(() => readBuildIdentity(flavor, null), /flavor/);
  for (const commit of ['xyz1234', 'abc', 'ABCDEF1', 7]) assert.throws(() => readBuildIdentity('dev', commit), /commit/);
});

test('the build reads the flavor and commit strictly from its environment', async () => {
  const { buildFlavor, buildCommit } = await import('../build/buildIdentity.mjs');
  assert.equal(buildFlavor({}), 'stable');
  assert.equal(buildFlavor({ TMC_BUILD_FLAVOR: 'stable' }), 'stable');
  assert.equal(buildFlavor({ TMC_BUILD_FLAVOR: 'dev' }), 'dev');
  assert.throws(() => buildFlavor({ TMC_BUILD_FLAVOR: 'Dev' }), /TMC_BUILD_FLAVOR/);
  assert.equal(buildCommit({}), null);
  assert.equal(buildCommit({ TMC_BUILD_COMMIT: '0123456789abcdef' }), '0123456');
  assert.throws(() => buildCommit({ TMC_BUILD_COMMIT: 'nothex1' }), /TMC_BUILD_COMMIT/);
});
