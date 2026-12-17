const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-先行版[1-9]\d{0,2})?$/;
const MINIMUM = '1.0.0';
const versionKey = version => version.split('-')[0].split('.').map(part => part.padStart(6, '0')).join('.') + (version.includes('-') ? '-ea'+version.split('先行版')[1].padStart(3,'0') : '');
const latestSql = 'SELECT * FROM app_releases WHERE product=?1 ORDER BY version_key DESC LIMIT 1';
const agentKeyPattern = /^ra_release_[a-f0-9]{64}$/;
const rootGate = placeholder => `EXISTS (SELECT 1 FROM accounts a LEFT JOIN account_status s ON s.username=a.username WHERE a.username=${placeholder} AND a.role='root' AND COALESCE(s.disabled,0)=0)`;
function artifact(row) {
  return { version: row.version, quarkUrl: row.quark_url, fileName: `${row.product === 'cs2-bot-workshop' ? 'CS2人机工坊' : '雨巷来信'}-Setup-${row.version}.exe`, sha256: row.sha256, size: row.size, notes: row.notes };
}
function entry(row) {
  return { ...artifact(row), source: row.source, actor: row.actor, publishedAt: row.published_at, pausedAt: row.paused_at, pausedBy: row.paused_by };
}
function validate(input) {
  if (typeof input?.version !== 'string' || !VERSION.test(input.version) || versionKey(input.version) <= versionKey(MINIMUM)) return '版本必须是高于 1.0.0 的三段数字。';
  const product = input.fileName === `CS2人机工坊-Setup-${input.version}.exe` ? 'cs2-bot-workshop' : 'legacy';
  if(product==='legacy' && input.version.includes('-')) return '先行版须使用工坊安装包。';
  if (product === 'legacy' && input.fileName != null && input.fileName !== `雨巷来信-Setup-${input.version}.exe`) return '安装包名称与版本不符。';
  if (input.confirmVersion !== input.version) return '请确认要发布的完整版本号。';
  if (typeof input.quarkUrl !== 'string' || input.quarkUrl.length > 600) return '请填写有效的夸克分享链接。';
  let url;
  try { url = new URL(input.quarkUrl); } catch { return '请填写有效的夸克分享链接。'; }
  if (url.origin !== 'https://pan.quark.cn' || url.username || url.password || !/^\/s\/[a-z0-9]{8,64}\/?$/i.test(url.pathname) || url.href.length > 600) return '只接受夸克网盘的 HTTPS 分享链接。';
  if (typeof input.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(input.sha256)) return 'SHA-256 必须是完整的 64 位十六进制值。';
  if (!Number.isSafeInteger(input.size) || input.size < 1024 || input.size > 3 * 1024 ** 3) return '安装包大小必须是有效的字节数。';
  const notes = input.notes ?? '';
  if (typeof notes !== 'string' || notes.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(notes)) return '更新说明须为不超过 1000 字符的纯文本。';
  return { product, version: input.version, quarkUrl: url.href, sha256: input.sha256.toLowerCase(), size: input.size, notes: notes.trim() };
}
function verifyAgent(request, secret) {
  const header = request.headers.get('authorization') || '';
  if (!agentKeyPattern.test(secret || '') || !header.startsWith('Bearer ') || !agentKeyPattern.test(header.slice(7))) return false;
  const encoder = new TextEncoder();
  const left = encoder.encode(header.slice(7)), right = encoder.encode(secret);
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(left, right);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

export async function appReleases(request, env, { authenticate, readJson, json, error }) {
  const { pathname } = new URL(request.url);
  const method = request.method;
  if (pathname === '/api/updates/latest') {
    if (method !== 'GET') return error(405, '此接口仅支持读取。');
    const product = new URL(request.url).searchParams.get('product') || 'legacy';
    if (!['legacy', 'cs2-bot-workshop'].includes(product)) return error(400, '未知的产品名称。');
    const query = new URL(request.url).searchParams;
    if(product==='legacy'){
      const latest=await env.DB.prepare(latestSql).bind(product).first();
      return json({release:latest && latest.paused_at==null ? artifact(latest):null});
    }
    const rows=(await env.DB.prepare('SELECT * FROM app_releases WHERE product=? AND paused_at IS NULL ORDER BY version_key DESC').bind(product).all()).results;
    if(query.get('channel')==='all')return json({entries:rows.map(artifact)});
    if(query.has('version')){
      const row=rows.find(item=>item.version===query.get('version'));
      return json({release:row?artifact(row):null});
    }
    const early=query.get('channel')==='early';
    const selected=rows.find(row=>row.version.includes('-先行版')===early);
    return json({release:selected?artifact(selected):null});
  }
  const agent = pathname === '/api/release-agent/releases';
  const pause = pathname === '/api/management/releases/pause';
  if (pause ? method !== 'POST' : !['GET','POST'].includes(method)) return error(405, '请求方法无效。');
  let actor;
  if (agent) {
    if (!verifyAgent(request, env.APP_RELEASE_AGENT_KEY)) return error(401, '发布凭据无效。');
    actor = 'AI Agent';
  } else {
    const session = await authenticate(env, request);
    if (!session) return error(401, '请重新登录后操作。');
    if (session.role !== 'root') return error(403, '只有项目主理人可以管理版本发布。');
    actor = session.username;
  }
  if (method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM app_releases ORDER BY version_key DESC').all();
    return json({ entries: results.map(entry), minimumVersion: MINIMUM });
  }
  const input = await readJson(request, 8192);
  const now = Math.floor(Date.now()/1000);
  if (pause) {
    const version = input?.version;
    if (typeof version !== 'string' || !VERSION.test(version) || input.confirmVersion !== version) return error(400, '请确认要暂停的完整版本号。');
    const key = versionKey(version);
    let product=input.product;
    const implicitProduct=product==null;
    if(product==null){
      const rows=(await env.DB.prepare('SELECT product FROM app_releases WHERE version_key=?1').bind(key).all()).results;
      if(rows.length!==1)return error(409,'请在新版后台选择对应产品。');
      product=rows[0].product;
    }
    if(!['legacy','cs2-bot-workshop'].includes(product))return error(400,'产品名称无效。');
    if(implicitProduct && product==='legacy' && (await env.DB.prepare(latestSql).bind(product).first())?.version!==version)return error(409,'请在新版后台选择对应产品。');
    const result=await env.DB.prepare(`UPDATE app_releases SET paused_at=?1, paused_by=CASE WHEN ?1 IS NULL THEN NULL ELSE ?2 END WHERE product=?4 AND version_key=?3 AND ${rootGate('?2')}`).bind(input.resume===true?null:now,actor,key,product).run();
    if(!result.meta.changes)return error(409,'未找到可管理的版本。');
    return json({ release: entry(await env.DB.prepare('SELECT * FROM app_releases WHERE version_key=?1 AND product=?2').bind(key,product).first()) });
  }
  const data = validate(input);
  if (typeof data === 'string') return error(400, data);
  const source = agent ? 'agent' : 'owner';
  // One statement orders competing submissions and permanently reserves published versions.
  const result = await env.DB.prepare(`INSERT INTO app_releases(version_key,version,quark_url,sha256,size,notes,source,actor,published_at,product)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10
    WHERE (?10!='legacy' OR ?1>COALESCE((SELECT MAX(version_key) FROM app_releases WHERE product='legacy'),'')) AND NOT EXISTS(SELECT 1 FROM app_releases WHERE product=?10 AND (version_key=?1 OR version=?2)) AND ${agent ? '1' : rootGate('?8')}`)
    .bind(versionKey(data.version), data.version, data.quarkUrl, data.sha256, data.size, data.notes, source, actor, now, data.product).run();
  if (result.meta.changes !== 1) return error(409, '该版本已发布，不能覆盖旧记录；请刷新后重试。');
  return json({ release: entry({ product: data.product, version: data.version, quark_url: data.quarkUrl, sha256: data.sha256, size: data.size, notes: data.notes, source, actor, published_at: now, paused_at: null, paused_by: null }) }, 201);
}


