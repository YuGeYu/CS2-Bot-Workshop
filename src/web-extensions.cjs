'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const LIMITS = Object.freeze({ count: 40, js: 98304, css: 65536, file: 8 * 1024 * 1024 });
const escapeRegex = text => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
function compileMatch(pattern) {
  if (typeof pattern !== 'string' || pattern.length > 500 || /[\u0000-\u0020]/.test(pattern)) throw new Error('适用网站规则无效。');
  const match = /^(\*|https?):\/\/([^/?#]+)(\/[^#]*)$/.exec(pattern);
  if (!match) throw new Error('网站规则请使用 https://example.com/* 或 *://*.example.com/*。');
  const [, scheme, authority, pathname] = match;
  const subdomains = authority.startsWith('*.');
  const hostPort = subdomains ? authority.slice(2) : authority;
  if (!/^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(hostPort) || hostPort.includes('*')) throw new Error('请指定具体域名，不支持全网通配或带账号密码的规则。');
  let parsed; try { parsed = new URL('https://' + hostPort + '/'); } catch { throw new Error('网站规则中的域名或端口无效。'); }
  if (!parsed.hostname || parsed.hostname === '*' || parsed.hostname.startsWith('.')) throw new Error('请指定具体域名。');
  const hostname = parsed.hostname.toLowerCase();
  const port = hostPort.includes(':') ? hostPort.split(':').at(-1) : '';
  const expression = new RegExp('^' + pathname.split('*').map(escapeRegex).join('.*') + '$');
  return value => {
    let url; try { url = new URL(value); } catch { return false; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false;
    if (scheme !== '*' && url.protocol !== scheme + ':') return false;
    const host = url.hostname.toLowerCase();
    if (host !== hostname && !(subdomains && host.endsWith('.' + hostname))) return false;
    if (port && String(Number(port)) !== (url.port || (url.protocol === 'https:' ? '443' : '80'))) return false;
    return expression.test(url.pathname + url.search);
  };
}
function matchesUrl(patterns, url) { return patterns.some(pattern => compileMatch(pattern)(url)); }
function cleanExtension(input, id) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('扩展格式无效。');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const js = typeof input.js === 'string' ? input.js : '';
  const css = typeof input.css === 'string' ? input.css : '';
  if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name)) throw new Error('扩展名称请填写 1–60 个字符。');
  if (description.length > 500 || Buffer.byteLength(js) > LIMITS.js || Buffer.byteLength(css) > LIMITS.css) throw new Error('扩展过大：说明最多 500 字，JavaScript 最多 96 KiB，CSS 最多 64 KiB。');
  if (!js.trim() && !css.trim()) throw new Error('请至少填写 JavaScript 或 CSS。');
  if (/\u0000/.test(js + css)) throw new Error('扩展代码包含无效字符。');
  if (!Array.isArray(input.matches) || !input.matches.length || input.matches.length > 20) throw new Error('请填写 1–20 条适用网站规则。');
  const matches = [...new Set(input.matches.map(rule => typeof rule === 'string' ? rule.trim() : rule))];
  matches.forEach(compileMatch);
  if (js.trim()) try { new vm.Script('(async function(){"use strict";\n' + js + '\n})()'); } catch (error) { throw new Error('JavaScript 语法有误：' + error.message); }
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('扩展编号无效。');
  return { id, name, description, matches, js, css, enabled: input.enabled === true };
}
function importExtension(fileName, text) {
  const ext = path.extname(fileName).toLowerCase();
  if (!['.js', '.css'].includes(ext) || typeof text !== 'string' || Buffer.byteLength(text) > LIMITS.js + LIMITS.css) throw new Error('仅支持大小不超过 160 KiB 的 JavaScript 或 CSS 文本文件。');
  const values = key => [...text.matchAll(new RegExp('^\\s*(?://|/\\*|\\*)?\\s*@' + key + '\\s+(.+?)\\s*(?:\\*/)?$', 'gm'))].map(match => match[1]);
  const grants = values('grant');
  if (values('require').length || grants.some(grant => grant !== 'none')) throw new Error('此脚本需要未支持的 GM 权限或远程依赖。自定义扩展仅支持标准网页 DOM JavaScript/CSS，请检查并适配源码。');
  return { name: (values('name')[0] || path.basename(fileName, ext)).slice(0,60), description: (values('description')[0] || '').slice(0,500), matches: values('match'), js: ext === '.js' ? text : '', css: ext === '.css' ? text : '', enabled: false };
}
function createExtensionStore({file, confirm = async () => false}) {
  let cache, queue = Promise.resolve();
  async function load() {
    if (cache) return cache;
    let raw; try { const stat = await fs.lstat(file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > LIMITS.file) throw new Error('扩展配置文件异常。'); raw = await fs.readFile(file,'utf8'); }
    catch(error) { if(error.code==='ENOENT') return (cache=[]); throw error; }
    let data; try { data=JSON.parse(raw); } catch { throw new Error('扩展配置无法读取，原文件已保留，请检查备份。'); }
    if(data.version!==1 || !Array.isArray(data.scripts) || data.scripts.length>LIMITS.count) throw new Error('扩展配置格式不受支持，原文件已保留。');
    const cleaned=data.scripts.map(item=>cleanExtension(item,item.id));
    if(new Set(cleaned.map(item=>item.id)).size!==cleaned.length) throw new Error('扩展配置含重复编号。');
    return (cache=cleaned);
  }
  const copy = value => structuredClone(value);
  async function persist(next) {
    const raw=JSON.stringify({version:1,scripts:next},null,2); if(Buffer.byteLength(raw)>LIMITS.file) throw new Error('扩展配置总量过大。');
    await fs.mkdir(path.dirname(file),{recursive:true});
    const temporary=file+'.'+crypto.randomUUID()+'.tmp';
    try { await fs.writeFile(temporary,raw,{encoding:'utf8',mode:0o600}); await fs.rename(temporary,file); cache=next; }
    finally { await fs.rm(temporary,{force:true}).catch(()=>{}); }
  }
  function serial(work) { const next=queue.then(work);queue=next.catch(()=>{});return next; }
  return {
    idle() { return queue; },
    async list() { await queue; return copy(await load()); },
    save(input) { return serial(async()=>{
      const all=await load(),previous=input.id ? all.find(item=>item.id===input.id) : null;
      if(input.id&&!previous) throw new Error('扩展已不存在，请刷新列表。');
      if(!previous&&all.length>=LIMITS.count) throw new Error('最多保存 40 个自定义扩展。');
      const script=cleanExtension(input,previous?.id||crypto.randomUUID());
      if(script.enabled&&!await confirm(copy(script))) return {cancelled:true};
      const next=previous?all.map(item=>item.id===script.id?script:item):[...all,script];
      await persist(next);return {script:copy(script),previous:copy(previous)};
    }); },
    setEnabled(id,enabled) { return serial(async()=>{
      if(typeof enabled!=='boolean') throw new Error('扩展开关值无效。');
      const all=await load(),previous=all.find(item=>item.id===id);if(!previous) throw new Error('扩展已不存在。');
      if(previous.enabled===enabled) return {script:copy(previous),previous:copy(previous),unchanged:true};
      const script={...previous,enabled};if(enabled&&!await confirm(copy(script))) return {cancelled:true};
      await persist(all.map(item=>item.id===id?script:item));return {script:copy(script),previous:copy(previous)};
    }); },
    remove(id) { return serial(async()=>{const all=await load(),previous=all.find(item=>item.id===id);if(!previous) return {removed:false};await persist(all.filter(item=>item.id!==id));return {removed:true,previous:copy(previous)};}); },
  };
}
function createExtensionRuntime({store, views, allowed = () => true, beforeReload = () => {}}) {
  const documents=new Map(),worlds=new Map();let nextWorld=2100;
  function documentFor(contents) { let doc=documents.get(contents.id);if(!doc){doc={epoch:0,entries:new Map()};documents.set(contents.id,doc);}return doc; }
  function navigation(contents) { const previous=documentFor(contents);documents.set(contents.id,{epoch:previous.epoch+1,entries:new Map()}); }
  function forget(contents) { documents.delete(contents.id); }
  async function apply(contents) {
    if(contents.isDestroyed()) return;
    const url=contents.getURL(),doc=documentFor(contents);
    if(!allowed(url)) return;
    const scripts=await store.list();
    for(const script of scripts){
      if(contents.isDestroyed() || documents.get(contents.id)!==doc || contents.getURL()!==url) return;
      if(!script.enabled||!matchesUrl(script.matches,url)||doc.entries.has(script.id)) continue;
      const entry={active:false,lastError:''};doc.entries.set(script.id,entry);
      try {
        if(script.css) await contents.insertCSS(script.css);
        if(contents.isDestroyed() || documents.get(contents.id)!==doc || contents.getURL()!==url) return;
        if(script.js){
          if(!worlds.has(script.id)) worlds.set(script.id,nextWorld++);
          const code='(()=>{const result={error:""};window.__rainAlleyCustomResult=result;(async()=>{"use strict";\n'+script.js+'\n})().catch(error=>{result.error=String(error&&error.message||error).slice(0,500)});return true;})()';
          await contents.executeJavaScriptInIsolatedWorld(worlds.get(script.id),[{code}]);
        }
        entry.active=true;
      }catch(error){entry.lastError=String(error.message||'扩展运行失败').slice(0,500);}
    }
  }
  async function state(contents) {
    const scripts=await store.list(),entries=contents&&!contents.isDestroyed()?documentFor(contents).entries:new Map();
    const result=[];
    for(const script of scripts){
      const entry=entries.get(script.id);let lastError=entry?.lastError||'';
      if(entry?.active&&script.js&&worlds.has(script.id)&&!contents.isDestroyed()) lastError=await contents.executeJavaScriptInIsolatedWorld(worlds.get(script.id),[{code:'window.__rainAlleyCustomResult?.error || ""'}]).catch(()=>lastError);
      result.push({...script,active:Boolean(entry?.active),lastError});
    }
    return result;
  }
  function reloadChanged(result) {
    if(result.cancelled||result.unchanged) return {...result,reloaded:0};
    const previous=result.previous,script=result.script;
    if(!previous?.enabled&&!script?.enabled) return {...result,reloaded:0};
    let reloaded=0;
    for(const view of views()){
      const contents=view.webContents;if(contents.isDestroyed()) continue;
      const patterns=[...(previous?.matches||[]),...(script?.matches||[])];
      if(!documentFor(contents).entries.has(previous?.id||script?.id)&&!matchesUrl(patterns,contents.getURL())) continue;
      beforeReload(contents);navigation(contents);contents.reload();reloaded++;
    }
    const {previous:ignored,...publicResult}=result;return {...publicResult,reloaded};
  }
  return {apply,navigation,forget,state,reloadChanged};
}
module.exports={LIMITS,compileMatch,matchesUrl,cleanExtension,importExtension,createExtensionStore,createExtensionRuntime};
