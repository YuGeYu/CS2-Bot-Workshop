const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawn}=require('node:child_process');
const {createTestApp,freePort,waitForTarget,connectCdp,waitFor}=require('./cs2-install-runtime-check.cjs');

async function run() {
  const preview=process.argv.includes('--preview');
  const base=fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(),'alley-release-preview-'));
  const app=createTestApp(base), preload=path.join(app,'src/preload.cjs');
  let source=fs.readFileSync(preload,'utf8');
  const actor={username:'PreviewOwner',role:'root'};
  const example={version:'1.1.0',fileName:'CS2人机工坊-Setup-1.1.0.exe',quarkUrl:'https://pan.quark.cn/s/123456abcdef',sha256:'a'.repeat(64),size:3072,notes:'本机预览记录，不向玩家发布。',source:'agent',actor:'AI Agent',publishedAt:Date.now()/1000,pausedAt:null};
  source=source.replace("resumeAccount: async () => ({ username: 'CS2RUNTIME' }),",`resumeAccount: async () => (${JSON.stringify(actor)}),`);
  source=source.replace("management: (value) => ipcRenderer.invoke('account:management', value),",`management: async value => {
    if (value.action==='list') return {actor:${JSON.stringify(actor)},users:[],total:0,nextAfter:null};
    if (value.action==='release-list') return {entries,minimumVersion:'1.0.0'};
    if (value.action==='release-publish') {
      if (value.confirmVersion!==value.version) throw new Error('未确认版本');
      entries.unshift({...value, fileName:'CS2人机工坊-Setup-'+value.version+'.exe', source:'owner',actor:'PreviewOwner',publishedAt:Date.now()/1000});
      return {release:entries[0]};
    }
    if (value.action==='release-pause') { if (value.confirmVersion!==entries[0].version) throw new Error('未确认版本'); entries[0].pausedAt=Date.now()/1000; entries[0].pausedBy='PreviewOwner'; return {release:entries[0]}; }
    throw new Error('此操作在本机预览中不可用。');
  },`);
  fs.writeFileSync(preload,`const entries = ${JSON.stringify(preview ? [example] : [])};\n`+source);
  const port=await freePort(), env={...process.env,RAIN_ALLEY_TEST_MODE:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  const proc=spawn(path.join(__dirname,'../node_modules/electron/dist/electron.exe'),[app,`--remote-debugging-port=${port}`,'--remote-allow-origins=*',`--user-data-dir=${path.join(base,'profile')}`],{env,detached:preview,stdio:'ignore'});
  let socket, keep=false;
  try {
    const target=await waitForTarget(port,proc);
    socket=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    const cdp=connectCdp(socket);
    await waitFor(cdp,"document.body.dataset.page==='scene' && !!document.querySelector('#managementEntry')",'Owner entry missing');
    await cdp.evaluate("document.querySelector('#managementEntry').click()");
    await waitFor(cdp,"document.querySelector('[data-release-entry]')?.hidden===false",'Release entry missing');
    await cdp.evaluate("document.querySelector('[data-release-entry]').click()");
    await waitFor(cdp,"document.querySelector('[data-release-publish]')?.disabled===false",'Release form unavailable');
    if (preview) {
      keep=true;
      proc.unref();
      console.log(`发布台已打开（本机模拟数据，PID ${proc.pid}）。`);
      return;
    }
    const values={version:'1.2.0',quarkUrl:example.quarkUrl,sha256:example.sha256,size:example.size,notes:'测试发布'};
    await cdp.evaluate(`{const f=document.querySelector('[data-release-form]');for(const [name,value] of Object.entries(${JSON.stringify(values)})) f.elements[name].value=value; f.elements.version.dispatchEvent(new Event('input')); f.requestSubmit();}`);
    const choose=async text=>cdp.evaluate(`[...document.querySelectorAll('.cs2-modal-overlay button')].find(b=>b.textContent===${JSON.stringify(text)}).click()`);
    await waitFor(cdp,"!!document.querySelector('.cs2-modal-overlay')",'No release confirmation');
    assert.match(await cdp.evaluate("document.querySelector('.cs2-modal-overlay').textContent"),/1\.2\.0/);
    await choose('返回修改');
    assert.match(await cdp.evaluate("document.querySelector('[data-release-history]').textContent"),/尚无/);
    await cdp.evaluate("document.querySelector('[data-release-form]').requestSubmit()");
    await waitFor(cdp,"!!document.querySelector('.cs2-modal-overlay')",'No second release confirmation');
    await choose('确认发布');
    await waitFor(cdp,"document.querySelector('[data-release-history]').textContent.includes('当前发布')",'Published record missing');
    await cdp.evaluate("document.querySelector('[data-release-pause]').click()");
    await waitFor(cdp,"!!document.querySelector('.cs2-modal-overlay')",'No pause confirmation');
    await choose('确认暂停');
    await waitFor(cdp,"document.querySelector('[data-release-history]').textContent.includes('已暂停')",'Paused record missing');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:720,height:760,deviceScaleFactor:1,mobile:false});
    assert.equal(await cdp.evaluate("document.querySelector('.management-page').scrollWidth<=document.querySelector('.management-page').clientWidth"),true);
    console.log('PASS owner release panel, cancel, publish, pause and compact layout (simulated API).');
  } finally { socket?.close(); if (!keep && proc.exitCode===null) proc.kill(); }
}
run().catch(cause=>{console.error(cause);process.exitCode=1;});
