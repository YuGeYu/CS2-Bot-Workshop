const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const manifest = require('./map-rotation-payload-manifest.json');
const mapCatalog = require('./map-rotation-maps.json');
const modes = ['competitive', 'casual', 'wingman', 'deathmatch', 'armsrace', 'retakes', 'rush'];
const mapsById = new Map(mapCatalog.map(map => [map.id, map]));
const defaultMaps = modes.flatMap(mode => mapCatalog.filter(map => map.default && map.modes.includes(mode)).map(map => `${mode}|${map.id}`));
const payloadDirectory = path.resolve(__dirname, '../assets/plugins/map-rotation');

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
async function exists(file, io) {
  try { await io.lstat(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
async function checked(root, relative, io = fs) {
  const target = path.resolve(root, relative);
  if (!relative || path.isAbsolute(relative) || path.relative(root, target).startsWith('..')) throw new Error('插件清单路径无效。');
  let current = path.parse(root).root;
  for (const part of path.relative(current, target).split(path.sep)) {
    current = path.join(current, part);
    if (!await exists(current, io)) return null;
    const info = await io.lstat(current);
    if (info.isSymbolicLink()) throw new Error('插件路径包含链接或目录联接。请选择实际游戏目录。');
    if (current === target) return info;
    if (!info.isDirectory()) throw new Error('插件目录结构异常。');
  }
  return null;
}
async function verifyPayload() {
  for (const item of manifest.files) {
    const source = path.join(payloadDirectory, path.basename(item.path));
    if (!await exists(source, fs) || hash(await fs.readFile(source)) !== item.sha256) throw new Error('MapRotation 资源缺失或校验失败，请重新编译。');
  }
}
function normalizeMapIds(value) {
  if (!Array.isArray(value)) throw new Error('地图池格式无效。');
  const selected = new Set();
  const legacyIds = [...new Set(value.filter(id => typeof id === 'string' && mapsById.has(id)))];
  for (const target of value) {
    if (typeof target !== 'string' || !target.includes('|')) continue;
    const [mode, mapId, ...extra] = target.split('|');
    if (!extra.length && mapsById.get(mapId)?.modes.includes(mode)) selected.add(target);
  }
  if (legacyIds.length) {
    for (const mode of modes) {
      for (const mapId of legacyIds) {
        if (mapsById.get(mapId).modes.includes(mode)) selected.add(`${mode}|${mapId}`);
      }
    }
  }
  const maps = [...selected];
  if (maps.length === 0) {
    throw new Error('地图池必须至少包含一项有效且不重复的模式与地图组合。');
  }
  return maps;
}
async function inspectMapRotation({ root, io = fs } = {}) {
  if (!path.isAbsolute(root) || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game') throw new Error('请选择 CS2 的 game\\csgo 目录。');
  const files = [];
  let changed = 0, retainedConfig = 0;
  for (const item of manifest.files) {
    const info = await checked(root, item.path, io);
    if (!info) continue;
    if (!info.isFile()) throw new Error('插件文件结构异常：' + item.path);
    if (item.path.endsWith('.json')) { retainedConfig++; continue; }
    const digest = hash(await io.readFile(path.join(root, item.path)));
    if (digest !== item.sha256) changed++;
    files.push({ path: item.path, digest });
  }
  const fingerprint = hash(JSON.stringify({ root, files, retainedConfig }));
  return { root, files, changed, retainedConfig, fingerprint };
}
function validateStrategy(strategy) {
  if (strategy !== undefined && !['rotation', 'banpick'].includes(strategy)) throw new Error('选图模式无效。');
}
async function installMapRotation({ root, withRuntime=false, keepBackup = true, enabled = false, maps = defaultMaps, strategy, confirmPlan, io = fs } = {}) {
  if (!path.isAbsolute(root) || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game') throw new Error('请选择 CS2 的 game\\csgo 目录。');
  validateStrategy(strategy);
  if (typeof enabled !== 'boolean') throw new Error('默认启用状态无效。');
  maps = normalizeMapIds(maps);
  await verifyPayload();
  const stage = await io.mkdtemp(path.join(os.tmpdir(), 'rain-alley-map-rotation-'));
  const backup = path.join(root, '.rain-alley-map-rotation-' + (keepBackup ? 'backup-' : 'rollback-') + crypto.randomUUID());
  const journal = { phase: 'preparing', root, moved: [], installed: [] };
  const record = async () => { await io.mkdir(backup, { recursive: true }); await io.writeFile(path.join(backup, 'rain-alley-map-rotation.json'), JSON.stringify(journal, null, 2)); };
  try {
    for (const item of manifest.files) await io.copyFile(path.join(payloadDirectory, path.basename(item.path)), path.join(stage, path.basename(item.path)));
    const configItem = manifest.files.find(item => item.path.endsWith('.json'));
    const configPath = path.join(root, configItem.path);
    const existingConfig = await checked(root, configItem.path, io);
    let config = JSON.parse(await io.readFile(path.join(stage, path.basename(configItem.path)), 'utf8'));
    if (existingConfig) {
      if (!existingConfig.isFile()) throw new Error('选图工坊配置路径不是普通文件。');
      try {
        const previousConfig = JSON.parse(await io.readFile(configPath, 'utf8'));
        if (!previousConfig || typeof previousConfig !== 'object' || Array.isArray(previousConfig)) throw new Error();
        config = previousConfig;
      } catch { throw new Error('选图工坊配置不是有效 JSON，请先修复配置文件。'); }
    }
    config.enabled = enabled;
    if (strategy !== undefined) config.strategy = strategy;
    config.maps = maps;
    await io.writeFile(path.join(stage, path.basename(configItem.path)), JSON.stringify(config, null, 2) + '\n');
    if(withRuntime){
      const {installOfficialPayload,extractArchive}=require('./cs2-installer.cjs');
      // One preview, backup and rollback for the host, entry and map files.
      return await installOfficialPayload({root,io,keepBackup,confirmPlan,preserveBot:true,entries:['addons','gameinfo.gi'],
        extract:async(_,destination)=>{
          await require('./runtime-overlay.cjs').stageShared(destination,stage,extractArchive);
          for(const item of manifest.files){
            const target=path.join(destination,item.path);
            await io.mkdir(path.dirname(target),{recursive:true});
            await io.copyFile(path.join(stage,path.basename(item.path)),target);
          }
          await io.writeFile(path.join(destination,'gameinfo.gi'),'');
        }});
    }
    if (confirmPlan) {
      const sources = manifest.files.map(({path:name}) => ({name,source:path.join(stage,path.basename(name))}));
      const review = await require('./cs2-environment.cjs').planInstall({root,sources,io});
      if (!await confirmPlan(review.plan) || review.plan.conflicts.length) return {cancelled:true};
      await review.verify();
    }
    await record();
    for (const item of manifest.files) {
      const info = await checked(root, item.path, io);
      const target = path.join(root, item.path);
      if (info) {
        const previous = path.join(backup, item.path);
        await io.mkdir(path.dirname(previous), { recursive: true });
        await io.rename(target, previous);
        journal.moved.push(item.path);
        await record();
      }
      await io.mkdir(path.dirname(target), { recursive: true });
      journal.installed.push(item.path);
      await record();
      await io.copyFile(path.join(stage, path.basename(item.path)), target);
    }
    journal.phase = 'committed';
    await record();
  } catch (cause) {
    const failures = [];
    for (const relative of [...journal.installed].reverse()) await io.rm(path.join(root, relative), { force: true }).catch(() => failures.push(relative));
    for (const relative of [...journal.moved].reverse()) {
      try { const target = path.join(root, relative); await io.mkdir(path.dirname(target), { recursive: true }); await io.rename(path.join(backup, relative), target); }
      catch { failures.push(relative); }
    }
    if (!failures.length) await io.rm(backup, { recursive: true, force: true }).catch(() => {});
    if (failures.length) throw new Error('安装失败，原文件已保留在恢复目录：' + backup + '。' + cause.message);
    throw cause;
  } finally {
    await io.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
  const cleanupPending = [];
  if (!keepBackup) {
    try { await io.rm(backup, { recursive: true, force: true }); }
    catch { cleanupPending.push(backup); }
  }
  return { installed: true, directory: root, backup: keepBackup ? backup : null, cleanupPending };
}
async function uninstallMapRotation({ root, fingerprint, keepBackup = true, io = fs } = {}) {
  const plan = await inspectMapRotation({ root, io });
  if (!fingerprint || fingerprint !== plan.fingerprint) throw new Error('文件在预览后发生变化，请重新扫描并确认卸载。');
  if (!plan.files.length) return { removed: 0, backup: null, directory: root };
  const backup = path.join(root, '.rain-alley-map-rotation-uninstall-' + (keepBackup ? 'backup-' : 'rollback-') + crypto.randomUUID());
  const moved = [];
  await io.mkdir(backup);
  try {
    for (const item of plan.files) {
      const info = await checked(root, item.path, io);
      if (!info?.isFile() || hash(await io.readFile(path.join(root, item.path))) !== item.digest) throw new Error('文件在预览后发生变化，请重新扫描。');
      const destination = path.join(backup, item.path);
      await io.mkdir(path.dirname(destination), { recursive: true });
      await io.rename(path.join(root, item.path), destination);
      moved.push(item.path);
    }
    await io.writeFile(path.join(backup, 'rain-alley-map-rotation-uninstall.json'), JSON.stringify({ phase: 'committed', root, moved }, null, 2));
  } catch (cause) {
    const failures = [];
    for (const relative of [...moved].reverse()) {
      const target = path.join(root, relative);
      try {
        await io.mkdir(path.dirname(target), { recursive: true });
        await io.rename(path.join(backup, relative), target);
      } catch { failures.push(relative); }
    }
    if (failures.length) throw new Error('卸载失败，部分文件无法还原。请保留恢复目录：' + backup + '。' + cause.message);
    throw cause;
  }
  if (!keepBackup) {
    try { await io.rm(backup, { recursive: true, force: true }); }
    catch { return { removed: moved.length, backup: null, cleanupPending: [backup], directory: root, retainedConfig: plan.retainedConfig }; }
  }
  return { removed: moved.length, backup: keepBackup ? backup : null, cleanupPending: [], directory: root, retainedConfig: plan.retainedConfig };
}
async function setMapRotationEnabled({ root, enabled, maps, strategy, io = fs } = {}) {
  validateStrategy(strategy);
  if (typeof enabled !== 'boolean') throw new Error('启用状态无效。');
  if (maps !== undefined) maps = normalizeMapIds(maps);
  const relative = 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json';
  const info = await checked(root, relative, io);
  if (!info?.isFile()) throw new Error('请先安装选图工坊插件。');
  let config;
  try {
    config = JSON.parse(await io.readFile(path.join(root, relative), 'utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error();
  } catch { throw new Error('配置文件不是有效 JSON，请先手动修复或恢复配置。'); }
  config.enabled = enabled;
  if (strategy !== undefined) config.strategy = strategy;
  if (maps !== undefined) config.maps = maps;
  const target = path.join(root, relative);
  const temporary = target + '.' + crypto.randomUUID() + '.tmp';
  try {
    await io.writeFile(temporary, JSON.stringify(config, null, 2) + '\n');
    await io.rename(temporary, target);
  } catch (cause) {
    await io.rm(temporary, { force: true }).catch(() => {});
    throw cause;
  }
  return { enabled, maps: config.maps, requiresReload: true };
}

module.exports = { installMapRotation, inspectMapRotation, uninstallMapRotation, setMapRotationEnabled, manifest, defaultMaps, normalizeMapIds };
