const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');


const payload = require('./cs2-payload-manifest.json');
const legacy = require('./cs2-legacy-payload-manifest.json');
const INSTALL_ENTRIES = payload.installEntries;

const knownBotHashes = new Map();
for (const item of [...payload.files, ...legacy.files]) {
  const relative = item.path.toLowerCase();
  let hashes = knownBotHashes.get(relative);
  if (!hashes) { hashes = new Set(); knownBotHashes.set(relative, hashes); }
  if (/^[a-f0-9]{64}$/i.test(item.sha256 || '')) hashes.add(item.sha256.toLowerCase());
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function retryBusy(operation) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); } catch (error) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code) || attempt >= 4) throw error;
      await sleep(150 * (attempt + 1));
    }
  }
}
async function exists(file, io) { try { await io.lstat(file); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }
function extractArchive(archive, stage) {
  return new Promise((resolve, reject) => {
    const child = spawn('tar.exe', ['-xf', archive, '-C', stage], { windowsHide: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error('官方 ZIP 解压失败。')));
  });
}

// A committed install must never roll back because antivirus/Windows still holds
// an extracted DLL open. Rollback storage lives outside the extraction directory.
async function installOfficialPayload({ root, archive, keepBackup, io = fs, extract = extractArchive, entries = INSTALL_ENTRIES, preserveBot = false, installingDemo = false, obsoleteFiles = [], confirmPlan }) {
  const stage = await io.mkdtemp(path.join(os.tmpdir(), 'rain-alley-cs2-'));
  const rollback = path.join(root, `.rain-alley-${keepBackup ? 'backup' : 'rollback'}-${crypto.randomUUID()}`);
  const journal = { root, archive, phase: 'preparing', moved: [], installed: [], created: [] };
  const originalFilesRoot = path.join(root, '.rain-alley-bot-originals');
  const originalFilesRootExisted = await exists(originalFilesRoot, io);
  const capturedOriginalFiles = new Map();
  const journalPath = path.join(rollback, 'rain-alley-transaction.json');
  const record = () => io.writeFile(journalPath, JSON.stringify(journal, null, 2), 'utf8');
  async function assertAncestors(target) {
    let current = path.parse(target).root;
    for (const part of path.relative(current, target).split(path.sep)) {
      current = path.join(current, part);
      if (!await exists(current, io)) break;
      if ((await io.lstat(current)).isSymbolicLink()) throw new Error('插件路径包含链接或目录联接。');
    }
  }
  async function cleanup(directory) {
    try { await io.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); return null; }
    catch { return directory; }
  }
  async function moveOld(relative) {
    const source = path.join(root, relative);
    await assertAncestors(source);
    if (!await exists(source, io)) return;
    const target = path.join(rollback, relative);
    await io.mkdir(path.dirname(target), { recursive: true });
    await retryBusy(() => io.rename(source, target));
    journal.moved.push(relative); await record();
  }
  let review;
  async function copyTree(source, relative) {
    const target = path.join(root, relative);
    await assertAncestors(target);
    const info = await io.lstat(source);
    if (info.isSymbolicLink()) throw new Error('安装文件包含不支持的链接。');
    if (!info.isDirectory()) {
      const item = review.targets.get(relative.replaceAll('\\','/').toLowerCase());
      if (!item) throw new Error('出现未预览的文件：' + relative);
      if (item.action === 'keep') return;
      if (await exists(target, io)) await moveOld(relative);
      // Record before copy: a failed write can leave a partial destination.
      journal.installed.push(relative); await record();
      await retryBusy(() => io.copyFile(source, target)); return;
    }
    if (await exists(target, io)) {
      const targetInfo = await io.lstat(target);
      if (targetInfo.isSymbolicLink()) throw new Error('游戏插件路径是链接，请选择实际游戏目录。');
      if (!targetInfo.isDirectory()) throw new Error('安装目录与现有文件冲突：' + relative);
    }
    if (!await exists(target, io)) { await io.mkdir(target, { recursive: true }); journal.created.push(relative); }
    for (const entry of await io.readdir(source)) await copyTree(path.join(source, entry), path.join(relative, entry));
  }
  try {
    await extract(archive, stage);
    if (entries === INSTALL_ENTRIES && extract === extractArchive) {
      // Keep the verified upstream archive intact; stage the newer shared host before review.
      await require('./runtime-overlay.cjs').applyRuntimeOverlay(stage,stage,extractArchive);
    }
    for (const name of entries) if (!await exists(path.join(stage, name), io)) throw new Error('官方 ZIP 缺少所需文件，未开始安装。');
    // Validate the destination root before touching plugin files.
    await assertAncestors(root);
    if ((await io.lstat(root)).isSymbolicLink()) throw new Error('请选择实际游戏目录。');
    const obsolete = [...obsoleteFiles];
    if (!preserveBot) {
      const currentPaths = new Set(payload.files.map(item => item.path.toLowerCase()));
      for (const item of legacy.files) if (!currentPaths.has(item.path.toLowerCase())) obsolete.push(item.path);
    }
    if (entries.includes('gameinfo.gi') && await exists(path.join(root, 'gameinfo.gi'), io)) {
      await assertAncestors(path.join(root, 'gameinfo.gi'));
      const before = await io.readFile(path.join(root, 'gameinfo.gi'));
      let current = before.toString('utf8');
      if (!Buffer.from(current).equals(before)) throw new Error('无法无损编辑 gameinfo.gi，已停止安装。');
      if (/"?SearchPaths"?\s*\{/i.test(current)) {
        current = require('./cs2-loader.cjs').enableMetamod(current);
        if (!preserveBot && !current.toLowerCase().includes('csgo/overrides/botprofile.vpk')) current = current.replace(/("?SearchPaths"?\s*\{)/i, '$1\n\t\t\tGame\tcsgo/overrides/botprofile.vpk');
        await io.writeFile(path.join(stage, 'gameinfo.gi'), current);
        if (entries.includes('backup')) {
          const { cleanGameinfo } = require('./cs2-uninstaller.cjs');
          await io.mkdir(path.join(stage,'backup','Online'),{recursive:true});
          await io.mkdir(path.join(stage,'backup','WithBots'),{recursive:true});
          await io.writeFile(path.join(stage,'backup','Online','gameinfo.gi'),cleanGameinfo(current,true));
          await io.writeFile(path.join(stage,'backup','WithBots','gameinfo.gi'),current);
        }
      } else if (preserveBot || confirmPlan) throw new Error('gameinfo.gi 缺少 SearchPaths，无法安全启用插件。');
    }
    const sources = [];
    async function collect(name) {
      const source = path.join(stage,name);
      const info = await io.lstat(source);
      if (info.isSymbolicLink()) throw new Error('安装资源包含链接。');
      if (info.isDirectory()) {
        for (const child of await io.readdir(source)) await collect(path.posix.join(name,child));
      } else sources.push({name,source});
    }
    for (const name of entries) await collect(name);
    review = await require('./cs2-environment.cjs').planInstall({root,sources,obsolete,preserveBot,installingDemo,io});
    if (confirmPlan) {
      if (!await confirmPlan(review.plan) || review.plan.conflicts.length) {
        await cleanup(stage);
        return { cancelled: true };
      }
      await review.verify();
    }
    await io.mkdir(rollback); await record();
    for (const relative of review.plan.retire) await moveOld(relative);
    journal.phase = 'installing'; await record();
    for (const name of entries) await copyTree(path.join(stage, name), name);
    if (entries === INSTALL_ENTRIES) {
      for (const relative of journal.moved) {
        const normalized = relative.replaceAll('\\', '/');
        if (normalized !== 'gameinfo.gi' && !/^cfg\/gamemode_[a-z0-9_-]+\.cfg$/i.test(normalized)) continue;
        const saved = path.join(originalFilesRoot, relative);
        await assertAncestors(saved);
        let previousSnapshot = null;
        if (await exists(saved, io)) {
          const info = await io.lstat(saved);
          if (!info.isFile()) throw new Error(`原始游戏文件备份结构异常：${relative}`);
          previousSnapshot = await io.readFile(saved);
          const hashes = knownBotHashes.get(normalized.toLowerCase());
          if (!hashes?.has(crypto.createHash('sha256').update(previousSnapshot).digest('hex'))) continue;
        }
        const original = path.join(rollback, relative);
        if (!await exists(original, io)) continue;
        const originalData = await io.readFile(original);
        if (previousSnapshot?.equals(originalData)) continue;
        await io.mkdir(path.dirname(saved), { recursive: true });
        capturedOriginalFiles.set(relative, previousSnapshot);
        await retryBusy(() => io.copyFile(original, saved));
      }
    }
    journal.phase = 'committed'; await record();
  } catch (cause) {
    const failures = [];
    for (const relative of [...journal.installed].reverse()) {
      try { await retryBusy(() => io.rm(path.join(root, relative), { force: true })); } catch { failures.push(relative); }
    }
    for (const relative of [...journal.created].reverse()) await io.rmdir(path.join(root, relative)).catch(() => {});
    for (const relative of [...journal.moved].reverse()) {
      try { await io.mkdir(path.dirname(path.join(root, relative)), { recursive: true }); await retryBusy(() => io.rename(path.join(rollback, relative), path.join(root, relative))); }
      catch { failures.push(relative); }
    }
    for (const [relative, previousSnapshot] of capturedOriginalFiles) {
      try {
        if (previousSnapshot) await io.writeFile(path.join(originalFilesRoot, relative), previousSnapshot);
        else await io.rm(path.join(originalFilesRoot, relative), { force: true });
      } catch { failures.push(path.join('.rain-alley-bot-originals', relative)); }
    }
    if (capturedOriginalFiles.size && !originalFilesRootExisted) await io.rm(originalFilesRoot, { recursive: true, force: true }).catch(() => {});
    const pendingStage = await cleanup(stage);
    // Never delete a backup that failed to restore. This also applies when the
    // player declined persistent backups: their original files take precedence.
    if (failures.length) {
      journal.phase = 'recovery-needed'; journal.failures = failures; await record().catch(() => {});
      throw new Error(`安装未完成，部分文件仍被占用。原文件与恢复记录已保留在：${rollback}。请关闭 CS2 和 Panel 后重试。`);
    }
    await cleanup(rollback);
    const detail = ['EBUSY', 'EPERM', 'EACCES'].includes(cause.code) ? '文件正在被占用，请关闭 CS2 和 Panel，等待安全软件扫描结束后重试。' : cause.message;
    throw new Error(`安装未完成，已恢复原文件。${detail}${pendingStage ? ` 临时目录待清理：${pendingStage}` : ''}`);
  }
  // Cleanup is outside the transaction. Locked staging DLLs do not undo success.
  const cleanupPending = [await cleanup(stage)];
  if (!keepBackup) cleanupPending.push(await cleanup(rollback));
  return { installed: true, directory: root, backup: keepBackup ? rollback : null, cleanupPending: cleanupPending.filter(Boolean) };
}
module.exports = { installOfficialPayload, INSTALL_ENTRIES, extractArchive };
