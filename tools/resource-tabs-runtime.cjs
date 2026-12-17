// Real renderer + resource/player IPC; web responses are fixtures, no external browser/network.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');
const root = path.resolve(__dirname, '..');
const resources = require('../src/external-resources.json');
const share = resources.bilidesk.quarkUrl;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  return { socket, cdp: connectCdp(socket) };
}
async function run() {
  const native = process.argv.includes('--native');
  const base = fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || require('node:os').tmpdir(), 'resource-tabs-'));
  const appRoot = createTestApp(base), preload = path.join(appRoot, 'src/preload.cjs'), main = path.join(appRoot, 'src/main.cjs');
  let source = fs.readFileSync(preload, 'utf8');
  source = source.replace("developerAvailable: () => ipcRenderer.invoke('account:developer-available'),", "developerAvailable: async () => false,");
  source = source.replace("getPublicProfile: (username) => ipcRenderer.invoke('profile:get-public', username),", "getPublicProfile: async () => ({profile:{displayName:'工坊来客'}}),");
  const from = "openWebsite: async (url, _approved, tabId) => ({ id: tabId || 'test-tab', url, title: '测试分享页', loading: false }),";
  assert.ok(source.includes(from));
  source = source.replace(from, native ? "openWebsite: async (url, approved, tabId) => { await ipcRenderer.invoke('test:record-web', {url,tabId}); return ipcRenderer.invoke('site:open',url,approved,tabId); }," : "openWebsite: async (url, _approved, tabId) => { await ipcRenderer.invoke('test:record-web', {url,tabId}); return { id: tabId, url, title: new URL(url).hostname, loading: false }; },");
  source = source.replace("  minimize: () =>", "  testTabStats: () => ipcRenderer.invoke('test:tab-stats'),\n  testCapture: () => ipcRenderer.invoke('test:capture'),\n  minimize: () =>");
  fs.writeFileSync(preload, source);
  fs.appendFileSync(main, `\n// Isolated verification hooks; never included in production source.\nconst testExternal=[],testWeb=[];shell.openExternal=async value=>{testExternal.push(value);};ipcMain.handle('test:record-web',(_e,value)=>{testWeb.push(value);return true;});ipcMain.handle('test:tab-stats',()=>({external:testExternal,web:testWeb,views:[...websiteViews.values()].map(v=>({url:v.webContents.getURL(),isolated:v.webContents.session!==windowRef.webContents.session,nodeIntegration:v.webContents.getLastWebPreferences().nodeIntegration}))}));ipcMain.handle('test:capture',()=>windowRef.capturePage().then(image=>image.toDataURL()));\n`);
  if (native) fs.appendFileSync(main, `\napp.whenReady().then(()=>session.fromPartition('persist:rain-alley-sites').protocol.handle('https',request=>new Response('<!doctype html><meta charset="utf-8"><title>资源分享 · 离线核验</title><style>body{background:#101214;color:#eee;font:18px/1.8 "Microsoft YaHei",sans-serif;padding:70px}small{color:#9bd9c2}h1{font-size:38px}</style><small>CS2人机工坊 · 原生网页标签</small><h1>资源分享已在新标签页打开</h1><p>这是隔离测试中的离线页面，用于核验跳转与网页视图。<br>不会下载文件，也不会唤起外部浏览器。</p><p>'+new URL(request.url).hostname+'</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})));\n`);
  const port = await freePort(), env = { ...process.env, RAIN_ALLEY_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = spawn(path.join(root,'node_modules/electron/dist/electron.exe'), [appRoot,'--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+path.join(base,'profile')], {env,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let output = '', socket, childSocket;
  app.stdout.on('data', chunk => output += chunk); app.stderr.on('data', chunk => output += chunk);
  const screenshots = path.join(root,'release','resource-tabs-preview'); fs.mkdirSync(screenshots,{recursive:true});
  try {
    const connection = await connect(await waitForTarget(port,app)); socket=connection.socket; const cdp=connection.cdp;
    await waitFor(cdp,"document.body.dataset.page==='scene'",'Home not ready');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    const click = selector => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const route = async id => {
      await cdp.evaluate(`document.querySelector('#appAddressInput').value=${JSON.stringify('rainalley://app/feature/'+id)};document.querySelector('#addressForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`);
      await waitFor(cdp,"document.body.dataset.page==='detail'",'Tool did not open: '+id);
    };
    const siteTabs = () => cdp.evaluate("document.querySelectorAll('#websiteTabs [aria-controls=sitePage]').length");
    const active = () => cdp.evaluate("document.querySelector('#websiteTabs .is-active [data-browser-tab]')?.dataset.browserTab");
    const shot = async name => { await sleep(300); if(native) {const image=await cdp.evaluate('window.alleyDesktop.testCapture()');fs.writeFileSync(path.join(screenshots,'native-'+name+'.png'),Buffer.from(image.split(',')[1],'base64'));} else {const image=await cdp.send('Page.captureScreenshot');fs.writeFileSync(path.join(screenshots,name+'.png'),Buffer.from(image.data,'base64'));} };
    const expected = [];
    for (const [id,selector,url] of [
      ['bilidesk','[data-bili="download"]',share],
      ['xcmusic','[data-xcm="download"]',resources.xcmusic.quarkUrl],
      ['cs2-inventory','#inventoryRuntimeDownload',resources['cs2-runtime'].quarkUrl],
      ['cs2-demo','#demoRuntimeDownload',resources['cs2-runtime'].quarkUrl],
      ['cs2-bots','#downloadCs2Package','https://github.com/ed0ard/CS2-Bot-Improver/releases/tag/v1.4.10'],
    ]) {
      await route(id);
      await waitFor(cdp,`!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`,'Download button not ready: '+id);
      const toolTab=await active(), before=await siteTabs();
      if (id==='bilidesk') await shot('01-bilidesk-tool');
      await click(selector);
      await waitFor(cdp,`document.body.dataset.page==='site' && document.querySelector('#appAddressInput').value===${JSON.stringify(url)}`,'Share did not open inside app: '+selector);
      assert.equal(await siteTabs(),before+1,'Share must create exactly one NEW site tab');
      const tabId=await active(); expected.push({id,tabId,url});
      assert.notEqual(tabId,toolTab);
      await click(`[data-browser-tab="${toolTab}"]`);
      await waitFor(cdp,"document.body.dataset.page==='detail'",'Original tool tab was lost');
      assert.ok(await cdp.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`));
      await click(`[data-browser-tab="${tabId}"]`);
      assert.equal(await cdp.evaluate("document.querySelector('#appAddressInput').value"),url,'Resource tab did not retain its URL');
      if (id==='bilidesk') await shot('02-share-new-tab');
    }
    await route('cs2-bots');
    await waitFor(cdp,"document.querySelector('#cs2ShareComment').hidden && document.querySelector('#netdiskCs2Package').hidden",'An unconfirmed Quark link must not be shown.');
    // Calling the shared resource entry from an existing website also creates a fresh tab.
    const before=await siteTabs(), original=await active();
    await cdp.evaluate("window.alleyDesktop.downloadResource('bilidesk')");
    await waitFor(cdp,`document.querySelectorAll('#websiteTabs [aria-controls=sitePage]').length===${before+1}`,'Resource reused the current website');
    await waitFor(cdp,"document.body.dataset.page==='site'",'Second resource navigation missing');
    assert.notEqual(await active(),original);
    // target=_blank source link uses another app tab, never overwrites the resource page.
    await route('bilidesk'); const beforeSource=await siteTabs();
    await click('.bili-manage a[target="_blank"]');
    await waitFor(cdp,`document.querySelectorAll('#websiteTabs [aria-controls=sitePage]').length===${beforeSource+1} && document.querySelector('#appAddressInput').value==='https://github.com/ABING1111/BiliDesk'`,'Source link ignored new-tab semantics');
    // Open a genuine isolated player tool window and exercise its bridge/link handlers.
    await cdp.evaluate(`window.alleyDesktop.communityOpen(${JSON.stringify({name:'资源跳转验证',description:'隔离测试，不执行安装。',html:'<a id="playerShare" href="'+share+'" target="_blank">资源分享</a>',backend:'',links:[share]})})`);
    let child;
    for (let n=0;n<80;n++) {const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();child=targets.find(t=>t.type==='page'&&t.url.startsWith('data:'));if(child)break;await sleep(100);}
    assert.ok(child,'Player tool window missing'); const player=await connect(child);childSocket=player.socket;
    await waitFor(player.cdp,"typeof rainTool==='object' && !!document.querySelector('#playerShare')",'Player tool not ready');
    assert.equal(await player.cdp.evaluate('typeof window.alleyDesktop'),'undefined');
    for (const method of ['bridge','anchor']) {
      const beforePlayer=await siteTabs();
      if(method==='bridge') await player.cdp.evaluate(`rainTool.openLink(${JSON.stringify(share)})`);
      else await player.cdp.evaluate("document.querySelector('#playerShare').click()");
      await waitFor(cdp,`document.querySelectorAll('#websiteTabs [aria-controls=sitePage]').length===${beforePlayer+1} && document.querySelector('#appAddressInput').value===${JSON.stringify(share)}`,'Player '+method+' escaped the app or reused a tab');
    }
    assert.equal(await player.cdp.evaluate("rainTool.openLink('javascript:alert(1)').then(()=>false,()=>true)"),true);
    await player.cdp.send('Page.close');childSocket.close();childSocket=null;
    // Policy remains authoritative: deny-all must not load, and never falls back externally.
    await click('#settingsButton'); await waitFor(cdp,"document.body.dataset.page==='settings'",'Settings not available');
    await cdp.evaluate("document.querySelector('#navigationPolicySetting').value='deny-all';document.querySelector('#navigationPolicySetting').dispatchEvent(new Event('change',{bubbles:true}))");
    await waitFor(cdp,"window.alleyDesktop.getState().then(s=>s.preferences.navigationPolicy==='deny-all')",'Policy was not saved');
    const countBeforeDenied=await cdp.evaluate("window.alleyDesktop.testTabStats().then(s=>s.web.length)");
    await cdp.evaluate("window.alleyDesktop.downloadResource('bilidesk')");await sleep(350);
    assert.equal(await cdp.evaluate("window.alleyDesktop.testTabStats().then(s=>s.web.length)"),countBeforeDenied,'Resource bypassed deny-all');
    assert.equal(await cdp.evaluate("window.alleyDesktop.downloadResource('missing').then(()=>false,()=>true)"),true);
    const stats=await cdp.evaluate('window.alleyDesktop.testTabStats()');assert.deepEqual(stats.external,[],'A web link invoked the external browser');
    if (native) { assert.ok(stats.views.length>=expected.length,'Native website views were not created');assert.ok(stats.views.every(v=>v.isolated&&!v.nodeIntegration),'Website account/runtime isolation was lost'); }
    fs.writeFileSync(path.join(screenshots,native?'native-checks.json':'checks.json'),JSON.stringify({result:'PASS',nativeViews:native?stats.views:undefined,resourceEntries:expected,externalBrowserCalls:stats.external.length,checks:['resource buttons','original tool retained','each request creates new tab','existing websites preserved','target=_blank source','player bridge and anchor','player bridge isolation','invalid protocol rejected','deny-all respected','invalid resource rejected']},null,2));
    assert.equal(new Set(expected.map(x=>x.tabId)).size,expected.length,'Resource tabs were reused');
    console.log('PASS: six resource controls, repeated resource requests, new-tab source link, player tool bridge/anchor, preserved tabs and policy; external browser calls = 0. Screenshots: '+screenshots);
  } catch(error) { throw Error(error.stack+'\nElectron output:\n'+output.slice(-2000)); }
  finally {childSocket?.close();socket?.close();if(app.exitCode===null)spawnSync('taskkill.exe',['/PID',String(app.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
