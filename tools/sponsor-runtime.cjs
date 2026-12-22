const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');

const root = path.resolve(__dirname, '..');
const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function currentWeekKey(date = new Date()) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  value.setDate(value.getDate() + 4 - (value.getDay() || 7));
  const yearStart = new Date(value.getFullYear(), 0, 1);
  const week = Math.ceil((((value - yearStart) / 86400000) + 1) / 7);
  return `${value.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

async function startApp(appRoot, userData) {
  const port = await freePort();
  const env = { ...process.env, RAIN_ALLEY_TEST_MODE: '1', RAIN_ALLEY_UI_RUNTIME: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const processRef = spawn(electron, [appRoot, `--remote-debugging-port=${port}`, '--remote-allow-origins=*', `--user-data-dir=${userData}`], {
    cwd: appRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env,
  });
  let output = '';
  processRef.stdout.on('data', chunk => { output += chunk.toString(); });
  processRef.stderr.on('data', chunk => { output += chunk.toString(); });
  const target = await waitForTarget(port, processRef).catch(error => { throw new Error(`${error.message}\n${output.slice(-1800)}`); });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to Electron DevTools.')), { once: true });
  });
  return { processRef, socket, cdp: connectCdp(socket) };
}

async function stopApp(app) {
  if (app.processRef.exitCode === null) {
    await app.cdp.evaluate('window.alleyDesktop.quit()').catch(() => {});
    await Promise.race([
      new Promise(resolve => app.processRef.once('exit', resolve)),
      sleep(3000).then(() => {
        if (app.processRef.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(app.processRef.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      }),
    ]);
  }
  app.socket.close();
}

async function check(){
 const {createUsageCounter,shouldRemind}=require('../src/usage-counter.cjs');
 assert.deepEqual(Array.from({length:301},(_,i)=>i).filter(shouldRemind),[60,99,149,199,249,299]);
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-sponsor-'));
 const data=path.join(base,'profile'),file=path.join(data,'workshop-uses.json');
 fs.mkdirSync(data);
 const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
 for(let n=1;n<=300;n++){
   const claim=createUsageCounter();
   const expected=[60,99,149,199,249,299].includes(n)?n:null;
   assert.deepEqual(await Promise.all([claim(data),claim(data)]),[expected,null]);
   assert.equal(read(),n);
 }
 console.log('PASS 300 launches, concurrent claim deduplication');
 const rootApp=createTestApp(base);
 for(const n of [59,60,61,99]){
   fs.writeFileSync(file,String(n-1));
   fs.writeFileSync(path.join(data,'preferences.json'),JSON.stringify({downloadDirectory:data,communityPromptWeek:n===61?currentWeekKey():''}));
   const app=await startApp(rootApp,data);
   try{
     const c=app.cdp;
     await waitFor(c,"document.body.dataset.page==='desk'",'home did not load',15000);
     await sleep(1350);
     assert.equal(read(),n);
     assert.equal(await c.evaluate("document.querySelector('#communityPromptOverlay').hidden"),n!==59);
     if(n===59)await c.evaluate("document.querySelector('#communityPromptDismiss').click()");
     const visible="document.querySelector('#sponsorNotice').getBoundingClientRect().width>0";
     assert.equal(await c.evaluate(visible),shouldRemind(n));
     if(shouldRemind(n)){
       assert.equal(await c.evaluate("document.querySelector('#sponsorCount').textContent"),String(n));
       assert.equal(await c.evaluate("(()=>{const b=document.querySelector('#sponsorShow'),r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b})()"),true);
       await c.evaluate("document.querySelector('#sponsorShow').click()");
       await waitFor(c,"document.querySelector('#sponsorCode').naturalWidth>0 && document.querySelector('#sponsorCode').offsetHeight>0",'sponsor image missing');
       await c.evaluate("document.querySelector('#sponsorDismiss').click()");
       assert.equal(await c.evaluate(visible),false);
     }
     await c.evaluate('window.alleyDesktop.recordWorkshopUse()');
     assert.equal(read(),n);
     assert.equal(await c.evaluate("!!document.querySelector('#wbList .wbTool')"),true);
     console.log('PASS Electron launch',n);
   }finally{await stopApp(app)}
 }
}
check().catch(e=>{console.error(e);process.exit(1)});
