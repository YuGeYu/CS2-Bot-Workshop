const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { extractArchive } = require('../src/cs2-installer.cjs');
const root = path.resolve(__dirname, '..');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function run() {
  const version = process.argv[4] || process.env.CS2_BOT_IMPROVER_VERSION || '1.4.10';
  const archive = process.argv[2] || process.env.CS2_BOT_IMPROVER_ARCHIVE || 'E:/dow/CS2BotImprover (2).zip';
  const source = process.argv[3] || process.env.CS2_BOT_IMPROVER_SOURCE || `E:/dow/CS2-Bot-Improver-${version}.zip`;
  const archiveBytes = await fs.readFile(archive);
  const hash = digest(archiveBytes);
  const releasePath = path.join(root, '.work', `cs2-bots-${version}`, 'github-release.json');
  const release = JSON.parse(await fs.readFile(releasePath,'utf8').then(text=>text.replace(/^\uFEFF/,'')));
  const asset = release.assets.find(item=>item.name==='CS2BotImprover.zip');
  if (release.tag_name !== `v${version}` || asset.digest !== `sha256:${hash}` || asset.size !== archiveBytes.length) throw new Error(`本机资源包与 GitHub 官方 v${version} Release 清单不一致。`);
  const stage = await fs.mkdtemp(path.join(os.tmpdir(),'alley-bot-manifest-'));
  try {
    await extractArchive(archive, stage);
    const entries = ['addons','backup','cfg','gameinfo.gi','overrides','Panel.exe'];
    const files=[];
    async function walk(folder, prefix='') {
      for (const item of await fs.readdir(folder,{withFileTypes:true})) {
        const rel=path.posix.join(prefix,item.name), file=path.join(folder,item.name);
        if (item.isSymbolicLink()) throw new Error('资源包含链接。');
        if (item.isDirectory()) await walk(file,rel);
        else files.push({path:rel,sha256:digest(await fs.readFile(file))});
      }
    }
    for (const entry of entries) await fs.access(path.join(stage,entry));
    await walk(stage);files.sort((a,b)=>a.path.localeCompare(b.path,'en'));
    const manifest={version,archiveSha256:hash,archiveBytes:archiveBytes.length,sourceSha256:digest(await fs.readFile(source)),sourceUrl:`https://github.com/ed0ard/CS2-Bot-Improver/tree/v${version}`,packageUrl:asset.browser_download_url,panelFile:'Panel.exe',installEntries:entries,files};
    const target=path.join(root,'src/cs2-payload-manifest.json');
    const previous=JSON.parse(await fs.readFile(target,'utf8'));
    const legacyPath=path.join(root,'src/cs2-legacy-payload-manifest.json');
    const legacy=JSON.parse(await fs.readFile(legacyPath,'utf8'));
    const versions=new Set(legacy.versions || [legacy.version]);
    versions.add(previous.version);
    const archives=[...(legacy.archives || (legacy.archiveSha256 ? [{version:legacy.version,archiveSha256:legacy.archiveSha256}] : []))];
    if(previous.archiveSha256 && !archives.some(item=>item.version===previous.version)) archives.push({version:previous.version,archiveSha256:previous.archiveSha256});
    const historicalFiles=new Map([...legacy.files,...previous.files].map(item=>[`${item.path.toLowerCase()}|${item.sha256.toLowerCase()}`,item]));
    await fs.writeFile(legacyPath,JSON.stringify({version:'historical',versions:[...versions].sort(),archives,files:[...historicalFiles.values()]},null,2)+'\n');
    await fs.writeFile(target,JSON.stringify(manifest,null,2)+'\n');
    console.log(`PASS official v${version}: ${files.length} files, ${archiveBytes.length} archive bytes, SHA-256 ${hash}`);
  } finally {await fs.rm(stage,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
