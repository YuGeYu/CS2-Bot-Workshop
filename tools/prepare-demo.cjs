// Verify the small upstream Playback bundle and refresh the install manifest.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'assets/plugins');
const version = '1.7.2';
const archiveName = `demotracer-css-v${version}.zip`;
const archiveSha256 = '7529d4a9302a8de4f5809f8ccf5c3455ae4e74912ad189ef47c0764bb65baac4';
const archiveBytes = 2958440;
const guiSha256 = 'd9c14c6312ab00e7a0245e6201901489b630d94095785bbb9ed1062e1fe872de';
const guiBytes = 13278631;
const guiReleaseUrl = `https://github.com/unicbm/demotracer/releases/tag/v${version}`;
const sourceUrl = `https://github.com/unicbm/demotracer/tree/v${version}`;
const archive = path.join(assets, archiveName);
const manifestPath = path.join(root, 'src/demo-payload-manifest.json');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (!fs.existsSync(archive) || fs.statSync(archive).size !== archiveBytes || hash(archive) !== archiveSha256) {
  throw new Error(`缺少或校验失败：${archiveName}。请从官方 v${version} GitHub Release 重新取得 Playback ZIP。`);
}

const work = fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'prepare-demo-'));
try {
  const unpacked = path.join(work, `demotracer-css-v${version}`);
  fs.mkdirSync(unpacked);
  execFileSync('tar.exe', ['-xf', archive, '-C', work], { windowsHide: true });

  const files = [];
  walk(unpacked, files);
  const receiptPath = 'addons/demotracer-install.v1.json';
  const receipt = JSON.parse(fs.readFileSync(path.join(unpacked, receiptPath), 'utf8'));
  const upstream = new Map(receipt.files.map(item => [item.path, item.sha256]));
  if (receipt.bundle_version !== version || upstream.size !== receipt.files.length || files.length !== upstream.size + 1) {
    throw new Error('Upstream Playback receipt coverage mismatch.');
  }
  for (const item of files) {
    if (item.path !== receiptPath && upstream.get(item.path) !== item.sha256) {
      throw new Error('Upstream Playback receipt mismatch: ' + item.path);
    }
  }

  const manifestPathValue = {
    version,
    archiveName,
    archiveSha256,
    archiveBytes,
    guiInstallerName: `demotracer-gui-v${version}.exe`,
    guiSha256,
    guiBytes,
    guiReleaseUrl,
    sourceUrl,
    files,
  };
  updateLegacyManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  fs.writeFileSync(manifestPath, JSON.stringify(manifestPathValue, null, 2) + '\n');
  if (process.argv.includes('--rebuild-runtime')) rebuildRuntime();
  console.log(JSON.stringify({ version, archiveBytes, guiBytes, files: files.length, guiBundled: false }));
} finally {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function walk(directory, files, prefix = '') {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = path.posix.join(prefix, item.name);
    const full = path.join(directory, item.name);
    if (item.isDirectory()) walk(full, files, relative);
    else if (item.isFile()) files.push({ path: relative, sha256: hash(full) });
    else throw new Error('Unexpected item: ' + relative);
  }
}

function updateLegacyManifest(previous) {
  const historyPath = path.join(root, 'src/demo-legacy-payload-manifest.json');
  const history = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
  const oldReleases = history.releases || [history];
  if (previous.version !== version && previous.files && !oldReleases.some(release => release.version === previous.version)) {
    oldReleases.unshift({
      version: previous.version,
      archiveSha256: previous.archiveSha256,
      guiSha256: previous.guiSha256,
      files: previous.files,
    });
  }
  const historicalFiles = new Map();
  for (const release of oldReleases) {
    for (const item of release.files || []) historicalFiles.set(`${item.path.toLowerCase()}|${item.sha256.toLowerCase()}`, item);
  }
  fs.writeFileSync(historyPath, JSON.stringify({ version: 'historical', releases: oldReleases, files: [...historicalFiles.values()] }, null, 2) + '\n');
}

function rebuildRuntime() {
  // Rebuilding Playback must never silently roll the bundled Metamod back.
  const pin=require('../src/runtime-overlay-manifest.json');
  const mm=process.env.CS2_METAMOD_ARCHIVE;
  if(!mm||hash(mm)!==pin.metamodSha256)throw Error('Set CS2_METAMOD_ARCHIVE to '+pin.metamodSource);
  const runtimeOverlayVersion = '1.0.381';
  const { shared } = require('../src/cs2-ownership.cjs');
  const current = require('../src/cs2-payload-manifest.json');
  const previous = new Map(require('../src/shared-runtime-manifest.json').files.map(item => [item.path, item.sha256]));
  const changed = current.files.filter(item => shared(item.path) && previous.get(item.path) !== item.sha256);
  const overlay = path.join(work, 'runtime-overlay');
  fs.mkdirSync(overlay, { recursive: true });
  const botArchive = path.resolve(process.env.CS2_BOT_IMPROVER_ARCHIVE || 'E:/dow/CS2BotImprover (2).zip');
  execFileSync('tar.exe', ['-xf', botArchive, '-C', overlay, ...changed.map(item => item.path)], { windowsHide: true });
  for (const item of changed) if (hash(path.join(overlay, item.path)) !== item.sha256) throw new Error('Runtime mismatch');
  const loaders=changed.filter(i=>i.path.startsWith('addons/metamod/'));
  execFileSync('tar.exe',['-xf',path.resolve(mm),'-C',overlay,...loaders.map(i=>i.path)],{windowsHide:true});
  for(const i of loaders)i.sha256=hash(path.join(overlay,i.path));
  const archiveName = `cs2-runtime-${runtimeOverlayVersion}-overlay.zip`;
  const zip = path.join(assets, archiveName);
  execFileSync('tar.exe', ['-a', '-cf', zip, '-C', overlay, 'addons'], { windowsHide: true });
  if (fs.statSync(zip).size > 50_000_000) throw new Error('Runtime overlay exceeds resource policy');
  fs.writeFileSync(path.join(root, 'src/runtime-overlay-manifest.json'), JSON.stringify({
    metamod:pin.metamod,metamodSource:pin.metamodSource,metamodSha256:pin.metamodSha256,
    version: `CSS ${runtimeOverlayVersion}`,
    archiveName,
    archiveSha256: hash(zip),
    archiveBytes: fs.statSync(zip).size,
    sourceArchiveSha256: current.archiveSha256,
    files: changed,
  }, null, 2) + '\n');
  console.log(JSON.stringify({ overlayFiles: changed.length, overlayBytes: fs.statSync(zip).size }));
}
