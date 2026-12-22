const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createTestApp,freePort,waitForTarget,connectCdp,waitFor}=require('./cs2-install-runtime-check.cjs');
async function connect(target){const socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j;});return {socket,cdp:connectCdp(socket)};}
async function run(){
 const root=path.resolve(__dirname,'..'),base=fs.mkdtempSync(path.join(os.tmpdir(),'alley-player-tools-'));
 const {fixture,seed}=await import('./player-tools-fixture.mjs');const {handleRequest}=await import('../cloudflare/auth-api/src/index.js');
 const f=fixture(),token=await seed(f,'CreatorOne');
 const server=http.createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const bytes=Buffer.concat(chunks);const request=new Request('http://127.0.0.1'+req.url,{method:req.method,headers:req.headers,...(bytes.length?{body:bytes}:{})});const response=await handleRequest(request,f);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch(e){console.error(e);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const api='http://127.0.0.1:'+server.address().port;
 const appRoot=createTestApp(base);
 let main=fs.readFileSync(path.join(appRoot,'src/main.cjs'),'utf8').replace('let authSession;',`let authSession = ${JSON.stringify({username:'CreatorOne',token,role:'player',expiresAt:Math.floor(Date.now()/1000)+86400})};`).replace('net.fetch(apiUrl(route),','net.fetch('+JSON.stringify(api)+' + route,');
 // Only the temporary fixture answers native confirmation; production always asks the player.
 main=main.replace('ipcMain, dialog, parent:()=>windowRef, account:',"ipcMain, dialog:{showMessageBox:async()=>({response:1})}, parent:()=>windowRef, account:");
 fs.writeFileSync(path.join(appRoot,'src/main.cjs'),main);
 const preload=path.join(appRoot,'src/preload.cjs');fs.writeFileSync(preload,fs.readFileSync(preload,'utf8').replace("resumeAccount: async () => ({ username: 'CS2RUNTIME' }),","resumeAccount: async () => ({ username: 'CreatorOne' }),"));
 const port=await freePort(),env={...process.env,RAIN_ALLEY_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE;
 const app=spawn(path.join(root,'node_modules/electron/dist/electron.exe'),[appRoot,'--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+path.join(base,'profile')],{cwd:appRoot,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='';app.stdout.on('data',chunk=>output+=chunk);app.stderr.on('data',chunk=>output+=chunk);
 try {
 const target=await waitForTarget(port,app);
 const {socket,cdp}=await connect(target);
 await waitFor(cdp,"!!document.querySelector('#wbList .wbTool')",'workbench not ready',20000);
 const skill=path.join(root,'skills/cs2-workshop-tools');
 const cli=path.join(base,'workshop.mjs'), exe=path.join(base,'CS2人机工坊.exe');
 fs.writeFileSync(exe,'');
 fs.copyFileSync(path.join(skill,'scripts/schema.mjs'),path.join(base,'schema.mjs'));
 const args=[appRoot,'--user-data-dir='+path.join(base,'profile')];
 fs.writeFileSync(cli,fs.readFileSync(path.join(skill,'scripts/workshop.mjs'),'utf8')
 .replace("spawn(exe,[","spawn("+JSON.stringify(app.spawnfile)+",[..."+JSON.stringify(args)+","));
 function submit(mode){
  const out=require('node:child_process').execFileSync(process.execPath,[cli,mode,path.join(skill,'assets/example'),exe],{env,timeout:22000,encoding:'utf8'});
  console.log(out);return JSON.parse(out);
 }
 const local=submit('local');
 assert.equal(await cdp.evaluate("JSON.parse(localStorage.getItem('workshop:v1:CreatorOne')).extra[0].id"),local.id);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM player_tools').get().n,0);
 await cdp.evaluate("document.querySelector('[data-id=\""+local.id+"\"]').click()");
 const published=await require('node:util').promisify(require('node:child_process').execFile)(process.execPath,[cli,'publish',path.join(skill,'assets/example'),exe],{env,timeout:25000});
 console.log(published.stdout);
 const row=f.db.prepare('SELECT * FROM player_tools').get();
 assert.equal(row.id,JSON.parse(published.stdout).id);assert.equal(row.username,'CreatorOne');
 assert.equal(row.html,fs.readFileSync(path.join(skill,'assets/example/index.html'),'utf8').trim());
 const views=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 const tool=await connect(views.find(t=>t.url.startsWith('data:')));
 assert.equal(await tool.cdp.evaluate("document.querySelectorAll('input')[1].click();document.querySelectorAll('input')[2].click();document.querySelector('button').click();document.querySelector('output').textContent"),'沙漠灰');
 tool.socket.close();socket.close();console.log('PASS local nav, tool action, isolated Worker + SQLite publish');
 } catch(e){console.error(output.slice(-1200));throw e}
 finally {app.kill();server.close();f.db.close()}
}
run().catch(e=>{console.error(e);process.exit(1)});
