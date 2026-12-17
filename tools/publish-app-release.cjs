const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ENDPOINT = 'https://auth.600318.xyz/api/release-agent/releases';
const { compareVersions } = require('../src/app-update.cjs');

async function inspect(file, quarkUrl, notesPath) {
  const version = /^CS2人机工坊-Setup-((?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5}))\.exe$/.exec(path.basename(file || ''))?.[1];
  if (!version || version !== require('../package.json').version || compareVersions(version, '1.0.0') <= 0) throw new Error('安装包名称须与项目当前版本匹配，且版本须高于 1.0.0。');
  let url;
  try { url = new URL(quarkUrl); } catch { throw new Error('需要有效的 HTTPS 夸克分享链接。'); }
  if (url.origin !== 'https://pan.quark.cn' || url.username || url.password || !/^\/s\/[a-z0-9]{8,64}\/?$/i.test(url.pathname) || url.href.length > 600) throw new Error('需要有效的 HTTPS 夸克分享链接。');
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 1024 || stat.size > 3 * 1024 ** 3) throw new Error('安装包大小无效。');
    const header = Buffer.alloc(2);
    await handle.read(header, 0, 2, 0);
    if (header.toString() !== 'MZ') throw new Error('文件不是 Windows 安装程序。');
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
    const after = await handle.stat();
    if (stat.size !== after.size || stat.mtimeMs !== after.mtimeMs) throw new Error('计算期间安装包发生了改变。');
    let notes = '';
    if (notesPath) {
      if ((await fs.stat(notesPath)).size > 4000) throw new Error('更新说明过长。');
      notes = (await fs.readFile(notesPath, 'utf8')).replace(/^\uFEFF/, '').trim();
      if (notes.length > 1000) throw new Error('更新说明不能超过 1000 字符。');
    }
    return { version, fileName: path.basename(file), quarkUrl: url.href, size: stat.size, sha256: hash.digest('hex'), notes };
  } finally { await handle.close(); }
}
async function remote(method, body) {
  const token = process.env.APP_RELEASE_AGENT_KEY;
  if (!/^ra_release_[a-f0-9]{64}$/.test(token || '')) throw new Error('请先为 Agent 安全配置 APP_RELEASE_AGENT_KEY，不要把密钥写进命令或文件。');
  try {
    const response = await fetch(ENDPOINT, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `发布服务返回 ${response.status}。`);
    return result;
  } catch (cause) {
    if (['TimeoutError','TypeError','SyntaxError'].includes(cause.name)) throw new Error('无法确认服务端结果。请先运行 list 核对记录，不要盲目重试。');
    throw cause;
  }
}
async function main([command, file, quarkUrl, ...args]) {
  if (command === 'list' && !file) return remote('GET');
  if (command === 'inspect' && file && quarkUrl && args.length <= 1) return inspect(file, quarkUrl, args[0]);
  if (command === 'publish' && file && quarkUrl && args[0] === '--confirm' && args[1] && args.length <= 3) {
    const release = await inspect(file, quarkUrl, args[2]);
    if (args[1] !== release.version) throw new Error('确认版本号与安装包不一致。');
    return remote('POST', { ...release, confirmVersion: args[1] });
  }
  throw new Error('用法：node tools/publish-app-release.cjs list | inspect <安装包> <夸克链接> [说明文件] | publish <安装包> <夸克链接> --confirm <版本> [说明文件]');
}
if (require.main === module) main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { inspect };
