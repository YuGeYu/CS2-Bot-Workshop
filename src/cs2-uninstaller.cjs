const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const manifest = require('./cs2-payload-manifest.json');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const { shared, demoOverlap, mapRotationOwned } = require('./cs2-ownership.cjs');
const BOT_ORIGINALS_DIR = '.rain-alley-bot-originals';
async function stat(file, io) {
  try { return await io.lstat(file); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
// Reject junctions at every ancestor, not only at the final file. Uninstall never
// traverses a player-created link or recursively deletes an addon directory.
async function checked(root, relative, io = fs) {
  const target = path.resolve(root, relative);
  if (!relative || path.isAbsolute(relative) || path.relative(root, target).startsWith('..')) throw new Error('卸载清单路径无效。');
  let current = path.parse(root).root;
  for (const part of path.relative(current, target).split(path.sep)) {
    current = path.join(current, part);
    const info = await stat(current, io);
    if (!info) return null;
    if (info.isSymbolicLink()) throw new Error('插件路径包含链接或目录联接。为保护其他文件，请选择实际游戏目录。');
    if (current === target) return info;
    if (!info.isDirectory()) throw new Error('插件目录结构异常，请检查所选目录。');
  }
  return null;
}
function cleanGameinfo(text, removeShared) {
  // Preserve the current Valve file and all unrelated search paths. Never copy
  // an old upstream gameinfo.gi over a file updated by Steam.
  return text.replace(/^[ \t]*"?Game"?[ \t]+"?csgo[\\/](overrides[\\/]botprofile\.vpk|addons[\\/]metamod[\\/]?)"?[ \t]*(?:\/\/[^\r\n]*)?(?:\r*\n|$)/gim, (line, entry) => entry.toLowerCase().startsWith('addons') && !removeShared ? line : '');
}
function uninstallGameinfo(text, removeShared, keepLoader) {
  const cleaned = cleanGameinfo(text, removeShared);
  return keepLoader ? require('./cs2-loader.cjs').enableMetamod(cleaned) : cleaned;
}
// Apply the same policy during preview and restore, including old snapshots.
function restoreConfig(data, removeShared, keepLoader) {
  if (!removeShared && !keepLoader) return data;
  const text = data.toString('utf8');
  if (!Buffer.from(text).equals(data)) throw Error('无法无损编辑原始 gameinfo.gi，请检查文件编码。');
  const updated = uninstallGameinfo(text,removeShared,keepLoader);
  if (removeShared && require('./cs2-loader.cjs').hasMetamodEntry(updated)) throw Error('无法安全移除 Metamod 入口。');
  return updated===text ? data : Buffer.from(updated);
}
function groupKnownFiles(files) {
  const groups = new Map();
  for (const item of files) {
    const key = item.path.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { path: item.path, hashes: new Set() };
      groups.set(key, group);
    }
    if (/^[a-f0-9]{64}$/i.test(item.sha256 || '')) group.hashes.add(item.sha256.toLowerCase());
  }
  return groups;
}
async function inspectUninstall({ root, removeShared = false, keepConfig = true, io = fs, plugin = 'bots' }) {
  if (!path.isAbsolute(root) || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game') throw new Error('请选择 CS2 的 game\\csgo 目录。');
  const health = await require('./cs2-health.cjs').scan(root,io);
  const demoPresent = health.demo.active, botsPresent = health.bots.active;
  const inventoryPresent = health.inventory.active, mapPresent = health.mapRotation.active;
  const dependents = [demoPresent && 'Demo 重玩', inventoryPresent && '饰品工坊', mapPresent && '选图工坊'].filter(Boolean);
  let keepLoader = plugin === 'bots' && dependents.length > 0;
  const external = plugin === 'bots' ? await require('./cs2-environment.cjs').externalEntries(root,io) : [];
  if (external.length) dependents.push('其他插件目录或描述文件（' + external.length + '）');
  if (plugin !== 'bots' || keepLoader || external.length) removeShared = false;
  const gameinfo = await checked(root, 'gameinfo.gi', io);
  if (!gameinfo?.isFile()) throw new Error('未找到 gameinfo.gi，请重新选择游戏目录。');
  // Preserve an already enabled entry for third-party dependents, without enabling a disabled one.
  if (external.length && !keepLoader) keepLoader = require('./cs2-loader.cjs').hasMetamodEntry(await io.readFile(path.join(root,'gameinfo.gi'),'utf8'));
  const files = [], restoreFiles = [];
  let changed = 0, retainedShared = 0, retainedConfig = 0;
  const inventoryReleases = plugin === 'inventory' ? require('./inventory-releases.cjs') : null;
  const payload = plugin === 'demo' ? require('./demo-payload-manifest.json') : plugin === 'map-rotation' ? require('./map-rotation-payload-manifest.json') : (inventoryReleases?.current || manifest);
  const config = 'cfg/rain-alley-inventory.cfg';
  const historical = plugin === 'bots' ? [...require('./cs2-legacy-payload-manifest.json').files,...require('./runtime-overlay-manifest.json').files] : plugin === 'demo' ? [...require('./demo-legacy-payload-manifest.json').files, ...require('./demo-1.6.12-historical-hashes.json')] : (inventoryReleases?.historical.flatMap(release => release.files) || []);
  const candidates = [...groupKnownFiles([...historical, ...payload.files]).values()];
  if (plugin === 'inventory' && !keepConfig && await checked(root, config, io)) candidates.push({ path: config, hashes: new Set() });
  for (const item of candidates) {
    const info = await checked(root, item.path, io);
    const savedPath = path.posix.join(BOT_ORIGINALS_DIR, item.path.replaceAll('\\', '/'));
    const savedInfo = plugin === 'bots' ? await checked(root, savedPath, io) : null;
    if (savedInfo) {
      if (!savedInfo.isFile()) throw new Error(`原始游戏文件备份结构异常：${item.path}`);
      if (info && !info.isFile()) throw new Error(`插件文件结构异常：${item.path}`);
      const savedData = await io.readFile(path.join(root, savedPath));
      const currentData = info ? await io.readFile(path.join(root, item.path)) : null;
      const adjusted = item.path === 'gameinfo.gi' && restoreConfig(savedData,removeShared,keepLoader) !== savedData;
      restoreFiles.push({ adjusted, path: item.path, digest: currentData ? hash(currentData) : null, originalDigest: hash(savedData) });
      continue;
    }
    if (item.path === 'gameinfo.gi') continue;
    if (!info) continue;
    if (!info.isFile()) throw new Error(`插件文件结构异常：${item.path}`);
    if ((plugin === 'bots' && demoPresent || plugin === 'demo' && botsPresent) && demoOverlap(item.path)) { retainedShared++; continue; }
    if (plugin === 'demo' && demoOverlap(item.path)) {
      // Harmony is also required by other CSS plugins; retain the small shared
      // assembly rather than guessing at third-party ownership.
      if (item.path.toLowerCase().includes('/shared/0harmony/')) { retainedShared++; continue; }
    }
    if (plugin === 'bots' && !removeShared && shared(item.path)) { retainedShared++; continue; }
    if (plugin === 'map-rotation' && item.path.endsWith('.json')) { retainedConfig++; continue; }
    if (keepConfig && (item.path.startsWith('cfg/') || /(?:config|bot_info|map_whitelist|charm_placements).*\.json$/i.test(item.path))) { retainedConfig++; continue; }
    const digest = hash(await io.readFile(path.join(root, item.path)));
    if (!item.hashes.has(digest)) changed++;
    files.push({ path: item.path, digest });
  }
  const original = await io.readFile(path.join(root, 'gameinfo.gi'));
  const hasOriginalGameinfo = restoreFiles.some(item => item.path === 'gameinfo.gi');
  const cleaned = plugin !== 'bots' || hasOriginalGameinfo ? original : Buffer.from(uninstallGameinfo(original.toString('utf8'), removeShared, keepLoader));
  const editGameinfo = restoreFiles.some(item=>item.adjusted) || !original.equals(cleaned);
  const fingerprint = hash(JSON.stringify({ root, plugin, removeShared, keepConfig, keepLoader, dependents, external, files, restoreFiles, gameinfo: hash(original) }));
  return { root, dependents, removeShared, keepConfig, files, restoreFiles, changed, retainedShared, retainedConfig, editGameinfo, keepLoader, gameinfoDigest: hash(original), fingerprint };
}
async function uninstallPayload({ root, keepBackup = true, removeShared = false, keepConfig = true, fingerprint, io = fs, plugin = 'bots' }) {
  const plan = await inspectUninstall({ root, removeShared, keepConfig, io, plugin });
  removeShared = plan.removeShared;
  if (!fingerprint || fingerprint !== plan.fingerprint) throw new Error('文件在预览后发生变化，请重新扫描并确认卸载。');
  if (!plan.files.length && !plan.restoreFiles.length && !plan.editGameinfo) return { removed: 0, backup: null, directory: root };
  const backup = path.join(root, `.rain-alley-uninstall-${crypto.randomUUID()}`);
  const journal = { phase: 'preparing', root, removeShared, moved: [], restored: [], gameinfoEdited: false, originalsMoved: false };
  await io.mkdir(backup);
  const record = () => io.writeFile(path.join(backup, 'rain-alley-uninstall.json'), JSON.stringify(journal, null, 2));
  const original = await io.readFile(path.join(root, 'gameinfo.gi'));
  const originalsRoot = path.join(root, BOT_ORIGINALS_DIR);
  try {
    await record();
    // Originals remain in a recovery folder even after success. Moving only
    // manifest files also keeps custom files and generated configuration intact.
    for (const item of plan.files) {
      await checked(root, item.path, io);
      if (hash(await io.readFile(path.join(root, item.path))) !== item.digest) throw new Error('插件文件已改变，请重新扫描。');
      await io.mkdir(path.dirname(path.join(backup, item.path)), { recursive: true });
      await io.rename(path.join(root, item.path), path.join(backup, item.path));
      journal.moved.push(item.path); await record();
    }
    for (const item of plan.restoreFiles) {
      const target = path.join(root, item.path);
      const targetInfo = await checked(root, item.path, io);
      const currentDigest = targetInfo ? hash(await io.readFile(target)) : null;
      if (currentDigest !== item.digest) throw new Error('文件在预览后发生变化，请重新扫描。');
      const sourceRelative = path.posix.join(BOT_ORIGINALS_DIR, item.path.replaceAll('\\', '/'));
      const source = path.join(root, sourceRelative);
      const sourceInfo = await checked(root, sourceRelative, io);
      if (!sourceInfo?.isFile() || hash(await io.readFile(source)) !== item.originalDigest) throw new Error('原始游戏文件备份已改变，请重新扫描。');
      if (targetInfo) {
        await io.mkdir(path.dirname(path.join(backup, item.path)), { recursive: true });
        await io.rename(target, path.join(backup, item.path));
        journal.moved.push(item.path); await record();
      }
      await io.mkdir(path.dirname(target), { recursive: true });
      journal.restored.push(item.path); await record();
      const savedData = await io.readFile(source);
      const restoredData = item.path === 'gameinfo.gi'
        ? restoreConfig(savedData,removeShared,plan.keepLoader)
        : savedData;
      if (restoredData === savedData) await io.copyFile(source, target);
      else await io.writeFile(target, restoredData);
    }
    if (plan.editGameinfo && !plan.restoreFiles.some(item=>item.path==='gameinfo.gi')) {
      await checked(root, 'gameinfo.gi', io);
      if (hash(await io.readFile(path.join(root, 'gameinfo.gi'))) !== plan.gameinfoDigest) throw new Error('游戏配置已改变，请重新扫描。');
      await io.writeFile(path.join(backup, 'gameinfo.gi'), original);
      journal.gameinfoEdited = true; await record();
      await io.writeFile(path.join(root, 'gameinfo.gi'), uninstallGameinfo(original.toString('utf8'), removeShared, plan.keepLoader));
    }
    // Only the bot uninstaller consumes the saved game files.
    const originalsInfo = plugin === 'bots' ? await checked(root, BOT_ORIGINALS_DIR, io) : null;
    if (originalsInfo) {
      await io.rename(originalsRoot, path.join(backup, BOT_ORIGINALS_DIR));
      journal.originalsMoved = true; await record();
    }
    journal.phase = 'committed'; await record();
  } catch (cause) {
    const failures = [];
    if (journal.originalsMoved) { try { await io.rename(path.join(backup, BOT_ORIGINALS_DIR), originalsRoot); } catch { failures.push(BOT_ORIGINALS_DIR); } }
    if (journal.gameinfoEdited) { try { await io.writeFile(path.join(root, 'gameinfo.gi'), original); } catch { failures.push('gameinfo.gi'); } }
    for (const relative of [...journal.restored].reverse()) {
      try { await io.rm(path.join(root, relative), { force: true }); } catch { failures.push(relative); }
    }
    for (const relative of [...journal.moved].reverse()) {
      try { await io.rename(path.join(backup, relative), path.join(root, relative)); } catch { failures.push(relative); }
    }
    journal.phase = failures.length ? 'recovery-needed' : 'rolled-back'; journal.failures = failures;
    await record().catch(() => {});
    throw new Error(`卸载未完成，${failures.length ? '部分文件需要手动恢复' : '已恢复原文件'}。请关闭 CS2 和 Panel 后重试。恢复记录：${backup}。${cause.message}`);
  }
  // Never discard rollback material on an error. Only clean this committed transaction.
  const cleanupPending = [];
  if (keepBackup === false) {
    try { await io.rm(backup, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch { cleanupPending.push(backup); }
  }
  return { removed: plan.files.length, restored: plan.restoreFiles.length, gameinfoEdited: plan.editGameinfo, directory: root, backup: keepBackup === false ? null : backup, cleanupPending, retainedShared: plan.retainedShared };
}
module.exports = { inspectUninstall, uninstallPayload, cleanGameinfo, checked, groupKnownFiles };
