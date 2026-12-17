const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { hasMetamodEntry, enableMetamod, prepareInventoryLaunch } = require('../src/cs2-loader.cjs');
const { inspectUninstall, uninstallPayload } = require('../src/cs2-uninstaller.cjs');
const official = 'GameInfo { FileSystem {\r\n "SearchPaths"\r\n {\r\n  Game csgo\r\n  Game player_content\r\n } } }\r\n';
const dll = 'addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll';
async function fixture(run) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'alley-loader-test-'));
  const root = path.join(base, 'game/csgo');
  await fs.mkdir(path.dirname(path.join(root, dll)), { recursive: true });
  await fs.writeFile(path.join(root, dll), 'inventory');
  await fs.writeFile(path.join(root, 'gameinfo.gi'), official);
  try { await run(root); } finally { await fs.rm(base, { recursive: true, force: true }); }
}
test('Steam-restored quoted SearchPaths gains only one active entry; comments do not count', () => {
  const input = official + '// Game csgo/addons/metamod\r\n';
  assert.equal(hasMetamodEntry(input), false);
  const enabled = enableMetamod(input);
  assert.equal(hasMetamodEntry(enabled), true);
  assert.equal(enableMetamod(enabled), enabled);
  assert.equal(enabled.replace('\r\n\t\t\tGame\tcsgo/addons/metamod', ''), input);
  assert.equal(hasMetamodEntry(' "Game" "csgo\\addons\\metamod" // keep\r\r\n'), true);
  assert.throws(() => enableMetamod('invalid'), /SearchPaths/);
});
test('uninstall bots after Online Mode restores remaining inventory loader with backup', () => fixture(async root => {
  const opts = { root, removeShared: true, keepConfig: false };
  const plan = await inspectUninstall(opts);
  assert.equal(plan.removeShared, false);
  assert.equal(plan.keepLoader, true);
  assert.equal(plan.editGameinfo, true);
  const result = await uninstallPayload({ ...opts, fingerprint: plan.fingerprint });
  assert.equal(await fs.readFile(path.join(result.backup, 'gameinfo.gi'), 'utf8'), official);
  assert.equal(hasMetamodEntry(await fs.readFile(path.join(root, 'gameinfo.gi'), 'utf8')), true);
  await fs.access(path.join(root, dll));
  assert.equal((await inspectUninstall(opts)).editGameinfo, false);
}));

test('uninstall inventory first, then bots without shared runtime, preserves player files', () => fixture(async root => {
  const files = {
    'addons/counterstrikesharp/plugins/BotAI/BotAI.dll': 'bot plugin',
    'addons/counterstrikesharp/api/CounterStrikeSharp.API.dll': 'shared runtime',
    'addons/metamod/bin/win64/server.dll': 'metamod runtime',
    'Panel.exe': 'panel',
    'overrides/botprofile.vpk': 'bot profiles',
    'cfg/rain-alley-inventory.cfg': 'rain alley config',
    'cfg/my_bot_normal_config.cfg': 'player config',
    'addons/ForeignPlugin/keep.dll': 'unknown plugin',
    'bin/win64/server.dll': 'game file'
  };
  for (const [name, value] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), value);
  }
  await fs.writeFile(path.join(root, 'gameinfo.gi'), 'SearchPaths {\n Game csgo/overrides/botprofile.vpk\n Game csgo/addons/metamod\n Game player_content\n}\n');

  const inventory = await inspectUninstall({ root, plugin: 'inventory', removeShared: true, keepConfig: true });
  assert.equal(inventory.removeShared, false);
  const inventoryResult = await uninstallPayload({ root, plugin: 'inventory', removeShared: true, keepConfig: true, fingerprint: inventory.fingerprint });
  assert.equal(await fs.readFile(path.join(root, 'addons/counterstrikesharp/api/CounterStrikeSharp.API.dll'), 'utf8'), 'shared runtime');

  const bots = await inspectUninstall({ root, removeShared: true, keepConfig: true });
  assert.equal(bots.removeShared, true);
  assert.equal(bots.keepLoader, false);
  const botsResult = await uninstallPayload({ root, removeShared: true, keepConfig: true, fingerprint: bots.fingerprint });
  for (const name of ['addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll', ...Object.keys(files).filter(name => /BotAI|CounterStrikeSharp\.API|metamod|Panel\.exe|botprofile/i.test(name))]) {
    await assert.rejects(fs.access(path.join(root, name)));
  }
  for (const name of ['cfg/rain-alley-inventory.cfg', 'cfg/my_bot_normal_config.cfg', 'addons/ForeignPlugin/keep.dll', 'bin/win64/server.dll']) {
    assert.equal(await fs.readFile(path.join(root, name), 'utf8'), files[name]);
  }
  const info = await fs.readFile(path.join(root, 'gameinfo.gi'), 'utf8');
  assert.ok(!info.includes('botprofile.vpk'));
  assert.ok(!info.includes('addons/metamod'));
  assert.ok(info.includes('player_content'));
  assert.equal(await fs.readFile(path.join(inventoryResult.backup, 'addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll'), 'utf8'), 'inventory');
  assert.equal(await fs.readFile(path.join(botsResult.backup, 'gameinfo.gi'), 'utf8').then(value => value.includes('botprofile.vpk') && value.includes('addons/metamod')), true);
}));
test('changing companion presence after preview invalidates confirmation', () => fixture(async root => {
  const plan = await inspectUninstall({ root });
  await fs.rm(path.join(root, dll));
  await assert.rejects(uninstallPayload({ root, fingerprint: plan.fingerprint }), /重新扫描/);
  assert.equal(await fs.readFile(path.join(root, 'gameinfo.gi'), 'utf8'), official);
}));
test('incomplete runtime prevents launch repair without touching official gameinfo', () => fixture(async root => {
  await assert.rejects(prepareInventoryLaunch(root), /运行库/);
  assert.equal(await fs.readFile(path.join(root, 'gameinfo.gi'), 'utf8'), official);
}));
