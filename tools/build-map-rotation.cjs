const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const project = path.join(root, 'src/vendor/MapRotation/MapRotation.csproj');
const build = path.join(root, 'src/vendor/MapRotation/bin/Release/net10.0');
const output = path.join(root, 'assets/plugins/map-rotation');
const files = [
  ['addons/counterstrikesharp/plugins/MapRotation/MapRotation.dll', path.join(build, 'MapRotation.dll')],
  ['addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json', path.join(root, 'src/vendor/MapRotation/MapRotation.json')],
];

const result = spawnSync('dotnet', ['build', project, '-c', 'Release', '--nologo', '--no-incremental'], { stdio: 'inherit', windowsHide: true });
if (result.status !== 0) throw new Error('MapRotation 编译失败。');
fs.mkdirSync(output, { recursive: true });
const manifestFiles = files.map(([relativePath, source]) => {
  if (!fs.existsSync(source)) throw new Error('缺少编译资源：' + path.basename(source));
  const destination = path.join(output, path.basename(source));
  const data = fs.readFileSync(source);
  fs.writeFileSync(destination, source.endsWith('.json') ? data.toString('utf8').replace(/\r\n?/g, '\n') : data);
  return { path: relativePath, sha256: crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex') };
});
fs.writeFileSync(path.join(root, 'src/map-rotation-payload-manifest.json'), JSON.stringify({
  version: '2.0.1',
  upstreamCommit: 'f1b0cc450ecb5d3479def51cb2c4f3e0e98f60bb',
  files: manifestFiles,
}, null, 2) + '\n');
console.log('MapRotation DLL built and payload manifest updated.');
