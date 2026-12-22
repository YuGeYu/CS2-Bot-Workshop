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

async function run(){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-skill-center-'));
 const data=path.join(base,'profile'),appRoot=createTestApp(base);
 const dest=path.join(base,'创作技能.zip'),custom=path.join(base,'custom');
 const skill=path.join(root,'skills/cs2-workshop-tools');
 process.env.CODEX_HOME=path.join(base,'codex');
 fs.mkdirSync(data);
 fs.writeFileSync(path.join(data,'preferences.json'),JSON.stringify({downloadDirectory:base,communityPromptWeek:currentWeekKey(),offlineMode:true}));
 const main=path.join(appRoot,'src/main.cjs');
 // Replace only native file pickers in this isolated copy.
 fs.writeFileSync(main,fs.readFileSync(main,'utf8').replace('ipcMain,dialog,BrowserWindow,app,ensureTrusted,',
   'ipcMain,dialog:{showSaveDialog:async()=>({filePath:'+JSON.stringify(dest)+'}),showOpenDialog:async()=>({filePaths:['+JSON.stringify(custom)+']})},BrowserWindow,app,ensureTrusted,'));
 const app=await startApp(appRoot,data);
 try{
   const c=app.cdp;
   const open="document.querySelector('#wbList [data-id=workshop-skill]')";
   await waitFor(c,open+"?.offsetWidth>0",'missing navigation',12000);
   await c.evaluate(open+'.click()');
   await waitFor(c,"document.querySelector('#skDownload')?.disabled===false",'not ready',10000);
   const state="document.querySelector('#skRows>div').dataset.state";
   assert.equal(await c.evaluate(state),'absent');
   assert.equal(await c.evaluate("(()=>{const b=document.querySelector('#skDownload'),r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b})()"),true);
   console.log('PASS default nav, visible download button, offline status');
   const click=async selector=>c.evaluate("document.querySelector('"+selector+"').click()");
   await click('#skDownload');
   await waitFor(c,"!document.querySelector('#skSaved').hidden",'failed download',5000);
   assert.deepEqual(fs.readFileSync(dest),fs.readFileSync(path.join(root,'src/skill-package/cs2-workshop-tools.zip')));
   assert.equal(await c.evaluate(state),'absent');
   const dir=path.join(process.env.CODEX_HOME,'skills','cs2-workshop-tools');
   fs.cpSync(skill,dir,{recursive:true});
   for(const next of ['current','different','incomplete']){
     if(next==='different')fs.appendFileSync(path.join(dir,'SKILL.md'),'edited');
     if(next==='incomplete')fs.unlinkSync(path.join(dir,'scripts/schema.mjs'));
     await click('[data-run=status]');
     await waitFor(c,state+"==='"+next+"'",next,5000);
   }
   fs.cpSync(skill,custom,{recursive:true});
   await click('[data-run=choose]');
   await waitFor(c,"document.querySelector('#skRows>div:nth-child(3)')?.dataset.state==='current'",'custom path failed',5000);
   console.log('PASS exact ZIP, downloaded != installed, current, modified, incomplete, custom');
   await click('#wbList [data-id=notebook]');
   await waitFor(c,"document.querySelector('#skillCenterPage').hidden",'switch failed');
   await c.evaluate(open+'.click()');
   await waitFor(c,"document.querySelector('#skDownload').offsetWidth>0",'return failed');
   console.log('PASS navigation switching');
 }finally{await stopApp(app)}
 const second=await startApp(appRoot,data);
 try{
   const c=second.cdp;
   await waitFor(c,"!!document.querySelector('#wbList [data-id=workshop-skill]')",'restart failed');
   await c.evaluate("document.querySelector('#wbList [data-id=workshop-skill]').click()");
   await waitFor(c,"document.querySelector('#skSaved')?.hidden===false",'missing saved download receipt');
   fs.unlinkSync(dest);
   await c.evaluate("document.querySelector('[data-run=status]').click()");
   await waitFor(c,"document.querySelector('#skSaved').hidden",'removed zip still shown');
   console.log('PASS restart with custom save path, missing ZIP after removal');
 }finally{await stopApp(second)}
}
run().catch(e=>{console.error(e);process.exit(1)});
