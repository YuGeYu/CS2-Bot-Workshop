const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const limit = 50_000_000;
function check() {
  const resources = require('../src/external-resources.json');
  const files = require('../package.json').build.files;
  const excluded = new Set(files.filter(item => typeof item === 'string' && item.startsWith('!')).map(item => item.slice(1)));
  const registered = new Map(Object.values(resources).map(resource => [resource.localPath, resource]));
  for (const resource of registered.values()) {
    if (!excluded.has(resource.localPath)) throw new Error('大资源必须排除出安装包：' + resource.localPath);
    const url = new URL(resource.quarkUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'pan.quark.cn' || !/^\/s\/[a-z0-9]+$/i.test(url.pathname)) throw new Error('缺少有效夸克分享：' + resource.localPath);
    const local = path.join(root, resource.localPath);
    if (fs.existsSync(local) && (fs.statSync(local).size !== resource.bytes || require('node:crypto').createHash('sha256').update(fs.readFileSync(local)).digest('hex') !== resource.sha256)) throw new Error('本地资源已改变，请重新上传并更新夸克资源清单：' + resource.localPath);
  }
  const bundled = 'assets/plugins/cs2-shared-runtime.zip';
  const overlay = require('../src/runtime-overlay-manifest.json');
  for(const [name,manifest] of [[bundled,require('../src/shared-runtime-manifest.json')],['assets/plugins/'+overlay.archiveName,overlay]]){
    if(excluded.has(name)||registered.has(name)||require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex')!==manifest.archiveSha256)
      throw Error('内置运行库缺失、被排除或校验失败：'+name);
  }
  function walk(dir) {
    for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const file = dir + '/' + item.name;
      if (item.isSymbolicLink()) throw new Error('打包资源不允许链接：' + file);
      if (item.isDirectory()) walk(file);
      else if (file !== bundled && fs.statSync(path.join(root, file)).size > limit && (!registered.has(file) || !excluded.has(file))) throw new Error('超过 50 MB 的资源不能随安装包附带：' + file);
    }
  }
  walk('src'); walk('assets');
  console.log('PASS: 50 MB 资源规范，仅豁免已校验的内置共享运行库，其他大资源仍排除。');
}
module.exports = check;
if (require.main === module) check();
