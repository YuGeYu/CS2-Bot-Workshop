const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const { version } = require('../package.json');
if (!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(version)) throw new Error('正式安装包必须使用三段数字版本号。');
const prereleaseMatch = /^--(preview|early-access)-number=([1-9]\d{0,2})$/.exec(process.argv[2] || '');
if (process.argv.length > 3 || (process.argv.length > 2 && !prereleaseMatch)) throw new Error('先行包参数无效，请使用 --preview-number=1 或 --early-access-number=1。');
const prereleaseSuffix = prereleaseMatch
  ? `-${prereleaseMatch[1] === 'early-access' ? '先行版' : '预览版'}${prereleaseMatch[2]}`
  : '';
const cacheRoot = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
const cachedNsis = fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot).flatMap((name) => {
  if (!name.startsWith('nsis-3.0.4.1')) return [];
  const full = path.join(cacheRoot, name);
  return fs.readdirSync(full, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(full, entry.name, 'Bin', 'makensis.exe'));
}).find(fs.existsSync) : null;
const nsis = cachedNsis || ['C:/Program Files (x86)/NSIS/Bin/makensis.exe', 'C:/Program Files/NSIS/Bin/makensis.exe'].find(fs.existsSync);
if (!nsis) throw new Error('找不到 NSIS 编译器。');
const appDir = path.join(root, 'release', 'win-unpacked');
const guard = path.join(root, 'release', 'InstallerGuard.exe');
require('node:child_process').execFileSync(
  path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  ['/nologo', '/target:winexe', '/platform:x64', '/codepage:65001', '/optimize+', '/out:' + guard, path.join(__dirname, 'InstallerGuard.cs')],
  { windowsHide: true, stdio: 'inherit' }
);
if (!fs.existsSync(path.join(appDir, 'CS2人机工坊.exe')) || !fs.existsSync(path.join(appDir, 'resources', 'app.asar'))) throw new Error('Electron 应用目录不完整。');
const esc = (value) => value.replaceAll('\\', '\\\\');
const output = path.join(root, 'release', `CS2人机工坊-Setup-${version}${prereleaseSuffix}.exe`);
const replacements = {
  '@GUARD@': esc(guard),
  '@OUT_FILE@': esc(output), '@VERSION@': version + prereleaseSuffix.replace('-先行版','-ea.').replace('-预览版','-preview.'), '@ICON@': esc(path.join(root, 'assets', 'rain-alley.ico')),
  '@HEADER@': esc(path.join(root, 'assets', 'installer-header.bmp')), '@SIDEBAR@': esc(path.join(root, 'assets', 'installer-sidebar.bmp')),
  '@APP_DIR@': esc(appDir), '@README@': esc(path.join(root, 'README.md'))
};
let script = fs.readFileSync(path.join(root, 'tools', 'direct-installer.nsi'), 'utf8');
for (const [key, value] of Object.entries(replacements)) script = script.replaceAll(key, value);
const scriptFile = path.join(root, 'release', 'direct-installer.nsi');
fs.writeFileSync(scriptFile, script, 'utf8');
const result = spawnSync(nsis, ['-INPUTCHARSET', 'UTF8', scriptFile], { cwd: root, encoding: 'utf8', stdio: 'inherit', windowsHide: true });
if (result.status !== 0) process.exit(result.status || 1);
fs.rmSync(`${output}.blockmap`, { force: true });
console.log('Direct NSIS installer created.');
