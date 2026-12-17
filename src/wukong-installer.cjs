const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const manifest = require('./wukong-payload-manifest.json');

const payloadRoot = path.join(__dirname, '..', 'assets', 'plugins', 'black-myth-wukong', 'b1');
const gameRelativeRoot = 'b1';
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const timestamp = () => new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');

function resolveInside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\')) throw new Error('MOD 文件清单包含无效路径。');
  const segments = relative.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) throw new Error('MOD 文件清单包含越界路径。');
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error('目标路径超出游戏目录。');
  return target;
}

async function assertNoLinks(root, target, io = fs) {
  let current = root;
  const relative = path.relative(root, target);
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      const info = await io.lstat(current);
      if (info.isSymbolicLink()) throw new Error('检测到目录链接或符号链接，为保护游戏文件已停止操作。');
    } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
  }
}

async function validateGameRoot(input) {
  if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('请选择黑神话：悟空游戏根目录。');
  const root = path.resolve(input);
  const info = await fs.stat(root).catch(() => null);
  if (!info?.isDirectory() || !(await fs.stat(path.join(root, 'b1.exe')).catch(() => null))?.isFile() || !(await fs.stat(path.join(root, 'b1', 'Binaries', 'Win64')).catch(() => null))?.isDirectory()) {
    throw new Error('游戏目录无效。请选择同时包含 b1.exe 和 b1\\Binaries\\Win64 的游戏根目录。');
  }
  return root;
}

async function validatePayload(io = fs) {
  const sourceFiles = await io.readdir(payloadRoot, { recursive: true, withFileTypes: true });
  const actualFiles = new Set();
  for (const entry of sourceFiles) {
    if (entry.isSymbolicLink()) throw new Error('随应用附带的 MOD 资源包含链接，已停止安装。');
    if (entry.isFile()) actualFiles.add(path.relative(payloadRoot, path.join(entry.parentPath || entry.path, entry.name)).split(path.sep).join('/'));
  }
  const expected = new Set(manifest.files.map(item => item.path));
  if (actualFiles.size !== expected.size || [...actualFiles].some(item => !expected.has(item))) throw new Error('随应用附带的 MOD 文件与清单不一致。');
  const validated = [];
  for (const item of manifest.files) {
    const source = resolveInside(payloadRoot, item.path);
    const data = await io.readFile(source);
    if (hash(data) !== item.sha256) throw new Error(`MOD 文件校验失败：${item.path}`);
    validated.push({ ...item, source });
  }
  return validated;
}

async function status(rootInput) {
  const root = await validateGameRoot(rootInput);
  const base = path.join(root, gameRelativeRoot);
  const details = [];
  for (const relative of manifest.managedDirectories) {
    const full = resolveInside(base, relative.replaceAll('\\', '/').replace(/^b1\//, ''));
    const info = await fs.lstat(full).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
    if (info?.isSymbolicLink()) throw new Error('MOD 目录是链接，已停止状态检查。');
    details.push({ path: relative, present: Boolean(info?.isDirectory()), files: info?.isDirectory() ? (await fs.readdir(full)).filter(name => name.endsWith('.dll')).length : 0 });
  }
  const installed = details.every(item => item.present);
  let verifiedFiles = 0;
  if (installed) {
    for (const item of manifest.files) {
      const target = resolveInside(base, item.path);
      await assertNoLinks(base, target);
      const data = await fs.readFile(target).catch(() => null);
      if (data && hash(data) === item.sha256) verifiedFiles++;
    }
  }
  return { root, installed, verifiedFiles, totalFiles: manifest.files.length, healthy: installed && verifiedFiles === manifest.files.length, loaderPresent: await fs.stat(path.join(base, 'Binaries', 'Win64', 'CSharpLoader')).then(info => info.isDirectory()).catch(() => false), modules: details };
}

async function install(rootInput, { io = fs, now = timestamp } = {}) {
  const root = await validateGameRoot(rootInput);
  const files = await validatePayload(io);
  const gameB1 = path.join(root, 'b1');
  const backup = path.join(root, `.rain-alley-wukong-install-${now()}`);
  const movedModules = [];
  const changedFiles = [];
  const savedFiles = [];
  await io.mkdir(backup, { recursive: false });
  try {
    for (const relative of manifest.managedDirectories) {
      const target = resolveInside(gameB1, relative.replace(/^b1\//, ''));
      await assertNoLinks(gameB1, target, io);
      const info = await io.lstat(target).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
      if (info) {
        if (!info.isDirectory()) throw new Error(`MOD 目标不是目录：${relative}`);
        const saved = resolveInside(backup, relative);
        await io.mkdir(path.dirname(saved), { recursive: true });
        await io.rename(target, saved);
        movedModules.push({ target, saved });
      }
    }
    for (const item of files) {
      const target = resolveInside(gameB1, item.path);
      await assertNoLinks(gameB1, target, io);
      const existing = await io.readFile(target).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
      if (existing && hash(existing) === item.sha256) continue;
      if (existing) {
        const saved = resolveInside(backup, item.path);
        await io.mkdir(path.dirname(saved), { recursive: true });
        await io.copyFile(target, saved);
        savedFiles.push({ target, saved });
      }
      await io.mkdir(path.dirname(target), { recursive: true });
      changedFiles.push(target);
      await io.copyFile(item.source, target);
    }
    for (const item of files) {
      const target = resolveInside(gameB1, item.path);
      if (hash(await io.readFile(target)) !== item.sha256) throw new Error(`安装后校验失败：${item.path}`);
    }
    return { installed: true, verifiedFiles: files.length, changedFiles: changedFiles.length, backup };
  } catch (cause) {
    for (const target of changedFiles.reverse()) await io.rm(target, { force: true }).catch(() => {});
    for (const item of savedFiles.reverse()) {
      await io.mkdir(path.dirname(item.target), { recursive: true }).catch(() => {});
      await io.copyFile(item.saved, item.target).catch(() => {});
    }
    for (const item of movedModules.reverse()) {
      await io.rm(item.target, { recursive: true, force: true }).catch(() => {});
      await io.mkdir(path.dirname(item.target), { recursive: true }).catch(() => {});
      await io.rename(item.saved, item.target).catch(() => {});
    }
    throw new Error(`安装失败，已尝试恢复原文件。备份记录：${backup}。${cause.message}`);
  }
}

async function inspectUninstall(rootInput, io = fs) {
  const root = await validateGameRoot(rootInput);
  const gameB1 = path.join(root, 'b1');
  const modules = [];
  for (const relative of manifest.managedDirectories) {
    const target = resolveInside(gameB1, relative.replace(/^b1\//, ''));
    await assertNoLinks(gameB1, target, io);
    const info = await io.lstat(target).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; });
    if (!info) continue;
    if (!info.isDirectory()) throw new Error(`MOD 目标不是目录：${relative}`);
    const files = [];
    for (const entry of await io.readdir(target, { recursive: true, withFileTypes: true })) {
      const full = path.join(entry.parentPath || target, entry.name);
      if (entry.isSymbolicLink()) throw new Error('MOD 目录中包含链接，已停止卸载。');
      if (entry.isFile()) files.push({ path: path.relative(gameB1, full).split(path.sep).join('/'), sha256: hash(await io.readFile(full)) });
    }
    modules.push({ relative, target, files: files.sort((left, right) => left.path.localeCompare(right.path)) });
  }
  const fingerprint = hash(JSON.stringify(modules.map(({ relative, files }) => ({ relative, files }))));
  return { root, modules, files: modules.flatMap(item => item.files.map(file => file.path)), fingerprint };
}

async function uninstall(rootInput, { fingerprint, io = fs, now = timestamp } = {}) {
  const plan = await inspectUninstall(rootInput, io);
  if (!fingerprint || fingerprint !== plan.fingerprint) throw new Error('MOD 文件在确认后发生变化，请重新扫描。');
  if (!plan.modules.length) return { removed: 0, backup: null };
  const gameB1 = path.join(plan.root, 'b1');
  const backup = path.join(plan.root, `.rain-alley-wukong-uninstall-${now()}`);
  const moved = [];
  await io.mkdir(backup, { recursive: false });
  try {
    for (const item of plan.modules) {
      for (const file of item.files) {
        const current = await io.readFile(resolveInside(gameB1, file.path)).catch(() => null);
        if (!current || hash(current) !== file.sha256) throw new Error('MOD 文件在确认后发生变化，请重新扫描。');
      }
      const saved = resolveInside(backup, item.relative);
      await io.mkdir(path.dirname(saved), { recursive: true });
      await io.rename(item.target, saved);
      moved.push({ target: item.target, saved });
    }
    return { removed: plan.files.length, backup };
  } catch (cause) {
    for (const item of moved.reverse()) {
      await io.mkdir(path.dirname(item.target), { recursive: true }).catch(() => {});
      await io.rename(item.saved, item.target).catch(() => {});
    }
    throw new Error(`卸载未完成，已尝试恢复 MOD 文件。恢复记录：${backup}。${cause.message}`);
  }
}

module.exports = { manifest, payloadRoot, validateGameRoot, validatePayload, status, install, inspectUninstall, uninstall };
