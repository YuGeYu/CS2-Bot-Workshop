// Independent top-level tool tabs: real Electron UI, offline native web views.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn,spawnSync} = require('node:child_process');
const {createTestApp,freePort,waitForTarget,connectCdp,waitFor} = require('./cs2-install-runtime-check.cjs');
const root=path.resolve(__dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(){
  const {features}=await import('../src/features.js');
  const base=fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR||require('node:os').tmpdir(),'independent-tabs-'));
  const appRoot=createTestApp(base),preload=path.join(appRoot,'src/preload.cjs'),main=path.join(appRoot,'src/main.cjs');
  let source=fs.readFileSync(preload,'utf8');
  const hooks=[
    ["developerAvailable: () => ipcRenderer.invoke('account:developer-available'),","developerAvailable: async () => false,"],
    ["getPublicProfile: (username) => ipcRenderer.invoke('profile:get-public', username),","getPublicProfile: async () => ({account:{username:'CS2RUNTIME',createdAt:1790000000},profile:{displayName:'工坊来客'}}),"],
    ["openWebsite: async (url, _approved, tabId) => ({ id: tabId || 'test-tab', url, title: '测试分享页', loading: false }),","openWebsite: (url,approved,tabId) => ipcRenderer.invoke('site:open',url,approved,tabId),"],
  ];
  for(const [from,to] of hooks){assert.ok(source.includes(from),'Missing fixture hook: '+from);source=source.replace(from,to);}
  source=source.replace("  minimize: () =>","  testNext: () => ipcRenderer.invoke('test:next-web'),\n  minimize: () =>");
  fs.writeFileSync(preload,source);
  fs.appendFileSync(main,`\n// Isolated offline native-page fixture; not in production code.\napp.whenReady().then(()=>session.fromPartition('persist:rain-alley-sites').protocol.handle('https',request=>new Response('<!doctype html><meta charset="utf-8"><title>离线网页核验</title><h1>独立网页标签</h1><p>此页面仅核验应用内导航，不访问外网。</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})));ipcMain.handle('test:next-web',()=>websiteViews.get(activeWebsiteId).webContents.loadURL('https://vault.600318.xyz/next'));\n`);
  const port=await freePort(),env={...process.env,RAIN_ALLEY_TEST_MODE:'1',RAIN_ALLEY_UI_RUNTIME:'1'};delete env.ELECTRON_RUN_AS_NODE;
  const app=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),[appRoot,'--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+path.join(base,'profile')],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let socket,output='';app.stdout.on('data',c=>output+=c);app.stderr.on('data',c=>output+=c);
  const out=path.join(root,'release','independent-tabs-preview');fs.mkdirSync(out,{recursive:true});
  try{
    const target=await waitForTarget(port,app);socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no;});const cdp=connectCdp(socket);
    await waitFor(cdp,"document.body.dataset.page==='scene'",'Home did not load');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    const click=s=>cdp.evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);
    const location=()=>cdp.evaluate("({label:document.querySelector('#appAddressInput').value,readOnly:document.querySelector('#appAddressInput').readOnly,back:document.querySelector('#addressBack').disabled,forward:document.querySelector('#addressForward').disabled,refresh:document.querySelector('#addressRefresh').disabled,page:document.body.dataset.page,active:document.querySelector('#websiteTabs .is-active [data-browser-tab]')?.dataset.browserTab})");
    const activate=async id=>{await click(`[data-browser-tab="${id}"]`);await waitFor(cdp,`document.querySelector('[data-browser-tab="${id}"]')?.getAttribute('aria-selected')==='true'`,'Tab did not activate: '+id);};
    const shot=async name=>{await sleep(350);const image=await cdp.send('Page.captureScreenshot');fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'));};
    const openHomeTool=async id=>{
      await click('#homeBrowserTab');
      await click(`.home-envelope-open[data-feature-id="${id}"]`);
      await waitFor(cdp,`document.querySelector('[data-browser-tab="tool-${id}"]')?.getAttribute('aria-selected')==='true' && !document.querySelector('#appAddressInput').value.startsWith('rainalley:')`,'Tool did not own its top-level tab: '+id);
      const f=features.find(x=>x.id===id);
      const page = f.kind==='website' ? 'site' : ({'netdisk-links':'netdisk','profile-page':'profile',notebook:'notebook','player-letters':'player-letters'})[id] || 'detail';
      await waitFor(cdp,`document.body.dataset.page===${JSON.stringify(page)}`,'Wrong tool surface: '+id);
    };
    assert.deepEqual(await location(),{label:'工坊主页',readOnly:true,back:true,forward:true,refresh:true,page:'scene'});
    while(await cdp.evaluate("!document.querySelector('#homeLoadMore').hidden"))await click('#homeLoadMore');
    await click('.home-envelope-favorite[data-favorite-id="bilidesk"]');
    await waitFor(cdp,"document.querySelector('.home-envelope-favorite[data-favorite-id=bilidesk]').getAttribute('aria-pressed')==='true'",'Favorite not saved');
    await click('#collectionBrowserTab');await click('#favoritesModeButton');
    await click('#featureGrid [data-feature-id="bilidesk"]');
    await waitFor(cdp,"document.body.dataset.page==='detail' && document.querySelector('#appAddressInput').value==='BiliDesk · 工坊观影'",'Favorite did not open a standalone tool');
    let current=await location();assert.equal(current.active,'tool-bilidesk');assert.ok(current.readOnly&&current.back&&current.forward&&current.refresh);
    assert.equal(await cdp.evaluate("document.querySelector('#collectionBrowserTab').getAttribute('aria-selected')"),'false');
    assert.equal(await cdp.evaluate("document.querySelectorAll('#detailBack,#netdiskBack,#detailPage .subpage-separator').length"),0);
    await cdp.evaluate("document.querySelector('#commentInput').value='BiliDesk 独立标签草稿';document.querySelector('#detailPage').scrollTop=160");
    const scroll=await cdp.evaluate("document.querySelector('#detailPage').scrollTop");
    assert.ok(scroll>0,'Tool page must own an actual scroll position before testing retention');
    await shot('01-bilidesk');
    await openHomeTool('xcmusic');await cdp.evaluate("document.querySelector('#commentInput').value='XCMusic 独立标签草稿'");
    await activate('tool-bilidesk');
    assert.equal(await cdp.evaluate("document.querySelector('#commentInput').value"),'BiliDesk 独立标签草稿');
    assert.equal(await cdp.evaluate("document.querySelector('#detailPage').scrollTop"),scroll,'Tool scroll was lost');
    await cdp.evaluate("document.querySelector('#commentInput').focus()");
    await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await click('#addressBack');await click('#addressForward');await click('#addressRefresh');
    await cdp.evaluate("document.querySelector('#addressForm').requestSubmit()");
    assert.equal((await location()).active,'tool-bilidesk');assert.equal((await location()).label,'BiliDesk · 工坊观影');
    await openHomeTool('netdisk-links');await cdp.evaluate("document.querySelector('#netdiskInput').value='网盘工具独立草稿'");
    await activate('tool-xcmusic');assert.equal(await cdp.evaluate("document.querySelector('#commentInput').value"),'XCMusic 独立标签草稿');
    await activate('tool-netdisk-links');assert.equal(await cdp.evaluate("document.querySelector('#netdiskInput').value"),'网盘工具独立草稿');
    await shot('02-netdisk');
    // All catalog entries own stable, unique tabs. Reopening never duplicates them.
    for(const feature of features){
      await openHomeTool(feature.id);
      assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-browser-tab="tool-${feature.id}"]').length`),1);
      const state=await location();
      if(feature.kind!=='website'){assert.equal(state.label,feature.name);assert.ok(state.readOnly&&state.back&&state.forward&&state.refresh);}
      else{assert.ok(!state.readOnly&&/^https:\/\//.test(state.label));}
      await openHomeTool(feature.id);
      assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-browser-tab="tool-${feature.id}"]').length`),1);
    }
    assert.equal(await cdp.evaluate("document.querySelectorAll('#websiteTabs .browser-tab').length"),features.length);
    // Native website history is scoped to that website, never the collection/tool history.
    await activate('tool-resource-vault');await cdp.evaluate('window.alleyDesktop.testNext()');
    await waitFor(cdp,"document.querySelector('#appAddressInput').value==='https://vault.600318.xyz/next' && !document.querySelector('#addressBack').disabled",'Native back history not available');
    await click('#addressBack');await waitFor(cdp,"document.querySelector('#appAddressInput').value==='https://vault.600318.xyz/' && !document.querySelector('#addressForward').disabled",'Native back left its website tab');
    await click('#addressForward');await waitFor(cdp,"document.querySelector('#appAddressInput').value==='https://vault.600318.xyz/next'",'Native forward did not restore website');
    assert.equal((await location()).active,'tool-resource-vault');
    await click('#newBrowserTabButton');assert.equal((await location()).readOnly,false);assert.equal((await location()).label,'');
    await click('#homeBrowserTab');
    const ids=await cdp.evaluate("[...document.querySelectorAll('[data-close-browser-tab]')].map(x=>x.dataset.closeBrowserTab)");
    for(const id of ids)await click(`[data-close-browser-tab="${id}"]`);
    await waitFor(cdp,"document.querySelectorAll('#websiteTabs .browser-tab').length===0",'Tabs failed to close');
    // The final tool was opened from favorites, but closing it goes to home, not favorites.
    await click('#collectionBrowserTab');await click('#favoritesModeButton');await click('#featureGrid [data-feature-id="bilidesk"]');
    await waitFor(cdp,"document.querySelector('[data-browser-tab=tool-bilidesk]')?.getAttribute('aria-selected')==='true'",'Final favorite tool not active');
    await click('[data-close-browser-tab="tool-bilidesk"]');
    await waitFor(cdp,"document.body.dataset.page==='scene' && document.querySelector('#appAddressInput').value==='工坊主页'",'Closing the final tool returned to favorites');
    await openHomeTool('bilidesk');await openHomeTool('xcmusic');await activate('tool-bilidesk');
    await shot('03-peer-tabs');
    await cdp.evaluate("document.querySelector('#themeSelect').value='light';document.querySelector('#themeSelect').dispatchEvent(new Event('change',{bubbles:true}))");
    await shot('04-light');
    fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({result:'PASS',toolCount:features.length,toolIds:features.map(f=>'tool-'+f.id),checks:['tool opened from favorites is top-level','one stable tab per tool','no internal URL labels','no collection parent controls','draft and scroll retention','Escape/back/refresh do not return to favorites','native per-website back/forward','editable web and new tab addresses','closing last tool goes home','dark and light screenshots']},null,2));
    console.log('PASS: '+features.length+' independent tool tabs, readable page labels, retained drafts/scroll, no favorites fallback, native web history, closing-last-tool home, and theme previews.');
  }catch(error){throw Error(error.stack+'\nElectron output:\n'+output.slice(-2000));}
  finally{socket?.close();if(app.exitCode===null)spawnSync('taskkill.exe',['/PID',String(app.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
