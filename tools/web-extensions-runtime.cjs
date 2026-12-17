// Real Electron extension UI/IPC/native views; isolated data, offline HTTPS fixtures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const {createTestApp,freePort,waitForTarget,connectCdp,waitFor}=require('./cs2-install-runtime-check.cjs');
const root=path.resolve(__dirname,'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
 const base=fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR||require('node:os').tmpdir(),'web-extension-runtime-')),appRoot=createTestApp(base),profile=path.join(base,'profile');
 const preload=path.join(appRoot,'src/preload.cjs'),main=path.join(appRoot,'src/main.cjs');let source=fs.readFileSync(preload,'utf8');
 for(const [from,to] of [
  ["developerAvailable: () => ipcRenderer.invoke('account:developer-available'),","developerAvailable: async () => false,"],
  ["getPublicProfile: (username) => ipcRenderer.invoke('profile:get-public', username),","getPublicProfile: async () => ({account:{username:'CS2RUNTIME'},profile:{displayName:'扩展预览'}}),"],
  ["openWebsite: async (url, _approved, tabId) => ({ id: tabId || 'test-tab', url, title: '测试分享页', loading: false }),","openWebsite: (url,approved,tabId) => ipcRenderer.invoke('site:open',url,approved,tabId),"],
 ]){assert.ok(source.includes(from));source=source.replace(from,to);}
 source=source.replace('  minimize: () =>',"  testWeb: (id,code) => ipcRenderer.invoke('test:web-eval',id,code),\n  testState: () => ipcRenderer.invoke('test:extension-state'),\n  testConfig: value => ipcRenderer.invoke('test:extension-config',value),\n  testBridge: id => ipcRenderer.invoke('test:bridge-denied',id),\n  testShot: () => ipcRenderer.invoke('test:shot'),\n  minimize: () =>");fs.writeFileSync(preload,source);
 fs.appendFileSync(main,`\n// Test-only hooks below: production source has no bypass, fixture or remote eval endpoint.\nlet testConsent=false,testFile='',testPrompts=[];dialog.showMessageBox=async(_parent,options)=>{testPrompts.push(options);return {response:testConsent?1:0}};dialog.showOpenDialog=async()=>({canceled:!testFile,filePaths:testFile?[testFile]:[]});app.whenReady().then(()=>session.fromPartition('persist:rain-alley-sites').protocol.handle('https',request=>new Response('<!doctype html><meta charset="utf-8"><title>离线扩展核验</title><style>body{font:18px/1.8 sans-serif;background:#f5f5f5;color:#333;padding:50px}#fixture{color:#333}</style><h1 id="fixture">网页助手 · 离线核验</h1><p>此页面验证脚本与样式的真实启停，不访问外网。</p>',{headers:{'Content-Type':'text/html;charset=utf-8'}})));ipcMain.handle('test:web-eval',(_e,id,code)=>websiteViews.get(id).webContents.executeJavaScript(code,true));ipcMain.handle('test:extension-config',(_e,value)=>{if(Object.hasOwn(value,'consent'))testConsent=value.consent;if(value.file)testFile=value.file;return true});ipcMain.handle('test:extension-state',()=>({views:[...websiteViews].map(([id,v])=>({id,url:v.webContents.getURL(),bounds:v.getBounds(),active:linkSwiftEnabledFor(v.webContents),wanted:linkSwiftWanted.has(v.webContents.id)})),prompts:testPrompts.length}));ipcMain.handle('test:bridge-denied',async(_e,id)=>{try{await netdiskRequest({url:'https://pan.quark.cn/s/probe'},1,websiteViews.get(id).webContents);return false}catch{return true}});ipcMain.handle('test:shot',()=>windowRef.capturePage().then(image=>image.toDataURL()));\n`);
 source=source.replace('  testWeb:',"  testProbe: () => ipcRenderer.invoke('test:security-probe'),\n  testWeb:");fs.writeFileSync(preload,source);
 fs.appendFileSync(main,`\nconst testClipboard=[];clipboard.writeText=async value=>{testClipboard.push(value)};ipcMain.handle('test:security-probe',()=>({values:linkSwiftValues,clipboard:testClipboard}));\n`);
 let app,socket,cdp,output='';
 async function start(){const port=await freePort(),env={...process.env,RAIN_ALLEY_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE;app=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),[appRoot,'--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+profile],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});app.stdout.on('data',c=>output+=c);app.stderr.on('data',c=>output+=c);const target=await waitForTarget(port,app);socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});cdp=connectCdp(socket);await waitFor(cdp,"document.body.dataset.page==='scene'",'Home failed');await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});}
 async function stop(){const exited=new Promise(r=>app.once('exit',r));void cdp.evaluate('window.alleyDesktop.quit()').catch(()=>{});await exited;socket.close();}
 const click=s=>cdp.evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);
 const active=()=>cdp.evaluate("document.querySelector('#websiteTabs .is-active [data-browser-tab]').dataset.browserTab");
 const web=(id,code)=>cdp.evaluate(`window.alleyDesktop.testWeb(${JSON.stringify(id)},${JSON.stringify(code)})`);
 const state=id=>cdp.evaluate(`window.alleyDesktop.webExtensionsState(${JSON.stringify(id)})`);
 const ready=()=>waitFor(cdp,"document.querySelector('#webExtensionsDialog')?.open && document.querySelector('#webExtensionsDialog').getAttribute('aria-busy')==='false'",'Extension panel not ready');
 const openPanel=async()=>{await click('#siteLinkSwiftButton');await ready();};
 const closePanel=async()=>{await click('#extensionsClose');await waitFor(cdp,"!document.querySelector('#webExtensionsDialog').open",'Panel failed to close');};
 const open=async url=>{await click('#newBrowserTabButton');await cdp.evaluate(`document.querySelector('#appAddressInput').value=${JSON.stringify(url)};document.querySelector('#addressForm').requestSubmit()`);await waitFor(cdp,`document.body.dataset.page==='site' && document.querySelector('#appAddressInput').value===${JSON.stringify(url)}`,'Website missing: '+url);const id=await active();await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(id)},'!!document.querySelector("#fixture")')`,'Native fixture missing');return id;};
 const activate=async id=>{await click(`[data-browser-tab="${id}"]`);await waitFor(cdp,`document.querySelector('[data-browser-tab="${id}"]').getAttribute('aria-selected')==='true' && document.body.dataset.page==='site'`,'Website activation failed');};
 const fill=async values=>{await cdp.evaluate(`(()=>{const values=${JSON.stringify(values)};for(const [id,value] of Object.entries(values)){const e=document.querySelector('#'+id);if(typeof value==='boolean')e.checked=value;else e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}))}})()`);};
 const out=path.join(root,'release','web-extensions-preview');fs.mkdirSync(out,{recursive:true});
 const shot=async name=>{await sleep(300);const image=await cdp.evaluate('window.alleyDesktop.testShot()');fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.split(',')[1],'base64'));};
 try{
  await start();const first=await open('https://pan.quark.cn/s/rain-alley-first');
  assert.equal((await state(first)).linkSwift.enabled,false);await openPanel();
  assert.equal(await cdp.evaluate('document.querySelector("#linkSwiftToggle").disabled'),false);
  assert.ok((await cdp.evaluate('window.alleyDesktop.testState()')).views.every(v=>v.bounds.width===0));
  await click('#linkSwiftToggle');await ready();
  await waitFor(cdp,`window.alleyDesktop.webExtensionsState(${JSON.stringify(first)}).then(s=>s.linkSwift.active&&s.linkSwift.enabled)`,'LinkSwift did not become active');
  assert.equal(await web(first,'!!window.__rainAlleyLinkSwiftInjected'),true);await shot('01-linkswift-enabled');await closePanel();
  await waitFor(cdp,`window.alleyDesktop.testState().then(s=>s.views.some(v=>v.id===${JSON.stringify(first)}&&v.bounds.width>0))`,'Native bounds did not restore after close');
  await cdp.evaluate(`window.alleyDesktop.reloadWebsite(${JSON.stringify(first)})`);
  await waitFor(cdp,`window.alleyDesktop.webExtensionsState(${JSON.stringify(first)}).then(s=>s.linkSwift.active)`,'LinkSwift failed to restore on reload');
  const second=await open('https://pan.quark.cn/s/rain-alley-second');assert.equal((await state(second)).linkSwift.enabled,false);assert.equal((await state(first)).linkSwift.enabled,true);
  await cdp.evaluate(`window.alleyDesktop.setLinkSwiftEnabled(${JSON.stringify(second)},true)`);
  const baidu=await open('https://pan.baidu.com/s/rain-alley-probe');await cdp.evaluate(`window.alleyDesktop.setLinkSwiftEnabled(${JSON.stringify(baidu)},true)`);
  await web(first,'GM_setValue("same_provider_probe","quark-only");GM_setClipboard("same-frame-probe")');
  await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(second)},'GM_getValue("same_provider_probe") === "quark-only"')`,'Same-provider settings failed to sync');
  assert.equal(await web(baidu,'GM_getValue("same_provider_probe","missing")'),'missing','Cross-provider settings were leaked');
  await waitFor(cdp,"window.alleyDesktop.testProbe().then(p=>p.clipboard.includes('same-frame-probe'))",'Legitimate same-frame bridge was rejected');
  const clipboardBefore=(await cdp.evaluate('window.alleyDesktop.testProbe()')).clipboard.length;
  const frameScript='parent.postMessage('+JSON.stringify({__rainAlleyLinkSwiftStorage:true,action:'set',key:'frame_probe',value:'forged'})+',"*");parent.postMessage('+JSON.stringify({__rainAlleyLinkSwiftClipboard:true,value:'frame-forged'})+',"*");parent.postMessage('+JSON.stringify({__rainAlleyLinkSwiftStorageSync:true,action:'set',key:'frame_probe',value:'forged'})+',"*");';
  await web(first,`(()=>{const frame=document.createElement('iframe');frame.sandbox='allow-scripts';frame.srcdoc=${JSON.stringify('<script>'+frameScript+'</script>')};document.body.append(frame)})()`);await sleep(250);
  const probe=await cdp.evaluate('window.alleyDesktop.testProbe()');assert.equal(probe.values.quark?.frame_probe,undefined);assert.equal(probe.clipboard.length,clipboardBefore);assert.equal(await web(first,'GM_getValue("frame_probe","missing")'),'missing','Frame forged the in-page response/storage bridge');
  await cdp.evaluate(`window.alleyDesktop.setLinkSwiftEnabled(${JSON.stringify(second)},false)`);await cdp.evaluate(`window.alleyDesktop.setLinkSwiftEnabled(${JSON.stringify(baidu)},false)`);
  await activate(first);await openPanel();await click('#linkSwiftToggle');await ready();
  await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(first)},'!window.__rainAlleyLinkSwiftInjected')`,'Turning off failed to remove injected scripts');
  assert.equal((await state(first)).linkSwift.active,false);assert.equal(await cdp.evaluate(`window.alleyDesktop.testBridge(${JSON.stringify(first)})`),true);await closePanel();
  const ordinary=await open('https://vault.600318.xyz/extensions');await openPanel();
  assert.equal(await cdp.evaluate('document.querySelector("#linkSwiftToggle").disabled'),true);
  assert.equal(await cdp.evaluate(`window.alleyDesktop.setLinkSwiftEnabled(${JSON.stringify(ordinary)},true).then(()=>false,()=>true)`),true);
  await click('#extensionNew');await fill({extensionName:'阅读微光',extensionDescription:'只在资源网站增强阅读。',extensionMatches:'https://vault.600318.xyz/*',extensionJs:'document.body.dataset.extensionRuns=String(Number(document.body.dataset.extensionRuns||0)+1);document.body.dataset.bridge=[typeof require,typeof process,typeof window.alleyDesktop].join(",");const p=document.createElement("p");p.id="custom-marker";p.textContent="阅读扩展已启用";document.body.append(p);',extensionCss:'#fixture { color: rgb(20, 90, 160) !important; }',extensionEnabled:false});
  await click('#extensionSave');await ready();let scripts=(await state(ordinary)).scripts;assert.equal(scripts.length,1);let id=scripts[0].id;
  assert.equal(scripts[0].enabled,false);assert.equal(await web(ordinary,'!!document.querySelector("#custom-marker")'),false);
  await click(`[data-extension-id="${id}"] [data-extension-enable]`);await ready();assert.equal((await state(ordinary)).scripts[0].enabled,false,'Cancelled consent enabled code');
  await cdp.evaluate('window.alleyDesktop.testConfig({consent:true})');await click(`[data-extension-id="${id}"] [data-extension-enable]`);await ready();
  await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(ordinary)},'!!document.querySelector("#custom-marker")')`,'Enabled JS did not affect native DOM');
  assert.equal(await web(ordinary,'document.body.dataset.bridge'),'undefined,undefined,undefined');assert.equal(await web(ordinary,'document.body.dataset.extensionRuns'),'1');assert.equal(await web(ordinary,'getComputedStyle(document.querySelector("#fixture")).color'),'rgb(20, 90, 160)');
  await closePanel();await shot('02-custom-effect');await openPanel();
  await fill({extensionJs:'document.body.dataset.edited="yes";document.body.append(Object.assign(document.createElement("p"),{id:"custom-marker",textContent:"编辑后的扩展"}));',extensionEnabled:true});
  await click('#extensionSave');await ready();await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(ordinary)},'document.body.dataset.edited==="yes"')`,'Edited code not applied after reload');
  await fill({extensionJs:'function {',extensionEnabled:true});await click('#extensionSave');await ready();assert.match(await cdp.evaluate('document.querySelector("#extensionFeedback").textContent'),/语法/);assert.equal((await state(ordinary)).scripts[0].js.includes('dataset.edited'),true);
  await fill({extensionJs:'document.body.dataset.edited="yes";'});
  await click(`[data-extension-id="${id}"] [data-extension-enable]`);await ready();await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(ordinary)},'!document.querySelector("#custom-marker") && !document.body.dataset.edited')`,'Disable did not clear old side effects');
  await click(`[data-extension-id="${id}"] [data-extension-delete]`);await click(`[data-extension-id="${id}"] .we-inline-confirm .we-danger`);await ready();assert.equal((await state(ordinary)).scripts.length,0);
  await click('#extensionNew');if(await cdp.evaluate('!document.querySelector("#extensionDraftPrompt").hidden'))await click('[data-discard]');
  const imported=path.join(base,'reading.user.js');fs.writeFileSync(imported,'// ==UserScript==\n// @name 导入的阅读脚本\n// @match https://vault.600318.xyz/*\n// @grant none\n// ==/UserScript==\ndocument.body.dataset.imported="yes";');
  await cdp.evaluate(`window.alleyDesktop.testConfig({file:${JSON.stringify(imported)}})`);await click('#extensionImport');await ready();assert.equal(await cdp.evaluate('document.querySelector("#extensionName").value'),'导入的阅读脚本');assert.equal(await cdp.evaluate('document.querySelector("#extensionEnabled").checked'),false);assert.equal((await state(ordinary)).scripts.length,0);await shot('03-import-draft');
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:680,deviceScaleFactor:1,mobile:false});await cdp.evaluate('document.documentElement.dataset.theme="light"');await shot('04-light-compact');
  assert.equal(await cdp.evaluate('document.querySelector("#webExtensionsDialog").scrollWidth<=document.querySelector("#webExtensionsDialog").clientWidth+2'),true);
  await closePanel();const saved=await cdp.evaluate(`window.alleyDesktop.saveWebExtension(${JSON.stringify({name:'重启恢复验证',description:'本机验收',matches:['https://vault.600318.xyz/*'],js:'document.body.dataset.restored="yes";',css:'',enabled:true})})`);assert.ok(saved.script.enabled);
  await stop();await start();const restored=await open('https://vault.600318.xyz/restored');await waitFor(cdp,`window.alleyDesktop.testWeb(${JSON.stringify(restored)},'document.body.dataset.restored==="yes"')`,'Custom enabled state did not survive restart');
  assert.equal((await state(restored)).scripts.length,1);assert.equal((await state(restored)).linkSwift.enabled,false);
  fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({result:'PASS',checks:['LinkSwift opt-in per tab','native injection','reload restores opt-in','disable reload clears script and revokes bridge','unsupported page cannot enable LinkSwift','modal hides/restores native bounds','custom default off','native consent cancellation','isolated world has no Node/app bridge','JS and CSS applied','edit reloads and replaces effects','syntax error keeps old saved code','disable/delete clears effects','import is unsaved disabled draft','960x680 light/dark layouts','custom persistence across app restart']},null,2));
  await stop();console.log('PASS: LinkSwift live enable/disable, reload/per-tab isolation and revoked bridge; custom JS/CSS lifecycle, native consent, isolation, import draft, restart persistence and modal bounds. Previews: '+out);
 }catch(error){throw Error(error.stack+'\nElectron output:\n'+output.slice(-2500));}
 finally{try{socket?.close();}catch{}if(app?.exitCode===null)spawnSync('taskkill.exe',['/PID',String(app.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
