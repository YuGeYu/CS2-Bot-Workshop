const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');

const version = '9.9.9';
const url = 'https://pan.quark.cn/s/123456abcdef';
const fileName = `CS2人机工坊-Setup-${version}.exe`;
const bytes = Buffer.alloc(4096, 19);
const release = { version, fileName, quarkUrl: url, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
const response = { release };
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));

async function run() {
  const base = fs.mkdtempSync(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(),'alley-update-ui-'));
  const appRoot = createTestApp(base);
  const profile = path.join(base,'profile');
  const prompt = path.join(base,'confirmation.txt');
  const main = path.join(appRoot,'src','main.cjs');
  let source = fs.readFileSync(main,'utf8');
  function replace(before, after) { assert.ok(source.includes(before), before); source = source.replace(before, after); }
  replace('const { createAppUpdater, launchUpdate }', 'const { createAppUpdater, launchUpdate: realInstall }');
  replace('function isInstalledForUpdate() {', 'async function launchUpdate() { throw new Error("Preview must never install an executable."); }\nfunction isInstalledForUpdate() { return true; }\nfunction realIsInstalledForUpdate() {');
  replace('let authSession;', "let authSession = {username:'PreviewReader', token:'fixture', expiresAt:Date.now()/1000+3600};");
  replace('return net.fetch(url, { ...options, signal: AbortSignal.any([options.signal, signal]) });', `return Promise.resolve(new Response(${JSON.stringify(JSON.stringify(response))}));`);
  replace('const result = await dialog.showMessageBox(windowRef, {', `const result = await previewConfirm(windowRef, {`);
  replace('async function promptAppUpdate() {', `async function previewConfirm(_owner, options) { fsSync.appendFileSync(${JSON.stringify(prompt)}, options.message + '\\n'); return { response: 1 }; }\nasync function promptAppUpdate() {`);
  replace('  configureSiteSession();', `  configureSiteSession();\n  session.fromPartition('persist:rain-alley-sites').protocol.handle('https', request => {\n    if (request.url === ${JSON.stringify(url)}) return new Response('<!doctype html><html lang="zh-CN"><title>夸克网盘 · 本机更新预览</title><h1>夸克下载预览</h1><p>这里是隔离测试页，不连接真实网盘。</p><a id="downloadFixture" href="/fixture" download>下载测试安装包</a>', {headers:{'content-type':'text/html; charset=utf-8'}});\n    if (request.url === 'https://pan.quark.cn/fixture') return new Response(Buffer.alloc(4096,19), {headers:{'content-type':'application/octet-stream','content-disposition':\"attachment; filename*=UTF-8''${encodeURIComponent(fileName)}\"}});\n    return new Response('not available in preview',{status:404});\n  });\n  setTimeout(() => void getAppUpdater().check(), 300);`);
  fs.writeFileSync(main,source);

  const preview = process.argv.includes('--preview');
  const port = await freePort();
  const exe = path.join(__dirname,'../node_modules/electron/dist/electron.exe');
  const env = { ...process.env, RAIN_ALLEY_TEST_MODE:'1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const proc = spawn(exe,[appRoot,`--remote-debugging-port=${port}`,'--remote-allow-origins=*',`--user-data-dir=${profile}`],{env,detached:preview,stdio:preview?'ignore':['ignore','pipe','pipe']});
  let output='', appSocket, siteSocket, keep = false;
  proc.stdout?.on('data',chunk=>output+=chunk);
  proc.stderr?.on('data',chunk=>output+=chunk);
  async function connect(target) {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    return socket;
  }
  try {
    appSocket = await connect(await waitForTarget(port,proc));
    const cdp = connectCdp(appSocket);
    await waitFor(cdp, `document.body.dataset.page === 'scene' && !document.querySelector('#appUpdateBanner').hidden`, 'Home did not show the new release.');
    await cdp.evaluate("document.querySelector('#appUpdateOpenAbout').click()");
    await waitFor(cdp, `document.body.dataset.page === 'settings' && document.querySelector('#appUpdateLatest').textContent === '${version}'`, 'About did not show the release.');
    assert.equal(await cdp.evaluate("document.querySelector('#appUpdateVersion').textContent"),require('../package.json').version);
    assert.match(await cdp.evaluate("document.querySelector('#appUpdateGitHub').href"),/github\.com\/YuGeYu\/CS2-Bot-Workshop$/);
    await waitFor(cdp,"document.querySelector('.app-update-identity img').naturalWidth > 0",'About app icon did not load.');
    if (!preview) {
      await cdp.evaluate("document.querySelector('#appUpdateDownload').click()");
      await waitFor(cdp, "document.body.dataset.page === 'site' && document.querySelector('#appAddressInput').value.includes('pan.quark.cn')", 'Update download tab did not open.');
      let siteTarget;
      for (let attempt=0; attempt<40 && !siteTarget; attempt++) {
        siteTarget = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(target => target.url===url);
        if (!siteTarget) await sleep(100);
      }
      assert.ok(siteTarget,'No Quark tab target');
      siteSocket = await connect(siteTarget);
      const site = connectCdp(siteSocket);
      await waitFor(site,"Boolean(document.querySelector('#downloadFixture'))",'Test share did not load.');
      const state = await cdp.evaluate("window.alleyDesktop.getAppUpdateState()");
      const tabId = await cdp.evaluate("document.querySelector('#websiteTabs [aria-selected=true]').dataset.browserTab");
      const extension = await cdp.evaluate(`window.alleyDesktop.linkSwiftStatus(${JSON.stringify(tabId)})`);
      assert.equal(extension.enabled,true,'LinkSwift was not auto-enabled for the Quark tab.');
      assert.equal(state.status,'available');
      await site.evaluate("document.querySelector('#downloadFixture').click()");
      await waitFor(cdp,"!document.querySelector('#appUpdateInstall').hidden",'No install action after completing the download.');
      const download = await cdp.evaluate("window.alleyDesktop.getAppUpdateState()");
      assert.equal(download.status,'downloaded');
      assert.equal(download.canInstall,true);
      assert.match(fs.readFileSync(prompt,'utf8'),new RegExp(version.replaceAll('.','\\.')));
      assert.deepEqual(fs.readFileSync(path.join(profile,'app-updates',`${release.sha256}.exe`)),bytes);
      await cdp.evaluate("document.querySelector('#appUpdateOpenAbout').click()");
      assert.equal(await cdp.evaluate("document.querySelector('#appUpdateInstall').hidden"),false);
      console.log('PASS Electron homepage, About, dedicated Quark tab, completed download, verification and deferral.');
    } else {
      keep = true;
      proc.unref();
      console.log(`Preview open on Settings → About (fixture ${version}, PID ${proc.pid}); desktop app, not a production release.`);
    }
  } catch(error) { throw new Error(`${error.stack}\n${output.slice(-3000)}`); }
  finally {
    siteSocket?.close(); appSocket?.close();
    if (!keep) proc.kill();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
