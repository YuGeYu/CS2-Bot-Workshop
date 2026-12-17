const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {compileMatch,cleanExtension,importExtension,createExtensionStore,createExtensionRuntime}=require('../src/web-extensions.cjs');
const draft=(extra={})=>({name:'阅读助手',description:'本机测试',matches:['https://example.com/*'],js:'document.body.dataset.test="ok";',css:'body { color: #234; }',enabled:false,...extra});
const withStore=async work=>{const base=await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR||require('node:os').tmpdir(),'extension-store-test-'));try{await work(path.join(base,'web-extensions.json'));}finally{await fs.rm(base,{recursive:true,force:true});}};
test('explicit hosts, subdomains, paths, ports and schemes are matched without suffix confusion',()=>{
 const match=compileMatch('*://*.example.com/read/*');
 assert.equal(match('https://example.com/read/1?q=ok'),true);assert.equal(match('http://sub.example.com/read/2'),true);
 for(const url of ['https://notexample.com/read/1','https://example.com.evil/read/1','https://example.com/other','file:///read/1','https://user:password@example.com/read/1'])assert.equal(match(url),false,url);
 assert.equal(compileMatch('http://localhost:1234/*')('http://localhost:1234/a'),true);assert.equal(compileMatch('http://localhost:1234/*')('http://localhost:5678/a'),false);
 assert.equal(compileMatch('https://example.com/a+b/*')('https://example.com/ab/x'),false);
});
test('whole-web, app/file protocols, credentials and malformed rules are rejected',()=>{
 for(const rule of ['*://*/*','https://*/*','<all_urls>','file://example.com/*','rainalley://app/*','https://u:p@example.com/*','https://exa*mple.com/*','https://example.com','https://example.com/a\nb'])assert.throws(()=>compileMatch(rule),undefined,rule);
});
test('source validation catches missing bodies, invalid JavaScript and oversized payloads',()=>{
 const id=crypto.randomUUID();assert.equal(cleanExtension(draft(),id).enabled,false);
 assert.throws(()=>cleanExtension(draft({js:'function {'}),id),/语法/);assert.throws(()=>cleanExtension(draft({js:'',css:''}),id),/至少/);assert.throws(()=>cleanExtension(draft({js:'a'.repeat(98305)}),id),/过大/);assert.throws(()=>cleanExtension(draft({matches:['*://*/*']}),id));
});
test('import is an off-by-default editable draft; privileged GM dependencies are explicit errors',()=>{
 const source='// ==UserScript==\n// @name 阅读增强\n// @description 示例\n// @match https://example.com/*\n// @grant none\n// ==/UserScript==\ndocument.body.dataset.imported="yes";';
 const value=importExtension('reading.user.js',source);assert.equal(value.name,'阅读增强');assert.deepEqual(value.matches,['https://example.com/*']);assert.equal(value.enabled,false);assert.equal(value.js,source);
 assert.equal(importExtension('reading.css','body {color:red}').css,'body {color:red}');
 assert.throws(()=>importExtension('x.js','// @grant GM_xmlhttpRequest\nconsole.log(1)'),/GM/);assert.throws(()=>importExtension('x.js','// @require https://example.com/lib.js'),/依赖/);assert.throws(()=>importExtension('x.exe','content'));
});
test('cancelled consent cannot install enabled code, and normal edits persist across new store instances',async()=>withStore(async file=>{
 let consent=false,calls=0;const store=createExtensionStore({file,confirm:async()=>{calls++;return consent;}});
 assert.equal((await store.save(draft({enabled:true}))).cancelled,true);assert.deepEqual(await store.list(),[]);
 const first=await store.save(draft());assert.equal(calls,1);assert.equal(first.script.enabled,false);
 assert.equal((await store.setEnabled(first.script.id,true)).cancelled,true);assert.equal((await store.list())[0].enabled,false);
 consent=true;await store.setEnabled(first.script.id,true);
 assert.equal((await createExtensionStore({file}).list())[0].enabled,true);
 await store.setEnabled(first.script.id,false);assert.equal((await store.list())[0].enabled,false);
 await assert.rejects(store.save({...first.script,js:'broken {'}),/语法/);assert.equal((await store.list())[0].js,first.script.js);
 await store.remove(first.script.id);assert.deepEqual(await store.list(),[]);
}));
test('serial concurrent saves retain all user extensions',async()=>withStore(async file=>{
 const store=createExtensionStore({file});await Promise.all(Array.from({length:12},(_,i)=>store.save(draft({name:'扩展 '+i}))));await store.idle();
 const scripts=await createExtensionStore({file}).list();assert.equal(scripts.length,12);assert.equal(new Set(scripts.map(x=>x.id)).size,12);
}));
test('corrupt storage fails without erasing the original code',async()=>withStore(async file=>{
 await fs.writeFile(file,'not-json');await assert.rejects(createExtensionStore({file}).list(),/原文件/);assert.equal(await fs.readFile(file,'utf8'),'not-json');
}));
function contents(id,url){return {id,url,calls:[],isDestroyed:()=>false,getURL(){return this.url;},async insertCSS(css){this.calls.push(['css',css]);return 'css-key';},async executeJavaScriptInIsolatedWorld(world,scripts){this.calls.push(['world',world,scripts[0].code]);return true;},reload(){this.calls.push(['reload']);}};}
test('runtime is once per document, isolated from app world, and skips unmatched/disabled/blocked pages',async()=>{
 const id=crypto.randomUUID(),a=contents(1,'https://example.com/read'),b=contents(2,'https://elsewhere.com/');
 const script=cleanExtension(draft({enabled:true}),id),runtime=createExtensionRuntime({store:{list:async()=>[script]},views:()=>[{webContents:a},{webContents:b}]});
 await Promise.all([runtime.apply(a),runtime.apply(a)]);await runtime.apply(b);
 assert.equal(a.calls.filter(x=>x[0]==='css').length,1);assert.equal(a.calls.filter(x=>x[0]==='world').length,1);assert.ok(a.calls.find(x=>x[0]==='world')[1]>=2100);assert.deepEqual(b.calls,[]);
 runtime.navigation(a);await runtime.apply(a);assert.equal(a.calls.filter(x=>x[0]==='css').length,2);
 const denied=createExtensionRuntime({store:{list:async()=>[script]},views:()=>[],allowed:()=>false});const c=contents(3,'https://example.com/');await denied.apply(c);assert.deepEqual(c.calls,[]);
 const disabled=createExtensionRuntime({store:{list:async()=>[{...script,enabled:false}]},views:()=>[]});await disabled.apply(c);assert.deepEqual(c.calls,[]);
});
test('changes reload only affected pages; deletion removes running effects by reload',async()=>{
 const script=cleanExtension(draft({enabled:true}),crypto.randomUUID()),a=contents(1,'https://example.com/a'),b=contents(2,'https://elsewhere.com/a');
 const revoked=[],runtime=createExtensionRuntime({store:{list:async()=>[script]},views:()=>[{webContents:a},{webContents:b}],beforeReload:c=>revoked.push(c.id)});
 await runtime.apply(a);const result=runtime.reloadChanged({script:{...script,enabled:false},previous:script});assert.equal(result.reloaded,1);assert.deepEqual(revoked,[1]);assert.equal(b.calls.length,0);
 assert.equal(runtime.reloadChanged({removed:true,previous:script}).reloaded,1);assert.equal(runtime.reloadChanged({cancelled:true}).reloaded,0);
});
