import {buildTranslationUrl,detectSearchIntent} from './search-intent.js';
const $=s=>document.querySelector(s);
$('.topbar').insertAdjacentHTML('afterend',`        <div class="address-toolbar" aria-label="网页导航和操作">
          <div class="address-history"><button class="address-arrow" id="addressBack" type="button" aria-label="后退" title="后退"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7M7 12h14"/></svg></button><button class="address-arrow" id="addressForward" type="button" aria-label="前进" title="前进"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 5 7 7-7 7m7-7H3"/></svg></button><button class="address-refresh" id="addressRefresh" type="button" aria-label="刷新页面" title="刷新"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.4-3"/></svg></button></div>
          <form class="address-location is-page-location" id="addressForm" aria-label="当前独立页面"><span class="address-lock" id="addressSecure" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5M9 21v-7h6v7"/></svg></span><label for="appAddressInput" class="visually-hidden">当前页面或网页地址</label><input id="appAddressInput" name="address" type="text" autocomplete="off" spellcheck="false" aria-label="当前页面" value="" readonly/><button type="submit" aria-label="前往地址" title="前往地址" hidden disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg></button></form>
          <button class="icon-button browser-action" id="siteBookmarkButton" type="button" aria-pressed="false" aria-label="收藏当前网页" title="收藏当前网页" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/></svg></button>
          <button class="icon-button browser-action" id="siteLinkSwiftButton" type="button" aria-label="网页扩展 · LinkSwift 与用户脚本" title="网页扩展" aria-haspopup="dialog" aria-controls="webExtensionsDialog" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 12.5 6 15a4 4 0 0 0 5.7 5.6l3-3M15.5 11.5 18 9a4 4 0 0 0-5.7-5.6l-3 3M8 16l8-8"/></svg></button>
          <button class="icon-button browser-action" id="downloadFolderButton" type="button" aria-label="查看下载" title="查看下载"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5zM12 10v7m-3-3 3 3 3-3"/></svg><i class="download-indicator" id="downloadIndicator" hidden></i><span class="download-activity-label" id="downloadActivityLabel" aria-live="polite"></span></button>
          <button class="icon-button browser-action" id="settingsButton" type="button" aria-label="打开设置" title="设置"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z"/><path d="m19 13.6 1.3 1-1.4 2.4-1.6-.5a7.6 7.6 0 0 1-1.7 1l-.3 1.7h-2.8l-.3-1.7a7.6 7.6 0 0 1-1.8-1l-1.5.5-1.4-2.4 1.3-1a7.8 7.8 0 0 1 0-2l-1.3-1 1.4-2.4 1.5.5a7.6 7.6 0 0 1 1.8-1l.3-1.7h2.8l.3 1.7a7.6 7.6 0 0 1 1.7 1l1.6-.5 1.4 2.4-1.3 1a7.8 7.8 0 0 1 0 2Z"/></svg></button></div>`);
$('#browserTabs').insertAdjacentHTML('beforeend',`            <button class="browser-tab-add" id="newBrowserTabButton" type="button" aria-label="新建标签页" title="新建标签页">+</button>`);
$('.workspace').insertAdjacentHTML('beforeend',`            <section class="site-page" id="sitePage" hidden aria-label="网页内容"><div class="site-frame-shell" id="siteFrameShell"><div class="site-placeholder" id="sitePlaceholder"><span class="placeholder-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18"/></svg></span><strong id="sitePlaceholderTitle">正在载入</strong><p id="sitePlaceholderText">网页内容只会显示在CS2人机工坊窗口内。</p></div></div></section>            <section class="new-tab-page" id="newTabPage" hidden aria-label="新标签页"><div class="new-tab-mark" aria-hidden="true"><img src="./app-icon.png" alt="" style="width:100%;height:100%;object-fit:contain;display:block"></div><h1>新标签页</h1><p>在上方输入网址，打开一个页面。</p>          <form class="home-search-form" id="homeSearchForm" role="search">
            <label class="home-search-field" for="homeSearchInput">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.3 4.3"/></svg>
              <textarea id="homeSearchInput" name="query" rows="1" wrap="soft" autocomplete="off" spellcheck="false" placeholder="搜索网页内容或输入翻译" aria-label="搜索网页内容或输入翻译"></textarea>
            </label>
            <button class="home-search-submit" id="homeSearchSubmit" type="submit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg><span>搜狗搜索</span></button>
          </form>
          <div class="home-search-options" id="homeSearchOptions" role="group" aria-label="搜索选项">
            <label class="home-search-option" id="homeTranslationOption" hidden><input id="homeTranslationIntent" type="checkbox" checked /><span>翻译意图</span></label>
            <label class="home-search-option" id="homeUrlOption" hidden><input id="homeUrlIntent" type="checkbox" checked /><span>网址直达</span></label>
            <label class="home-search-option"><input id="homeExpandSearchInput" type="checkbox" checked /><span>自动扩展输入</span></label>
          </div>
          <p class="home-search-status" id="homeSearchStatus" role="status" aria-live="polite" hidden></p><div id="webShelf"></div></section>`);
document.body.insertAdjacentHTML('beforeend',`    <section class="downloads-overlay" id="downloadsOverlay" role="dialog" aria-modal="true" aria-labelledby="downloadsTitle" hidden><div class="downloads-dialog"><header><div><span class="page-eyebrow">本机文件</span><h2 id="downloadsTitle">下载记录</h2></div><button type="button" id="downloadsClose" aria-label="关闭下载记录">×</button></header><div id="downloadsList" class="downloads-list"></div><footer><button type="button" id="downloadsFolderOpen">打开下载文件夹</button></footer></div></section>`);

export function startSearch({state,savePreferences,openWebsiteInNewTab,toast}){
let homeSearchResizeFrame = 0;
function resizeHomeSearchInput() {
  const input = $('#homeSearchInput');
  if (!input) return;
  const enabled = $('#homeExpandSearchInput')?.checked ?? state.preferences.autoExpandSearchInput !== false;
  input.wrap = enabled ? 'soft' : 'off';
  input.style.overflowX = enabled ? 'hidden' : 'auto';
  const field = input.closest('.home-search-field');
  if (homeSearchResizeFrame) cancelAnimationFrame(homeSearchResizeFrame);
  homeSearchResizeFrame = 0;
  if (!enabled) {
    input.style.height = '48px';
    input.style.overflowY = 'hidden';
    field?.classList.remove('is-expanded');
    return;
  }
  input.style.height = '48px';
  input.style.overflowY = 'hidden';
  homeSearchResizeFrame = requestAnimationFrame(() => {
    homeSearchResizeFrame = 0;
    if (!input.isConnected || $('#homeExpandSearchInput')?.checked === false) return;
    const maxHeight = 176;
    const computed = getComputedStyle(input);
    const measurement = input.cloneNode(false);
    measurement.removeAttribute('id');
    measurement.value = input.value;
    Object.assign(measurement.style, {
      position: 'fixed', top: '0', left: '-10000px', visibility: 'hidden', pointerEvents: 'none',
      width: `${input.clientWidth}px`, height: 'auto', minHeight: '0', maxHeight: 'none',
      margin: '0', padding: computed.padding, border: '0', boxSizing: computed.boxSizing,
      font: computed.font, lineHeight: computed.lineHeight, letterSpacing: computed.letterSpacing,
      whiteSpace: computed.whiteSpace, overflowWrap: computed.overflowWrap, overflow: 'hidden', transition: 'none',
    });
    document.body.append(measurement);
    const contentHeight = measurement.scrollHeight;
    measurement.remove();
    const height = Math.min(maxHeight, Math.max(48, contentHeight));
    input.style.height = `${height}px`;
    field?.classList.toggle('is-expanded', height > 56);
    if (contentHeight > maxHeight) input.style.overflowY = 'auto';
  });
}
  const homeSearchInput = $('#homeSearchInput');
  const homeSearchSubmit = $('#homeSearchSubmit');
  const homeSearchStatus = $('#homeSearchStatus');
  const homeTranslationOption = $('#homeTranslationOption');
  const homeTranslationIntent = $('#homeTranslationIntent');
  const homeUrlOption = $('#homeUrlOption');
  const homeUrlIntent = $('#homeUrlIntent');
  const homeExpandSearchInput = $('#homeExpandSearchInput');
  let homeSearchIntent = detectSearchIntent(homeSearchInput?.value || '');
  const renderHomeSearchIntent = () => {
    if (!homeSearchInput || !homeSearchSubmit || !homeSearchStatus) return;
    const translating = homeSearchIntent.type === 'translate' && homeTranslationIntent?.checked;
    const openingUrl = homeSearchIntent.type === 'url' && homeUrlIntent?.checked;
    if (homeTranslationOption) homeTranslationOption.hidden = homeSearchIntent.type !== 'translate';
    if (homeUrlOption) homeUrlOption.hidden = homeSearchIntent.type !== 'url';
    homeSearchSubmit.querySelector('span').textContent = translating ? '百度翻译' : openingUrl ? '打开网址' : '搜狗搜索';
    homeSearchStatus.classList.toggle('is-translate', translating || homeSearchIntent.type === 'translate');
    homeSearchStatus.hidden = homeSearchIntent.type !== 'translate' && homeSearchIntent.type !== 'url';
    if (homeSearchIntent.type === 'translate') {
      if (translating) {
        const targetNames = { zh: '中文', en: '英文', jp: '日文', kor: '韩文', fra: '法文', de: '德文', spa: '西班牙文', ru: '俄文' };
        homeSearchStatus.textContent = `已识别翻译需求 · 译为${targetNames[homeSearchIntent.target] || '中文'} · 原文将发送至百度翻译`;
      } else homeSearchStatus.textContent = '已识别翻译内容 · 翻译意图已关闭，将进行网页搜索。';
    } else if (homeSearchIntent.type === 'url') {
      homeSearchStatus.textContent = openingUrl ? '已识别网址 · 提交后直接访问。' : '网址直达已关闭 · 将使用搜狗搜索该地址。';
    }
  };
  const updateHomeSearchIntent = () => {
    if (!homeSearchInput) return;
    homeSearchIntent = detectSearchIntent(homeSearchInput.value);
    if (homeTranslationIntent) homeTranslationIntent.checked = homeSearchIntent.type === 'translate';
    if (homeUrlIntent) homeUrlIntent.checked = homeSearchIntent.type === 'url';
    renderHomeSearchIntent();
    resizeHomeSearchInput();
  };
  homeSearchInput?.addEventListener('input', updateHomeSearchIntent);
  homeSearchInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    $('#homeSearchForm').requestSubmit();
  });
  homeTranslationIntent?.addEventListener('change', renderHomeSearchIntent);
  homeUrlIntent?.addEventListener('change', renderHomeSearchIntent);
  if (homeExpandSearchInput) {
    homeExpandSearchInput.checked = state.preferences.autoExpandSearchInput !== false;
    resizeHomeSearchInput();
    homeExpandSearchInput.addEventListener('change', async () => {
      const previous = state.preferences.autoExpandSearchInput !== false;
      const enabled = homeExpandSearchInput.checked;
      state.preferences.autoExpandSearchInput = enabled;
      resizeHomeSearchInput();
      try { await savePreferences({ autoExpandSearchInput: enabled }); }
      catch {
        state.preferences.autoExpandSearchInput = previous;
        homeExpandSearchInput.checked = previous;
        resizeHomeSearchInput();
        toast('无法保存搜索输入偏好。', 'error');
      }
    });
  }
  window.addEventListener('resize', resizeHomeSearchInput, { passive: true });
  updateHomeSearchIntent();
  $('#homeSearchForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = homeSearchInput;
    const query = input.value.trim();
    const status = homeSearchStatus;
    if (!query) {
      status.classList.remove('is-translate');
      status.textContent = '请输入要搜索的内容。';
      status.hidden = false;
      input.focus();
      return;
    }
    const intent = detectSearchIntent(query);
    const useTranslation = intent.type === 'translate' && homeTranslationIntent?.checked;
    const useDirectUrl = intent.type === 'url' && homeUrlIntent?.checked;
    const url = useTranslation ? buildTranslationUrl(intent)
      : useDirectUrl ? intent.url
        : `https://www.sogou.com/sogou?query=${encodeURIComponent(query)}`;
    openWebsiteInNewTab(url).catch((cause) => toast(cause?.message || '暂时无法打开搜索页面。', 'error'));
  });
}
export function renderShelf(features,bookmarks,navigate,remove){
 const shelf=$('#webShelf');
 shelf.replaceChildren();
 function section(name,items){
   if(!items.length)return;
   const title=document.createElement('h2');title.textContent=name;shelf.append(title);
   for(const item of items){
     const link=document.createElement('button');
     link.textContent=item.name||item.title||item.url;
     link.title=item.siteUrl||item.url;
     link.onclick=()=>navigate(link.title);
     const box=document.createElement('span');box.append(link);
     if(item.url){
       const del=document.createElement('button');del.textContent='×';
       del.title='移除书签';del.setAttribute('aria-label','移除书签：'+link.textContent);
       del.onclick=()=>remove(item.url);
       box.append(del);
     }
     shelf.append(box);
   }
 }
 section('网页书签',bookmarks);
 section('常用站点',features.filter(t=>t.kind==='website'&&t.siteUrl&&t.availability==='ready'));
}

// Only the dedicated window imports this controller. The shell owns the shared tab strip.
export function createBrowser({tabs,desktop,state,features,savePreferences,showPage,renderBrowserTabs,toast,escapeHtml,authScreen,siteWarningOverlay}){
const sitePage = $('#sitePage');
const newTabPage = $('#newTabPage');
const siteBookmarkButton = $('#siteBookmarkButton');
const siteLinkSwiftButton = $('#siteLinkSwiftButton');
const siteFrameShell = $('#siteFrameShell');
const sitePlaceholder = $('#sitePlaceholder');
let pendingSiteUrl = '';
let siteCurrentUrl = '';
let activeSiteTabId = '';
const activeDownloads = new Map();
let boundsRaf = 0;
desktop?.onSiteFullscreenExited?.(() => scheduleSiteBounds());
function createSiteTab(title='新标签页'){
  const id='tab-'+crypto.randomUUID();
  const tab = { id, title, url: '', loading: false, loadError: '' };
  tabs.items.push(tab);
  activeSiteTabId = id;
  tabs.current = id;
  renderBrowserTabs();
  return tab;
}

async function ensureActiveWebsiteTab(title = '新标签页') {
  let tab = tabs.items.find((item) => item.id === tabs.current);
  if (!tab || tab.kind === 'tool' || tab.kind === 'settings') tab = createSiteTab(title);
  await desktop?.registerWebsiteTab(tab.id).catch(() => {});
  await desktop?.activateWebsiteTab(tab.id).catch(() => {});
  activeSiteTabId = tab.id;
  tabs.current = tab.id;
  return tab;
}

async function activate(tab){
  tabs.current=tab.id;
  activeSiteTabId = tab.id;
  try {
    const page = await desktop.activateWebsiteTab(tab.id);
    if (page?.url) tab.url = page.url;
    if (page?.title) tab.title = page.title;
    tab.canGoBack = page?.canGoBack === true;
    tab.canGoForward = page?.canGoForward === true;
    if (typeof page?.loading === 'boolean') tab.loading = page.loading;
  } catch { /* the new-tab surface remains available when a view is not ready yet */ }
  renderBrowserTabs();
  if (tab.url) {
    siteCurrentUrl = tab.url;
    updateAddress(tab.url, false);
    updateSiteBookmarkButton();
    updateSiteLinkSwiftButton();
    showPage('site');
    updateSitePlaceholder(tab);
  } else {
    updateAddress('', false);
    showPage('new-tab');
    requestAnimationFrame(() => $('#appAddressInput')?.focus({ preventScroll: true }));
  }
  updateNavigationButtons();
  scheduleSiteBounds();
}
async function createBlankBrowserTab() {
  const tab = createSiteTab('新标签页');
  await desktop?.registerWebsiteTab(tab.id).catch(() => {});
  activeSiteTabId = tab.id;
  await desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, null).catch(() => {});
  updateAddress('', false);
  showPage('new-tab');
  $('#appAddressInput')?.focus({ preventScroll: true });
  return tab;
}
// Serialize explicit new-tab requests so rapid resource clicks cannot reuse or
// overwrite another tab while its registration/permission prompt is pending.
let websiteTabRequests = Promise.resolve();
function openWebsiteInNewTab(value) {

  const open = async () => {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('网页地址无效。');
    await createBlankBrowserTab();
    await navigateAddress(url.href);
  };
  const pending = websiteTabRequests.then(open);
  websiteTabRequests = pending.catch(() => {});
  return pending;
}
function webBookmarks() { return state.username && Array.isArray(state.preferences.webBookmarks) ? state.preferences.webBookmarks : []; }
function normalizeWebBookmarkUrl(value) {
  try { const url = new URL(String(value || '')); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || isPrivateHost(url.hostname)) return null; return url.toString(); } catch { return null; }
}
function findWebBookmark(value) { const normalized = normalizeWebBookmarkUrl(value); return normalized ? webBookmarks().find((item) => item.url === normalized) || null : null; }
function updateSiteBookmarkButton() {
  if (!siteBookmarkButton) return;
  const current = sitePage.hidden ? null : normalizeWebBookmarkUrl(siteCurrentUrl);
  const active = Boolean(current && findWebBookmark(current));
  siteBookmarkButton.hidden = !state.username;
  siteBookmarkButton.disabled = !state.username || !current;
  siteBookmarkButton.classList.toggle('is-bookmarked', active);
  siteBookmarkButton.setAttribute('aria-pressed', String(active));
  siteBookmarkButton.setAttribute('aria-label', active ? '取消收藏当前网页' : '收藏当前网页');
  siteBookmarkButton.title = active ? '取消收藏当前网页' : '收藏当前网页';
  const label = siteBookmarkButton.querySelector('span'); if (label) label.textContent = active ? '已收藏' : '收藏网页';
}
async function toggleWebBookmark(value = siteCurrentUrl, title = '') {
  if (!state.username) { toast('登录后才能收藏网页。'); return; }
  const url = normalizeWebBookmarkUrl(value);
  if (!url) { toast('当前页面不是可收藏的 HTTP 或 HTTPS 网页。'); return; }
  const current = webBookmarks();
  const existing = current.find((item) => item.url === url);
  const pageTitle = tabs.items.find((tab) => tab.id === activeSiteTabId)?.title;
  const next = existing ? current.filter((item) => item.url !== url) : [{ url, hostname: new URL(url).hostname, title: String(title || pageTitle || new URL(url).hostname).trim().slice(0, 160) || new URL(url).hostname, createdAt: Date.now(), lastUsedAt: Date.now() }, ...current].slice(0, 300);
  try { await savePreferences({ webBookmarks: next }); } catch { toast('网页书签保存失败，请检查本机磁盘空间。'); return; }
  updateSiteBookmarkButton();

  toast(existing ? '已取消网页书签。' : '网页已收进收藏。');
}

function updateNavigationButtons() {
  const siteTab = tabs.items.find((tab) => tab.id === activeSiteTabId);
  const showingWebsite = !sitePage.hidden && Boolean(siteTab);
  $('#addressBack').disabled = !showingWebsite || siteTab.canGoBack !== true;
  $('#addressForward').disabled = !showingWebsite || siteTab.canGoForward !== true;
  $('#addressRefresh').disabled = !showingWebsite;
  $('#addressRefresh').setAttribute('aria-label', '刷新当前网页');
  $('#addressRefresh').title = showingWebsite ? '刷新当前网页' : '请先打开网页';
}

function updateSitePlaceholder(tab) {
  if (!tab) return;
  if (tab.loading) {
    $('#sitePlaceholderTitle').textContent = '正在打开网页';
    $('#sitePlaceholderText').textContent = '页面正在载入，连接较慢时请稍候。';
    sitePlaceholder.hidden = false;
  } else if (tab.loadError) {
    $('#sitePlaceholderTitle').textContent = '网页加载失败';
    $('#sitePlaceholderText').textContent = tab.loadError;
    sitePlaceholder.hidden = false;
  } else {
    sitePlaceholder.hidden = true;
  }
}

function updateDownloadIndicator(details = null) {
  const button = $('#downloadFolderButton');
  const indicator = $('#downloadIndicator');
  const label = $('#downloadActivityLabel');
  if (!button || !indicator || !label) return;
  if (details?.id) {
    if (['started', 'progress', 'paused', 'interrupted'].includes(details.status)) activeDownloads.set(details.id, { ...activeDownloads.get(details.id), ...details });
    else activeDownloads.delete(details.id);
    if (details.status === 'started') toast(`正在下载：${details.name || '文件'}`, 'info', 5000);
    else if (details.status === 'completed') toast(`下载完成：${details.name || '文件'}`, 'success', 4200);
    else if (details.status === 'failed') toast(`下载失败：${details.name || '文件'}`, 'error', 4200);
    else if (details.status === 'interrupted') toast(`下载中断：${details.name || '文件'}`, 'warning', 4200);
    else if (details.status === 'progress' && details.total > 0) {
      const percent = Math.max(0, Math.min(100, Math.floor(details.received / details.total * 100)));
      const active = activeDownloads.get(details.id);
      if (percent >= (active?.lastAnnouncedPercent || 10) + 10) {
        active.lastAnnouncedPercent = percent;
        activeDownloads.set(details.id, active);
        toast(`正在下载 ${percent}%：${details.name || '文件'}`, 'info', 3200);
      }
    }
  }
  const count = activeDownloads.size;
  indicator.hidden = count === 0;
  button.classList.toggle('is-downloading', count > 0);
  button.title = count ? `查看下载（${count} 个未完成）` : '查看下载';
  button.setAttribute('aria-label', button.title);
  label.textContent = count ? `${count} 个未完成` : '';
}

const downloadStatusLabels = {
  completed: '已完成',
  failed: '下载失败',
  cancelled: '已取消',
  paused: '已暂停',
  interrupted: '连接中断',
};

function formatDownloadSize(bytes) {
  if (bytes >= 2 ** 30) return `${(bytes / 2 ** 30).toFixed(1)} GB`;
  if (bytes >= 2 ** 20) return `${(bytes / 2 ** 20).toFixed(1)} MB`;
  if (bytes >= 2 ** 10) return `${(bytes / 2 ** 10).toFixed(1)} KB`;
  return `${bytes} B`;
}

function renderDownloads(items) {
  const list = $('#downloadsList');
  if (!list) return;
  const focusedButton = list.contains(document.activeElement) ? document.activeElement : null;
  const focusedRowId = focusedButton?.closest('[data-download-row]')?.dataset.downloadRow;
  const merged = new Map(items.map((item) => [item.id, item]));
  for (const [id, item] of activeDownloads) {
    if (!merged.has(id)) merged.set(id, item);
  }
  const rows = [...merged.values()];
  list.innerHTML = rows.length ? rows.map((item) => {
    const id = escapeHtml(item.id);
    const name = escapeHtml(item.name);
    const downloading = ['started', 'progress'].includes(item.status);
    const unfinished = downloading || ['paused', 'interrupted'].includes(item.status);
    const totalKnown = item.total > 0;
    const percent = totalKnown ? Math.max(0, Math.min(100, Math.floor(item.received / item.total * 100))) : 0;
    const status = downloadStatusLabels[item.status] || '正在下载';
    const size = formatDownloadSize(item.received);
    const progressText = unfinished && totalKnown ? ` · ${size} / ${formatDownloadSize(item.total)}（${percent}%）` : ` · ${size}`;
    const control = (action, label) => `<button type="button" data-download-action="${action}" data-download-id="${id}" aria-label="${label}：${name}">${label}</button>`;
    let controls = '';
    if (unfinished) {
      if (downloading) controls = control('pause', '暂停');
      else if (item.status === 'paused' || item.canResume !== false) controls = control('resume', '继续下载');
      controls += control('cancel', '取消下载');
    } else if (item.status === 'completed') {
      controls = `<button type="button" data-download-open="${id}" aria-label="打开文件：${name}">打开文件</button>`;
    }
    const progress = unfinished && (totalKnown || downloading)
      ? `<progress max="100"${totalKnown ? ` value="${percent}"` : ''} aria-label="${name}的下载进度"></progress>`
      : '';
    return `<article class="download-row" data-download-row="${id}"><div class="download-row-copy"><strong title="${name}">${name}</strong><span>${status}${progressText}${item.status === 'interrupted' && item.canResume === false ? ' · 请从原网页重新下载' : ''}</span></div>${progress}<div class="download-row-actions">${controls}</div></article>`;
  }).join('') : '<p class="downloads-empty">暂时没有下载记录。网页开始下载文件后，进度会显示在这里。</p>';
  if (focusedRowId) {
    const row = list.querySelector(`[data-download-row="${CSS.escape(focusedRowId)}"]`);
    const actions = [...(row?.querySelectorAll('button') || [])];
    const previousAction = actions.find(button => button.dataset.downloadAction === focusedButton.dataset.downloadAction);
    (previousAction || actions[0] || $('#downloadsClose'))?.focus({ preventScroll: true });
  }
}

let downloadsOpening = false;
let downloadsBackground;
let downloadsPreviousFocus;
function closeDownloadsDialog() {
  $('#downloadsOverlay').hidden = true;
  downloadsBackground?.remove(); downloadsBackground = null;
  downloadsPreviousFocus?.focus({ preventScroll: true });
  scheduleSiteBounds();
}
async function showDownloads() {
  if (downloadsOpening || !$('#downloadsOverlay').hidden) return;
  downloadsOpening = true;
  downloadsPreviousFocus = document.activeElement;
  try {
  if (!sitePage.hidden) {
    const tabId = activeSiteTabId;
    const capture = await desktop.captureWebsiteBackground(tabId).catch(() => null);
    if (sitePage.hidden || tabId !== activeSiteTabId) return;
    if (capture) {
      downloadsBackground = document.createElement('img');
      downloadsBackground.className = 'website-modal-background'; downloadsBackground.alt = '';
      downloadsBackground.src = capture.dataUrl;
      const b = capture.bounds;
      Object.assign(downloadsBackground.style, { left: b.x + 'px', top: b.y + 'px', width: b.width + 'px', height: b.height + 'px' });
      await downloadsBackground.decode().catch(() => {});
      document.body.append(downloadsBackground);
    }
    await desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, tabId).catch(() => {});
  }
  $('#downloadsOverlay').hidden = false;
  $('#downloadsClose').focus({ preventScroll: true });
  $('#downloadsList').innerHTML = '<p class="downloads-empty" role="status">正在读取下载记录…</p>';
  try {
    renderDownloads(await desktop.listDownloads());
  } catch {
    $('#downloadsList').innerHTML = '<p class="downloads-empty" role="status">暂时无法读取下载记录，请关闭后重试。</p>';
  }
  } finally { downloadsOpening = false; }
}

function refreshShelf(){
 renderShelf(features,webBookmarks(),url=>navigateAddress(url).catch(e=>toast(e.message,'error')),async url=>{
   try{await savePreferences({webBookmarks:webBookmarks().filter(b=>b.url!==url)});refreshShelf()}
   catch(e){toast(e.message,'error')}
 });
}
let resumeQueue;
async function startBrowser(){
 startSearch({state,savePreferences,openWebsiteInNewTab,toast});
 let queue=Promise.resolve();
 function receive(request){
   if(!['share','extensions','link','download'].includes(request.type))return;
   queue=queue.then(async()=>{
     while(!siteWarningOverlay.hidden)await new Promise(resolve=>{resumeQueue=resolve});
     resumeQueue=null;
     if(request.type==='download')return openAppUpdateDownload(request.url);
     if(request.type==='extensions'){
       if(!tabs.items.length)await createBlankBrowserTab();
       return enableLinkSwift();
     }
     const tab=await createBlankBrowserTab();
     await navigateAddress(request.url,request.type==='share');
     if(request.type==='share'&&tab.url&&!tab.loadError)await desktop.injectLinkSwift(tab.id);
   }).catch(e=>toast(e.message,'error'));
 }
 desktop.onDesk(receive);
 const pending=await desktop.desk('browserReady');
 for(const request of pending)receive(request);
 if(!pending.length)await createBlankBrowserTab();
}

function pageChanged(page){
  if (page !== 'site') desktop?.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }).catch(() => {});
  sitePage.hidden=page!=='site';
  newTabPage.hidden=page!=='new-tab';
  if(page==='new-tab')refreshShelf();
  updateAddress(currentPageLocation());
  updateSiteBookmarkButton();
  updateSiteLinkSwiftButton();

  updateNavigationButtons();
  scheduleSiteBounds();
}
function currentPageLocation() {
  switch (document.body.dataset.page) {

    case 'site': return siteCurrentUrl;
    case 'new-tab': return '';
    default: return 'CS2人机工坊';
  }
}
function updateAddress(address) {
  const input = $('#appAddressInput');
  const internal = !['site', 'new-tab'].includes(document.body.dataset.page);
  if (input) {
    input.value = address || '';
    input.readOnly = internal;
    input.setAttribute('aria-label', internal ? '当前页面' : '网页地址');
    input.autocomplete = internal ? 'off' : 'url';
    input.placeholder = internal ? '' : '输入网址，打开网页';
  }
  const submit = $('#addressForm button[type="submit"]');
  if (submit) { submit.hidden = internal; submit.disabled = internal; }
  $('#addressForm').classList.toggle('is-page-location', internal);
  $('#addressForm').setAttribute('aria-label', internal ? '当前独立页面' : '网页地址');
  $('#addressSecure').title = internal ? '独立页面 · 使用顶部标签切换' : !address ? '新标签页' : address.startsWith('https:') ? '安全连接' : 'HTTP 明文连接';
  $('#addressSecure').classList.toggle('is-insecure', !internal && address.startsWith('http:'));
  updateNavigationButtons();
}

async function navigateAddress(rawAddress, approved = false) {

  let address = String(rawAddress || '').trim();
  if (!address) return;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(address)) address = `https://${address}`;

  let url;
  try { url = new URL(address); } catch { toast('请输入完整网址，例如 https://example.com/'); return; }
  if(url.protocol==='rainalley:'){toast('请输入 HTTP 或 HTTPS 网址。');return}
  if (!['https:', 'http:'].includes(url.protocol)) { showSiteWarning(url.toString()); return; }
  if (url.username || url.password) { toast('网页地址不能包含账号密码。'); return; }
  const settings = state.preferences;
  if (isPrivateHost(url.hostname) && !settings.allowLocalNetwork) { showLocalNetworkWarning(url.toString()); return; }
  const blocked = settings.blockedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  const knownHost = settings.allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  const policyAllows = settings.navigationPolicy === 'allow-all' || settings.navigationPolicy === 'blocklist' || (settings.navigationPolicy === 'allowlist' && knownHost);
  if (settings.navigationPolicy === 'deny-all' || blocked) { toast('这个站点被当前拦截规则禁止。可在设置里修改站点权限。'); return; }
  if (url.protocol === 'http:' && !settings.allowHttp) { showHttpWarning(url.toString()); return; }
  if (!policyAllows && !approved) { showSiteWarning(url.toString()); return; }
  if (approved && settings.navigationPolicy === 'allowlist' && !knownHost) {
    settings.allowedHosts = [...new Set([...settings.allowedHosts, url.hostname])];
    await savePreferences({ allowedHosts: settings.allowedHosts });
  }
  const appFeature = features.find((feature) => feature.siteUrl && new URL(feature.siteUrl).hostname === url.hostname);
  // The editable URL lives in the top address bar. Keep the page heading
  // descriptive instead of repeating the same host name underneath it.
  await openSiteUrl(url.toString(), appFeature?.name || url.hostname, approved || !policyAllows);
}

function showSiteWarning(url) {
  const target = new URL(url);
  if (!['https:', 'http:'].includes(target.protocol)) { showProtocolWarning(url); return; }
  if (isPrivateHost(target.hostname) && !state.preferences.allowLocalNetwork) { toast('本机和局域网地址默认禁止访问。可在设置里明确开启。'); return; }
  desktop?.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, activeSiteTabId || null).catch(() => {});
  siteWarningOverlay.dataset.kind = 'site';
  pendingSiteUrl = url;
  $('#siteWarningTitle').textContent = '即将访问新站点';
  $('#siteWarningText').textContent = '请确认你信任这个地址。页面会在独立的应用内网页中打开，不会把工坊账号令牌交给网站。';
  $('#siteWarningOpen').textContent = '确认打开';
  $('#siteWarningUrl').textContent = url;
  siteWarningOverlay.hidden = false;
  $('#siteWarningOpen').focus({ preventScroll: true });
}

let pendingHttpUrl = '';
function isPrivateHost(host) {
  const normalized = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const octets = /^\d+\.\d+\.\d+\.\d+$/.test(normalized) ? normalized.split('.').map(Number) : [];
  if (['localhost', 'home.arpa'].includes(normalized) || ['.localhost', '.local', '.internal', '.lan'].some((suffix) => normalized.endsWith(suffix))) return true;
  if (octets.length === 4) return octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || (octets[0] === 169 && octets[1] === 254) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
  if (!normalized.includes(':')) return false;
  const parts = normalized.split('::');
  if (parts.length > 2) return false;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const words = parts.length === 1 ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  const nums = words.map((part) => Number.parseInt(part, 16));
  if (nums.length !== 8 || nums.some((value) => !Number.isFinite(value))) return false;
  const mapped = nums.slice(0, 5).every((value) => value === 0) && nums[5] === 0xffff;
  const compatible = nums.slice(0, 6).every((value) => value === 0);
  const nat64 = nums[0] === 0x64 && nums[1] === 0xff9b && nums.slice(2, 6).every((value) => value === 0);
  if (mapped || compatible || nat64) {
    const ipv4 = `${nums[6] >> 8}.${nums[6] & 255}.${nums[7] >> 8}.${nums[7] & 255}`;
    const octets = ipv4.split('.').map(Number);
    if (octets[0] === 0 || octets[0] === 10 || octets[0] === 127 || (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) || (octets[0] === 169 && octets[1] === 254) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168)) return true;
  }
  return nums.every((value) => value === 0) || (nums.slice(0, 7).every((value) => value === 0) && nums[7] === 1) || (nums[0] & 0xfe00) === 0xfc00 || (nums[0] & 0xffc0) === 0xfe80 || (nums[0] & 0xff00) === 0xff00 || nums[0] === 0x2002;
}
function showHttpWarning(url) {
  pendingHttpUrl = url;
  siteWarningOverlay.dataset.kind = 'http';
  $('#siteWarningTitle').textContent = '此网页使用未加密的 HTTP';
  $('#siteWarningText').textContent = 'HTTP 站点不会加密传输内容。只有你确认后，才会为当前地址启用 HTTP，并把域名加入许可列表。';
  $('#siteWarningUrl').textContent = url;
  $('#siteWarningOpen').textContent = '启用并打开';
  siteWarningOverlay.hidden = false;
  $('#siteWarningOpen').focus({ preventScroll: true });
}

function showLocalNetworkWarning(url) {
  pendingSiteUrl = url;
  siteWarningOverlay.dataset.kind = 'local-network';
  $('#siteWarningTitle').textContent = '此地址位于本机或局域网';
  $('#siteWarningText').textContent = '本地网络页面可能访问路由器或其他设备，默认禁止。只有你确认信任这些地址后，才会启用局域网访问。';
  $('#siteWarningUrl').textContent = url;
  $('#siteWarningOpen').textContent = '启用局域网并打开';
  siteWarningOverlay.hidden = false;
  $('#siteWarningOpen').focus({ preventScroll: true });
}

async function openPendingSite() {
  if (siteWarningOverlay.dataset.kind === 'external-protocol') {
    const target = pendingSiteUrl; pendingSiteUrl = ''; siteWarningOverlay.hidden = true;
    try { await desktop.openExternalProtocol(target, true); } catch (cause) { toast(cause?.message || '未找到可打开该地址的应用。', 'error'); }
    scheduleSiteBounds(); return;
  }
  if (siteWarningOverlay.dataset.kind === 'http') {
    const url = pendingHttpUrl;
    pendingHttpUrl = '';
    siteWarningOverlay.hidden = true;
    state.preferences.allowHttp = true;
    const host = new URL(url).hostname;
    if (state.preferences.navigationPolicy === 'allowlist' && !state.preferences.allowedHosts.includes(host)) state.preferences.allowedHosts.push(host);
    await savePreferences({ allowHttp: true, allowedHosts: state.preferences.allowedHosts });
    await navigateAddress(url, true);
    return;
  }
  if (siteWarningOverlay.dataset.kind === 'local-network') {
    const url = pendingSiteUrl;
    pendingSiteUrl = '';
    siteWarningOverlay.hidden = true;
    state.preferences.allowLocalNetwork = true;
    await savePreferences({ allowLocalNetwork: true });
    await navigateAddress(url, true);
    return;
  }
  const target = pendingSiteUrl;
  pendingSiteUrl = '';
  siteWarningOverlay.hidden = true;
  if (target) await navigateAddress(target, true);
}
async function enableLinkSwift() {

  try {
    const epoch = tabs.epoch;
    const { openWebExtensions } = await import('./web-extensions-ui.js');
    if (epoch !== tabs.epoch || !authScreen.hidden) return;
    await openWebExtensions({ desktop, tabId: !sitePage.hidden ? activeSiteTabId : '', onClose: () => { scheduleSiteBounds(); void updateSiteLinkSwiftButton(); } });
  } catch (cause) { toast(cause?.message || '网页扩展面板暂时无法打开。', 'error'); scheduleSiteBounds(); }
}

async function updateSiteLinkSwiftButton() {
  if (!siteLinkSwiftButton) return;
  const tabId=activeSiteTabId,available=!sitePage.hidden && Boolean(tabId);
  siteLinkSwiftButton.hidden=false;siteLinkSwiftButton.disabled=false;
  siteLinkSwiftButton.setAttribute('aria-label','网页扩展 · LinkSwift 与用户脚本');
  siteLinkSwiftButton.title=available?'网页扩展 · 随时启停 LinkSwift 与用户脚本':'管理网页扩展';
  siteLinkSwiftButton.classList.remove('is-enabled');
  if(!available)return;
  const status=await desktop.linkSwiftStatus?.(tabId).catch(()=>null);
  if(activeSiteTabId!==tabId||sitePage.hidden)return;
  siteLinkSwiftButton.classList.toggle('is-enabled',Boolean(status?.enabled));
  if(status?.enabled)siteLinkSwiftButton.title='网页扩展 · LinkSwift 已启用，点击管理或关闭';
}

function renderBookmarkCurrentTitle(url, title) {
  const current = normalizeWebBookmarkUrl(url);
  if (!current || typeof title !== 'string' || !title.trim()) return;
  const existing = webBookmarks().find((item) => item.url === current);
  if (!existing || existing.title === title.trim()) return;
  const next = webBookmarks().map((item) => item.url === current ? { ...item, title: title.trim().slice(0, 160) } : item);
  savePreferences({webBookmarks:next}).catch(()=>{});
}

function scheduleSiteBounds() {

  if (boundsRaf) cancelAnimationFrame(boundsRaf);
  boundsRaf = requestAnimationFrame(() => {
    boundsRaf = 0;
    if (!siteFrameShell || sitePage.hidden || document.visibilityState === 'hidden' || document.querySelector('[aria-modal="true"]:not([hidden]):not(dialog:not([open])), .cs2-modal-overlay')) {
      desktop?.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }).catch(() => {});
      return;
    }
    const rect = siteFrameShell.getBoundingClientRect();
    const bottom = Math.min(rect.bottom, innerHeight);
    const height = bottom - rect.top;
    const visible = rect.width > 0 && height > 0 && bottom > 0 && rect.right > 0 && rect.top < innerHeight;
    desktop?.setWebsiteBounds(visible ? { x: rect.left, y: rect.top, width: rect.width, height } : { x: 0, y: 0, width: 0, height: 0 }).catch(() => {});
  });
}

async function openSiteUrl(url, title, approvedByUser = false) {
  const tab = await ensureActiveWebsiteTab(title || '新标签页');
  await desktop?.activateWebsiteTab(tab.id).catch(() => {});
  return navigateWebsiteTab(tab, url, title, () => desktop.openWebsite(url, approvedByUser, tab.id));
}

function openAppUpdateDownload(url) {

  if (!state.username) return;
  const tab = createSiteTab('应用更新 · 夸克网盘');
  return navigateWebsiteTab(tab, url, tab.title, async () => {
    await desktop.registerWebsiteTab(tab.id);
    return desktop.openAppUpdateDownload(tab.id);
  });
}

async function navigateWebsiteTab(tab, url, title, open) {
  tab.title = String(title || (() => { try { return new URL(url).hostname; } catch { return '新标签页'; } })()).slice(0, 160);
  tab.url = url;
  tab.loading = true;
  tab.loadError = '';
  siteCurrentUrl = url;
  updateSitePlaceholder(tab);
  showPage('site');
  updateSiteBookmarkButton();
  updateSiteLinkSwiftButton();
  renderBrowserTabs();
  try {
    const result = await open();
    if (result?.url && tab.url === url) tab.url = result.url;
    if (result?.title) tab.title = result.title;
    if (typeof result?.canGoBack === 'boolean') tab.canGoBack = result.canGoBack;
    if (typeof result?.canGoForward === 'boolean') tab.canGoForward = result.canGoForward;
    // The load event can settle the tab before this IPC result is processed.
    // Keep its completed state when a stale loading snapshot arrives later.
    if (typeof result?.loading === 'boolean' && tab.loading) tab.loading = result.loading;
    if (activeSiteTabId === tab.id && !sitePage.hidden) {
      if (siteCurrentUrl !== tab.url) {
        siteCurrentUrl = tab.url;
        updateAddress(tab.url);
        updateSiteBookmarkButton();
      }
      updateSitePlaceholder(tab);
      void updateSiteLinkSwiftButton();
    }
    updateNavigationButtons();
    renderBrowserTabs();
    scheduleSiteBounds();
  } catch (cause) {
    tab.loading = false;
    tab.loadError = cause?.message || '请检查网络后重试，或返回功能目录。';
    await desktop?.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, tab.id).catch(() => {});
    if (activeSiteTabId === tab.id && !sitePage.hidden) updateSitePlaceholder(tab);
  }
}

async function moveAddressHistory(delta) {
  if (!sitePage.hidden) {
    const moved = delta < 0 ? await desktop.goBackWebsite(activeSiteTabId).catch(() => false) : await desktop.goForwardWebsite(activeSiteTabId).catch(() => false);
    if (moved) return;
    return;
  }
}
function showProtocolWarning(url) {
  if (['file:', 'javascript:', 'data:', 'blob:', 'about:', 'vbscript:'].includes(new URL(url).protocol)) { toast('只支持 HTTP 或 HTTPS 网页及已开启的外部应用协议，不支持本地文件或脚本地址。', 'warning'); return; }
  if (!state.preferences.allowExternalProtocols) { toast('外部应用跳转已关闭，可在设置中开启“允许任意外部应用协议”。', 'warning'); scheduleSiteBounds(); return; }
  pendingSiteUrl = url;
  siteWarningOverlay.dataset.kind = 'external-protocol';
  $('#siteWarningTitle').textContent = '打开外部应用？';
  $('#siteWarningText').textContent = '此链接将交给电脑上对应的应用处理。地址可能包含导入资料或密钥，请确认来源可信。';
  $('#siteWarningUrl').textContent = url;
  $('#siteWarningOpen').textContent = '确认打开应用';
  siteWarningOverlay.hidden = false;
  scheduleSiteBounds();
  $('#siteWarningCancel').focus({ preventScroll: true });
}
  $('#newBrowserTabButton')?.addEventListener('click', () => createBlankBrowserTab().catch(() => toast('新标签页暂时无法创建。', 'error')));
  $('#addressForm')?.addEventListener('submit', (event) => { event.preventDefault(); const input = $('#appAddressInput'); if (input.readOnly && input.value === currentPageLocation()) return; navigateAddress(input.value); });
  $('#appAddressInput')?.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); updateAddress(currentPageLocation()); event.currentTarget.blur(); } });
  $('#addressBack')?.addEventListener('click', () => moveAddressHistory(-1));
  $('#addressForward')?.addEventListener('click', () => moveAddressHistory(1));
  $('#addressRefresh')?.addEventListener('click', () => { if (!sitePage.hidden) desktop.reloadWebsite(activeSiteTabId).catch(() => {}); });
  $('#siteWarningOpen')?.addEventListener('click', async()=>{
    try{await openPendingSite()}catch(e){toast(e.message,'error')}
    finally{resumeQueue?.()}
  });
  $('#siteWarningCancel')?.addEventListener('click', () => {
    pendingSiteUrl='';pendingHttpUrl='';siteWarningOverlay.hidden=true;scheduleSiteBounds();resumeQueue?.();
  });
  siteBookmarkButton?.addEventListener('click', () => toggleWebBookmark());
  siteLinkSwiftButton?.addEventListener('click', enableLinkSwift);
  $('#downloadFolderButton')?.addEventListener('click', () => showDownloads().catch((cause) => toast(cause?.message || '无法读取下载记录。', 'error')));
  const closeDownloads = closeDownloadsDialog;
  $('#downloadsClose')?.addEventListener('click', closeDownloads);
  $('#downloadsOverlay')?.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...$('#downloadsOverlay').querySelectorAll('button:not(:disabled)')];
    const first = buttons[0], last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  $('#downloadsOverlay')?.addEventListener('click', (event) => { if (event.target.id === 'downloadsOverlay') closeDownloads(); });
  $('#downloadsFolderOpen')?.addEventListener('click', async () => { try { await desktop.openDownloadDirectory(); } catch (cause) { toast(cause?.message || '下载文件夹不可用，请在设置中重新选择。', 'error'); } });
  $('#downloadsList')?.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-download-action]');
    const open = event.target.closest('[data-download-open]');
    if (!action && !open) return;
    try {
      if (action && !await desktop.controlDownload(action.dataset.downloadId, action.dataset.downloadAction)) {
        toast('下载状态已变化，请查看最新进度。', 'warning');
      }
      if (open) await desktop.openDownloadedFile(open.dataset.downloadOpen);
      renderDownloads(await desktop.listDownloads());
    } catch (cause) { toast(cause?.message || '下载操作未完成。', 'error'); }
  });
  new ResizeObserver(scheduleSiteBounds).observe(siteFrameShell);
  window.addEventListener('resize', scheduleSiteBounds);
  window.addEventListener('scroll', scheduleSiteBounds, true);
  document.addEventListener('visibilitychange', scheduleSiteBounds);
  desktop?.onSiteFailed((details) => {
    const tab = tabs.items.find((item) => item.id === details?.tabId);
    if (!tab) return;
    tab.loading = false;
    tab.loadError = details?.description || '检查网络后可重新载入，或者返回功能目录。';
    renderBrowserTabs();
    if (sitePage.hidden || details?.tabId !== activeSiteTabId) return;
    desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, activeSiteTabId).catch(() => {});
    updateSitePlaceholder(tab);
  });
  desktop?.onSiteLoaded((details) => {
    const tab = tabs.items.find((item) => item.id === details?.tabId);
    if (!tab) return;
    tab.loading = false;
    tab.loadError = '';
    if (details?.url) tab.url = details.url;
    renderBrowserTabs();
    if (sitePage.hidden || details?.tabId !== activeSiteTabId) return;
    updateSitePlaceholder(tab);
    updateNavigationButtons();
  });
  desktop?.onSiteTitle((details) => {
    const tab = tabs.items.find((item) => item.id === details?.tabId);
    if (!tab) return;
    if (details.title) tab.title = details.title;
    if (details.url) tab.url = details.url;
    if (details.tabId === activeSiteTabId) { siteCurrentUrl = details.url || tab.url; updateAddress(siteCurrentUrl, false); updateSiteBookmarkButton(); updateSiteLinkSwiftButton(); }
    renderBookmarkCurrentTitle(details.url, details.title);
    renderBrowserTabs();
  });
  desktop?.onSiteBlocked((details) => {
    const tab = tabs.items.find((item) => item.id === details?.tabId);
    if (tab && details.url) tab.url = details.url;
    if (sitePage.hidden || details?.tabId !== activeSiteTabId) return;
    desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, activeSiteTabId).catch(() => {});
    sitePlaceholder.hidden = false; $('#sitePlaceholderTitle').textContent = '站点地址未通过校验'; $('#sitePlaceholderText').textContent = '为保护账号与本机环境，这次页面跳转已拦截。';
  });

  desktop?.onSiteNavigationRequested((request) => {
    if (!sitePage.hidden && request?.tabId === activeSiteTabId && request?.url) showSiteWarning(request.url);
  });
  desktop?.onSiteNavigated((details) => {
    const tab = tabs.items.find((item) => item.id === details?.tabId);
    if (!tab || typeof details?.url !== 'string') return;
    tab.url = details.url;
    tab.canGoBack = details.canGoBack === true;
    tab.canGoForward = details.canGoForward === true;
    if (details.tabId === activeSiteTabId) {
      siteCurrentUrl = details.url;
      updateAddress(details.url, false);
      updateSiteBookmarkButton();
      updateSiteLinkSwiftButton();
      updateNavigationButtons();
    }
    renderBrowserTabs();
  });
  desktop?.onLinkSwiftAuthFailed(() => toast('百度授权页暂时无法载入 LinkSwift 助手，请重新打开分享页后再试。'));
  desktop?.onDownloadBlocked(() => toast('网页下载已被拦截。可在设置中重新开启。', 'warning'));
  desktop?.onDownloadFolderMissing(() => toast('下载文件夹不可用，请在设置中重新选择。', 'error'));
  desktop?.onDownloadUpdate((details) => { updateDownloadIndicator(details); if (!$('#downloadsOverlay').hidden) desktop.listDownloads().then(renderDownloads).catch(() => {}); });
new MutationObserver(scheduleSiteBounds).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

 return {startBrowser,openWebsiteInNewTab,activate,createBlankBrowserTab,pageChanged,scheduleSiteBounds,closeDownloadsDialog,
   get visibleTab(){return sitePage.hidden?'':activeSiteTabId}};
}
