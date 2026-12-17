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

async function run() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'alley-community-prompt-'));
  const userData = path.join(base, 'profile');
  const downloadDirectory = path.join(base, 'downloads');
  const preferencesPath = path.join(userData, 'preferences.json');
  const preview = process.argv.includes('--preview');
  let keepPreview = false;
  fs.mkdirSync(downloadDirectory, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(preferencesPath, JSON.stringify({ downloadDirectory }), 'utf8');
  const appRoot = createTestApp(base);
  let app;
  try {
    const expectedWeek = currentWeekKey();
    app = await startApp(appRoot, userData);
    await waitFor(app.cdp, "document.body.dataset.page === 'scene'", 'The app did not reach its home page.');
    await waitFor(app.cdp, "!document.querySelector('#communityPromptOverlay').hidden", 'The weekly prompt did not appear for an unseen week.');
    await waitFor(app.cdp, "(() => { const image=document.querySelector('.community-prompt-image'); return image?.complete && image.naturalWidth > 0; })()", 'The weekly appreciation image did not load.');
    const imageState = await app.cdp.evaluate("(() => { const image=document.querySelector('.community-prompt-image'); const dialog=document.querySelector('.community-prompt-dialog'); const bounds=image.getBoundingClientRect(); return { width:image.naturalWidth, height:image.naturalHeight, alt:image.alt, visible:bounds.width>0&&bounds.height>0, dialogOverflow:getComputedStyle(dialog).overflowY }; })()");
    assert.ok(imageState.width > 0 && imageState.height > 0 && imageState.visible, JSON.stringify(imageState));
    assert.equal(imageState.alt, '感谢支持CS2人机工坊的赞赏码');
    assert.equal(imageState.dialogOverflow, 'auto');
    if (preview) {
      const screenshot = await app.cdp.send('Page.captureScreenshot');
      fs.writeFileSync(path.join(root, 'release', 'preview-community-prompt.png'), Buffer.from(screenshot.data, 'base64'));
      keepPreview = true;
      app.socket.close();
      app.processRef.unref();
      app.processRef.stdout.destroy();
      app.processRef.stderr.destroy();
      console.log(`Preview remains open: ${appRoot}`);
      return;
    }
    await app.cdp.evaluate("document.querySelector('#communityPromptDismiss').click()");
    await waitFor(app.cdp, `window.alleyDesktop.getState().then(state => state.preferences.communityPromptWeek === '${expectedWeek}')`, 'Dismissing the weekly prompt did not persist its week.');
    assert.equal(JSON.parse(fs.readFileSync(preferencesPath, 'utf8')).communityPromptWeek, expectedWeek);
    await stopApp(app);
    app = await startApp(appRoot, userData);
    await waitFor(app.cdp, "document.body.dataset.page === 'scene'", 'The app did not reach its home page after restart.');
    await sleep(1200);
    assert.equal(await app.cdp.evaluate("document.querySelector('#communityPromptOverlay').hidden"), true);
    assert.equal(await app.cdp.evaluate('window.alleyDesktop.getState().then(state => state.preferences.communityPromptWeek)'), expectedWeek);
    console.log('community prompt runtime ok: first weekly display, dismissal persistence, and no repeat after process restart.');
  } finally {
    if (app && !keepPreview) await stopApp(app);
    if (!keepPreview) fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
