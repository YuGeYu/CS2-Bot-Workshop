const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Arch } = require('builder-util');
const { build, DIR_TARGET, Platform } = require('electron-builder');

const root = path.resolve(__dirname, '..');
const { version } = require('../package.json');
if (version !== '1.0.4') throw new Error(`先行版1要求 package.json 版本为 1.0.4，当前为 ${version}。`);

const output = path.join(root, 'release', 'CS2人机工坊-Setup-1.0.4-先行版1.exe');
const checksumFile = `${output}.sha256`;
if (fs.existsSync(output) || fs.existsSync(checksumFile)) throw new Error('先行版1的输出路径已存在。为保护已有产物，构建已停止。');

async function main() {
  const attempt = new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
  const stage = path.join(root, 'release', `.internal-test-1.0.4-first1-${attempt}`);
  const appDir = path.join(stage, 'win-unpacked');
  const stagedInstaller = path.join(stage, path.basename(output));
  if (fs.existsSync(stage)) throw new Error('先行版1临时构建目录已存在，构建已停止。');

  const check = spawnSync(process.execPath, [path.join(root, 'tools', 'check-resource-policy.cjs')], {
    cwd: root, encoding: 'utf8', stdio: 'inherit', windowsHide: true,
  });
  if (check.status !== 0) throw new Error('资源策略检查失败，未开始打包。');

  fs.mkdirSync(stage, { recursive: false });
  await build({
    projectDir: root,
    targets: Platform.WINDOWS.createTarget(DIR_TARGET, Arch.x64),
    config: { directories: { output: stage } },
  });

  if (!fs.existsSync(path.join(appDir, 'CS2人机工坊.exe')) || !fs.existsSync(path.join(appDir, 'resources', 'app.asar'))) {
    throw new Error('Electron 应用目录构建不完整，未编译 NSIS 安装程序。');
  }

  const cacheRoot = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
  const cachedNsis = fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot).flatMap(name => {
    if (!name.startsWith('nsis-3.0.4.1')) return [];
    const full = path.join(cacheRoot, name);
    return fs.readdirSync(full, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(full, entry.name, 'Bin', 'makensis.exe'));
  }).find(fs.existsSync) : null;
  const nsis = cachedNsis || [
    'C:/Program Files (x86)/NSIS/Bin/makensis.exe',
    'C:/Program Files/NSIS/Bin/makensis.exe',
  ].find(fs.existsSync);
  if (!nsis) throw new Error('找不到 NSIS 编译器，Electron 应用目录已保留供诊断。');

  const escapeNsi = value => value.replaceAll('\\', '\\\\');
  const replacements = {
    '@OUT_FILE@': escapeNsi(stagedInstaller),
    '@VERSION@': version,
    '@ICON@': escapeNsi(path.join(root, 'assets', 'rain-alley.ico')),
    '@HEADER@': escapeNsi(path.join(root, 'assets', 'installer-header.bmp')),
    '@SIDEBAR@': escapeNsi(path.join(root, 'assets', 'installer-sidebar.bmp')),
    '@APP_DIR@': escapeNsi(appDir),
    '@README@': escapeNsi(path.join(root, 'README.md')),
  };
  let script = fs.readFileSync(path.join(root, 'tools', 'direct-installer.nsi'), 'utf8');
  for (const [key, value] of Object.entries(replacements)) script = script.replaceAll(key, value);
  const scriptFile = path.join(stage, 'direct-installer.nsi');
  fs.writeFileSync(scriptFile, script, 'utf8');

  const result = spawnSync(nsis, ['-INPUTCHARSET', 'UTF8', scriptFile], {
    cwd: root, encoding: 'utf8', stdio: 'inherit', windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`NSIS 构建失败，退出码 ${result.status ?? 'unknown'}。`);
  if (!fs.existsSync(stagedInstaller) || fs.statSync(stagedInstaller).size < 1_000_000) {
    throw new Error('安装程序未生成或文件大小异常。');
  }

  fs.copyFileSync(stagedInstaller, output, fs.constants.COPYFILE_EXCL);
  const digest = crypto.createHash('sha256').update(fs.readFileSync(output)).digest('hex');
  fs.writeFileSync(checksumFile, `${digest}  ${path.basename(output)}\n`, { encoding: 'utf8', flag: 'wx' });
  fs.rmSync(stage, { recursive: true, force: true });
  console.log(`玩家内部测试安装程序已生成：${output}`);
  console.log(`SHA-256：${digest}`);
}

main().catch(cause => {
  console.error(cause.stack || cause.message);
  process.exitCode = 1;
});
