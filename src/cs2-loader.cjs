const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

// Only active Game entries count: comments and backslash spelling must not
// fool installation/launch checks after Steam validation or Panel mode changes.
function hasMetamodEntry(text) {
  return /^[ \t]*"?Game"?[ \t]+"?csgo[\\/]addons[\\/]metamod"?[ \t]*(?:\/\/[^\r\n]*)?$/im.test(text.replace(/\r/g, ''));
}
function enableMetamod(text) {
  if (hasMetamodEntry(text)) return text;
  const anchor = /("?SearchPaths"?\s*\{)/i;
  if (!anchor.test(text)) throw new Error('gameinfo.gi 缺少 SearchPaths，无法安全启用插件。请先验证游戏文件完整性。');
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  return text.replace(anchor, '$1' + newline + '\t\t\tGame\tcsgo/addons/metamod');
}
async function prepareInventoryLaunch(root) {
  const { checked } = require('./cs2-uninstaller.cjs');
  if (!root || !(await checked(root, 'addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll'))?.isFile()) throw new Error('请先安装饰品工坊。');
  if (!await require('./runtime-overlay.cjs').hasCompatibleRuntime(root)) throw new Error('共享运行库缺失或已改变，请先重新安装饰品工坊以修复运行库。');
  if (!(await checked(root, 'gameinfo.gi'))?.isFile()) throw new Error('未找到 gameinfo.gi，请先验证游戏文件完整性。');
  return setLoader(root,true);
}
async function setLoader(root, enabled, expected) {
  if (!(await require('./cs2-uninstaller.cjs').checked(root,'gameinfo.gi'))?.isFile()) throw new Error('未找到游戏配置。');
  const file = path.join(root, 'gameinfo.gi');
  const original = await fs.readFile(file);
  if (expected && crypto.createHash('sha256').update(original).digest('hex') !== expected) throw new Error('游戏配置已改变，请重新检测。');
  const text = original.toString('utf8');
  if (!Buffer.from(text).equals(original)) throw new Error('无法无损编辑该游戏配置，请手动检查。');
  const updated = Buffer.from(enabled ? enableMetamod(text) :
    text.replace(/^[ \t]*"?Game"?[ \t]+"?csgo[\\/]addons[\\/]metamod"?[ \t]*(?:\/\/[^\r\n]*)?(?:\r*\n|$)/gim,''));
  if (hasMetamodEntry(updated.toString('utf8')) !== enabled) throw new Error('加载入口格式异常，未修改。');
  if (updated.equals(original)) return { repaired: false };
  const backup = path.join(root, `.rain-alley-loader-${crypto.randomUUID()}`);
  await fs.mkdir(backup);
  await fs.writeFile(path.join(backup, 'gameinfo.gi'), original);
  if (!(await fs.readFile(file)).equals(original)) throw new Error('游戏配置已改变，请关闭 Panel 后重新启动。');
  try { await fs.writeFile(file, updated); }
  catch (cause) {
    try { await fs.writeFile(file, original); }
    catch { throw new Error(`加载入口修复失败，请从 ${backup} 恢复 gameinfo.gi。${cause.message}`); }
    throw cause;
  }
  return { repaired: true, backup };
}
module.exports = { setLoader, hasMetamodEntry, enableMetamod, prepareInventoryLaunch };
