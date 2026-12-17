const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');

async function run() {
  const preview = process.argv.includes('--preview');
  const base = fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(), 'alley-offline-'));
  const appRoot = createTestApp(base), profile = path.join(base,'profile'), log = path.join(base,'network.log');
  fs.mkdirSync(profile, { recursive:true });
  fs.writeFileSync(path.join(profile,'preferences.json'), JSON.stringify({ favorites:['street-postcard'], webBookmarks:[{url:'https://vault.600318.xyz/old',title:'测试收藏'}], theme:'dark' }));
  const preload = path.join(appRoot,'src','preload.cjs');
  let source = fs.readFileSync(preload, 'utf8');
  source = source.replace("resumeAccount: async () => ({ username: 'CS2RUNTIME' }),", "resumeAccount: () => ipcRenderer.invoke('account:resume'),");
  source = source.replace("getComments: async () => ({ comments: [] }),", "getComments: (featureId, before) => ipcRenderer.invoke('module:get-comments', featureId, before),");
  source = source.replace("openWebsite: async (url, _approved, tabId) => ({ id: tabId || 'test-tab', url, title: '测试分享页', loading: false }),", "openWebsite: (url, approved, tabId) => ipcRenderer.invoke('site:open', url, approved, tabId),");
  fs.writeFileSync(preload,source);
  const main = path.join(appRoot,'src','main.cjs');
  source = fs.readFileSync(main,'utf8');
  const replace = (before, after) => { assert.ok(source.includes(before), before); source = source.replace(before, after); };
  replace('async function requestApi(route,', `async function offlineTestFetch(value, options) {
    const route = new URL(value).pathname;
    fsSync.appendFileSync(${JSON.stringify(log)}, route+'\\n');
    if (route==='/api/login') {
      const input=JSON.parse(options.body);
      if(input.username==='SlowReader') await new Promise(resolve=>setTimeout(resolve,350));
      return Response.json({account:{username:input.username,role:'player'},session:{token:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+3600}});
    }
    if (route==='/api/updates/latest') return Response.json({release:{version:'9.9.9',fileName:'CS2人机工坊-Setup-9.9.9.exe',quarkUrl:'https://pan.quark.cn/s/123456abcdef',sha256:'b'.repeat(64),size:4096}});
    return Response.json({profile:{displayName:'本机读者'},comments:[]});
  }
  async function requestApi(route,`);
  replace('response = await net.fetch(apiUrl(route),', 'response = await offlineTestFetch(apiUrl(route),');
  replace('return net.fetch(url, { ...options, signal:', 'return offlineTestFetch(url, { ...options, signal:');
  replace('  configureSiteSession();', `  configureSiteSession();
  session.fromPartition('persist:rain-alley-sites').protocol.handle('https', () => new Response('<!doctype html><html><title>离线模式浏览器验证</title><h1>应用内测试网页</h1>', {headers:{'content-type':'text/html; charset=utf-8'}}));`);
  fs.writeFileSync(main,source);
  const env={...process.env,RAIN_ALLEY_TEST_MODE:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  let proc, socket, cdp, keep = false;
  const launch = async () => {
    const port = await freePort();
    proc = spawn(path.join(__dirname,'../node_modules/electron/dist/electron.exe'),[appRoot,`--remote-debugging-port=${port}`,'--remote-allow-origins=*',`--user-data-dir=${profile}`],{env,detached:preview,stdio:'ignore'});
    socket = new WebSocket((await waitForTarget(port,proc)).webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    cdp=connectCdp(socket);
  };
  const click = selector => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const waitMode = mode => waitFor(cdp, `document.body.dataset.accountMode === '${mode}'`, `Mode ${mode} missing.`);
  const readLog = () => fs.existsSync(log) ? fs.readFileSync(log,'utf8') : '';
  const route = value => cdp.evaluate(`{const input=document.querySelector('#appAddressInput');input.value=${JSON.stringify(value)};input.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));}`);
  try {
    await launch();
    await waitFor(cdp,"document.readyState==='complete' && !document.querySelector('#authScreen').hidden && !document.querySelector('#enterOfflineButton').disabled",'Login did not show offline entry.');
    await click('#enterOfflineButton');
    await waitMode('offline').catch(async cause => { throw new Error(`${cause.message} ${await cdp.evaluate("document.querySelector('#authFeedback').textContent")}`); });
    await waitFor(cdp,"document.body.dataset.page==='scene' && document.querySelector('#authScreen').hidden",'Offline home missing');
    if (preview) { keep=true; proc.unref(); console.log(`离线主页预览已打开（PID ${proc.pid}）。`); return; }
    assert.equal(await cdp.evaluate("document.querySelector('#webBookmarksModeButton').hidden && document.querySelector('#siteBookmarkButton').hidden && document.querySelector('#appUpdateBanner').hidden"),true);
    await click('#collectionBrowserTab');
    assert.equal(await cdp.evaluate("document.querySelector('#favoritesModeButton').hidden && document.querySelector('#webBookmarksModeButton').hidden && document.querySelector('#allFeaturesModeButton').getAttribute('aria-pressed')==='true'"),true);
    assert.equal(await cdp.evaluate("[...document.querySelectorAll('[data-favorite-id]')].every(el=>getComputedStyle(el).display==='none')"),true);
    await route('rainalley://app/feature/cs2-bots');
    await waitFor(cdp,"document.body.dataset.page==='detail' && !!document.querySelector('#installCs2Package')",'Built-in plugin entry missing in offline mode.');
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('#commentsPanel')).display"),'none');
    await click('#newBrowserTabButton');
    await route('https://vault.600318.xyz/');
    await waitFor(cdp,"document.body.dataset.page==='site' && !document.querySelector('#siteLinkSwiftButton').disabled",'Offline browser or extension entry missing.');
    await click('#siteLinkSwiftButton');
    await waitFor(cdp,"document.querySelector('#webExtensionsDialog')?.open === true",'Browser extensions did not open.');
    await cdp.evaluate("document.querySelector('#webExtensionsDialog').close()");
    await click('#settingsButton');
    await waitFor(cdp,"document.body.dataset.page==='settings'",'Local settings did not open.');
    assert.equal(await cdp.evaluate("document.querySelector('.account-settings-card').hidden && document.querySelector('#appUpdateCheck').hidden"),true);
    const checks = await cdp.evaluate(`(async()=>{const d=window.alleyDesktop; const blocked = await Promise.all([d.saveState({favorites:['cs2-bots']}),d.saveState({webBookmarks:[]}),d.getPublicProfile('PreviewReader'),d.management({action:'list'}),d.communityPublish({}),d.communityList(),d.communityLoadDraft(),d.getComments('cs2-bots'),d.openAppUpdateDownload('offline-test')].map(p=>p.then(()=>false,()=>true)));return {blocked,state:await d.getState(),update:await d.checkAppUpdate(),install:await d.installAppUpdate(),resume:await d.resumeAccount()};})()`);
    assert.deepEqual(checks.blocked, Array(9).fill(true));
    assert.deepEqual(checks.state.preferences.favorites,[]);
    assert.deepEqual(checks.state.preferences.webBookmarks,[]);
    assert.equal(checks.update.latest,null);
    assert.equal(checks.install,false);
    assert.equal(checks.resume,null);
    assert.equal(readLog(),'');
    socket.close(); const stopped=once(proc,'exit'); proc.kill(); await stopped;
    await launch(); await waitMode('offline');
    assert.equal(readLog(),'');
    await click('#accountModeButton');
    await waitMode('login');
    assert.equal(await cdp.evaluate("!document.querySelector('#authScreen').hidden && !document.querySelector('#loginForm').hidden && document.activeElement.id==='loginUsername'"),true);
    await cdp.evaluate("document.querySelector('#loginUsername').value='PreviewReader';document.querySelector('#loginPassword').value='FixturePassword123';document.querySelector('#loginForm').requestSubmit()");
    await waitMode('online');
    assert.equal(await cdp.evaluate("document.querySelector('#collectionBrowserTab').textContent"),'收藏');
    assert.deepEqual(await cdp.evaluate("window.alleyDesktop.getState().then(s=>s.preferences.favorites)"),['street-postcard']);
    await cdp.evaluate('window.alleyDesktop.checkAppUpdate()');
    await waitFor(cdp,"!document.querySelector('#appUpdateBanner').hidden",'Logged-in update notice missing');
    await click('#accountModeButton'); await waitMode('offline');
    assert.equal(await cdp.evaluate("document.querySelector('#appUpdateBanner').hidden"),true);
    const onlineLog = readLog();
    await cdp.evaluate('window.alleyDesktop.checkAppUpdate()');
    assert.equal(readLog(),onlineLog);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile,'preferences.json'),'utf8')).favorites,['street-postcard']);
    await click('#accountModeButton'); await waitMode('login');
    const race = await cdp.evaluate(`(async()=>{const d=window.alleyDesktop;const login=d.login({username:'SlowReader',password:'FixturePassword123'}).then(()=>false,()=>true);await new Promise(r=>setTimeout(r,70));await d.setOfflineMode(true);return {blocked:await login, mode:(await d.getState()).offlineMode, session:await d.resumeAccount()};})()`);
    assert.deepEqual(race,{blocked:true,mode:true,session:null});
    console.log('PASS offline entry, retained mode on restart, local plugin/browser/extensions, IPC denial, account switches and stale login blocking.');
  } finally { socket?.close(); if (!keep && proc?.exitCode===null) proc.kill(); }
}
run().catch(cause=>{console.error(cause);process.exitCode=1;});
