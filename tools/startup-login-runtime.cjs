const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');

const root = path.resolve(__dirname, '..');
const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'alley-startup-login-'));
  const appRoot = createTestApp(base);
  const userData = path.join(base, 'profile');
  const downloadDirectory = path.join(base, 'downloads');
  const preview = process.argv.includes('--preview');
  const resumeDelay = preview ? 60_000 : 10_500;
  let keepPreview = false;
  fs.mkdirSync(downloadDirectory, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ downloadDirectory }), 'utf8');

  const preloadPath = path.join(appRoot, 'src', 'preload.cjs');
  const preload = fs.readFileSync(preloadPath, 'utf8');
  const originalResume = "resumeAccount: async () => ({ username: 'CS2RUNTIME' }),";
  const delayedResume = `resumeAccount: async () => { await new Promise(resolve => setTimeout(resolve, ${resumeDelay})); return { username: 'CS2RUNTIME' }; },`;
  assert.ok(preload.includes(originalResume), 'The isolated account-resume hook was not installed.');
  fs.writeFileSync(preloadPath, preload.replace(originalResume, delayedResume), 'utf8');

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
  let socket;
  try {
    const target = await waitForTarget(port, processRef).catch(error => { throw new Error(`${error.message}\n${output.slice(-1800)}`); });
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('Could not connect to Electron DevTools.')), { once: true });
    });
    const cdp = connectCdp(socket);
    await waitFor(cdp, "!document.querySelector('#authResumeBlocker').hidden", 'Startup verification did not block the login form.');
    assert.equal(await cdp.evaluate("document.querySelector('.auth-content').inert"), true);
    assert.match(await cdp.evaluate("document.querySelector('#authResumeBlocker').textContent"), /正在核验已保存的登录记录/);

    if (preview) {
      const screenshot = await cdp.send('Page.captureScreenshot');
      fs.writeFileSync(path.join(root, 'release', 'preview-startup-login.png'), Buffer.from(screenshot.data, 'base64'));
      keepPreview = true;
      socket.close();
      processRef.unref();
      processRef.stdout.destroy();
      processRef.stderr.destroy();
      console.log(`Startup login preview remains open: ${appRoot}`);
      return;
    }

    await waitFor(cdp, "document.querySelector('#authResumeBlocker').hidden && document.querySelector('#authFeedback').textContent.includes('10 秒')", 'The ten-second timeout did not unlock the login form.');
    assert.equal(await cdp.evaluate("document.querySelector('.auth-content').inert"), false);
    assert.equal(await cdp.evaluate("document.querySelector('#quickRegisterButton').disabled"), false);
    await cdp.evaluate("const input=document.querySelector('#loginUsername');input.value='ManualPlayer';input.dispatchEvent(new Event('input',{bubbles:true}))");
    await sleep(800);
    assert.equal(await cdp.evaluate("document.querySelector('#authScreen').hidden"), false, 'A late resume result replaced manual login after timeout.');
    assert.equal(await cdp.evaluate("document.querySelector('#loginUsername').value"), 'ManualPlayer');
    console.log('startup login runtime ok: controls blocked during verification, unlock by ten seconds, and late results do not override manual input.');
  } finally {
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    if (!keepPreview && processRef.exitCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(processRef.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    }
    if (!keepPreview) {
      for (let attempt = 0; ; attempt += 1) {
        try {
          fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
          break;
        } catch (cause) {
          if (attempt >= 8) throw cause;
          await sleep(200 * (attempt + 1));
        }
      }
    }
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
