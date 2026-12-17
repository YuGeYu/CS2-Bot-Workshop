// Import the unmodified MIT-licensed upstream release and its license.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const root = path.resolve(__dirname, '..');
const releaseDir = path.resolve(process.env.INVENTORY_RELEASE_DIR || 'E:/dow');
const version = '3.8.4';
const archiveName = `InventorySimulator-v${version}.zip`;
const sourceDir = `cs2-css-inventory-simulator-${version}`;
const archive = path.join(releaseDir, archiveName);
const source = path.join(releaseDir, `${sourceDir}.zip`);
const archiveSha256 = '3529cf1d032d710e051a5cd21afbaed436d3eb6aee47dd1d0dbaa5dca30c10ca';
const sourceSha256 = '162e89552eb0c00a812029eb53ff68aaa2b76c9dca4d5276701fb8368b8c1581';
const archiveBytes = fs.statSync(archive).size;
if (archiveBytes > 50_000_000) throw new Error('Inventory archive exceeds resource policy');
if (hash(archive) !== archiveSha256 || hash(source) !== sourceSha256) throw new Error('Upstream release changed');
const work = fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'prepare-inventory-'));
try {
  const payload = path.join(work, 'payload');
  fs.mkdirSync(payload);
  execFileSync('tar.exe', ['-xf', archive, '-C', payload], { windowsHide: true });
  execFileSync('tar.exe', ['-xf', source, '-C', work, `${sourceDir}/License.txt`], { windowsHide: true });
  const files = [];
  function walk(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = path.posix.join(prefix, entry.name), full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.isFile()) files.push({ path: rel, sha256: hash(full) });
      else throw new Error('Unexpected archive entry: ' + rel);
    }
  }
  walk(payload);
  const expected = require('../src/inventory-3.8.2-payload-manifest.json').files.map(item => item.path).sort();
  if (JSON.stringify(files.map(item => item.path).sort()) !== JSON.stringify(expected)) throw new Error('Inventory archive layout changed');
  const assets = path.join(root, 'assets/plugins');
  fs.copyFileSync(archive, path.join(assets, archiveName));
  fs.copyFileSync(path.join(work, sourceDir, 'License.txt'), path.join(assets, 'InventorySimulator-LICENSE.txt'));
  fs.writeFileSync(path.join(root, 'src/inventory-payload-manifest.json'), JSON.stringify({ version, archiveSha256, archiveBytes, sourceSha256, sourceUrl: `https://github.com/ianlucas/cs2-css-inventory-simulator/tree/${version}`, files }, null, 2) + '\n');
  console.log(JSON.stringify({ version, files: files.length, archiveBytes }));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
