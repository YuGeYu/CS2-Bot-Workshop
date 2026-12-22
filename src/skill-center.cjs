const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const manifest = require('./skill-package/manifest.json');
const archive = manifest.name + '.zip';
const digest = data => createHash('sha256').update(data).digest('hex');

async function matches(file, hash) {
  const info = await fs.stat(file);
  return info.isFile() && info.size <= 1048576 && digest(await fs.readFile(file)) === hash;
}
async function inspect(directory) {
  try {
    if (!(await fs.stat(directory)).isDirectory()) return 'incomplete';
    let changed = false;
    for (const [name,hash] of Object.entries(manifest.files)) {
      if (!await matches(path.join(directory,name),hash)) changed = true;
    }
    return changed ? 'different' : 'current';
  } catch (error) {
    if (error.code !== 'ENOENT') return 'unreadable';
    try { await fs.stat(directory); return 'incomplete'; }
    catch (e) { return e.code === 'ENOENT' ? 'absent' : 'unreadable'; }
  }
}

function registerSkillCenter({ipcMain,dialog,BrowserWindow,app,ensureTrusted,account,downloads}) {
  const home = app.getPath('home');
  const codex = process.env.CODEX_HOME || path.join(home,'.codex');
  const defaults = [
    ['Codex',path.join(codex,'skills',manifest.name)],
    ['共享技能目录',path.join(home,'.agents','skills',manifest.name)]
  ];
  let custom, lastSave;
  const receipt = path.join(app.getPath('userData'),'skill-download.json');
  async function savedArchive(target) {
    if (lastSave === undefined) {
      const prior = await fs.readFile(receipt,'utf8').then(JSON.parse).catch(()=>null);
      lastSave = typeof prior === 'string' && path.isAbsolute(prior) && path.extname(prior).toLowerCase()==='.zip' ? prior : '';
    }
    for (const candidate of new Set([lastSave,target])) {
      if (candidate && await matches(candidate,manifest.sha256).catch(()=>false)) return candidate;
    }
    return '';
  }
  ipcMain.handle('skill-center:run',async(event,action)=>{
    ensureTrusted(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const file = path.join(__dirname,'skill-package',archive);
    const target = path.join(downloads() || app.getPath('downloads'),archive);
    let message = '';
    if (action === 'choose') {
      const result = await dialog.showOpenDialog(win,{title:'选择解压后的 cs2-workshop-tools 文件夹或其上级技能目录',properties:['openDirectory']});
      if (result.canceled) return {canceled:true};
      const dir = result.filePaths[0];
      custom = path.basename(dir).toLowerCase() === manifest.name || await fs.stat(path.join(dir,'SKILL.md')).then(s=>s.isFile(),()=>false)
        ? dir : path.join(dir,manifest.name);
    } else if (action === 'download') {
      const bytes = await fs.readFile(file);
      if (digest(bytes) !== manifest.sha256) throw Error('内置安装包校验失败，请重新获取工坊客户端。');
      const result = await dialog.showSaveDialog(win,{title:'保存工坊创作 Skill',defaultPath:target,filters:[{name:'ZIP 压缩包',extensions:['zip']}]});
      if (result.canceled || !result.filePath) return {canceled:true};
      if (path.extname(result.filePath).toLowerCase() !== '.zip') throw Error('请使用 .zip 扩展名。');
      await fs.writeFile(result.filePath,bytes);
      if (!await matches(result.filePath,manifest.sha256)) throw Error('保存后校验失败，请换一个位置重试。');
      lastSave = result.filePath;
      await fs.writeFile(receipt,JSON.stringify(lastSave),'utf8').catch(()=>{});
      message = '下载完成，文件已校验。解压安装后请刷新状态。';
    } else if (action !== 'status') throw Error('未知的 Skill 操作。');
    const rows = custom ? [...defaults,['手动检查',custom]] : defaults;
    return {
      version:manifest.version,sha256:manifest.sha256,account:account(),message,
      executable:app.isPackaged ? app.getPath('exe') : '',
      ready:await matches(file,manifest.sha256).catch(()=>false),
      saved:await savedArchive(target),
      rows:await Promise.all(rows.map(async ([label,dir])=>({label,dir,state:await inspect(dir)})))
    };
  });
}
module.exports = {registerSkillCenter,inspect};
