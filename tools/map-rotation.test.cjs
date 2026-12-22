const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { installMapRotation, inspectMapRotation, uninstallMapRotation, setMapRotationEnabled, manifest, defaultMaps } = require('../src/map-rotation-installer.cjs');

async function fixture() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'rain-alley-map-rotation-test-'));
  const root = path.join(base, 'game', 'csgo');
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, 'gameinfo.gi'), 'Valve gameinfo');
  return { base, root };
}

test('applies the selected default state, preserves player config, and toggles the next-load setting', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root, enabled: true });
  const configPath = path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json');
  assert.deepEqual(JSON.parse(await fs.readFile(configPath, 'utf8')), { enabled: true, maps: defaultMaps });
  await fs.writeFile(configPath, JSON.stringify({ enabled: true, custom: 'keep' }));
  const customMaps = ['competitive|cs_office', 'competitive|de_cbble', 'casual|de_cache'];
  await installMapRotation({ root, keepBackup: false, maps: customMaps });
  assert.deepEqual(JSON.parse(await fs.readFile(configPath, 'utf8')), { enabled: false, custom: 'keep', maps: customMaps });
  const nextMaps = ['competitive|de_cache', 'casual|cs_italy'];
  assert.deepEqual(await setMapRotationEnabled({ root, enabled: true, maps: nextMaps }), { enabled: true, maps: nextMaps, requiresReload: true });
  assert.deepEqual(JSON.parse(await fs.readFile(configPath, 'utf8')), { enabled: true, custom: 'keep', maps: nextMaps });
  const legacyMaps = ['cs_office', 'de_cbble'];
  const legacyResult = await setMapRotationEnabled({ root, enabled: true, maps: legacyMaps });
  assert.ok(legacyResult.maps.includes('competitive|cs_office'));
  assert.ok(legacyResult.maps.includes('casual|cs_office'));
  assert.ok(legacyResult.maps.includes('wingman|de_cbble'));
  assert.ok(legacyResult.maps.includes('deathmatch|de_cbble'));
  await assert.rejects(setMapRotationEnabled({ root, enabled: true, maps: [] }), /至少包含一项/);
  await assert.rejects(installMapRotation({ root, maps: ['unknown|de_cbble'] }), /至少包含一项/);
});

test('accepts official Casual and Wingman maps when saving the selected map pool', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const maps = [...defaultMaps, 'casual|de_ancient_night', 'wingman|de_debris', 'wingman|de_eldorado', 'wingman|de_poseidon'];
  await installMapRotation({ root, maps });
  const result = await setMapRotationEnabled({ root, enabled: true, maps });
  assert.deepEqual(result.maps, maps);
  const config = JSON.parse(await fs.readFile(path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json'), 'utf8'));
  assert.deepEqual(config.maps, maps);
});

test('rejects an invalid existing config before replacing the installed plugin', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root });
  const dll = path.join(root, manifest.files.find(item => item.path.endsWith('.dll')).path);
  const before = await fs.readFile(dll);
  const config = path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json');
  await fs.writeFile(config, '{ invalid');
  await assert.rejects(installMapRotation({ root, enabled: true }), /配置不是有效 JSON/);
  assert.deepEqual(await fs.readFile(dll), before);
  assert.equal(await fs.readFile(config, 'utf8'), '{ invalid');
});

test('uninstall preview only includes the plugin DLL and retains config and other plugins', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root });
  const other = path.join(root, 'addons/counterstrikesharp/plugins/PlayerPlugin/keep.txt');
  await fs.mkdir(path.dirname(other), { recursive: true });
  await fs.writeFile(other, 'player data');
  const plan = await inspectMapRotation({ root });
  assert.equal(plan.files.length, 1);
  assert.equal(plan.files[0].path, manifest.files.find(item => item.path.endsWith('.dll')).path);
  const result = await uninstallMapRotation({ root, fingerprint: plan.fingerprint });
  assert.equal(result.removed, 1);
  assert.ok(result.backup && await fs.stat(result.backup));
  assert.equal(result.retainedConfig, 1);
  assert.equal(await fs.readFile(other, 'utf8'), 'player data');
  const config = JSON.parse(await fs.readFile(path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json'), 'utf8'));
  assert.equal(config.enabled, false);
  assert.deepEqual(config.maps, defaultMaps);
});

test('uninstall can discard its recovery backup while preserving config', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root });
  const plan = await inspectMapRotation({ root });
  const result = await uninstallMapRotation({ root, fingerprint: plan.fingerprint, keepBackup: false });
  assert.equal(result.backup, null);
  assert.deepEqual(result.cleanupPending, []);
  assert.equal(await fs.readFile(path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json'), 'utf8').then(JSON.parse).then(config => config.enabled), false);
  assert.equal(await fs.readdir(root).then(names => names.some(name => name.startsWith('.rain-alley-map-rotation-uninstall-'))), false);
});

test('uninstall does not remove shared CounterStrikeSharp runtime files', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root });
  const sharedFile = path.join(root, 'addons/counterstrikesharp/api/CounterStrikeSharp.API.dll');
  await fs.mkdir(path.dirname(sharedFile), { recursive: true });
  await fs.writeFile(sharedFile, 'shared runtime fixture');
  const plan = await inspectMapRotation({ root });
  await uninstallMapRotation({ root, fingerprint: plan.fingerprint, keepBackup: false });
  assert.equal(await fs.readFile(sharedFile, 'utf8'), 'shared runtime fixture');
});

test('runtime check reports an incomplete CS2 fixture as unavailable', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  assert.equal(await require('../src/runtime-overlay.cjs').hasCompatibleRuntime(root), false);
});

test('rejects a stale uninstall preview', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  await installMapRotation({ root });
  const plan = await inspectMapRotation({ root });
  await fs.appendFile(path.join(root, manifest.files.find(item => item.path.endsWith('.dll')).path), Buffer.from([0]));
  await assert.rejects(uninstallMapRotation({ root, fingerprint: plan.fingerprint }), /预览后发生变化/);
});

test('renderer map labels and order match the plugin config catalog', async () => {
  const rendererCatalog = await import('../src/map-rotation-maps.js');
  assert.deepEqual(rendererCatalog.mapRotationMaps.map(map => map.id), require('../src/map-rotation-maps.json').map(map => map.id));
  const catalog = require('../src/map-rotation-maps.json');
  const supportedModes = ['competitive', 'casual', 'wingman', 'deathmatch', 'armsrace', 'retakes', 'rush'];
  assert.deepEqual(defaultMaps, supportedModes.flatMap(mode => catalog.filter(map => map.default && map.modes.includes(mode)).map(map => `${mode}|${map.id}`)));
  assert.deepEqual(rendererCatalog.mapRotationMaps.map(map => map), require('../src/map-rotation-maps.json'));
  const maps = new Map(rendererCatalog.mapRotationMaps.map(map => [map.id, map]));
  assert.ok(maps.get('de_ancient_night').modes.includes('casual'));
  for (const id of ['de_debris', 'de_eldorado', 'de_poseidon']) assert.ok(maps.get(id).modes.includes('wingman'));
  for (const id of ['de_cbble', 'de_inferno', 'de_mirage']) {
    assert.ok(maps.get(id).modes.includes('retakes'));
    assert.ok(maps.get(id).modes.includes('deathmatch'));
  }
  assert.deepEqual(maps.get('rush_001').modes, ['rush']);
});

test('map strategy survives update and invalid input leaves the player config untouched', async t => {
  const { base, root } = await fixture();
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const config = path.join(root, manifest.files.find(file => file.path.endsWith('.json')).path);
  const maps = defaultMaps.slice(0, 5);
  await installMapRotation({ root, enabled: true, strategy: 'banpick', maps });
  await installMapRotation({ root, enabled: true, maps });
  const before = await fs.readFile(config, 'utf8');
  assert.deepEqual(JSON.parse(before), { enabled: true, strategy: 'banpick', maps });
  await assert.rejects(setMapRotationEnabled({ root, enabled: false, strategy: 'invalid' }), /选图模式无效/);
  assert.equal(await fs.readFile(config, 'utf8'), before);
  await setMapRotationEnabled({ root, enabled: true, strategy: 'rotation' });
  assert.deepEqual(JSON.parse(await fs.readFile(config, 'utf8')), { enabled: true, strategy: 'rotation', maps });
});
