// Local source preview only. Never initializes Git, commits, creates a remote, or uploads.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[^0-9]/g, '');
const out = path.join(root, 'release', 'opensource-preview-' + stamp);
const files = ['.gitattributes', '.gitignore', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md', 'package.json', 'package-lock.json', 'start.cjs', 'cloudflare-config.json', 'installer.template.nsi', '设计规范.md', '功能模块规范.md'];
const dirs = ['src', 'assets', 'design-system', 'docs', 'skills/cs2-workshop-tools'];
const excludedTools = new Set(['install-local-cs2.cjs', 'prepare-developer.cjs', 'verify-deployment.cjs', 'packaged-root-check.cjs']);
const excludedGeneratedDirectories = new Set(['.git', 'node_modules', 'bin', 'obj', '.vs', 'coverage', 'dist', 'dist_electron']);
const excludedDocumentation = /(?:交付报告|发布报告|夸克更新发布说明)/;
const binaryExtensions = new Set(['.ai', '.bmp', '.dll', '.exe', '.icns', '.ico', '.jpg', '.jpeg', '.pdf', '.png', '.webp', '.woff2', '.zip']);
function normalizeSourceFile(name, data) {
  if (name.startsWith('skills/cs2-workshop-tools/') || binaryExtensions.has(path.extname(name).toLowerCase()) || data.includes(0)) return data;
  return Buffer.from(data.toString('utf8').replace(/\r\n?/g, '\n'), 'utf8');
}
function walk(relative) {
  for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Source preview refuses links: ' + name);
    if (entry.isDirectory()) {
      if (excludedGeneratedDirectories.has(entry.name) || entry.name === '.husky') continue;
      walk(name);
    } else if (!(name.startsWith('docs/') && excludedDocumentation.test(entry.name))) {
      files.push(name);
    }
  }
}
for (const dir of dirs) walk(dir);
walk('vendor/BiliDesk');
walk('vendor/XCMusic');
for (const entry of fs.readdirSync(path.join(root, 'tools'))) if (!excludedTools.has(entry)) files.push('tools/' + entry);
for (const file of ['package.json', 'package-lock.json', 'README.md', 'cloudflare.config.ts', 'vite.config.ts']) files.push('cloudflare/auth-api/' + file);
walk('cloudflare/auth-api/src'); walk('cloudflare/auth-api/migrations');
const suspicious = [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, /gh[pousr]_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{40,}/, /AKIA[0-9A-Z]{16}/];
const demo = require('../src/demo-payload-manifest.json');
const mapRotation = require('../src/map-rotation-payload-manifest.json');
const demoAssets = new Map([
  [`assets/plugins/${demo.archiveName}`, demo.archiveSha256],
]);
const mapRotationDll = mapRotation.files.find(item => item.path.toLowerCase().endsWith('.dll'));
if (!mapRotationDll) throw new Error('MapRotation manifest is missing its DLL entry.');
const mapRotationAssets = new Map([
  ['assets/plugins/map-rotation/MapRotation.dll', mapRotationDll.sha256],
]);
const manifest = [];
for (const name of files) {
  if (isDemoDownloadOnlyAsset(name) || isGameRuntimeDownloadOnlyAsset(name) || name === 'assets/WorkshopUpdate.exe') continue;
  if (Object.values(require('../src/external-resources.json')).some(resource => resource.localPath === name)) continue;
  const full = path.join(root, name);
  if (fs.lstatSync(full).isSymbolicLink() || !fs.statSync(full).isFile()) throw new Error('Unexpected file: ' + name);
  const data = normalizeSourceFile(name, fs.readFileSync(full));
  if (suspicious.some(pattern => pattern.test(data.toString('utf8')))) throw new Error('Possible secret: ' + name);
  const inventory = require('../src/inventory-releases.cjs');
  const bundledInventory = name === `assets/plugins/${inventory.archiveName}` && crypto.createHash('sha256').update(data).digest('hex') === inventory.current.archiveSha256;
  const bundledRuntime = name === 'assets/plugins/cs2-shared-runtime.zip' && crypto.createHash('sha256').update(data).digest('hex') === require('../src/shared-runtime-manifest.json').archiveSha256;
  const runtimeOverlay = require('../src/runtime-overlay-manifest.json');
  const bundledOverlay = name === `assets/plugins/${runtimeOverlay.archiveName}` && crypto.createHash('sha256').update(data).digest('hex') === runtimeOverlay.archiveSha256;
  const bundledDemo = demoAssets.has(name) && crypto.createHash('sha256').update(data).digest('hex') === demoAssets.get(name);
  const bundledMapRotation = mapRotationAssets.has(name) && crypto.createHash('sha256').update(data).digest('hex') === mapRotationAssets.get(name);
  const biliManifest = require('../src/bilidesk-payload-manifest.json');
  const bundledBiliDesk = (name === 'assets/clients/BiliDesk-win-x64.zip' && crypto.createHash('sha256').update(data).digest('hex') === biliManifest.archiveSha256) || (name === 'assets/clients/BiliDesk-1.6.2-source.zip' && crypto.createHash('sha256').update(data).digest('hex') === biliManifest.sourceSha256);
  const xcmManifest = require('../src/xcmusic-payload-manifest.json');
  const bundledXCMusic = (name === 'assets/clients/XCMusic-win-x64.zip' && crypto.createHash('sha256').update(data).digest('hex') === xcmManifest.archiveSha256) || (name === 'assets/clients/XCMusic-0.3.1-source.zip' && crypto.createHash('sha256').update(data).digest('hex') === xcmManifest.sourceSha256);
  const bundledSkill = name === 'src/skill-package/cs2-workshop-tools.zip' && crypto.createHash('sha256').update(data).digest('hex') === require('../src/skill-package/manifest.json').sha256;
  if (!bundledSkill && !bundledOverlay && !bundledXCMusic && !bundledBiliDesk && !bundledDemo && !bundledMapRotation && !bundledInventory && !bundledRuntime && ['.exe', '.dll', '.zip', '.vpk', '.db', '.sqlite', '.enc', '.pem', '.key'].includes(path.extname(name).toLowerCase())) throw new Error('Private or external binary file: ' + name);
  manifest.push({ path: name, bytes: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') });
}

function isDemoDownloadOnlyAsset(name) {
  return name.startsWith('assets/plugins/demotracer-source/')
    || name.startsWith('assets/plugins/demotracer-desktop/')
    || /^assets\/plugins\/demotracer-gui-.*\.exe$/i.test(name)
    || name === 'assets/plugins/demotracer-css-v1.7.1.zip';
}

function isGameRuntimeDownloadOnlyAsset(name) {
  return name.startsWith('assets/plugins/black-myth-wukong/');
}
fs.mkdirSync(out, { recursive: true });
for (const item of manifest) {
  const target = path.join(out, item.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, normalizeSourceFile(item.path, fs.readFileSync(path.join(root, item.path))));
}
// The checked-in installer is machine-specific; regenerate it from the template.
const template = fs.readFileSync(path.join(root, 'installer.template.nsi'), 'utf8');
// A portable repository must not commit the generated absolute-path installer.
const portableInstaller = template.replaceAll('@APP_BUILD_DIR@', 'release\\win-unpacked').replaceAll('@README_PATH@', 'README.md').replace(/\r\n?/g, '\n');
fs.writeFileSync(path.join(out, 'installer.nsi'), portableInstaller);
const installer = fs.readFileSync(path.join(out, 'installer.nsi'));
manifest.push({ path: 'installer.nsi', bytes: installer.length, sha256: crypto.createHash('sha256').update(installer).digest('hex') });
fs.writeFileSync(path.join(out, 'SOURCE_MANIFEST.json'), JSON.stringify({ preparedAt: new Date().toISOString(), uploaded: false, files: manifest }, null, 2));
console.log(JSON.stringify({ directory: out, files: manifest.length, secretPatterns: suspicious.length, uploaded: false }));
