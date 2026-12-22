const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { shared, demoOverlap } = require('./cs2-ownership.cjs');
const { checked } = require('./cs2-uninstaller.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const key = name => name.replaceAll('\\','/').toLowerCase();
const binaries = new Map();
for (const release of [
  require('./cs2-payload-manifest.json'), require('./cs2-legacy-payload-manifest.json'),
  require('./shared-runtime-manifest.json'), require('./runtime-overlay-manifest.json'),
  require('./demo-payload-manifest.json'), require('./demo-legacy-payload-manifest.json'),
  require('./map-rotation-payload-manifest.json'), require('./inventory-releases.cjs').current,
  ...require('./inventory-releases.cjs').historical
]) {
  for (const item of release.files) {
    const p = key(item.path);
    if (!binaries.has(p)) binaries.set(p, new Set());
    binaries.get(p).add(item.sha256);
  }
}

// Scan only destinations from the staged payload. Unrelated addons are never
// considered obsolete, even when their names are unknown to the workshop.
async function planInstall({root, sources, obsolete = [], preserveBot, installingDemo, io = fs}) {
  const plan = { add: [], replace: [], retire: [], keep: [], conflicts: [] };
  const targets = new Map();
  const demo = !installingDemo && await checked(root,'addons/counterstrikesharp/plugins/DemoTracer/DemoTracer.dll',io);
  const paths = new Set(sources.map(x => key(x.name)));
  async function inspect(name, source) {
    const p = key(name);
    const info = await checked(root, name, io);
    if (info && !info.isFile()) throw new Error('目标不是普通文件：' + name);
    if (!source && !info) return;
    if (targets.has(p)) return;
    const digest = info ? hash(await io.readFile(path.join(root,name))) : null;
    const incoming = source ? hash(await io.readFile(source)) : null;
    const keep = source && ((demo && demoOverlap(p)) ||
      (info && p.startsWith('addons/counterstrikesharp/configs/') && !p.includes('/maprotation/')) ||
      (info && !p.includes('/maprotation/') && shared(p) && !demoOverlap(p) && (incoming === digest ||
       (preserveBot && current.get(p) === digest))));
    const action = keep ? 'keep' : !source ? 'retire' : info ? 'replace' : 'add';
    plan[action].push(name);
    if (digest && action !== 'keep' && digest !== incoming && /\.(dll|exe)$/i.test(p) &&
        !binaries.get(p)?.has(digest)) plan.conflicts.push(name);
    targets.set(p, {name,digest,incoming,source,action});
  }
  for (const { name, source } of sources) await inspect(name, source);
  for (const name of obsolete) if (!paths.has(key(name))) await inspect(name);
  async function verify() {
    for (const {name,digest,incoming,source} of targets.values()) {
      const info = await checked(root,name,io);
      if ((info ? hash(await io.readFile(path.join(root,name))) : null) !== digest ||
          (source && hash(await io.readFile(source)) !== incoming))
        throw new Error('预览后文件已改变，请重新检查：' + name);
    }
  }
  return { plan, verify, targets };
}
const current = new Map([...require('./cs2-payload-manifest.json').files,...require('./runtime-overlay-manifest.json').files].map(i=>[key(i.path),i.sha256]));
const components = {
  'Metamod · 插件加载器': 'addons/metamod/bin/win64/metamod.2.cs2.dll',
  'CounterStrikeSharp (CSS) · 运行框架': 'addons/counterstrikesharp/bin/win64/counterstrikesharp.dll',
  '人机增强': 'addons/counterstrikesharp/plugins/BotAI/BotAI.dll',
  '饰品工坊': 'addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll',
  'Demo 重玩': 'addons/counterstrikesharp/plugins/DemoTracer/DemoTracer.dll',
  '选图工坊': 'addons/counterstrikesharp/plugins/MapRotation/MapRotation.dll'
};
// Unknown plugin directories and loader descriptors are possible consumers,
// not proof that a plugin was successfully loaded.
async function externalEntries(root,io=fs) {
  const entries = [];
  for (const dir of ['addons/counterstrikesharp/plugins','addons/metamod']) {
    if (!(await checked(root,dir,io))?.isDirectory()) continue;
    for (const entry of await io.readdir(path.join(root,dir),{withFileTypes:true})) {
      const file = dir + '/' + entry.name;
      const p = key(file);
      if (entry.isSymbolicLink()) { entries.push(file); continue; }
      if (dir.endsWith('/plugins') && entry.isDirectory()) {
        if (![...binaries.keys()].some(name=>name.startsWith(p+'/'))) entries.push(file);
      } else if (/\.(dll|vdf)$/i.test(p) && !binaries.has(p)) entries.push(file);
    }
  }
  return entries.sort();
}
async function environment(root) {
  if (!root || !path.isAbsolute(root) || !/[\\/]game[\\/]csgo$/i.test(root) ||
      !(await checked(root,'gameinfo.gi'))?.isFile()) throw new Error('请选择有效的 CS2 游戏目录。');
  const data = await fs.readFile(path.join(root,'gameinfo.gi'));
  const files = [];
  for (const [name,file] of Object.entries(components)) {
    const digest = (await checked(root,file))?.isFile() ? hash(await fs.readFile(path.join(root,file))) : null;
    files.push({name,file,digest,known: Boolean(digest && binaries.get(key(file))?.has(digest))});
  }
  const backups = (await fs.readdir(root,{withFileTypes:true})).filter(x=>x.isDirectory() &&
    /^\.rain-alley-(backup|loader|uninstall|map-rotation-(?:uninstall-)?backup)-/.test(x.name)).map(x=>x.name);
  const health = await require('./cs2-health.cjs').scan(root);
  for(const [index,id] of ['bots','inventory','demo','mapRotation'].entries()) files[index+2].health=health[id];
  return {root, files, backups, external: await externalEntries(root), digest: hash(data),
    enabled: require('./cs2-loader.cjs').hasMetamodEntry(data.toString('utf8')),
    compatible: await require('./runtime-overlay.cjs').hasCompatibleRuntime(root)};
}
module.exports = { planInstall, environment, externalEntries };
