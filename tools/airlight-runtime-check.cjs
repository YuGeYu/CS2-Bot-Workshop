// Isolated Electron acceptance check for the Airlight visual redesign.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createTestApp, freePort, waitForTarget, connectCdp, waitFor } = require('./cs2-install-runtime-check.cjs');
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  const scratch = process.env.PI_SCRATCH_DIR || require('node:os').tmpdir();
  const base = fs.mkdtempSync(path.join(scratch, 'airlight-'));
  const appRoot = createTestApp(base);
  const preload = path.join(appRoot, 'src/preload.cjs');
  let source = fs.readFileSync(preload, 'utf8').replaceAll('CS2RUNTIME', 'AirlightGuest');
  const replacements = [
    ["getPublicProfile: (username) => ipcRenderer.invoke('profile:get-public', username),", "getPublicProfile: async () => ({ account: { username: 'AirlightGuest' }, profile: { displayName: '工坊来客', bio: '把喜欢的工具，收进日常。', html: '<h2>你好，很高兴遇见你。</h2><p>这里是我的工坊小角落。</p>', css: '' } }),"],
    ["developerAvailable: () => ipcRenderer.invoke('account:developer-available'),", "developerAvailable: async () => false,"],
    ["openWebsite: async (url, _approved, tabId) => ({ id: tabId || 'test-tab', url, title: '测试分享页', loading: false }),", "openWebsite: async (url, _approved, tabId) => { globalThis.__runtimeOpenedUrls = [...(globalThis.__runtimeOpenedUrls || []), url]; return { id: tabId || 'test-tab', url, title: new URL(url).hostname, canGoBack: false, canGoForward: false, loading: false }; },\n  getRuntimeOpenedUrls: () => globalThis.__runtimeOpenedUrls || [],"],
  ];
  for (const [from, to] of replacements) { assert.ok(source.includes(from), `Fixture hook missing: ${from}`); source = source.replace(from, to); }
  fs.writeFileSync(preload, source);
  const port = await freePort();
  const env = { ...process.env, RAIN_ALLEY_TEST_MODE: '1', RAIN_ALLEY_UI_RUNTIME: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const proc = spawn(path.join(root, 'node_modules/electron/dist/electron.exe'), [appRoot, '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--user-data-dir=' + path.join(base, 'profile')], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let socket, keep = false, output = '';
  const shots = path.join(root, 'release', 'airlight-preview'); fs.mkdirSync(shots, { recursive: true });
  try {
    const target = await waitForTarget(port, proc).catch(e => { throw Error(e.message + output.slice(-1500)); });
    socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
    const cdp = connectCdp(socket), errors = [];
    socket.addEventListener('message', ({ data }) => { const m = JSON.parse(data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
    await cdp.send('Runtime.enable');
    await waitFor(cdp, "document.body.dataset.page==='scene' && document.body.dataset.accountMode==='online' && document.querySelectorAll('.home-envelope').length===6", 'Isolated signed-in home did not load.');
    await sleep(1000);
    if (await cdp.evaluate("!document.querySelector('#communityPromptOverlay').hidden")) {
      await cdp.evaluate("document.querySelector('#communityPromptDismiss').click()");
      await waitFor(cdp, "document.querySelector('#communityPromptOverlay').hidden", 'The isolated weekly prompt did not close.');
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    const click = selector => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const shot = async name => { await sleep(550); const result = await cdp.send('Page.captureScreenshot'); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(result.data, 'base64')); };
    const noOverflow = selector => cdp.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e.scrollWidth<=e.clientWidth+1})()`);
    const submitSearch = async (count, message) => {
      await cdp.evaluate("document.querySelector('#homeSearchForm').requestSubmit()");
      await waitFor(cdp, "document.body.dataset.page==='site' || !document.querySelector('#siteWarningOverlay').hidden", `${message} did not request a website tab.`);
      if (await cdp.evaluate("!document.querySelector('#siteWarningOverlay').hidden")) await click('#siteWarningOpen');
      await waitFor(cdp, `document.body.dataset.page==='site' && window.alleyDesktop.getRuntimeOpenedUrls().length===${count}`, `${message} did not open its website tab.`);
      return (await cdp.evaluate('window.alleyDesktop.getRuntimeOpenedUrls()')).at(-1);
    };
    await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='翻译成英文：今天天气很好'; input.dispatchEvent(new Event('input',{bubbles:true})); })()");
    assert.equal(await cdp.evaluate("document.querySelector('#homeSearchSubmit span').textContent"), '百度翻译');
    assert.equal(await cdp.evaluate("!document.querySelector('#homeTranslationOption').hidden && document.querySelector('#homeTranslationIntent').checked"), true);
    assert.equal(await cdp.evaluate("!document.querySelector('#homeSearchStatus').hidden && document.querySelector('#homeSearchStatus').textContent.includes('译为英文')"), true);
    await shot('10-search-translation-intent');
    const translationUrl = new URL(await submitSearch(1, 'Translation search'));
    assert.equal(translationUrl.hostname, 'fanyi.baidu.com');
    assert.equal(translationUrl.searchParams.get('query'), '今天天气很好');
    assert.equal(translationUrl.searchParams.get('to'), 'en');
    await click('#homeBrowserTab');
    await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='翻译成英文：今天天气很好'; input.dispatchEvent(new Event('input',{bubbles:true})); const toggle=document.querySelector('#homeTranslationIntent'); toggle.checked=false; toggle.dispatchEvent(new Event('change',{bubbles:true})); })()");
    assert.equal(await cdp.evaluate("document.querySelector('#homeSearchSubmit span').textContent"), '搜狗搜索');
    assert.equal(await cdp.evaluate("!document.querySelector('#homeSearchStatus').hidden && document.querySelector('#homeSearchStatus').textContent.includes('翻译意图已关闭')"), true);
    const cancelledTranslationUrl = new URL(await submitSearch(2, 'Cancelled translation'));
    assert.equal(cancelledTranslationUrl.hostname, 'www.sogou.com');
    assert.equal(cancelledTranslationUrl.searchParams.get('query'), '翻译成英文：今天天气很好');
    await click('#homeBrowserTab');
    await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='https://example.com/path?q=1'; input.dispatchEvent(new Event('input',{bubbles:true})); })()");
    assert.equal(await cdp.evaluate("!document.querySelector('#homeUrlOption').hidden && document.querySelector('#homeUrlIntent').checked"), true);
    assert.equal(await cdp.evaluate("document.querySelector('#homeSearchSubmit span').textContent"), '打开网址');
    assert.equal(await submitSearch(3, 'Direct URL'), 'https://example.com/path?q=1');
    await click('#homeBrowserTab');
    await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='https://example.com/path?q=1'; input.dispatchEvent(new Event('input',{bubbles:true})); const toggle=document.querySelector('#homeUrlIntent'); toggle.checked=false; toggle.dispatchEvent(new Event('change',{bubbles:true})); })()");
    assert.equal(await cdp.evaluate("document.querySelector('#homeSearchSubmit span').textContent"), '搜狗搜索');
    const cancelledUrl = new URL(await submitSearch(4, 'Cancelled URL intent'));
    assert.equal(cancelledUrl.hostname, 'www.sogou.com');
    assert.equal(cancelledUrl.searchParams.get('query'), 'https://example.com/path?q=1');
    await click('#homeBrowserTab');
    await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='扩展输入内容 '.repeat(80); input.dispatchEvent(new Event('input',{bubbles:true})); })()");
    await sleep(180);
    const expansion = await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); return {height:input.getBoundingClientRect().height,styleHeight:input.style.height,scrollHeight:input.scrollHeight,overflow:input.style.overflowY,expanded:input.closest('.home-search-field').classList.contains('is-expanded'),checked:document.querySelector('#homeExpandSearchInput').checked}; })()");
    assert.equal(expansion.checked, true);
    assert.ok(expansion.height > 48 && expansion.height <= 176, JSON.stringify(expansion));
    assert.ok(expansion.scrollHeight > expansion.height, JSON.stringify(expansion));
    assert.equal(expansion.overflow, 'auto');
    assert.equal(expansion.expanded, true);
    await cdp.evaluate("(() => { const toggle=document.querySelector('#homeExpandSearchInput'); toggle.checked=false; toggle.dispatchEvent(new Event('change',{bubbles:true})); })()");
    await sleep(250);
    const savedExpansion = JSON.parse(fs.readFileSync(path.join(base, 'profile', 'preferences.json'), 'utf8'));
    assert.equal(savedExpansion.autoExpandSearchInput, false);
    await sleep(180);
    const compactInput = await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); return {height:input.getBoundingClientRect().height,wrap:input.wrap,expanded:input.closest('.home-search-field').classList.contains('is-expanded')}; })()");
    assert.ok(compactInput.height <= 52, JSON.stringify(compactInput));
    assert.equal(compactInput.wrap, 'off');
    assert.equal(compactInput.expanded, false);
    await cdp.evaluate("(() => { const toggle=document.querySelector('#homeExpandSearchInput'); toggle.checked=true; toggle.dispatchEvent(new Event('change',{bubbles:true})); })()");
    await sleep(250);
    const restoredExpansion = JSON.parse(fs.readFileSync(path.join(base, 'profile', 'preferences.json'), 'utf8'));
    assert.equal(restoredExpansion.autoExpandSearchInput, true);
    if (process.argv.includes('--search-only')) {
      await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); input.value='Old West Learning'; input.dispatchEvent(new Event('input',{bubbles:true})); })()");
      await sleep(180);
      assert.equal(await cdp.evaluate("document.querySelector('#homeSearchSubmit span').textContent"), '百度翻译');
      const inputMetrics = await cdp.evaluate("(() => { const input=document.querySelector('#homeSearchInput'); return {height:input.getBoundingClientRect().height,styleHeight:input.style.height,scrollHeight:input.scrollHeight,wrap:input.wrap}; })()");
      assert.ok(inputMetrics.height <= 60, JSON.stringify(inputMetrics));
      await cdp.evaluate("(async()=>{for(let i=0;i<10&&document.querySelector('[data-close-browser-tab]');i++){document.querySelector('[data-close-browser-tab]').click();await new Promise(resolve=>setTimeout(resolve,120));}})()");
      await cdp.evaluate("document.querySelector('#homeSearchInput').focus()");
      await shot('12-search-translation-preview');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 680, deviceScaleFactor: 1, mobile: false });
      assert.equal(await noOverflow('#sceneHomePage'), true);
      assert.equal(await noOverflow('#homeSearchForm'), true);
      assert.equal(await noOverflow('#homeSearchOptions'), true);
      await shot('13-search-compact');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
      fs.writeFileSync(path.join(shots, 'search-intent-checks.json'), JSON.stringify({ result: 'PASS', inputMetrics, checks: ['translation intent cancellation', 'direct URL and URL cancellation', 'auto-expanding scrollable input and saved preference', 'Old West Learning translation detection', '960x680 search layout'] }, null, 2));
      console.log(`PASS: search intent Electron checks. Preview files: ${shots}`);
      if (process.argv.includes('--preview')) {
        keep = true;
        console.log('Isolated search preview remains open: ' + appRoot);
        await new Promise(resolve => proc.once('exit', resolve));
      }
      return;
    }
    assert.equal(await cdp.evaluate("!!document.querySelector('link[href=\"./airlight.css\"]')"), true);
    assert.equal(await noOverflow('#sceneHomePage'), true);
    const checkGlass = () => cdp.evaluate(`(() => {
      const root=document.documentElement, first=root.dataset.theme;
      const available=document.querySelector('.hero-feature-status.is-available');
      if (!available) return false;
      const upcoming=available.cloneNode(true); upcoming.className='hero-feature-status is-coming'; available.after(upcoming);
      const bg=e=>getComputedStyle(e).backgroundColor;
      try {
        return ['dark','light'].every(theme=>{
          root.dataset.theme=theme;
          const sample=document.createElement('i'); sample.style.backgroundColor='var(--status-good)'; document.body.append(sample);
          const green=bg(sample); sample.remove();
          const heading=document.querySelector('.envelope-home-heading');
          return bg(available.firstElementChild)===green && bg(upcoming.firstElementChild)!==green &&
            bg(heading.querySelector('.scene-home-eyebrow i'))!==green &&
            heading.dataset.liquidSurface==='panel' &&
            getComputedStyle(heading).backgroundImage.includes('gradient') &&
            getComputedStyle(document.body).backgroundImage.includes('liquid-glass-smoke.webp');
        });
      } finally { upcoming.remove(); if(first===undefined) delete root.dataset.theme; else root.dataset.theme=first; }
    })()`);
    assert.equal(await checkGlass(), true, 'Liquid glass and semantic availability must work in both themes.');
    await shot('01-home-dark');
    assert.equal(await cdp.evaluate("document.querySelectorAll('canvas').length"), 0);
    const favoriteSelector = '.home-envelope-favorite';
    const favoriteId = await cdp.evaluate(`document.querySelector('${favoriteSelector}').dataset.favoriteId`);
    await click(favoriteSelector);
    await waitFor(cdp, "document.querySelector('.home-envelope-favorite').getAttribute('aria-pressed')==='true'", 'Favorite did not save.');
    await sleep(200);
    assert.equal(await cdp.evaluate("[...document.querySelectorAll('.home-envelope')].every(e=>getComputedStyle(e).animationName==='none')"), true, 'Favorite updates must not replay the grid entrance.');
    await click('#openCollectionButton');
    await waitFor(cdp, "document.body.dataset.page==='collection'", 'Collection did not open.');
    assert.equal(await cdp.evaluate(`!!document.querySelector('#featureGrid [data-feature-card="${favoriteId}"]')`), true);
    assert.equal(await cdp.evaluate("[...document.querySelectorAll('#featureGrid .envelope-paper')].every(e=>getComputedStyle(e).display==='none')"), true, 'Collection still shows old paper decorations.');
    await shot('02-collection');
    await click('#allFeaturesModeButton');
    assert.ok(await cdp.evaluate("document.querySelectorAll('#featureGrid .feature-card').length>0"));
    await click('#homeBrowserTab');
    const elapsed = await cdp.evaluate(`(async()=>{const t=performance.now();document.querySelector('.home-envelope-open[data-feature-id="cs2-inventory"]').click();while(document.body.dataset.page!=='detail'&&performance.now()-t<1600)await new Promise(r=>setTimeout(r,10));return performance.now()-t})()`);
    assert.ok(elapsed < 650, `Opening a tool waited ${elapsed.toFixed(0)}ms`);
    await shot('03-tool');
    await click('#settingsButton');
    await waitFor(cdp, "document.body.dataset.page==='settings'", 'Settings did not open.');
    await shot('04-settings');
    await click('#downloadFolderButton');
    await waitFor(cdp, "!document.querySelector('#downloadsOverlay').hidden", 'Downloads did not open.');
    await shot('11-downloads');
    await cdp.evaluate("document.querySelector('#downloadsOverlay').click()");
    await click('#homeBrowserTab');
    await cdp.evaluate("for(let batch=0; batch<5 && !document.querySelector('.home-envelope-open[data-feature-id=netdisk-links]') && !document.querySelector('#homeLoadMore').hidden; batch++) document.querySelector('#homeLoadMore').click()");
    await click('.home-envelope-open[data-feature-id="netdisk-links"]');
    await waitFor(cdp, "!document.querySelector('#manageWebExtensions').closest('[hidden]')", 'Netdisk tool did not open.');
    await click('#manageWebExtensions');
    await waitFor(cdp, "document.querySelector('#webExtensionsDialog')?.open", 'Web extensions did not open.');
    await shot('10-extensions');
    await cdp.evaluate("document.querySelector('#webExtensionsDialog').close()");
    await click('#settingsButton');
    await cdp.evaluate("document.querySelector('#themeSelect').value='light';document.querySelector('#themeSelect').dispatchEvent(new Event('change',{bubbles:true}))");
    await click('#homeBrowserTab');
    assert.equal(await cdp.evaluate('document.documentElement.dataset.theme'), 'light');
    await shot('05-home-light');
    await click('.home-envelope-open[data-feature-id="profile-page"]');
    await waitFor(cdp, "document.body.dataset.page==='profile' && document.querySelector('#profileTitle').textContent.includes('工坊来客')", 'Profile did not load.');
    await shot('06-profile');
    await click('#homeBrowserTab');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 680, deviceScaleFactor: 1, mobile: false });
    assert.equal(await noOverflow('#sceneHomePage'), true);
    const controls = await cdp.evaluate("['#exitButton','#settingsButton','#homeBrowserTab'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return {s,x:r.x,right:r.right,y:r.y}})");
    assert.ok(controls.every(r => r.x >= 0 && r.right <= 961 && r.y >= 0), JSON.stringify(controls));
    await shot('07-compact');
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('.envelope-home-heading')).animationName"), 'none');
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await cdp.evaluate("document.documentElement.dataset.lightweight='true'");
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('.envelope-home-heading')).animationName"), 'none');
    await cdp.evaluate("document.documentElement.dataset.lightweight='false';document.documentElement.dataset.effectsPaused='true'");
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('.hero-feature-zone')).animationName"), 'none');
    await cdp.evaluate("document.documentElement.dataset.effectsPaused='false'");
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await click('#settingsButton');
    await cdp.evaluate("document.querySelector('#themeSelect').value='dark';document.querySelector('#themeSelect').dispatchEvent(new Event('change',{bubbles:true}))");
    await click('#homeBrowserTab');
    await click('#homeLoadMore');
    await waitFor(cdp, "document.querySelectorAll('.home-envelope').length>6", 'More tools did not load.');
    // Logout uses only the isolated user-data directory. No real account is used.
    await click('#logoutButton');
    await waitFor(cdp, "!document.querySelector('#authScreen').hidden", 'Login screen did not open.');
    await shot('08-login');
    await click('[data-auth-view=register]');
    assert.equal(await cdp.evaluate("document.querySelector('#registerForm').hidden"), false);
    await shot('09-register');
    assert.deepEqual(errors, [], 'Uncaught renderer exceptions.');
    fs.writeFileSync(path.join(shots, 'checks.json'), JSON.stringify({ result: 'PASS', toolOpenMs: Math.round(elapsed), checks: ['translation intent detection', 'translation URL routing', 'normal search fallback', 'home', 'favorite persistence', 'collection', 'tool open <650ms', 'settings', 'light/dark', 'profile', '960x680', 'reduced motion', 'lightweight', 'background pause', 'load more', 'login/register', 'no uncaught exceptions'] }, null, 2));
    console.log(`PASS: Airlight Electron checks; tool opened in ${Math.round(elapsed)}ms. Screenshots: ${shots}`);
    if (process.argv.includes('--preview')) {
      await cdp.send('Page.reload'); await waitFor(cdp, "document.body.dataset.page==='scene'", 'Preview home did not resume.');
      keep = true;
      console.log('Isolated desktop preview remains open: ' + appRoot);
      await new Promise(resolve => proc.once('exit', resolve));
    }
  } finally { socket?.close(); if (!keep && proc.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
