const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const installer = require('../src/wukong-installer.cjs');

async function fixture(run) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'rain-alley-wukong-'));
  const root = path.join(base, 'BlackMythWukong');
  await fs.mkdir(path.join(root, 'b1', 'Binaries', 'Win64'), { recursive: true });
  await fs.writeFile(path.join(root, 'b1.exe'), 'game launcher');
  try { await run(root, base); } finally { await fs.rm(base, { recursive: true, force: true }); }
}

test('bundled payload matches all 14 manifest hashes', async () => {
  const files = await installer.validatePayload();
  assert.equal(files.length, 14);
});

test('install verifies every file and uninstall moves only the two managed mod folders', async () => fixture(async root => {
  const result = await installer.install(root, { now: () => 'install-test' });
  assert.equal(result.verifiedFiles, 14);
  assert.ok(result.backup.endsWith('.rain-alley-wukong-install-install-test'));
  const current = await installer.status(root);
  assert.equal(current.healthy, true);
  const plan = await installer.inspectUninstall(root);
  const removed = await installer.uninstall(root, { fingerprint: plan.fingerprint, now: () => 'remove-test' });
  assert.equal(removed.removed, 3);
  assert.ok(await fs.stat(path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', '0Harmony.dll')));
  assert.equal(await fs.stat(path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐')).then(() => true, () => false), false);
  assert.equal(await fs.stat(path.join(removed.backup, 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐', '凉拌娱乐.dll')).then(() => true, () => false), true);
}));

test('installation backs up an existing module and changed shared file', async () => fixture(async root => {
  const mods = path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐');
  const shared = path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', '0Harmony.dll');
  await fs.mkdir(mods, { recursive: true });
  await fs.writeFile(path.join(mods, 'player-note.txt'), 'keep this old module');
  await fs.mkdir(path.dirname(shared), { recursive: true });
  await fs.writeFile(shared, 'other loader version');
  const result = await installer.install(root, { now: () => 'upgrade-test' });
  assert.equal(await fs.readFile(path.join(result.backup, 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐', 'player-note.txt'), 'utf8'), 'keep this old module');
  assert.equal(await fs.readFile(path.join(result.backup, 'Binaries', 'Win64', 'CSharpLoader', '0Harmony.dll'), 'utf8'), 'other loader version');
}));

test('failed installation restores old module and shared file', async () => fixture(async root => {
  const modulePath = path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐');
  const shared = path.join(root, 'b1', 'Binaries', 'Win64', 'version.dll');
  await fs.mkdir(modulePath, { recursive: true });
  await fs.writeFile(path.join(modulePath, 'old.dll'), 'old module');
  await fs.writeFile(shared, 'old shared file');
  const io = { ...fs, copyFile: async (source, target, ...args) => {
    if (path.basename(target) === '0Harmony.dll') throw new Error('simulated disk failure');
    return fs.copyFile(source, target, ...args);
  } };
  await assert.rejects(installer.install(root, { io, now: () => 'failed-test' }), /已尝试恢复原文件/);
  assert.equal(await fs.readFile(path.join(modulePath, 'old.dll'), 'utf8'), 'old module');
  assert.equal(await fs.readFile(shared, 'utf8'), 'old shared file');
}));

test('uninstall confirmation fingerprint rejects files changed after inspection', async () => fixture(async root => {
  await installer.install(root);
  const plan = await installer.inspectUninstall(root);
  await fs.writeFile(path.join(root, 'b1', 'Binaries', 'Win64', 'CSharpLoader', 'Mods', '凉拌娱乐', '凉拌娱乐.dll'), 'changed');
  await assert.rejects(installer.uninstall(root, { fingerprint: plan.fingerprint }), /发生变化/);
}));

test('game root validation rejects incomplete selections', async () => fixture(async root => {
  await assert.rejects(installer.validateGameRoot(path.dirname(root)), /游戏目录无效/);
}));
