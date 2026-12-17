const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

const GITHUB = 'https://github.com/YuGeYu/CS2-Bot-Workshop';
const FEED = 'https://auth.600318.xyz/api/updates/latest?product=cs2-bot-workshop';
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-先行版[1-9]\d{0,2})?$/;
const MAX_RELEASE_BYTES = 8192;


function compareVersions(a, b) {
  if (!VERSION.test(a) || !VERSION.test(b)) throw new Error('版本号无效。');
  const left = a.split('-')[0].split('.').map(Number), right = b.split('-')[0].split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2] || Number(a.split('先行版')[1]||0)-Number(b.split('先行版')[1]||0);
}
function parseRelease(raw, current, chosen = '') {
  if (raw?.release === null) return null;
  const fields = raw?.release;
  const version = fields?.version;
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('发布信息无效。');
  if (chosen ? version!==chosen || version===current : compareVersions(version,current)<=0 && !(current.includes('-') && version===current.split('-')[0])) return null;
  const fileName = `CS2人机工坊-Setup-${version}.exe`;
  if (fields?.version !== version || fields?.fileName !== fileName || typeof fields.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(fields.sha256) || !Number.isSafeInteger(fields.size) || fields.size < 1024 || fields.size > 3 * 1024 ** 3) throw new Error('安装程序校验信息无效。');
  const url = new URL(fields.quarkUrl);
  if (url.origin !== 'https://pan.quark.cn' || url.username || url.password || !/^\/s\/[a-z0-9]{8,64}\/?$/i.test(url.pathname) || url.href.length > 600) throw new Error('仅接受夸克网盘分享链接。');
  return Object.freeze({ version, fileName, quarkUrl: url.href, sha256: fields.sha256.toLowerCase(), size: fields.size });
}
async function fetchRelease(fetch, version, chosen) {
  const response = await fetch(FEED+(chosen?'&version='+encodeURIComponent(chosen):version.includes('-')?'&channel=early':''), { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!response.ok || !response.body) throw new Error('暂时未能查询新版。');
  let size = 0;
  const chunks = [];
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RELEASE_BYTES) { await reader.cancel(); throw new Error('发布信息过长。'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return parseRelease(JSON.parse(Buffer.concat(chunks, size).toString('utf8')), version, chosen);
}
async function verifyInstaller(file, release) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size !== release.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex') === release.sha256;
}

function createAppUpdater({ name, version, chosen = '', directory, fetch, supported, publish = () => {}, onReady = () => {} }) {
  let latest = null, pending = false, installing = false, checkTask = null, verifyTask = null, lastCheck = 0;
  let status = 'idle', message = '';
  const staged = () => latest && path.join(directory, `${latest.sha256}.exe`);
  const snapshot = () => ({ name, version, githubUrl: GITHUB, latest: latest && { version: latest.version, quarkUrl: latest.quarkUrl }, status, message, canInstall: pending && supported() && !installing });
  const update = (next, notice = '') => { status = next; message = notice; publish(snapshot()); return snapshot(); };
  const verify = (file, release) => verifyInstaller(file, release).catch(() => false);
  async function check(force=false) {
    if (checkTask) return checkTask;
    if (verifyTask || installing || (!force && Date.now() - lastCheck < 30_000)) return snapshot();
    lastCheck = Date.now();
    update(pending ? 'downloaded' : 'checking');
    checkTask = (async () => {
      try {
        const next = await fetchRelease(fetch, version, chosen);
        if (!latest || !next || next.sha256 !== latest.sha256 || next.version !== latest.version || next.quarkUrl !== latest.quarkUrl || next.size !== latest.size) latest = next;
        pending = Boolean(latest && await verify(staged(), latest));
        return update(pending ? 'downloaded' : latest ? 'available' : 'current');
      } catch {
        return update(pending ? 'downloaded' : 'error', '暂时无法核对最新版，当前版本仍可正常使用。');
      }
    })().finally(() => { checkTask = null; });
    return checkTask;
  }
  function candidate(filename) {
    return !pending && !installing && latest && typeof filename==='string' && latest.fileName.toLowerCase() === filename.replace(/ ?\(\d+\)(?=\.exe$)/i,'').toLowerCase() ? latest : null;
  }
  async function accept(file, release, notify = true) {
    if (checkTask) await checkTask;
    if (!release || verifyTask || pending || installing || latest !== release) return false;
    verifyTask = (async () => {
      let temp;
      try {
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.size !== release.size) throw new Error('安装包大小不匹配。');
        await fs.mkdir(directory, { recursive: true });
        temp = path.join(directory, `${randomUUID()}.part`);
        await fs.copyFile(file, temp);
        if (!await verify(temp, release) || latest !== release) throw new Error('安装包与官方发布信息不匹配。');
        await fs.rename(temp, staged());
        pending = true;
        update('downloaded');
        return true;
      } catch {
        update(latest ? 'available' : 'error', '这个文件未通过官方安装包校验，请核对夸克分享页后重新下载。');
        return false;
      } finally {
        if (temp) await fs.rm(temp, { force: true }).catch(() => {});
      }
    })().finally(() => { verifyTask = null; });
    return verifyTask.then(async ok => { if (ok && notify) await onReady(); return ok; });
  }
  async function install(start, versionConfirmed = latest?.version) {
    if (checkTask) await checkTask;
    if (installing || status === 'installing' || !pending || latest?.version !== versionConfirmed || !supported()) return false;
    installing = true;
    try {
      const release = latest, file = staged();
      update('installing');
      if (!await verify(file, release)) {
        pending = false;
        update('available', '安装包已变动，请重新下载。');
        return false;
      }
      let current;
      try { current = await fetchRelease(fetch, version, chosen); }
      catch {
        update('downloaded', '暂时无法确认新版仍可安装。请保持联网后重试，当前版本仍可使用。');
        return false;
      }
      if (!current || current.version !== release.version || current.sha256 !== release.sha256 || current.size !== release.size || current.quarkUrl !== release.quarkUrl) {
        latest = current;
        pending = false;
        update(current ? 'available' : 'current', '这份更新已暂停或替换，未运行安装程序。');
        return false;
      }
      await start(file, release);
      return true;
    } catch {
      update('downloaded', '无法启动安装，当前版本仍可正常使用；稍后可重试。');
      return false;
    } finally { installing = false; if (status === 'downloaded') publish(snapshot()); }
  }
  return { snapshot, check, candidate, accept, install, reportFailure: () => update(status, '上次更新未完成，仍可使用当前版本。请检查空间或权限后重试。') };
}

async function launchUpdate({ file, release, executable, workspace, profile = '', parentPid = process.pid }) {
  const installed = path.dirname(executable);

  const startToken=randomUUID().replaceAll('-','');
  const binary=await fs.readFile(path.join(__dirname,'..','assets','WorkshopUpdate.exe'));
  const hash=createHash('sha256').update(binary).digest('hex');
  const stage = await fs.mkdtemp(path.join(path.dirname(installed), '.rain-alley-update-'));
  const helper=path.join(workspace,'WorkshopUpdate-'+hash+'.exe');
  try {
    try {await fs.writeFile(helper,binary,{flag:'wx'})}
    catch(err){
      if(err.code!=='EEXIST'||!(await fs.lstat(helper)).isFile()||!(await fs.readFile(helper)).equals(binary))throw err;
    }
    await new Promise((resolve,reject)=>{
      const proc=spawn(helper,[file,release.sha256.toLowerCase(),release.version,executable,stage,profile,startToken,String(parentPid)],{
        detached:true,windowsHide:true,stdio:'ignore',cwd:workspace
      });
      proc.once('error', reject);
      proc.once('spawn', () => {
        const ready=path.join(workspace,'waiting-'+startToken);
        let ticks=0;
        const timer=setInterval(()=>{
          if(fsSync.existsSync(ready)){
            clearInterval(timer); void fs.rm(ready,{force:true}).catch(()=>{});
            proc.unref();resolve();
          } else if(proc.exitCode!=null || ++ticks>150) {
            clearInterval(timer); if(proc.exitCode==null)proc.kill();
            reject(new Error('安装助手未就绪，当前程序保持运行。'));
          }
        },100);
      });
    });
  } catch (error) {
    await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

module.exports = { compareVersions, parseRelease, fetchRelease, verifyInstaller, createAppUpdater, launchUpdate };


