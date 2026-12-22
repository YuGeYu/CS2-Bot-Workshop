import { polishPlugin } from './plugin-layout.js';
import { mountBackupCard, showPlan, syncVisible, installWithPreferences, reviewInstall, removePlugin, backupResult } from './cs2-preferences.js';
import {enterWorkbench,pageChange,pane,updateName} from './workbench.js';
import { celebrate } from './celebration.js';

import { inventoryMarkup } from './inventory-ui.js';
import { demoMarkup, bindDemoControls } from './demo-ui.js';
import { wukongMarkup, bindWukongControls } from './wukong-ui.js';
import { xcMusicMarkup, bindXCMusicControls } from './xcmusic-ui.js';
import { biliDeskMarkup, bindBiliDeskControls } from './bilidesk-ui.js';
import { features, featureCategory, featureCategoryName } from './features.js';
import { analyzeInput, getProvider, isSharePage, parseUrl } from './netdisk.js';

const isBrowser=pane==='browser';
const webUI=isBrowser?await import('./browser-window.js'):null;
import { mapRotationMaps } from './map-rotation-maps.js';

// Late arrivals must not take over a different tab or a different account.
let pageEpoch = 0, managementUI;
async function openManagement(...args) {
  const epoch = pageEpoch;
  try {
    managementUI ??= await import('./management-ui.js');
    if (epoch === pageEpoch) await managementUI.openManagement(...args);
  } catch (error) {
    if (epoch === pageEpoch) toast(error?.message || '后台暂未打开，请稍后再试。','error');
  }
}
async function openPlayerLetters(offline) {
  const epoch = pageEpoch;
  try {
    const community = await import('./player-tools-ui.js');
    if (epoch === pageEpoch && authScreen.hidden) await community.openPlayerLetters(offline);
  } catch (error) {
    if (epoch === pageEpoch) toast(error?.message || '玩家来信暂未打开，请稍后再试。','error');
  }
}
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const desktop = window.alleyDesktop;
const authScreen = $('#authScreen');
const authResumeBlocker = $('#authResumeBlocker');
const loginForm = $('#loginForm');
const registerForm = $('#registerForm');
const authFeedback = $('#authFeedback');
const credentialsOverlay = $('#credentialsOverlay');

const detailPage = $('#detailPage');

const profilePage = $('#profilePage');
const settingsPage = $('#settingsPage');
const netdiskToolPage = $('#netdiskToolPage');

const notebookPage = $('#notebookPage');
const playerLettersPage = $('#playerLettersPage');
const notebookMount = $('#notebookMount');
let notebookWorkspace;
let notebookLoading;

const siteWarningOverlay = $('#siteWarningOverlay');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const iconPaths = {
  steam: '<circle cx="8" cy="12" r="2.7"/><circle cx="17.7" cy="6.5" r="3.1"/><path d="m10.3 10.5 4.8-2.6M7.4 14.4l-3.5 1.9m4.5-1 3.1 1.8a3.1 3.1 0 1 0 1.7-5.7"/>',
  utility: '<path d="M3 6h18v12H3zM6 6V4h12v2m-8 4 2 2-2 2m4 0h4"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  builtin: '<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>',
};
const actionIcons = {
  view: '<path d="M3 12s3.2-6 9-6 9 6 9 6-3.2 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/>',
  preview: '<path d="M4 6h16v13H4zM4 10h16m-11-4v4m6-4v4M8 14h3m2 0h3m-8 3h3"/>',
  open: '<path d="M12 16V4m0 0L7 9m5-5 5 5M5 14v5h14v-5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  back: '<path d="m14 18-6-6 6-6"/>',
};
const iconSvg = (feature) => `<svg viewBox="0 0 24 24" aria-hidden="true">${iconPaths[featureCategory(feature)] || iconPaths.utility}</svg>`;
const actionSvg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${actionIcons[name] || actionIcons.view}</svg>`;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const typeLabel = (feature) => featureCategoryName(feature);
const mapRotationModeNames = { competitive: '竞技', casual: '休闲', wingman: '搭档', deathmatch: '死亡竞赛', armsrace: '军备竞赛', retakes: '回防' , rush: '冲锋' };
const defaultMapRotationIds = Object.keys(mapRotationModeNames).flatMap(mode => mapRotationMaps.filter(map => map.default && map.modes.includes(mode)).map(map => `${mode}|${map.id}`));
const state = { username: null, displayName: '', installed: new Set(['street-postcard']), updateAvailable: new Set(), selected: 'street-postcard', profileUsername: null, profile: null, preferences: { muted: true, lightweight: false, theme: 'dark', favorites: [], history: [], navigationPolicy: 'allowlist', allowedHosts: [], blockedHosts: [], allowHttp: false, allowLocalNetwork: false, allowPopups: false, allowExternalProtocols: false, downloadsEnabled: true, downloadBaseUrl: 'https://vault.600318.xyz/', downloadDirectory: '', allowedPermissions: [], closeToTray: true, webBookmarks: [], autoExpandSearchInput: true, mapRotationStrategy: 'rotation', mapRotationDefaultEnabled: false, mapRotationMaps: defaultMapRotationIds }, ready: false };
const communityLinks = Object.freeze({ bilibili: 'https://space.bilibili.com/1404249584', qq: 'https://qm.qq.com/q/DXLtk0KFby' });

let offlineMode = false;
let modeChanging = false;
let modeRevision = 0;

let activeBrowserTabId='';

let browserTabs = [];

let authBusy = false;
let authResumeAttempt = 0;
let authResumePending = false;
let authResumeTimer = null;
const authResumeTimeoutMs = 10_000;
let previewTimer = 0;
let previewFeatureId = null;
let pendingCredentials = null;
let credentialDataUrl = null;
let lastCredentialPath = null;
let commentRequest = 0;
let replyTarget = null;
let loadedComments = [];
let commentsBefore = null;
let mountedToolId = '';
const detailTemplate = [...detailPage.childNodes].map(node => node.cloneNode(true));
const toolSurfaces = new Map();
const toolPageIds = {
  'netdisk-links': 'netdiskToolPage',
  'profile-page': 'profilePage',
  notebook: 'notebookPage',
  'player-letters': 'playerLettersPage',
  'workshop-skill': 'skillCenterPage',
};

function selectToolTab(feature) {
  let tab = browserTabs.find(item => item.featureId === feature.id && item.kind === 'tool');
  if (!tab) { tab = { id: `tool-${feature.id}`, title: feature.name, kind: 'tool', featureId: feature.id }; browserTabs.push(tab); }
  activeBrowserTabId = tab.id;

  renderBrowserTabs();
  return tab;
}
function mountTool(feature) {
  if (mountedToolId === feature.id) return false;
  if (mountedToolId) {
    const scroll = detailPage.scrollTop;
    const fragment = document.createDocumentFragment();
    fragment.append(...detailPage.childNodes);
    toolSurfaces.set(mountedToolId, { fragment, replyTarget, loadedComments, commentsBefore, scroll });
  } else detailPage.replaceChildren();
  const saved = toolSurfaces.get(feature.id);
  mountedToolId = feature.id;
  ++commentRequest;
  replyTarget = saved?.replyTarget || null; loadedComments = saved?.loadedComments || []; commentsBefore = saved?.commentsBefore || null;
  if (saved) { detailPage.append(saved.fragment); syncVisible(); }
  else detailPage.append(...detailTemplate.map(node => node.cloneNode(true)));
  detailPage.scrollTop = saved?.scroll || 0;
  return !saved;
}

let selectedCs2Directory = '';
let toastTimer = 0;

let settingsSaveTimer = 0;
let settingsRevision = 0;

document.addEventListener('visibilitychange', () => { document.documentElement.dataset.effectsPaused = String(document.hidden); });
desktop?.onSuspend?.(() => { document.documentElement.dataset.effectsPaused = 'true'; document.dispatchEvent(new Event('alley:suspend-effects')); });
desktop?.onResume?.(() => { document.documentElement.dataset.effectsPaused = 'false'; scheduleSiteBounds(); });

function celebrateMilestone(key) {
  void celebrate(key, state.preferences, desktop);
}

function toast(message, tone = 'info', duration = 2600) {
  const element = $('#toast');
  if (!element) return;
  element.textContent = String(message || '');
  element.classList.toggle('is-error', tone === 'error');
  element.classList.toggle('is-success', tone === 'success');
  element.classList.toggle('is-warning', tone === 'warning');
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.remove('is-visible'), duration);
}

notebookPage.addEventListener('notebook-toast', ({ detail }) => toast(detail.message, detail.tone));

const browser=webUI?.createBrowser({
  tabs:{get items(){return browserTabs},get current(){return activeBrowserTabId},set current(id){activeBrowserTabId=id},get epoch(){return pageEpoch}},
  desktop,state,features,savePreferences,showPage,renderBrowserTabs,toast,escapeHtml,authScreen,siteWarningOverlay
});
const requestLink=value=>browser?browser.openWebsiteInNewTab(value):desktop.desk('openLink',value);
function scheduleSiteBounds(){browser?.scheduleSiteBounds()}

let lastRevealedBrowserTabId = '';
function renderBrowserTabs() {
  const list = $('#websiteTabs');
  if (!list) return;
  list.innerHTML = browserTabs.map((tab) => {
    const selected = activeBrowserTabId === tab.id;
    const full = String(tab.title || tab.hostname || '新标签页');
    const label = full;
    return `<div class="browser-tab${selected ? ' is-active' : ''}" role="presentation" draggable="true" data-sort-tab="${escapeHtml(tab.id)}"><button class="browser-tab-label" type="button" role="tab" data-browser-tab="${escapeHtml(tab.id)}" aria-controls="${tab.kind === 'settings' ? 'settingsPage' : tab.kind === 'tool' ? (toolPageIds[tab.featureId] || 'detailPage') : 'sitePage'}" aria-selected="${selected}" aria-label="切换到 ${escapeHtml(full)}" title="${escapeHtml(full)}"><i class="browser-tab-mark" aria-hidden="true"></i><span>${escapeHtml(label)}</span></button><button class="browser-tab-close" type="button" data-close-browser-tab="${escapeHtml(tab.id)}" aria-label="关闭标签页：${escapeHtml(full)}" title="关闭标签页">×</button></div>`;
  }).join('');
  if (lastRevealedBrowserTabId !== activeBrowserTabId) {
    list.querySelector('.browser-tab.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    lastRevealedBrowserTabId = activeBrowserTabId;
  }
  $('#allTabsCount').textContent = String(browserTabs.length);
  if ($('#allTabsDialog').open) renderAllTabs();
}

let allTabsOpening = false;
let allTabsBackground;
function renderAllTabs() {
  const list = $('#allTabsList');
  const scroll = list.scrollTop;
  const focused = document.activeElement.closest('[data-overview-tab], [data-overview-close]');
  const focusId = focused?.dataset.overviewTab || focused?.dataset.overviewClose;
  const wasClose = Boolean(focused?.dataset.overviewClose);
  const oldIndex = focused ? [...list.children].indexOf(focused.closest('.all-tabs-row')) : -1;
  const tabs = browserTabs;
  $('#allTabsSummary').textContent = `${tabs.length} 个`;
  list.innerHTML = tabs.map(tab => {
    const title = escapeHtml(tab.title || tab.hostname || '新标签页');
    const selected = tab.id === activeBrowserTabId;
    const description = tab.kind === 'pinned' ? '固定入口' : tab.kind === 'settings' ? '应用设置' : tab.kind === 'tool' ? '独立工具页' : tab.url || '等待输入网页地址';
    return `<div class="all-tabs-row${selected ? ' is-active' : ''}"><button class="all-tabs-select" type="button" data-overview-tab="${escapeHtml(tab.id)}"${selected ? ' aria-current="page"' : ''}><i class="browser-tab-mark" aria-hidden="true"></i><span class="all-tabs-copy"><strong>${title}</strong><small>${escapeHtml(description)}</small></span>${selected ? '<span class="all-tabs-current">当前</span>' : ''}</button>${tab.kind === 'pinned' ? '<span class="all-tabs-fixed">固定</span>' : `<button type="button" class="all-tabs-remove" data-overview-close="${escapeHtml(tab.id)}" aria-label="关闭标签页：${title}" title="关闭标签页">×</button>`}</div>`;
  }).join('');
  if (focusId) {
    const same = [...list.querySelectorAll(wasClose ? '[data-overview-close]' : '[data-overview-tab]')].find(button => (button.dataset.overviewClose || button.dataset.overviewTab) === focusId);
    (same || list.children[Math.min(oldIndex, list.children.length - 1)]?.querySelector('button') || $('#allTabsClose')).focus({ preventScroll: true });
  }
  list.scrollTop = scroll;
}
function closeAllTabs() {
  const dialog = $('#allTabsDialog');
  if (dialog.open) dialog.close();
  dialog.hidden = true;
  allTabsBackground?.remove(); allTabsBackground = null;
  $('#allTabsButton').setAttribute('aria-expanded', 'false');
  $('#allTabsButton').focus({ preventScroll: true });
  scheduleSiteBounds();
}
async function showAllTabs() {
  const dialog = $('#allTabsDialog');
  if (allTabsOpening || dialog.open) return;
  allTabsOpening = true;
  try {
    if(browser?.visibleTab){
      const tabId=browser.visibleTab;
      const capture = await desktop.captureWebsiteBackground(tabId).catch(() => null);
      if(browser.visibleTab!==tabId)return;
      if (capture) {
        allTabsBackground = document.createElement('img');
        allTabsBackground.className = 'website-modal-background'; allTabsBackground.alt = '';
        allTabsBackground.src = capture.dataUrl;
        const b = capture.bounds;
        Object.assign(allTabsBackground.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` });
        await allTabsBackground.decode().catch(() => {});
        document.body.append(allTabsBackground);
      }
      await desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, tabId).catch(() => {});
    }
    renderBrowserTabs();
    renderAllTabs(); dialog.hidden = false; dialog.showModal();
    $('#allTabsButton').setAttribute('aria-expanded', 'true');
    const selected = $('#allTabsList [aria-current="page"]');
    (selected || $('#allTabsClose')).focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest' });
    scheduleSiteBounds();
  } finally { allTabsOpening = false; }
}

async function activateBrowserTab(id) {

  const tab = browserTabs.find((item) => item.id === id);
  if (!tab) return;
  if (tab.kind === 'settings') { showSettings(); return; }
  if (tab.kind === 'tool') { await openFeature(tab.featureId); return; }
  await browser?.activate(tab);
}

async function performCloseBrowserTab(id) {
  const index = browserTabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  if (browserTabs[index].featureId === 'notebook') {
    await notebookLoading;
    if (notebookWorkspace && !await notebookWorkspace.prepareClose()) {
      await activateBrowserTab(id);
      toast('草稿暂留，请先处理，再关闭笔记本。', 'error');
      return;
    }
    notebookWorkspace?.dispose();
    notebookWorkspace = null;
    notebookMount.replaceChildren();
  }
  const [closed] = browserTabs.splice(index, 1);
  if (closed.kind === 'settings') {
    if (settingsSaveTimer) { clearTimeout(settingsSaveTimer); settingsSaveTimer = 0; ++settingsRevision; await saveSettings({ quiet: true }); }
    for (const input of settingsPage.querySelectorAll('input[type="password"]')) input.value = '';
  } else if (closed.kind === 'tool') {
    if (closed.featureId === 'cs2-map-rotation') {
      const surface = mountedToolId === closed.featureId ? detailPage : toolSurfaces.get(closed.featureId)?.fragment;
      surface?.querySelector('#detailActions')?.dispatchEvent(new Event('map-rotation-dispose'));
    }
    toolSurfaces.delete(closed.featureId);
    if (mountedToolId === closed.featureId) { mountedToolId = ''; detailPage.replaceChildren(...detailTemplate.map(node => node.cloneNode(true))); }
  }
  else if(isBrowser)await desktop.closeWebsite(id).catch(() => {});
  if (activeBrowserTabId !== id) { renderBrowserTabs(); return; }
  const next = browserTabs[Math.min(index, browserTabs.length - 1)];
  if(next)await activateBrowserTab(next.id);
  else if(isBrowser)await browser.createBlankBrowserTab();
  else if(pane)await desktop.desk('close');
  else showPage('desk');
  renderBrowserTabs();
}

let browserTabCloseQueue = Promise.resolve();
function closeBrowserTab(id) {
  const task = browserTabCloseQueue.then(() => performCloseBrowserTab(id));
  browserTabCloseQueue = task.catch(() => {});
  return task;
}

function setMaximizedButton(button, maximized) {
  if (!button) return;
  const state = Boolean(maximized);
  button.setAttribute('aria-label', state ? '还原窗口' : '最大化窗口');
  button.setAttribute('title', state ? '还原窗口' : '最大化窗口');
  button.setAttribute('aria-pressed', String(state));
}

function applyTheme(theme) {
  document.documentElement.dataset.lightweight = String(Boolean(state.preferences.lightweight));
  if (state.preferences.lightweight) document.dispatchEvent(new Event('alley:suspend-effects'));
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#ffffff' : '#000000');
  const light = next === 'light';
  return next;
}

async function toggleTheme() {
  const next = applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  state.preferences.theme = next;
  try { await desktop?.saveState({ theme: next }); } catch { /* theme stays available for this session */ }
}

function savePreferences(input) {
  state.preferences = { ...state.preferences, ...input };
  return desktop?.saveState(input);
}

function historyIds() { return Array.isArray(state.preferences.history) ? state.preferences.history : []; }

function historyWith(id) { return [id, ...historyIds().filter((value) => value !== id)].slice(0, 300); }

function featureStatusLabel(feature) {
  const h=diskHealth.get(feature.id);
  if(h && h.status!=='已安装')return h.status;
  if (feature.availability !== 'ready') return '尚未上架';

  if (feature.kind === 'desktop-app' || feature.kind === 'desktop-plugin') {
    if (state.updateAvailable.has(feature.id)) return '请更新';
    return state.installed.has(feature.id) ? '已安装' : '可安装';
  }
  return '直接使用';
}

const diskHealth=new Map();
function showHealth($, result, key, installId, removeId) {
  const h=result.health?.[key];
  if(!h)return;
  const badge=$('#detailStatus'),install=$('#'+installId),remove=$('#'+removeId);
  const box=install.closest('.plugin-panel');
  box?.querySelector('.plugin-health')?.remove();
  badge.toggleAttribute('data-repair',h.repair);
  if(h.repair || h.status==='未安装') {
    badge.textContent=h.status;
    badge.classList.remove('is-installed','is-update');
    $('#detailState').textContent=h.status;
  }
  for(const b of [install,remove]) b.dataset.normalLabel??=b.textContent;
  install.textContent=h.repair?'修复安装':install.dataset.normalLabel;
  remove.textContent=h.repair?'清理残留':remove.dataset.normalLabel;
  if(!box)return;
  if(!h.repair){
    if(key==='bots' && result.loaderEnabled && h.missingFramework.some(p=>p.endsWith('/server.dll'))){
      const orphan=document.createElement('div');
      orphan.className='plugin-health';
      orphan.textContent='Metamod 加载入口仍开启，但未找到加载器。可在「检查插件环境」中确认并关闭共享入口。';
      install.closest('.plugin-row').before(orphan);
    }
    return;
  }
  const info=document.createElement('details'),head=document.createElement('summary'),list=document.createElement('pre');
  info.className='plugin-health';
  const missing=[...h.missing,...h.missingFramework];
  head.textContent=h.status+' · 检出 '+h.found.length+' 项，缺少或为空 '+missing.length+' 项。'+
    (h.active?'仍有插件组件，部分功能可能继续运行。':'仅发现相关文件。')+' 展开查看';
  list.textContent='缺少或为空：\n'+missing.join('\n')+'\n检测到：\n'+h.found.join('\n')+
    '\n修复将重新安装；清理将预览并卸载此插件，按备份偏好执行。';
  info.append(head,list);install.closest('.plugin-row').before(info);
}
function updateCs2PluginStatuses(result) {
  for(const [key,h] of Object.entries(result.health||{}))diskHealth.set('cs2-'+(key==='mapRotation'?'map-rotation':key),h);
  for (const [id, present, needsUpdate] of [
    ['cs2-bots', result.bots, result.botsNeedsUpdate],
    ['cs2-inventory', result.inventory, result.inventoryNeedsUpdate],
    ['cs2-map-rotation', result.mapRotation, result.mapRotationNeedsUpdate],
  ]) {
    if (present) state.installed.add(id); else state.installed.delete(id);
    if (present && needsUpdate) state.updateAvailable.add(id); else state.updateAvailable.delete(id);
  }

}

function showPage(page) {
  ++pageEpoch;
  managementUI?.closeManagement();
  detailPage.hidden = page !== 'detail';

  profilePage.hidden = page !== 'profile';
  settingsPage.hidden = page !== 'settings';
  netdiskToolPage.hidden = page !== 'netdisk';

  if (page !== 'notebook' && !notebookPage.hidden) {
    notebookWorkspace?.pause();
    notebookPage.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  }
  notebookPage.hidden = page !== 'notebook';
  playerLettersPage.hidden = page !== 'player-letters';
  $('#skillCenterPage').hidden = page !== 'workshop-skill';

  if (page==='desk'||page==='dock')activeBrowserTabId='';

  pageChange(page,state.selected);
  document.body.dataset.page = page;
  document.documentElement.dataset.page = page;
  const appShell = $('#appShell');

  appShell?.classList.add('is-subpage');
  for (const button of $$('[data-page]')) {
    const selected = button.dataset.page === page;
    button.classList.toggle('is-active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  renderBrowserTabs();
  browser?.pageChanged(page);

}

function showDataClearConfirmation(kind) {
  siteWarningOverlay.dataset.kind = kind;

  $('#siteWarningTitle').textContent = kind === 'clear-browser-data' ? '清除网页浏览数据' : '清除CS2人机工坊应用数据';
  $('#siteWarningText').textContent = kind === 'clear-browser-data'
    ? '将清除应用内网站的 Cookie、缓存和本地存储。你会从这些网站退出登录；已下载文件和工坊账号不会受影响。'
    : '将退出工坊账号，并删除应用设置、收藏、浏览历史、网页收藏和站点数据。本机笔记、已下载文件和独立保存的主理人恢复凭据会保留。此操作无法撤销。';
  $('#siteWarningUrl').textContent = '';
  $('#siteWarningOpen').textContent = kind === 'clear-browser-data' ? '清除网页数据' : '清除全部应用数据';
  siteWarningOverlay.hidden = false;
}

async function confirmSetting(){

  if (siteWarningOverlay.dataset.kind === 'clear-browser-data' || siteWarningOverlay.dataset.kind === 'clear-app-data') {
    const kind = siteWarningOverlay.dataset.kind;
    siteWarningOverlay.hidden = true;
    try {
      if (kind === 'clear-browser-data') {
        await desktop.clearBrowserData();
        toast('网页登录状态和浏览数据已清除。', 'success');
      } else {
        const result = await desktop.clearAppData();
        state.preferences = {};
        offlineMode = false;
        clearAccountPresentation();
        state.installed = new Set(['street-postcard']);
        showAuth();
        toast(result?.downloadsPreserved ? '应用数据已清除，下载文件已保留。' : '应用数据已清除。', 'success');
      }
    } catch (cause) { toast(cause?.message || '数据清理没有完成。', 'error'); }
    return;
  }

  if (siteWarningOverlay.dataset.kind === 'http-setting') {
    siteWarningOverlay.hidden = true;
    $('#allowHttpSetting').checked = true;
    await saveSettings();
    return;
  }
  if (siteWarningOverlay.dataset.kind === 'local-setting') {
    siteWarningOverlay.hidden = true;
    $('#allowLocalNetworkSetting').checked = true;
    await saveSettings();
    return;
  }
}

function showNetdiskTool() {
  stopPreview();
  selectToolTab(features.find(item => item.id === 'netdisk-links'));

  showPage('netdisk');
  $('#netdiskInput')?.focus({ preventScroll: true });
}

let pendingNetdiskShare = null;
function setNetdiskStatus(message, kind = '') {
  const status = $('#netdiskStatus');
  if (!status) return;
  status.textContent = String(message || '');
  status.classList.toggle('is-error', kind === 'error');
  status.classList.toggle('is-ready', kind === 'ready');
}

function renderNetdiskResult(result) {
  const list = $('#netdiskResultList');
  const provider = result?.provider;
  $('#netdiskProviderLabel').textContent = provider?.name || (result?.status === 'invalid' ? '尚未识别网盘' : '未识别平台');
  const links = Array.isArray(result?.links) ? result.links : Array.isArray(result?.directLinks) ? result.directLinks : [];
  list.innerHTML = links.length ? links.map((item, index) => `<article class="netdisk-result"><div><strong title="${escapeHtml(item.filename || item.name || `文件 ${index + 1}`)}">${escapeHtml(item.filename || item.name || `文件 ${index + 1}`)}</strong><code title="${escapeHtml(item.url)}">${escapeHtml(item.url)}</code></div><button type="button" data-netdisk-copy="${index}">复制地址</button></article>`).join('') : '<div class="netdisk-empty">没有发现可直接复制的地址。需要账户会话时，请在分享页中启用助手。</div>';
  $('#netdiskCopyAllButton').disabled = !links.length;
  $('#netdiskCopyAllButton').dataset.count = String(links.length);
  pendingNetdiskShare = result?.status === 'needs-page' && result.url && provider ? { url: result.url, provider: provider.name } : null;
  $('#netdiskOpenButton').disabled = !pendingNetdiskShare;
  return links;
}

let currentNetdiskLinks = [];
async function resolveNetdisk() {
  const input = $('#netdiskInput').value.trim();
  if (!input) { setNetdiskStatus('先粘贴网盘分享页或已经取得的下载地址。', 'error'); $('#netdiskInput').focus(); return; }
  const button = $('#netdiskResolveButton');
  button.disabled = true;
  $('#netdiskProviderLabel').textContent = '正在识别…';
  setNetdiskStatus('正在检查地址和公开的分享页内容…');
  $('#netdiskResultList').innerHTML = '<div class="netdisk-empty">正在识别，请稍候。</div>';
  try {
    const result = await desktop.resolveNetdisk(input);
    currentNetdiskLinks = renderNetdiskResult(result);
    setNetdiskStatus(result.message || '识别完成。', result.status === 'ready' ? 'ready' : result.status === 'invalid' || result.status === 'blocked' ? 'error' : '');
  } catch (cause) {
    currentNetdiskLinks = renderNetdiskResult({ status: 'invalid' });
    setNetdiskStatus(cause?.message || '网盘地址识别失败，请稍后重试。', 'error');
  } finally { button.disabled = false; }
}

async function openNetdiskShare() {
  const share = pendingNetdiskShare;
  if (!share) return;
  let parsed;
  try { parsed = parseUrl(share.url); } catch { parsed = null; }
  const provider = parsed && isSharePage(parsed) ? getProvider(parsed) : null;
  if (!provider || parsed.protocol !== 'https:') { setNetdiskStatus('分享页地址没有通过 HTTPS 网盘校验。', 'error'); return; }
  const button = $('#netdiskOpenButton');
  button.disabled = true;
  button.textContent = '正在打开分享页…';
  try {
    await desktop.desk('share',parsed.href);
  } catch(e){setNetdiskStatus(e.message,'error');

  } finally { button.disabled = false; button.textContent = '打开分享页并启用助手'; }
}

function deliveryLabel(feature) {
  if (feature.id === 'cs2-demo') return '页内回放工作台';
  if (feature.kind === 'desktop-app') return '独立 Windows 窗口';
  if (feature.builtin) return '随桌面程序安装';

  if (featureCategory(feature) === 'steam') return '从 Steam 启动 CS2';
  return '桌面工具';
}

async function openFeature(featureId) {
  if(!featureId||featureId==='street-postcard'||isBrowser)return;
  const feature = features.find((item) => item.id === featureId);
  if (!feature) return;
  if(feature.kind==='website')return;
  if(feature.id==='profile-page'&&!state.username){toast('登录后才能查看个人页面。');return}
  selectToolTab(feature);
  stopPreview();
  state.selected = feature.id;

  state.preferences.selectedFeature = feature.id;
  // Persistence must never gate tab activation or briefly expose another tool.
  void savePreferences({ selectedFeature: feature.id, history: historyWith(feature.id) }).catch(() => {});

  if (feature.id === 'profile-page') {
  openProfile();
  return;
  }
  if (feature.id === 'netdisk-links') {
    showNetdiskTool();
    return;
  }
  if (feature.id === 'workshop-skill') {
    showPage('workshop-skill');
    const page = $('#skillCenterPage');
    try {
      const { openSkillCenter } = await import('./skill-center.js');
      if (!page.hidden) await openSkillCenter(page, desktop);
    } catch { page.textContent = '创作 Skill 页面未能加载，请重新打开。'; }
    return;
  }
  if (feature.id === 'player-letters') {

    showPage('player-letters');
    void openPlayerLetters(offlineMode);
    return;
  }
  if (feature.id === 'notebook') {

    showPage('notebook');
    if (!notebookWorkspace && !notebookLoading) {
      notebookMount.textContent = '正在打开本机笔记…';
      notebookLoading = import('./notebook/notebook-workspace.js')
        .then(({ mountNotebookWorkspace }) => mountNotebookWorkspace(notebookMount))
        .then(workspace => { notebookWorkspace = workspace; })
        .catch(() => {
          const retry = document.createElement('button');
          retry.className = 'action-secondary';
          retry.textContent = '笔记本未能打开，点击重试';
          retry.onclick = () => openFeature('notebook');
          notebookMount.replaceChildren(retry);
        })
        .finally(() => { notebookLoading = null; });
    }
    return;
  }

  showPage('detail');
  if (mountTool(feature)) renderDetail(feature);
  else { renderCommunityStatus(); void loadComments(feature.id); }
}

function renderDetail(feature) {
  // Async tool work must update its own retained surface after a tab switch.
  const nodes = new Map([...detailPage.querySelectorAll('[id]')].map(node => ['#' + node.id, node]));
  const $ = selector => nodes.get(selector) || detailPage.querySelector(selector);
  const installed = state.installed.has(feature.id);
  $('#detailIcon').innerHTML = iconSvg(feature);
  $('#detailKind').textContent = typeLabel(feature);
  $('#detailTitle').textContent = feature.name;
  $('#detailSummary').textContent = feature.summary;
  $('#detailType').textContent = typeLabel(feature);
  $('#detailState').textContent = featureStatusLabel(feature);
  $('#detailDelivery').textContent = deliveryLabel(feature);
  $('#detailExplainer').textContent = feature.detail;
  const status = $('#detailStatus');
  status.textContent = $('#detailState').textContent;
  status.classList.toggle('is-installed', installed && !state.updateAvailable.has(feature.id));
  status.classList.toggle('is-update', state.updateAvailable.has(feature.id));
  status.classList.toggle('is-coming', !installed && feature.availability !== 'ready');
  status.classList.toggle('is-installing', false);
  const actions = $('#detailActions');
  $('#cs2ShareComment').hidden = feature.id !== 'cs2-bots' || !feature.quarkUrl;
  const quarkCommentLink = $('#cs2QuarkCommentLink');
  if (feature.id === 'cs2-bots' && quarkCommentLink && feature.quarkUrl) quarkCommentLink.href = feature.quarkUrl;
  if (feature.id === 'cs2-bots') {
    actions.innerHTML = `<p class="cs2-download-note">安装包来自官方 v${escapeHtml(feature.version)} Release，下载后会校验完整性。将预览文件变更，按你的设置保留备份，不批量清理其他插件。</p><button class="action-secondary" id="downloadCs2Package" type="button">${actionSvg('open')}${feature.quarkUrl ? '打开夸克资源包' : '打开官方 Release 下载页'}</button><button class="action-secondary" id="netdiskCs2Package" type="button"${feature.quarkUrl ? '' : ' hidden'}>${actionSvg('open')}用网盘工具获取下载地址</button><div class="cs2-install-controls"><label>CS2 游戏目录<input id="cs2Directory" type="text" readonly placeholder="自动识别或选择 CS2 安装目录" /></label><button class="action-secondary" id="chooseCs2Directory" type="button">选择目录</button><label>官方 ZIP 文件（可选）<input id="cs2Archive" type="text" readonly placeholder="留空时自动从官方 Release 下载" /></label><button class="action-secondary" id="chooseCs2Archive" type="button">选择 ZIP</button><p class="cs2-download-note" id="cs2ArchiveHint" role="status">选择后会自动记住，下次无需重复查找。</p><button class="action-primary" id="installCs2Package" type="button">${actionSvg('check')}一键安装并打开 Panel</button><button class="action-secondary" id="openCs2Panel" type="button">打开 Panel</button><div class="cs2-uninstall-section"><div><strong>卸下人机增强</strong><p>按官方清单移除插件文件，保留其他内容。卸载前可预览范围，备份按你的设置处理。</p></div><button class="action-secondary cs2-danger" id="uninstallCs2Package" type="button">卸载插件…</button><p id="cs2UninstallResult" role="status" hidden></p></div></div><a class="detail-inline-note" href="${escapeHtml(feature.source)}" target="_blank" rel="noreferrer">官方源码与发布说明 · ed0ard/CS2-Bot-Improver v${escapeHtml(feature.version)}</a>`;
  } else if (feature.id === 'cs2-inventory') {
    actions.innerHTML = inventoryMarkup(feature);
    bindInventoryControls($('#detailActions'));
  } else if (feature.id === 'cs2-map-rotation') {
    actions.innerHTML = `<div class="cs2-install-controls map-rotation-controls"><label>CS2 游戏目录<input id="mapRotationDirectory" type="text" readonly placeholder="自动识别或选择 CS2 安装目录" /></label><button class="action-secondary" id="chooseMapRotationDirectory" type="button">选择目录</button><label class="map-rotation-toggle"><input id="mapRotationEnabled" type="checkbox" />默认启用赛后选图</label>
      <section class="map-strategy" aria-label="赛后选图模式">
        <label>选图模式<select id="mapRotationStrategy" aria-describedby="mapStrategyHelp">
          <option value="rotation">顺序轮换</option><option value="banpick">Ban/Pick · 玩家投票</option>
        </select></label>
        <p id="mapStrategyHelp" aria-live="polite"></p>
      </section><p class="cs2-download-note" id="mapRotationStatus" role="status">默认值会保存到本机，并在安装时写入插件配置。</p><p class="cs2-download-note map-rotation-runtime-status" id="mapRotationRuntimeStatus" role="status" hidden></p><section class="map-rotation-pool" aria-labelledby="mapRotationPoolTitle"><div class="map-rotation-pool-heading"><h3 id="mapRotationPoolTitle">地图池与候选顺序</h3><span id="mapRotationPoolCount"></span></div><p class="map-rotation-pool-help">勾选加入地图池，拖动或用上／下按钮排序。顺序轮换按列表循环，投票模式从下一项开始提取候选。</p><p class="map-rotation-pool-help">同图不同玩法可以分别入池。Ban/Pick 跳过当前地图，同名地图仅保留最先遇到的玩法。</p><div id="mapRotationMapList" class="map-rotation-editor"><ol class="map-rotation-map-list" id="mapRotationActiveList" aria-label="地图池与候选顺序"></ol><section class="map-rotation-available" aria-labelledby="mapRotationAvailableTitle"><div class="map-rotation-available-heading"><h4 id="mapRotationAvailableTitle">可加入的模式与地图</h4><span id="mapRotationAvailableCount"></span></div><label class="map-rotation-filter">游戏模式<select id="mapRotationModeFilter"><option value="all">全部模式</option><option value="competitive">竞技</option><option value="casual">休闲</option><option value="wingman">搭档</option><option value="rush">冲锋</option><option value="deathmatch">死亡竞赛</option><option value="armsrace">军备竞赛</option><option value="retakes">回防</option></select></label><ul id="mapRotationAvailableList" class="map-rotation-available-list"></ul></section></div><p id="mapRotationPoolStatus" class="map-rotation-pool-status" role="status" aria-live="polite"></p></section><button class="action-primary" id="installMapRotation" type="button">安装选图工坊</button><button class="action-secondary cs2-danger" id="uninstallMapRotation" type="button">卸载插件…</button><section class="cs2-download-note map-rotation-command-note" aria-labelledby="mapRotationCommandsTitle"><h3 id="mapRotationCommandsTitle">游戏内命令</h3>
      <p>房主或管理员：<code>lbtv_map_mode banpick</code> 启用投票，<code>lbtv_map_mode rotation</code> 启用顺序轮换。仅当前会话有效，请在结算前切换。</p>
      <p>所有真人玩家：在聊天栏输入 <code>!bp 2</code> 或控制台输入 <code>lbtv_map_vote 2</code> 投给 2 号。每阶段一票，可改票。平票按候选顺序，无人禁图则全部保留，无人选图取首个可用项。</p><p><code>lbtv_map_status</code> 查看当前玩法、轮换状态与下一项。<code>lbtv_map_maps</code> 查看完整的模式与地图顺序。</p><p>房主、服务器控制台或有权限的管理员可用 <code>lbtv_map_rotation 0</code> 暂停并取消当前选图，<code>lbtv_map_rotation 1</code> 恢复选图。<code>lbtv_map_reload</code> 重新读取配置。</p><p><code>lbtv_map_next</code> 立即切到下一项，并同时切换玩法。<code>lbtv_map_set_next &lt;模式&gt; &lt;地图ID或中文名&gt;</code> 临时指定目标（本次跳过投票）；用 <code>lbtv_map_set_next clear</code> 清除指定。</p><p>休闲、回防和冲锋按先得 8 分或模式回合上限判定，搭档按先得 9 分结束；竞技按比分、平局与加时判定。死亡竞赛与军备竞赛监听比赛胜利面板及游戏结束事件。</p></section></div><a class="detail-inline-note" href="${escapeHtml(feature.source)}" target="_blank" rel="noreferrer">上游源码与 GPL-3.0 许可 · LBTV MapRotation</a>`;
    const runtimeRefreshButton = document.createElement('button');
    runtimeRefreshButton.id = 'mapRotationRuntimeRefresh';
    runtimeRefreshButton.className = 'action-secondary';
    runtimeRefreshButton.type = 'button';
    runtimeRefreshButton.textContent = '重新检测运行库';
    actions.querySelector('#mapRotationRuntimeStatus').after(runtimeRefreshButton);
    bindMapRotationControls(actions, { status, feature, detailState: $('#detailState') });
  } else if (feature.id === 'xcmusic') {
    actions.innerHTML = xcMusicMarkup();
    bindXCMusicControls(actions, { desktop, choose: cs2InstallChoice, toast, onCelebrate: celebrateMilestone, onStatus: async result => {
      result.installed ? state.installed.add(feature.id) : state.installed.delete(feature.id);
      status.textContent = result.installed ? '已安装' : result.damaged ? '需要修复' : '可以安装';
      status.classList.toggle('is-installed', result.installed);
      $('#detailState').textContent = status.textContent;

      await desktop.saveState({ installedFeatures: [...state.installed] });
    } });
  } else if (feature.id === 'bilidesk') {
    actions.innerHTML = biliDeskMarkup();
    bindBiliDeskControls(actions, { desktop, choose: cs2InstallChoice, toast, onCelebrate: celebrateMilestone, onStatus: async result => {
      result.installed ? state.installed.add(feature.id) : state.installed.delete(feature.id);
      status.textContent = result.installed ? '已安装' : result.damaged ? '需要修复' : '可以安装';
      status.classList.toggle('is-installed', result.installed);
      $('#detailState').textContent = status.textContent;

      await desktop.saveState({ installedFeatures: [...state.installed] });
    } });
  } else if (feature.id === 'cs2-demo') {
    actions.closest('.detail-card').classList.add('demo-detail-card');
    actions.innerHTML = demoMarkup();
    bindDemoControls(actions, { desktop, choose: cs2InstallChoice, toast, onCelebrate: celebrateMilestone, onStatus: async result => {
      updateCs2PluginStatuses(result);
      result.demo ? state.installed.add('cs2-demo') : state.installed.delete('cs2-demo');
      status.textContent = result.demo ? '已安装' : '可安装'; status.classList.toggle('is-installed', Boolean(result.demo));
      $('#detailState').textContent = status.textContent; showHealth($,result,'demo','demoInstall','demoUninstall'); await desktop.saveState({ installedFeatures: [...state.installed] });
    } });
  } else if (feature.id === 'black-myth-wukong') {
    actions.innerHTML = wukongMarkup();
    bindWukongControls(actions, { desktop, choose: cs2InstallChoice, toast, onStatus: async result => {
      const present = Boolean(result.installed);
      present ? state.installed.add(feature.id) : state.installed.delete(feature.id);
      const label = result.healthy ? '已安装' : result.modules?.some(item => item.present) ? '需要修复' : '可安装';
      status.textContent = label;
      status.classList.toggle('is-installed', result.healthy === true);
      $('#detailState').textContent = label;

      await desktop.saveState({ installedFeatures: [...state.installed] });
    } });
  } else if (feature.id === 'netdisk-links') {
    actions.innerHTML = `<button class="action-primary" id="openNetdiskToolButton" type="button">${actionSvg('open')}打开网盘地址工具</button><a class="detail-inline-note" href="${escapeHtml(feature.source)}" target="_blank" rel="noreferrer">查看 LinkSwift 上游项目</a>`;

  } else if (installed) {
    actions.innerHTML = `<span class="action-disabled">${actionSvg('check')}已安装</span>${featureCategory(feature) === 'steam' ? '<span class="detail-inline-note">从 Steam 启动 CS2 后自动生效</span>' : ''}`;
  } else if (feature.availability === 'coming') {
    actions.innerHTML = `<button class="action-primary" id="previewInstallButton" type="button">${actionSvg('preview')}预览信封装入</button><span class="action-disabled" aria-disabled="true">安装包尚未上架</span>`;
  } else {
    actions.innerHTML = `<span class="action-disabled">暂时没有可用的安装包</span>`;
  }
  $('#previewProgress').hidden = true;
  for (const node of detailPage.querySelectorAll('[id]')) nodes.set('#' + node.id, node);
  $('#commentsPanel').hidden = feature.kind === 'website';
  if (feature.kind !== 'website') loadComments(feature.id);

  $('#openNetdiskToolButton')?.addEventListener('click', showNetdiskTool);
  $('#downloadCs2Package')?.addEventListener('click', () => requestLink(feature.quarkUrl || feature.source).catch((cause) => toast(cause?.message || '资源页面暂时无法打开。', 'error')));
  $('#cs2QuarkCommentLink')?.addEventListener('click', (event) => { if (!feature.quarkUrl) return; event.preventDefault(); requestLink(feature.quarkUrl).catch((cause) => toast(cause?.message || '夸克分享页暂时无法打开。', 'error')); });
  $('#netdiskCs2Package')?.addEventListener('click', () => { if (!feature.quarkUrl) return; showNetdiskTool(); $('#netdiskInput').value = feature.quarkUrl; void resolveNetdisk(); });
  const gameField = actions.querySelector('#cs2Directory,#inventoryDirectory,#demoDirectory,#mapRotationDirectory');
  if (gameField) { mountEnvironment(gameField); mountBackupCard(actions,gameField); polishPlugin(actions,feature,gameField); }
  const directoryInput = $('#cs2Directory');
  $('#chooseCs2Directory')?.addEventListener('click', async () => { if (directoryInput) directoryInput.dataset.chosen = 'true'; const value = await desktop.chooseCs2Directory().catch((cause) => { toast(cause?.message || '无法选择游戏目录。', 'error'); return null; }); if (value && directoryInput?.isConnected) { selectedCs2Directory = value; directoryInput.value = value; await refreshBots(); } });
  $('#chooseCs2Archive')?.addEventListener('click', async () => { const value = await desktop.chooseCs2Archive().catch((cause) => { toast(cause?.message || '无法选择 ZIP 文件。', 'error'); return null; }); if (value && $('#cs2Archive')) { $('#cs2Archive').value = value; $('#cs2Archive').dataset.chosen = 'true'; $('#cs2ArchiveHint').textContent = '已记住这个 ZIP，下次会自动选好。'; } });
  const archiveInput = $('#cs2Archive');
  void desktop.getCs2Archive?.().then((saved) => {
    if (!archiveInput?.isConnected || archiveInput.dataset.chosen) return;
    archiveInput.value = saved?.path || '';
    $('#cs2ArchiveHint').textContent = saved?.path ? (saved.available ? '已自动选好上次的 ZIP。' : '上次的 ZIP 已移动或删除，请重新选择。') : '选择后会自动记住，下次无需重复查找。';
  }).catch(() => {});
  let scanNumber=0;
  const refreshBots = async () => {
    const directory=directoryInput?.value;
    if(!directory)return;
    const ticket=++scanNumber;
    try {
      const current=await desktop.getCs2Status(directory);
      if(ticket!==scanNumber||directoryInput.value!==directory||!directoryInput.isConnected)return;
      updateCs2PluginStatuses(current);
      const badge=$('#detailStatus');
      badge.textContent=current.botsNeedsUpdate?'请更新':current.bots?(current.loaderEnabled===false?'已安装 · 入口关闭':'已安装'):'未安装';
      badge.classList.toggle('is-installed',Boolean(current.bots)&&!current.botsNeedsUpdate);
      badge.classList.toggle('is-update',Boolean(current.botsNeedsUpdate));
      $('#detailState').textContent=badge.textContent;
      showHealth($,current,'bots','installCs2Package','uninstallCs2Package');
      await desktop.saveState({installedFeatures:[...state.installed]});
    } catch(e) { if(ticket===scanNumber)toast('状态检测失败：'+e.message,'warning'); }
  };
  $('#botsRefresh')?.addEventListener('click',refreshBots);
  if(directoryInput) void desktop.findCs2Directory?.().then(value=>{
    if(!directoryInput.isConnected||directoryInput.dataset.chosen)return;
    if(value&&!directoryInput.value)directoryInput.value=selectedCs2Directory=value;
    return refreshBots();
  }).catch(e=>toast(e.message,'warning'));
  $('#installCs2Package')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (!$('#cs2Directory').value) { toast('先选择 CS2 游戏目录。', 'warning'); return; }
    button.disabled = true;
    const originalLabel = button.innerHTML;
    button.textContent = $('#cs2Archive').value ? '正在准备安装清单…' : '正在获取并校验官方插件…';
    try {
      const result = await installWithPreferences(directoryInput,keepBackup=>desktop.installCs2BotImprover(directoryInput.value, $('#cs2Archive').value, { preview: true, keepBackup }));
      if (result?.cancelled) { toast('安装已取消，游戏目录没有更改。'); return; } selectedCs2Directory = result.directory || $('#cs2Directory').value; $('#cs2Directory').value = selectedCs2Directory; updateCs2PluginStatuses(await desktop.getCs2Status(selectedCs2Directory)); await desktop.saveState({ installedFeatures: [...state.installed] }); $('#detailStatus').textContent = featureStatusLabel(feature); $('#detailStatus').classList.toggle('is-installed', !state.updateAvailable.has(feature.id)); $('#detailStatus').classList.toggle('is-update', state.updateAvailable.has(feature.id)); $('#detailState').textContent = $('#detailStatus').textContent; celebrateMilestone('cs2-installed'); const backup = result?.backup ? `备份位置：${result.backup}` : ''; toast(result?.panelOpened ? `插件已安装并打开 Panel。${backup}` : `插件已安装，但 Panel 未能启动。${backup}`, result?.panelOpened ? 'success' : 'warning', 5500); if (result?.cleanupPending?.length) setTimeout(() => toast('插件已安装。部分临时文件仍被系统占用，稍后可清理。', 'warning', 6000), 5600);
    }
    catch (cause) { toast(cause?.message || '安装未完成，请检查官方 ZIP 和游戏目录。', 'error', 5000); }
    finally { button.innerHTML = originalLabel; await refreshBots(); button.disabled = false; }
  });
  $('#openCs2Panel')?.addEventListener('click', () => { const directory = $('#cs2Directory').value; if (!directory) { toast('请先选择 CS2 游戏目录。', 'warning'); return; } desktop.openCs2Panel(directory).catch((cause) => toast(cause?.message || '未找到 Panel，请先完成安装。', 'error')); });
  $('#uninstallCs2Package')?.addEventListener('click', async (event) => {
    const directory = $('#cs2Directory').value;
    if (!directory) { toast('请先选择 CS2 游戏目录。', 'warning'); return; }
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await removePlugin(directoryInput,'bots',desktop);
      if (!result) return;
      state.installed.delete('cs2-bots');
      $('#detailStatus').textContent = '已卸载'; $('#detailStatus').classList.remove('is-installed'); $('#detailState').textContent = '已卸载';

      const message = `已移除 ${result.removed} 个插件文件，并恢复 ${result.restored || 0} 个安装前的游戏文件。${backupResult(result)}${result.restored ? '' : ' 旧版安装可能没有保存这些文件的原件，如游戏文件异常可在 Steam 中验证完整性。'}`;
      const status = $('#cs2UninstallResult'); if (status) { status.hidden = false; status.textContent = message; }
      toast('人机增强已卸载。'+backupResult(result), result.cleanupPending?.length?'warning':'success', 5000);
      await desktop.saveState({ installedFeatures: [...state.installed] }).catch(() => toast('卸载已完成，界面状态暂未保存。', 'warning'));
    } catch (cause) { toast(cause?.message || '卸载未完成，请检查游戏目录。', 'error', 7000); }
    finally { await refreshBots(); button.disabled = false; }
  });
  $('#previewInstallButton')?.addEventListener('click', () => startPreview(feature));
}

function bindMapRotationControls(surface, { status, feature, detailState }) {
  const field = surface.querySelector('#mapRotationDirectory');
  const note = surface.querySelector('#mapRotationStatus');
  const runtimeNote = surface.querySelector('#mapRotationRuntimeStatus');
  const install = surface.querySelector('#installMapRotation');

  const runtimeRefresh = surface.querySelector('#mapRotationRuntimeRefresh');
  const toggle = surface.querySelector('#mapRotationEnabled');
  const strategy = surface.querySelector('#mapRotationStrategy');
  const help = surface.querySelector('#mapStrategyHelp');
  strategy.value = state.preferences.mapRotationStrategy || 'rotation';
  const describeStrategy = () => {
    const unique = new Set(selectedMaps.map(id => id.split('|')[1])).size;
    help.textContent = strategy.value === 'banpick'
      ? '最多 4 张候选 · 禁图 12 秒 → 选图 12 秒 → 换图倒计时 15 秒。聊天输入 !bp 编号。' +
        (unique < 4 ? ' 当前仅 ' + unique + ' 张不同地图，建议至少加入 4 张。' : '') +
        ' 仅 2 张候选时直接选图，不足 2 张时按顺序轮换。'
      : '按下方列表依次切换玩法和地图。比赛结束后提示下一项，倒计时 15 秒后换图。';
  };
  const uninstall = surface.querySelector('#uninstallMapRotation');
  const mapList = surface.querySelector('#mapRotationMapList');
  const activeMapList = surface.querySelector('#mapRotationActiveList');
  const availableMapList = surface.querySelector('#mapRotationAvailableList');
  const mapCount = surface.querySelector('#mapRotationPoolCount');
  const availableCount = surface.querySelector('#mapRotationAvailableCount');
  const mapPoolStatus = surface.querySelector('#mapRotationPoolStatus');
  const modeFilter = surface.querySelector('#mapRotationModeFilter');
  let selectedMaps = [...(state.preferences.mapRotationMaps || defaultMapRotationIds)];
  selectedMaps = selectedMaps.flatMap(value => {
    if (value.includes('|')) return [value];
    const map = mapRotationMaps.find(item => item.id === value);
    return map ? map.modes.map(mode => `${mode}|${map.id}`) : [];
  });
  let mapsTouched = false;
  let mapSaving = false;
  let runtimeReady = null;
  let mapDrag = null;
  const mapDragListeners = new AbortController();
  surface.addEventListener('map-rotation-dispose', () => {
    finishMapDrag(false);
    mapDragListeners.abort();
  }, { once: true });
  const renderMaps = () => {
    describeStrategy();
    strategy.disabled = toggle.disabled = mapSaving;
    const selected = new Set(selectedMaps);
    activeMapList.innerHTML = selectedMaps.map((id, index) => {
      const [mode, mapId] = id.split('|');
      const map = mapRotationMaps.find(item => item.id === mapId);
      const [nextMode, nextMapId] = selectedMaps[(index + 1) % selectedMaps.length].split('|');
      const nextMap = mapRotationMaps.find(item => item.id === nextMapId);
      const label = mapRotationModeNames[mode] + ' · ' + map.name;
      const nextLabel = mapRotationModeNames[nextMode] + ' · ' + nextMap.name;
      return '<li class="map-rotation-map-row" data-map-id="' + id + '" data-selected="true"><span class="map-rotation-order">' + String(index + 1).padStart(2, '0') + '</span><button class="map-rotation-drag-handle" type="button" aria-label="长按拖动' + escapeHtml(label) + '调整顺序" title="按住拖动调整顺序"' + (mapSaving ? ' disabled' : '') + '><svg viewBox="0 0 16 20" aria-hidden="true"><circle cx="5" cy="4" r="1.2"/><circle cx="11" cy="4" r="1.2"/><circle cx="5" cy="10" r="1.2"/><circle cx="11" cy="10" r="1.2"/><circle cx="5" cy="16" r="1.2"/><circle cx="11" cy="16" r="1.2"/></svg></button><input type="checkbox" data-map-select="' + id + '" aria-label="从地图池移除' + escapeHtml(label) + '" checked' + (mapSaving ? ' disabled' : '') + ' /><span class="map-rotation-map-name"><strong>' + escapeHtml(label) + '</strong><code>' + mapId + '</code></span><span class="map-rotation-next"><small>下一项</small><strong>' + escapeHtml(nextLabel) + '</strong></span><button type="button" class="map-rotation-move" data-map-move="up" aria-label="将' + escapeHtml(label) + '上移" title="上移"' + (index === 0 || mapSaving ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg></button><button type="button" class="map-rotation-move" data-map-move="down" aria-label="将' + escapeHtml(label) + '下移" title="下移"' + (index === selectedMaps.length - 1 || mapSaving ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"/></svg></button></li>';
    }).join('');
    const availableTargets = mapRotationMaps.flatMap(map => map.modes.map(mode => ({ id: `${mode}|${map.id}`, mode, map }))).filter(target => !selected.has(target.id));
    const visibleTargets = modeFilter.value === 'all' ? availableTargets : availableTargets.filter(target => target.mode === modeFilter.value);
    availableMapList.innerHTML = visibleTargets.map(target => '<li class="map-rotation-available-row" data-map-id="' + target.id + '" data-selected="false"><input type="checkbox" data-map-select="' + target.id + '" aria-label="加入' + escapeHtml(mapRotationModeNames[target.mode] + ' ' + target.map.name) + '"' + (mapSaving ? ' disabled' : '') + ' /><span><strong>' + escapeHtml(mapRotationModeNames[target.mode] + ' · ' + target.map.name) + '</strong><code>' + target.map.id + '</code></span></li>').join('') || '<li class="map-rotation-no-maps">此模式的地图都已加入地图池。</li>';
    mapCount.textContent = '已加入 ' + selectedMaps.length + ' 项';
    availableCount.textContent = modeFilter.value === 'all'
      ? (visibleTargets.length ? visibleTargets.length + ' 项' : '无')
      : visibleTargets.length + ' 项';
    mapList.setAttribute('aria-busy', String(mapSaving));
  };
  const finishMapDrag = saveOrder => {
    const drag = mapDrag;
    if (!drag) return;
    clearTimeout(drag.timer);
    mapDrag = null;
    drag.handle?.classList.remove('is-pressed');
    activeMapList.classList.remove('is-reordering');
    drag.row.classList.remove('is-dragging');
    if (drag.started) {
      if (saveOrder) {
        const nextMaps = [...activeMapList.querySelectorAll('.map-rotation-map-row')].map(row => row.dataset.mapId);
        if (nextMaps.some((id, index) => id !== drag.originalMaps[index])) void saveMapSelection(nextMaps);
      } else {
        for (const id of drag.originalMaps) {
          const row = activeMapList.querySelector('[data-map-id="' + id + '"]');
          if (row) activeMapList.append(row);
        }
      }
    }
    if (drag.handle.hasPointerCapture?.(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  };
  const saveMapSelection = async nextMaps => {
    if (mapSaving) return;
    const previous = selectedMaps;
    mapSaving = true;
    selectedMaps = nextMaps;
    mapsTouched = true;
    renderMaps();
    try {
      if (state.installed.has(feature.id) && field.value) await desktop.setMapRotationEnabled(field.value, toggle.checked, selectedMaps, strategy.value);
      await desktop.saveState({ mapRotationMaps: selectedMaps });
      state.preferences.mapRotationMaps = [...selectedMaps];
      mapPoolStatus.textContent = state.installed.has(feature.id) ? '地图池已保存。已加载的服务器执行 lbtv_map_reload 立即应用，否则在插件下次加载时生效。' : '地图池已保存到本机，将用于下次安装。';
    } catch (cause) {
      selectedMaps = previous;
      toast(cause?.message || '无法保存地图池设置。', 'error');
    } finally {
      mapSaving = false;
      renderMaps();
    }
  };
  renderMaps();
  const refresh = async directory => {
    if (!directory) return;
    const [result, runtime] = await Promise.all([
      desktop.getCs2Status(directory),
      desktop.getMapRotationRuntimeStatus(directory).catch(() => ({ compatible: false })),
    ]);
    if (!field?.isConnected || directory!==field.value) return;
    runtimeReady = runtime.compatible === true;
    if (toggle.dataset.touched !== 'true') toggle.checked = result.mapRotation ? result.mapRotationEnabled === true : state.preferences.mapRotationDefaultEnabled === true;
    if (!strategy.dataset.touched && result.mapRotation) {
      strategy.value = result.mapRotationStrategy || 'rotation';
      state.preferences.mapRotationStrategy = strategy.value;
      describeStrategy();
    }
    if (!mapsTouched && result.mapRotation && Array.isArray(result.mapRotationMaps)) {
      selectedMaps = result.mapRotationMaps;
      state.preferences.mapRotationMaps = [...selectedMaps];
      renderMaps();
    }
    install.hidden = Boolean(result.mapRotation) && !result.mapRotationNeedsUpdate;
    install.textContent = result.mapRotationNeedsUpdate ? '更新选图工坊' : '安装选图工坊';
    install.disabled = false;

    runtimeRefresh.hidden = false; runtimeRefresh.textContent='重新检测';
    runtimeNote.hidden = runtimeReady;
    runtimeNote.textContent = runtimeReady ? '' : '安装时将自动补齐内置共享运行库，无需另行下载。';
    uninstall.hidden = !result.mapRotation;
    note.textContent = !result.mapRotation && !runtimeReady
      ? '可以先设置地图池和顺序，安装时会使用已保存的设置。'
      : result.mapRotation
      ? (toggle.checked ? '默认状态为启用，配置在插件下次加载时生效。当前对局可用控制台命令临时切换。' : '默认状态为关闭，配置在插件下次加载时生效。当前对局可用控制台命令临时切换。')
      : '当前默认状态：' + (toggle.checked ? '启用' : '关闭') + '。修改后保存到本机，并用于下次安装配置。';
    status.textContent = !runtimeReady ? (result.mapRotation ? '已安装 · 缺少运行库' : '需安装运行库') : result.mapRotationNeedsUpdate ? '请更新' : result.mapRotation ? '已安装' : '可安装';
    status.classList.toggle('is-installed', Boolean(result.mapRotation) && !result.mapRotationNeedsUpdate);
    status.classList.toggle('is-update', Boolean(result.mapRotationNeedsUpdate));
    if(result.health?.mapRotation.repair || (result.mapRotation && !runtimeReady)){
      status.textContent=result.health.mapRotation.repair?result.health.mapRotation.status:'共享运行库需更新';
      status.classList.remove('is-installed');
      uninstall.hidden=false;
      uninstall.textContent='清理残留';
      install.hidden=false;install.textContent='修复安装';install.disabled=false;
    } else {
      uninstall.textContent='卸载选图工坊';
      if(!result.mapRotation)status.textContent='未安装';
    }
    detailState.textContent = status.textContent;
    updateCs2PluginStatuses(result);
    const stateUpdate = { installedFeatures: [...state.installed] };
    if (result.mapRotation && Array.isArray(result.mapRotationMaps)) {
      stateUpdate.mapRotationStrategy = strategy.value;
      stateUpdate.mapRotationMaps = selectedMaps;
      stateUpdate.mapRotationDefaultEnabled = result.mapRotationEnabled === true;
      state.preferences.mapRotationDefaultEnabled = result.mapRotationEnabled === true;
    }
    await desktop.saveState(stateUpdate);
  };
  toggle.checked = state.preferences.mapRotationDefaultEnabled === true;
  mapList.addEventListener('change', event => {
    const checkbox = event.target.closest('input[data-map-select]');
    if (!checkbox || mapSaving) return;
    const id = checkbox.dataset.mapSelect;
    const next = selectedMaps.filter(mapId => mapId !== id);
    if (checkbox.checked) next.push(id);
    if (next.length === 0) {
      checkbox.checked = true;
      toast('地图池至少需要保留一张地图。', 'warning');
      return;
    }
    void saveMapSelection(next);
  });
  modeFilter.addEventListener('change', renderMaps);
  mapList.addEventListener('click', event => {
    const button = event.target.closest('[data-map-move]');
    if (!button) return;
    const id = button.closest('[data-map-id]').dataset.mapId;
    const index = selectedMaps.indexOf(id);
    const target = button.dataset.mapMove === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= selectedMaps.length) return;
    const next = [...selectedMaps];
    [next[index], next[target]] = [next[target], next[index]];
    void saveMapSelection(next);
  });
  mapList.addEventListener('pointerdown', event => {
    const row = event.target.closest('.map-rotation-map-row');
    if (!row || mapSaving || event.button !== 0 || event.target.closest('input[type="checkbox"], .map-rotation-move')) return;
    const handle = row.querySelector('.map-rotation-drag-handle');
    const drag = {
      pointerId: event.pointerId,
      handle,
      row,
      startX: event.clientX,
      startY: event.clientY,
      originalMaps: [...selectedMaps],
      started: false,
      timer: null,
    };
    mapDrag = drag;
    drag.timer = setTimeout(() => {
      if (mapDrag !== drag) return;
      drag.started = true;
      handle?.classList.add('is-pressed');
      row.classList.add('is-dragging');
      activeMapList.classList.add('is-reordering');
    }, 360);
  });
  surface.ownerDocument.addEventListener('pointermove', event => {
    if (!mapDrag || event.pointerId !== mapDrag.pointerId) return;
    if (!mapDrag.started) {
      if (Math.hypot(event.clientX - mapDrag.startX, event.clientY - mapDrag.startY) > 10) finishMapDrag(false);
      return;
    }
    event.preventDefault();
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.map-rotation-map-row');
    if (!target || target === mapDrag.row || target.parentElement !== activeMapList) return;
    const bounds = target.getBoundingClientRect();
    const insertAfter = event.clientY >= bounds.top + bounds.height / 2;
    const reference = insertAfter ? target.nextElementSibling : target;
    if (reference !== mapDrag.row) activeMapList.insertBefore(mapDrag.row, reference);
  }, { capture: true, signal: mapDragListeners.signal });
  surface.ownerDocument.addEventListener('pointerup', event => {
    if (mapDrag?.pointerId === event.pointerId) finishMapDrag(true);
  }, { capture: true, signal: mapDragListeners.signal });
  surface.ownerDocument.addEventListener('pointercancel', event => {
    if (mapDrag?.pointerId === event.pointerId) finishMapDrag(false);
  }, { capture: true, signal: mapDragListeners.signal });
  void desktop.findCs2Directory?.().then(async value => {
    if (!value || !field?.isConnected || field.dataset.chosen || field.value) return;
    field.value = value;
    await refresh(value);
  }).catch(() => {});
  surface.querySelector('#chooseMapRotationDirectory')?.addEventListener('click', async () => {
    field.dataset.chosen = 'true';
    const value = await desktop.chooseCs2Directory().catch(cause => { toast(cause?.message || '无法选择 CS2 游戏目录。', 'error'); return null; });
    if (value && field.isConnected) {
      if (field.value !== value) { delete strategy.dataset.touched; delete toggle.dataset.touched; mapsTouched = false; }
      field.value = value; await refresh(value);
    }
  });
  runtimeRefresh?.addEventListener('click', async () => {
    runtimeRefresh.disabled = true;
    try { await refresh(field.value); }
    catch (cause) { toast(cause?.message || '无法重新检测共享运行库。', 'error'); }
    finally { runtimeRefresh.disabled = false; }
  });
  install?.addEventListener('click', async () => {
    if (mapSaving) return;
    install.disabled = true;
    try {
      const directory = field.value || await desktop.chooseCs2Directory();
      if (!directory) return;
      field.value = directory;
      const result = await installWithPreferences(field,keepBackup=>desktop.installMapRotation(directory, keepBackup, toggle.checked, selectedMaps, strategy.value));
      if (result.cancelled) return;
      toast('选图工坊插件已安装。' + (result.backup?'备份：'+result.backup:result.cleanupPending?.length?'临时文件待清理。':''), 'success');
      await refresh(directory);
    } catch (cause) { toast(cause?.message || '选图工坊安装失败。', 'error'); }
    finally { install.disabled = false; }
  });
  const saveStrategy = async () => {
    if (mapSaving) return;
    strategy.dataset.touched = 'true';
    mapSaving = true;
    renderMaps();
    toggle.dataset.touched = 'true';
    const previous = state.preferences.mapRotationDefaultEnabled === true;
    const next = toggle.checked;
    toggle.disabled = true;
    try {
      if (state.installed.has(feature.id) && field.value) {
        const result = await desktop.setMapRotationEnabled(field.value, next, selectedMaps, strategy.value);
        note.textContent = result.requiresReload ? '默认状态已保存。已加载的服务器执行 lbtv_map_reload 立即应用，否则在插件下次加载时生效。' : '默认状态已保存。';
      }
      await desktop.saveState({ mapRotationStrategy: strategy.value, mapRotationDefaultEnabled: next, mapRotationMaps: selectedMaps });
      state.preferences.mapRotationStrategy = strategy.value;
      state.preferences.mapRotationDefaultEnabled = next;
      if (!state.installed.has(feature.id)) note.textContent = '默认值已保存到本机，安装时会写入插件配置。';
    } catch (cause) {
      strategy.value = state.preferences.mapRotationStrategy || 'rotation';
      toggle.checked = previous;
      toast(cause?.message || '无法保存选图工坊默认状态。', 'error');
    } finally { mapSaving = false; renderMaps(); }
  };
  toggle.addEventListener('change', saveStrategy);
  strategy.addEventListener('change', saveStrategy);
  uninstall?.addEventListener('click', async () => {
    uninstall.disabled = true;
    try {
      const result = await removePlugin(field,'map',desktop);
      if (!result) return;
      state.installed.delete(feature.id);
      status.textContent = '已卸载';
      status.classList.remove('is-installed');
      $('#detailState').textContent = status.textContent;

      await desktop.saveState({ installedFeatures: [...state.installed] });
      await refresh(field.value);
      note.textContent = '已卸载，玩家配置仍保留。' + backupResult(result);
    } catch (cause) { toast(cause?.message || '选图工坊卸载失败。', 'error'); }
    finally { uninstall.disabled = false; }
  });
}

function environmentDetails(title, lines) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = title;
  const list = document.createElement('pre');
  list.textContent = lines.join('\n');
  list.tabIndex = 0;
  details.append(summary,list);
  return details;
}

desktop?.onCs2Review?.(async request => {
  let approved = false;
  try { approved = await reviewInstall(request); }
  finally { desktop.answerCs2Review(request.id, approved === true); }
});

function mountEnvironment(field) {
  const box = document.createElement('div');
  box.className = 'workshop-environment';
  const text = document.createElement('span');
  text.textContent = '共享框架 · Metamod 加载插件，CounterStrikeSharp (CSS) 提供运行环境。';
  const button = document.createElement('button');
  button.className = 'action-secondary';
  button.type = 'button';
  button.textContent = '检查插件环境';
  box.append(text,button);
  field.closest('label').before(box);
  button.addEventListener('click', async () => {
    const directory = field.value;
    if (!directory) return toast('请先选择 CS2 游戏目录。','warning');
    button.disabled = true;
    button.textContent = '正在校验…';
    try {
      const state = await desktop.inspectCs2Environment(directory);
      if (!field.isConnected || directory !== field.value) return;
      const body = document.createElement('div');
      for (const item of state.files) {
        if(item.health){
          const h=item.health;
          body.append(environmentDetails(item.name+' · '+h.status,[...h.missing.map(p=>'缺失或为空：'+p),...h.missingFramework.map(p=>'共享框架缺失：'+p),...h.found.map(p=>'检出：'+p)]));
        }
        const status = !item.digest ? '未找到主文件' : item.known ? '清单匹配' : '版本未识别';
        body.append(environmentDetails(item.name + '  ·  ' + status,
          [item.file, item.digest && 'SHA-256  ' + item.digest].filter(Boolean)));
      }
      if (state.external.length) body.append(environmentDetails('其他插件目录或描述文件 · ' + state.external.length,state.external));
      body.append(environmentDetails('游戏目录与备份 · ' + state.backups.length,[directory,...state.backups]));
      const message = (state.compatible ? '共享框架通过工坊校验' : '框架缺失或与工坊清单不符') +
        '  ·  Metamod 入口' + (state.enabled ? '已开启' : '已关闭') +
        '\n仅检查磁盘文件和 gameinfo.gi，未验证游戏实际加载。展开查看路径与文件指纹。';
      const action = state.enabled ? '关闭共享入口' : '开启共享入口';
      if (!await showPlan(field,'CS2 插件环境',message,[body],state.compatible || state.enabled ? action : null)) return;
      const warning = state.enabled ? '通过此入口加载的所有插件（含第三方）都将受影响。不会删除插件文件，也不代表游戏已恢复原版。' :
        '所有配置在该入口下的插件都可能被加载，包括第三方插件。仅用于本机练习或自建服务器。';
      if (!await showPlan(field,action+'？',warning+'\n请关闭游戏和 Panel。此操作只修改 gameinfo.gi 的加载行，另存修改前的配置以便恢复。\n'+directory,[],'确认修改') || directory!==field.value) return;
      const result = await desktop.setCs2Loader(directory,!state.enabled,state.digest);
      if (field.isConnected && field.value === directory) {
        text.textContent = '共享框架 · Metamod 加载插件，CounterStrikeSharp (CSS) 提供运行环境。';
        if (field.id === 'cs2Directory') field.closest('.plugin-panel')?.querySelector('#botsRefresh')?.click();
        if (field.id === 'inventoryDirectory') document.querySelector('#inventoryRefresh')?.click();
      }
      toast('已' + action + '。备份：' + result.backup,'success',8000);
    } catch (cause) { toast(cause.message,'error'); }
    finally { button.disabled = false; button.textContent = '检查插件环境'; }
  });
}

function cs2InstallChoice(title, message, choices, extra) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'cs2-modal-overlay';
    overlay.setAttribute('role', 'presentation');
    const dialog = document.createElement('section');
    dialog.className = 'cs2-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'cs2ModalTitle');
    const heading = document.createElement('h2'); heading.id = 'cs2ModalTitle'; heading.textContent = title;
    const copy = document.createElement('p'); copy.id = 'cs2ModalDescription'; copy.textContent = message;
    dialog.setAttribute('aria-describedby', copy.id);
    const finish = value => { overlay.remove(); previousFocus?.focus(); scheduleSiteBounds(); resolve(value); };
    const actions = document.createElement('div'); actions.className = 'cs2-modal-actions';
    for (const choice of choices) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = choice.label;
      button.className = choice.primary ? 'action-primary' : `action-secondary${choice.danger ? ' cs2-danger' : ''}`;
      button.addEventListener('click', () => finish(choice.value));
      actions.append(button);
    }
    if (extra) dialog.classList.add('environment-modal');
    dialog.append(heading, copy, ...(extra ? [extra] : []), actions); overlay.append(dialog); document.body.append(overlay);
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); finish(choices[0].value); }
      if (event.key === 'Tab') {
        const buttons = [...dialog.querySelectorAll('summary,button,[tabindex="0"]')].filter(node=>node.getClientRects().length);
        if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus(); }
      }
    });
    scheduleSiteBounds();
    actions.querySelector('button')?.focus();
  });
}

document.querySelector('#openSourceNoticesButton')?.addEventListener('click', async () => {
  try { await cs2InstallChoice('开源许可与致谢', await desktop.getOpenSourceNotices(), [{ label: '关闭', value: null }]); }
  catch (cause) { toast(cause?.message || '暂时无法读取许可说明。', 'error'); }
});

const appUpdateMessages = {
  idle: '可手动检查是否有新版本。',
  checking: '正在检查更新…',
  current: '已是最新版本。',
  available: '发现新版本，可前往夸克网盘下载安装包。',
  error: '暂时无法检查更新，请稍后再试。',
  downloaded: '更新已下载，安装包准备就绪。',
  installing: '正在启动安装，请稍候…',
};
let appUpdateState = {};
let appUpdateRevision = 0;
let appUpdatePending = '';
let appUpdateError = '';

function appUpdateHttpsUrl(value, host) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && (!host || url.hostname === host)) return url.href;
  } catch { /* hide invalid links */ }
  return '';
}

function renderAppUpdate() {
  const signedIn = Boolean(state.username);
  const { name, version, githubUrl, latest: recorded, status = 'idle', message, canInstall } = appUpdateState;
  const latest = signedIn ? recorded : null;
  const installing = status === 'installing';
  const busy = Boolean(appUpdatePending) || status === 'checking' || installing;
  const installReady = signedIn && canInstall === true && typeof desktop?.installAppUpdate === 'function';
  const latestVersion = latest?.version || '';
  const setLink = (selector, url) => {
    const link = $(selector);
    if (url) link.href = url;
    else link.removeAttribute('href');
    link.hidden = !url;
  };
  $('#appUpdateName').textContent = name || 'CS2人机工坊';
  $('#appUpdateVersion').textContent = version || '—';
  $('#appUpdateLatest').textContent = latestVersion;
  $('#appUpdateLatestRow').hidden = !latestVersion;
  setLink('#appUpdateGitHub', appUpdateHttpsUrl(githubUrl, 'github.com'));
  setLink('#appUpdateDownload', typeof desktop?.openAppUpdateDownload === 'function' && !installing ? appUpdateHttpsUrl(latest?.quarkUrl) : '');
  $('#appUpdateCheck').hidden = !signedIn;
  $('#appUpdateCheck').disabled = !signedIn || busy || typeof desktop?.checkAppUpdate !== 'function';
  $('#appUpdateInstall').hidden = !installReady;
  $('#appUpdateInstall').disabled = busy;
  $('#appUpdateInstallHint').hidden = !installReady || installing || appUpdatePending === 'install';

  const statusText = !signedIn ? '登录后可接收和检查应用更新。' : appUpdateError || (appUpdatePending === 'get' && !appUpdateRevision ? '正在读取更新状态…'
    : appUpdatePending === 'check' && status !== 'checking' ? appUpdateMessages.checking
    : appUpdatePending === 'install' && !installing ? '正在请求安装确认…'
    : message || appUpdateMessages[status] || appUpdateMessages.idle);
  const statusNode = $('#appUpdateStatus');
  if (statusNode.textContent !== statusText) statusNode.textContent = statusText;

}

function acceptAppUpdateState(snapshot) {
  if (typeof snapshot?.status !== 'string' || !Object.hasOwn(appUpdateMessages, snapshot.status)) return;
  if (!state.username && snapshot.latest) return;
  ++appUpdateRevision;
  appUpdateError = '';
  appUpdateState = snapshot;
  renderAppUpdate();
}

async function runAppUpdateAction(action, method, failureMessage) {
  if (!state.username && action !== 'get') return;
  if (appUpdatePending || typeof desktop?.[method] !== 'function') return;
  const revision = appUpdateRevision;
  appUpdatePending = action;
  appUpdateError = '';
  renderAppUpdate();
  try {
    const snapshot = await desktop[method]();
    if (revision === appUpdateRevision) acceptAppUpdateState(snapshot);
  } catch (cause) {
    if (revision === appUpdateRevision) appUpdateError = cause?.message || failureMessage;
  } finally {
    appUpdatePending = '';
    renderAppUpdate();
  }
}

function bindAppUpdate() {

  $('#appUpdateCheck').addEventListener('click', () => runAppUpdateAction('check', 'checkAppUpdate', '暂时无法检查更新，请稍后再试。'));
  $('#appUpdateInstall').addEventListener('click', () => runAppUpdateAction('install', 'installAppUpdate', '暂时无法安装更新，请稍后再试。'));
  const download = event => {
    if (event.type === 'auxclick' && event.button !== 1) return;
    event.preventDefault();
    const url = event.currentTarget.getAttribute('href');
    if(url&&!event.currentTarget.hidden)void desktop.desk('open','updates');
  };
  $('#appUpdateDownload').addEventListener('click', download);
  $('#appUpdateDownload').addEventListener('auxclick', download);
  const unsubscribe = desktop?.onAppUpdateState?.(acceptAppUpdateState);
  if (typeof unsubscribe === 'function') window.addEventListener('pagehide', unsubscribe, { once: true });
  if (typeof desktop?.getAppUpdateState === 'function') {
    void runAppUpdateAction('get', 'getAppUpdateState', '暂时无法读取更新状态。');
  } else {
    if (!appUpdateRevision && typeof desktop?.checkAppUpdate !== 'function') appUpdateError = '此环境暂不支持应用更新。';
    renderAppUpdate();
  }
}

function openProfile(username = state.username) {
  if (!state.username) { toast('登录后才能查看个人页面。'); return; }
  const feature = features.find((item) => item.id === 'profile-page');
  if(feature){state.selected=feature.id;selectToolTab(feature)}
  if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{4,24}$/.test(username)) { toast('个人页面地址无效。'); return; }
  state.profileUsername = username;
  state.profile = null;
  const own = username.toLowerCase() === String(state.username || '').toLowerCase();
  $('#profileOwnerBadge').textContent = own ? '这是你的页面' : '只读个人页面';
  $('#profileTitle').textContent = username;
  $('#profileBio').textContent = '正在读取公开资料…';
  $('#profileAvatar').textContent = username.slice(0, 1).toUpperCase();
  $('#profileEditor').hidden = !own;
  $('#profileCustom').replaceChildren();
  showPage('profile');
  desktop.getPublicProfile(username).then((result) => {
    if (state.profileUsername !== username) return;
    state.profile = result.profile || { displayName: '', bio: '', html: '', css: '' };
    const displayName = state.profile.displayName || result.account.username;
    $('#profileTitle').textContent = displayName;
    $('#profileBio').textContent = state.profile.bio || '这位工坊来客还没有写个人介绍。';
    $('#profileFact').textContent = `真实账号 ${result.account.username} · 注册于 ${new Date(Number(result.account.createdAt) * 1000).toLocaleDateString('zh-CN')}`;
    $('#profileAvatar').textContent = [...displayName][0] || '雨';
    if (own) {
      const preserveSettingsDraft = browserTabs.some(tab => tab.kind === 'settings') && $('#accountDisplayNameSetting').value !== (state.displayName || '');
      state.displayName = state.profile.displayName || '';
      updateAccountPresentation();
      if (!preserveSettingsDraft) $('#accountDisplayNameSetting').value = state.displayName;
    }
    const iframe = document.createElement('iframe');
    iframe.className = 'profile-code-frame';
    iframe.title = `${displayName}的个人页面内容`;
    iframe.setAttribute('sandbox', '');
    const csp = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";
    const profileColors = document.documentElement.dataset.theme === 'light'
      ? { surface: '#ffffff', ink: '#000000', muted: '#353535', line: '#cccccc', accent: '#087f99' }
      : { surface: '#080808', ink: '#ffffff', muted: '#c8c8c8', line: '#333333', accent: '#70d9df' };
    iframe.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;background:${profileColors.surface};color:${profileColors.ink};font:14px/1.7 'Microsoft YaHei UI',sans-serif} .profile-page{padding:14px;overflow-wrap:anywhere} .profile-page h2{font-size:20px;line-height:1.4;margin:0 0 12px}.profile-page h3{font-size:16px;margin:16px 0 8px}.profile-page p{margin:8px 0}.profile-page blockquote{border-left:3px solid ${profileColors.accent};margin:12px 0;padding:4px 12px;color:${profileColors.muted}} .profile-page hr{border:0;border-top:1px solid ${profileColors.line};margin:14px 0}${state.profile.css || ''}</style></head><body><main class="profile-page">${state.profile.html || '<p>这位工坊来客还没有添加自定义内容。</p>'}</main></body></html>`;
    $('#profileCustom').replaceChildren(iframe);
    if (own) {
      $('#profileNameInput').value = state.profile.displayName || '';
      $('#profileBioInput').value = state.profile.bio || '';
      $('#profileHtmlInput').value = state.profile.html || '';
      $('#profileCssInput').value = state.profile.css || '';
    }
  }).catch((cause) => { $('#profileBio').textContent = cause?.message || '暂时无法读取公开资料。'; });
}

function profilePayload() { return { displayName: $('#profileNameInput').value.trim(), bio: $('#profileBioInput').value.trim(), html: $('#profileHtmlInput').value, css: $('#profileCssInput').value }; }

function updateAccountPresentation() {
  const signedIn = Boolean(state.username);
  document.body.dataset.accountMode = signedIn ? 'online' : offlineMode ? 'offline' : 'login';
  $('#accountModeButton').hidden = false;
  $('#accountModeButton').textContent = offlineMode ? '登录账号' : '切换离线';

  $('#accountMenuButton').hidden = !signedIn;

  const accountCard=$('.account-settings-card');accountCard.hidden=!signedIn||!!settingsPage.dataset.category&&!accountCard.hasAttribute('data-selected');
  renderAppUpdate();
  let entry = $('#managementEntry');
  if (!entry) { entry = document.createElement('button'); entry.id = 'managementEntry'; entry.textContent = '工坊后台'; $('#accountPopover').prepend(entry); entry.addEventListener('click', () => { $('#accountPopover').hidden = true; showPage('management'); openManagement(desktop, cs2InstallChoice, () => showPage('desk')); }); }
  entry.hidden = state.role!=='root';
  const displayName = signedIn ? state.displayName || state.username : offlineMode ? '离线模式' : '工坊来客';
  $('#accountName').textContent = displayName;updateName();
  $('#accountAvatar').textContent = [...displayName][0] || '雨';
  $('.account-copy small').textContent = signedIn ? `账号 ${state.username}` : '本机工具 · 无需账号';
}

async function loadOwnDisplayName() {
  const username = state.username;
  if (!username) return;
  const settingsTab = browserTabs.find(tab => tab.kind === 'settings');
  const displayNameDraft = $('#accountDisplayNameSetting').value;
  const displayNameIsClean = displayNameDraft === (state.displayName || '');
  try {
    const result = await desktop.getPublicProfile(username);
    if (state.username !== username) return;
    state.profile = result.profile || { displayName: '', bio: '', html: '', css: '' };
    state.displayName = state.profile.displayName || '';
    updateAccountPresentation();
    if (browserTabs.includes(settingsTab) && displayNameIsClean && $('#accountDisplayNameSetting').value === displayNameDraft) $('#accountDisplayNameSetting').value = state.displayName;
  } catch { /* account settings remain usable if the public profile service is offline */ }
}

async function saveDisplayName() {
  const status = $('#displayNameSaveStatus');
  const button = $('#saveDisplayNameButton');
  if (!state.username) { status.textContent = '请先登录后再编辑展示名称。'; return; }
  if (!state.profile) {
    try { const result = await desktop.getPublicProfile(state.username); state.profile = result.profile || { displayName: '', bio: '', html: '', css: '' }; }
    catch (cause) { status.textContent = cause?.message || '暂时无法读取个人资料。'; return; }
  }
  button.disabled = true;
  status.textContent = '正在保存展示名称…';
  try {
    const result = await desktop.savePublicProfile({ ...state.profile, displayName: $('#accountDisplayNameSetting').value.trim() });
    state.profile = result.profile;
    state.displayName = state.profile.displayName || '';
    updateAccountPresentation();
    status.textContent = '展示名称已保存并公开。';
  } catch (cause) { status.textContent = cause?.message || '展示名称保存失败，请稍后重试。'; }
  finally { button.disabled = false; }
}

async function saveAccountChanges() {
  const button = $('#saveAccountButton');
  const status = $('#accountSaveStatus');
  const currentPassword = $('#accountCurrentPasswordSetting').value;
  const requestedUsername = $('#accountUsernameSetting').value.trim();
  const newPassword = $('#accountNewPasswordSetting').value;
  const confirmation = $('#accountConfirmPasswordSetting').value;
  const usernameChanged = requestedUsername.toLowerCase() !== String(state.username || '').toLowerCase();
  if (!usernameChanged && !newPassword) { status.textContent = '没有需要保存的账号名称或密码变更。'; return; }
  if (!currentPassword) { status.textContent = '请先输入当前密码，确认这是你的账号。'; $('#accountCurrentPasswordSetting').focus(); return; }
  if (usernameChanged && !/^[A-Za-z0-9_-]{4,24}$/.test(requestedUsername)) { status.textContent = '账号名称需为 4–24 位字母、数字、下划线或短横线。'; $('#accountUsernameSetting').focus(); return; }
  if (newPassword && (newPassword.length < 12 || newPassword.length > 128)) { status.textContent = '新密码长度需为 12–128 位。'; $('#accountNewPasswordSetting').focus(); return; }
  if (newPassword && newPassword !== confirmation) { status.textContent = '两次输入的新密码不一致。'; $('#accountConfirmPasswordSetting').focus(); return; }
  button.disabled = true;
  status.textContent = '正在安全更新账号…';
  try {
    const result = await desktop.updateAccount({ currentPassword, ...(usernameChanged ? { newUsername: requestedUsername } : {}), ...(newPassword ? { newPassword } : {}) });
    state.username = result.username;
    state.role = result.role || 'player';
    state.profileUsername = result.username;
    $('#accountUsernameSetting').value = result.username;
    $('#accountCurrentPasswordSetting').value = '';
    $('#accountNewPasswordSetting').value = '';
    $('#accountConfirmPasswordSetting').value = '';
    updateAccountPresentation();
    status.textContent = result.recoveryWarning || '账号资料已更新。其他已登录设备需要重新登录。';
    toast('账号名称或密码已更新。');
  } catch (cause) { status.textContent = cause?.message || '账号资料更新失败，请稍后重试。'; }
  finally { button.disabled = false; }
}

async function saveProfile() {
  const button = $('#profileSaveButton');
  const status = $('#profileSaveStatus');
  button.disabled = true; status.textContent = '正在保存公开资料…';
  try {
    const result = await desktop.savePublicProfile(profilePayload());
    state.profile = result.profile;
    state.displayName = state.profile.displayName || '';
    updateAccountPresentation();
    $('#accountDisplayNameSetting').value = state.displayName;
    status.textContent = '已保存，其他玩家现在可以查看。';
    openProfile(state.username);
  } catch (cause) { status.textContent = cause?.message || '保存失败，请稍后再试。'; }
  finally { button.disabled = false; }
}

function populateSettings() {
  const prefs = state.preferences;
  $('#accountUsernameSetting').value = state.username || '';
  $('#accountDisplayNameSetting').value = state.displayName || '';
  $('#accountCurrentPasswordSetting').value = '';
  $('#accountNewPasswordSetting').value = '';
  $('#accountConfirmPasswordSetting').value = '';
  $('#themeSelect').value = prefs.theme || 'dark';
  $('#themeSelect option[value="dark"]').textContent = '钴蓝珐琅 · 深色';
  $('#themeSelect option[value="light"]').textContent = '瓷白珐琅 · 明亮';
  $('#navigationPolicySetting').value = prefs.navigationPolicy || 'allowlist';
  $('#allowedHostsSetting').value = (prefs.allowedHosts || []).join('\n');
  $('#blockedHostsSetting').value = (prefs.blockedHosts || []).join('\n');
  $('#allowHttpSetting').checked = prefs.allowHttp === true;
  $('#allowLocalNetworkSetting').checked = prefs.allowLocalNetwork === true;
  $('#allowPopupsSetting').checked = prefs.allowPopups === true;
  $('#allowExternalProtocolsSetting').checked = prefs.allowExternalProtocols === true;
  $('#downloadsEnabledSetting').checked = prefs.downloadsEnabled === true;
  $('#downloadBaseUrlSetting').value = prefs.downloadBaseUrl || '';
  $('#downloadDirectorySetting').value = prefs.downloadDirectory || '';
  $('#closeToTraySetting').checked = prefs.closeToTray !== false;
  $$('[data-site-permission]').forEach((checkbox) => { checkbox.checked = (prefs.allowedPermissions || []).includes(checkbox.dataset.sitePermission); });
}

function showSettings({ about = false } = {}) {
  if(pane!=='settings')return desktop.desk('open',about?'updates':'settings').catch(e=>toast(e.message,'error'));
  stopPreview();

  let tab = browserTabs.find(item => item.kind === 'settings');
  const isNew = !tab;
  if (isNew) {
    tab={id:'settings',title:'设置'};browserTabs.push(tab);
    tab.kind = 'settings';
    populateSettings();
    settingsPage.scrollTop = 0;
    for (const selector of ['#settingsSaveStatus', '#displayNameSaveStatus', '#accountSaveStatus']) $(selector).textContent = '';
  }
  activeBrowserTabId = tab.id;

  showPage('settings');
  if (isNew) loadOwnDisplayName();
  const heading = $(about ? '#appUpdateAboutTitle' : '#settingsTitle');
  if (about) $('#appUpdateAbout').scrollIntoView({ block: 'start', behavior: 'instant' });
  heading.focus({ preventScroll: true });
}

function resetSettingsTab() {
  browserTabs = browserTabs.filter(tab => tab.kind !== 'settings');
  clearTimeout(settingsSaveTimer); settingsSaveTimer = 0; ++settingsRevision;
  for (const input of settingsPage.querySelectorAll('input[type="password"]')) input.value = '';
}

function parseHostLines(value) { return [...new Set(value.split(/[\n,;\s]+/).map((host) => host.trim().toLowerCase()).filter(Boolean))]; }
async function saveSettings({ quiet = false } = {}) {
  const allowedHosts = parseHostLines($('#allowedHostsSetting').value);
  const blockedHosts = parseHostLines($('#blockedHostsSetting').value);
  const hostnamePattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  if ([...allowedHosts, ...blockedHosts].some((host) => !hostnamePattern.test(host))) { $('#settingsSaveStatus').textContent = '站点列表包含无效域名，请检查后重试。'; return; }
  let downloadBaseUrl;
  try { downloadBaseUrl = new URL($('#downloadBaseUrlSetting').value).toString(); if (!downloadBaseUrl.startsWith('https:')) throw new Error(); }
  catch { $('#settingsSaveStatus').textContent = '下载地址必须是完整 HTTPS 地址。'; return; }
  const downloadUrl = new URL(downloadBaseUrl);
  if (downloadBaseUrl.length > 600 || downloadUrl.username || downloadUrl.password) { $('#settingsSaveStatus').textContent = '下载地址不能包含账号密码，且长度不能超过 600 个字符。'; return; }
  const allowHttp = $('#allowHttpSetting').checked;
  const allowedPermissions = $$('[data-site-permission]:checked').map((checkbox) => checkbox.dataset.sitePermission);
  const next = {
    theme: $('#themeSelect').value, closeToTray: $('#closeToTraySetting').checked,
    navigationPolicy: $('#navigationPolicySetting').value, allowedHosts, blockedHosts,
    allowExternalProtocols: $('#allowExternalProtocolsSetting').checked,
    allowHttp, allowLocalNetwork: $('#allowLocalNetworkSetting').checked, allowPopups: $('#allowPopupsSetting').checked,
    downloadBaseUrl, downloadsEnabled: $('#downloadsEnabledSetting').checked,
    downloadDirectory: state.preferences.downloadDirectory || '', allowedPermissions,
  };
  const previous = { ...state.preferences };
  try {
    await savePreferences(next);
    applyTheme(next.theme);
    $('#settingsSaveStatus').textContent = '设置已即时保存到本机。';
    if (!quiet) toast('设置已即时保存。');
  } catch { state.preferences = previous; applyTheme(previous.theme); populateSettings(); $('#settingsSaveStatus').textContent = '无法保存设置，请检查本机磁盘空间后重试。'; }
}

function queueSettingsSave() {
  clearTimeout(settingsSaveTimer);
  const revision = ++settingsRevision;
  settingsSaveTimer = window.setTimeout(async () => {
    settingsSaveTimer = 0;
    if (revision !== settingsRevision) return;
    await saveSettings({ quiet: true });
  }, 180);
}

function startPreview(feature) {
  stopPreview();
  if (state.installed.has(feature.id)) return;
  previewFeatureId = feature.id;
  $('#previewProgress').hidden = false;
  $('#detailStatus').textContent = '安装预览';
  $('#detailStatus').classList.add('is-installing');
  let progress = 0;
  const update = () => {
    $('#progressValue').textContent = `${progress}%`;
    $('#progressLabel').textContent = progress < 100 ? `界面预览 · ${progress}%` : '预览完成 · 实际状态仍为未安装';
    $('#progressBar').style.width = `${progress}%`;
  };
  update();
  previewTimer = window.setInterval(() => {
    progress = Math.min(100, progress + 17);
    update();
    if (progress >= 100) {
      clearInterval(previewTimer);
      previewTimer = window.setTimeout(() => {
        previewTimer = 0;
        previewFeatureId = null;
        $('#detailStatus').textContent = '尚未上架';
        $('#detailStatus').classList.remove('is-installing');
        $('#progressLabel').textContent = '预览结束 · 没有修改本机安装状态';
        toast('这是动画预览，功能仍未安装。');
      }, 1450);
    }
  }, reduceMotion.matches ? 35 : 420);
}

function stopPreview() {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = 0;
  const previousId = previewFeatureId;
  previewFeatureId = null;
  const status = $('#detailStatus');
  if (status?.classList.contains('is-installing')) {
    status.textContent = state.installed.has(state.selected) ? '已安装' : '尚未上架';
    status.classList.remove('is-installing');
    $('#previewProgress').hidden = true;
  }
}

function setReplyTarget(comment = null) {
  replyTarget = comment;
  let context = $('#commentReplyContext');
  if (!context) { context = document.createElement('div'); context.id = 'commentReplyContext'; context.className = 'comment-reply-context'; $('#commentForm').before(context); }
  context.replaceChildren(); context.hidden = !comment;
  if (comment) {
    const text = document.createElement('span'); text.textContent = `回复 ${comment.username}：${comment.body}`;
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消回复'; cancel.dataset.cancelReply = 'true';
    context.append(text, cancel);
  }
  $('#commentInput').placeholder = comment ? '写下你的回复 · 最多 500 字' : '写下你的使用想法 · 最多 500 字';
  renderCommunityStatus();
}
function renderComments(comments) {
  loadedComments = comments;
  const list = $('#commentList');
  $('#commentCount').textContent = `${comments.filter(c => !c.rootId).length} 则留言 · ${comments.filter(c => c.rootId && !c.deleted).length} 条评论`;
  list.replaceChildren();
  if (!comments.length) {
    const empty = document.createElement('p');
    empty.className = 'comment-empty'; empty.textContent = '还没有留言。来说第一句吧。'; list.append(empty); return;
  }
  const byId = new Map(comments.map(c => [c.id, c]));
  const makeItem = (comment, root) => {
    const item = document.createElement('article'); item.className = 'comment-item';
    item.dataset.commentId = comment.id;
    if (comment.rootId) item.classList.add('comment-reply');
    const heading = document.createElement('div');
    const author = document.createElement('strong'); author.textContent = String(comment.username || '工坊来客');
    const date = document.createElement('time');
    const seconds = Number(comment.createdAt);
    date.dateTime = Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : '';
    date.textContent = Number.isFinite(seconds) ? new Date(seconds * 1000).toLocaleDateString('zh-CN') : '';
    const body = document.createElement('p'); body.textContent = comment.deleted ? '这条内容已删除。' : String(comment.body || '');
    heading.append(author, date); item.append(heading);
    if (comment.replyToId) {
      const quoted = byId.get(comment.replyToId);
      const quote = document.createElement('blockquote'); quote.textContent = !quoted || quoted.deleted ? '引用的内容已删除' : `${quoted.username}：${quoted.body}`; item.append(quote);
    }
    item.append(body);
    const actions = document.createElement('footer'); actions.className = 'comment-actions';
    if (!comment.deleted && !root.deleted) { const reply = document.createElement('button'); reply.type = 'button'; reply.textContent = '回复'; reply.dataset.replyComment = comment.id; actions.append(reply); }
    if (comment.canDelete && !comment.deleted) { const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '删除'; remove.className = 'comment-delete'; remove.dataset.deleteComment = comment.id; actions.append(remove); }
    item.append(actions); return item;
  };
  for (const root of comments.filter(c => !c.rootId)) {
    const thread = makeItem(root, root); thread.classList.add('comment-thread');
    const replies = document.createElement('section'); replies.className = 'comment-replies'; replies.setAttribute('aria-label', '这则留言的评论');
    for (const comment of comments.filter(c => c.rootId === root.id)) replies.append(makeItem(comment, root));
    if (replies.childElementCount) thread.append(replies);
    list.append(thread);
  }
  if (commentsBefore) { const more = document.createElement('button'); more.type = 'button'; more.dataset.moreComments = 'true'; more.className = 'action-secondary'; more.textContent = '更早的留言'; list.append(more); }
}

let communityUntil = 0;
let communityBusy = false;
let communityUnlimited = false;
let communityMuteUntil = 0;
let communityMuteReason = '';
let communityTimer;
function setCommunityStatus(value) {
  if (!value) return;
  communityUnlimited = value.unlimited === true;
  communityMuteUntil = Date.now() + Math.max(0, ((value.mutedUntil || 0) - value.serverNow) * 1000);
  communityMuteReason = value.muteReason || '';
  communityUntil = communityUnlimited ? 0 : Date.now() + Math.max(0, (value.nextAllowedAt - value.serverNow) * 1000);
  renderCommunityStatus();
}
function renderCommunityStatus() {
  clearTimeout(communityTimer);
  const button = $('#commentSubmit');
  if (!button) return;
  const remaining = Math.max(0, Math.ceil((communityUntil - Date.now()) / 1000));
  button.disabled = communityBusy || remaining > 0;
  button.textContent = communityBusy ? '正在寄出…' : remaining ? `等待 ${String(Math.floor(remaining / 3600)).padStart(2,'0')}:${String(Math.floor(remaining % 3600 / 60)).padStart(2,'0')}:${String(remaining % 60).padStart(2,'0')}` : replyTarget ? '寄出回复' : '寄出留言';
  const hint = $('#communityLockHint');
  if (hint) hint.textContent = communityMuteUntil > Date.now() ? `暂时禁言至 ${new Date(communityMuteUntil).toLocaleString('zh-CN')}。${communityMuteReason}` : communityUnlimited ? '工坊主理人 · 留言与评论不限频次' : remaining ? '留言与评论共用一小时等待时间，其他功能仍可正常使用。' : '留言与评论共用一小时等待时间，成功寄出后开始计时。';
  if (remaining) communityTimer = setTimeout(renderCommunityStatus, 1000);
}
async function loadComments(featureId, append = false) {
  if (!state.username) return;
  const request = ++commentRequest;
  try {
    const previousRoots = append ? 0 : loadedComments.filter(c => !c.rootId).length;
    const result = await desktop.getComments(featureId, append ? commentsBefore : undefined);
    while (!append && result?.nextBefore && (result.comments || []).filter(c => !c.rootId).length < previousRoots) {
      if (request !== commentRequest || state.selected !== featureId) return;
      const next = await desktop.getComments(featureId, result.nextBefore);
      result.comments.push(...(next.comments || [])); result.nextBefore = next.nextBefore;
    }
    if (request !== commentRequest || state.selected !== featureId) return;
    setCommunityStatus(result?.community);
    commentsBefore = result?.nextBefore || null;
    renderComments(append ? [...loadedComments, ...(result?.comments || [])] : (result?.comments || []));
  } catch (cause) {
    if (request !== commentRequest) return;
    $('#commentList').innerHTML = `<p class="comment-empty">${escapeHtml(cause?.message || '留言暂时无法载入。')}</p>`;
  }
}

function setAuthMessage(message, success = false) {
  authFeedback.textContent = message;
  authFeedback.classList.toggle('is-success', success);
}

function setAuthResumeBlocking(blocked) {
  authResumeBlocker.hidden = !blocked;
  $('.auth-content').inert = blocked;
  authScreen.setAttribute('aria-busy', String(blocked));
}

function cancelAuthResume() {
  if (!authResumePending) return;
  authResumeAttempt += 1;
  authResumePending = false;
  window.clearTimeout(authResumeTimer);
  authResumeTimer = null;
  setAuthResumeBlocking(false);
}

function completeAuthResume(attempt) {
  if (attempt !== authResumeAttempt) return false;
  authResumePending = false;
  window.clearTimeout(authResumeTimer);
  authResumeTimer = null;
  setAuthResumeBlocking(false);
  return true;
}

function setAuthMode(mode) {
  if (authBusy) return;
  const register = mode === 'register';
  registerForm.hidden = !register;
  loginForm.hidden = register;
  $('#authTitle').innerHTML = register ? '初次见面，<span>欢迎来信。</span>' : '欢迎回到<span>CS2人机工坊</span>';
  $('.auth-lede').textContent = register ? '创建工坊账号，管理个人资料。' : '登录你的账号，继续使用常用工具。';
  $$('[data-auth-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.authView === mode)));
  resetAuthPasswords();
  $$('.auth-form [aria-invalid]').forEach(input => input.removeAttribute('aria-invalid'));
  setAuthMessage('');
  (register ? $('#registerUsername') : $('#loginUsername')).focus({ preventScroll: true });
}
function resetAuthPasswords() {
  for (const id of ['loginPassword','registerPassword','registerPasswordConfirm']) { const input = $('#'+id); input.value=''; input.type='password'; }
  $$('[data-password-toggle]').forEach(button=>{button.textContent='显示';button.setAttribute('aria-label','显示密码');button.setAttribute('aria-pressed','false');});
}
function setAuthBusy(value) {
  authBusy=value;
  $$('.auth-content button, .auth-form input').forEach(element=>element.disabled=value);
  $('.auth-content').setAttribute('aria-busy',String(value));
}
function invalidAuthField(id,message) { const input=$('#'+id);input.setAttribute('aria-invalid','true');setAuthMessage(message);input.focus(); }

function credentialImage(username, password) {
  const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 680;
  const ctx = canvas.getContext('2d', { alpha: false });
  const gradient = ctx.createLinearGradient(0, 0, 1200, 680);
  gradient.addColorStop(0, '#111111'); gradient.addColorStop(.54, '#050505'); gradient.addColorStop(1, '#1b1b1b');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1;
  for (let x = 22; x < 1200; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 180, 680); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,.48)'; ctx.lineWidth = 2; ctx.strokeRect(36, 36, 1128, 608);
  ctx.fillStyle = '#70d9df'; ctx.font = '600 22px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText('CS2人机工坊  ·  私密账号卡', 86, 104);
  ctx.fillStyle = '#ffffff'; ctx.font = '600 42px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText('请把这张图片收好', 86, 184);
  ctx.fillStyle = '#c8c8c8'; ctx.font = '22px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText('密码以明文保存在图片中。请勿公开分享或上传到公共网盘。', 86, 228);
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(72, 272, 1056, 268);
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.strokeRect(72, 272, 1056, 268);
  ctx.fillStyle = '#c8c8c8'; ctx.font = '20px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText('登录账号', 110, 330);
  ctx.fillStyle = '#ffffff'; ctx.font = '600 37px "Cascadia Mono", Consolas, monospace'; ctx.fillText(username, 110, 378);
  ctx.fillStyle = '#c8c8c8'; ctx.font = '20px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText('明文密码', 110, 442);
  ctx.fillStyle = '#70d9df'; ctx.font = '600 29px "Cascadia Mono", Consolas, monospace'; ctx.fillText(password, 110, 490, 980);
  ctx.fillStyle = '#a6a6a6'; ctx.font = '16px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'; ctx.fillText(`生成时间  ${new Date().toLocaleString('zh-CN')}`, 86, 602);
  return canvas.toDataURL('image/png');
}

function openCredentialDialog(dataUrl, savedPath, saveError = '') {
  credentialDataUrl = dataUrl || credentialDataUrl;
  $('#credentialsImage').src = credentialDataUrl;
  $('#credentialsPath').textContent = savedPath || saveError || '账号已登录；请立即重试保存账号图片。';
  $('#credentialRetryButton').hidden = !saveError;
  $('#credentialOpenButton').hidden = !savedPath;
  credentialsOverlay.hidden = false;
  $('#credentialDoneButton').focus({ preventScroll: true });
}

async function savePendingCredentials() {
  if (!pendingCredentials) return;
  if ($('#credentialRetryButton').disabled) return;
  $('#credentialRetryButton').disabled=true;$('#credentialDoneButton').disabled=true;
  try {
    const result = await desktop.saveCredentialImage(pendingCredentials.dataUrl, pendingCredentials.username);
    lastCredentialPath = result.path;
    $('#credentialsPath').textContent = result.path;
    $('#credentialRetryButton').hidden = true;
    $('#credentialOpenButton').hidden = false;
    credentialsOverlay.dataset.celebrate = 'true';
    setAuthMessage('新账号已经登录，账号图片已保存到本机图片文件夹。', true);
  } catch (cause) {
    $('#credentialsPath').textContent = `保存失败：${cause?.message || '请检查图片文件夹权限后重试。'}`;
    $('#credentialRetryButton').hidden = false;
    $('#credentialOpenButton').hidden = true;
  }
  finally { $('#credentialRetryButton').disabled=false;$('#credentialDoneButton').disabled=$('#credentialTextButton').dataset.saving==='true'; }
}

function communityWeekKey(date = new Date()) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  value.setDate(value.getDate() + 4 - (value.getDay() || 7));
  const yearStart = new Date(value.getFullYear(), 0, 1);
  return `${value.getFullYear()}-W${String(Math.ceil((((value - yearStart) / 86400000) + 1) / 7)).padStart(2, '0')}`;
}
let startupNoticeScheduled = false;
async function scheduleStartupNotice() {
  if (startupNoticeScheduled) return;
  startupNoticeScheduled = true;
  let count;
  try { count = await desktop?.recordWorkshopUse?.(); } catch { /* Optional local reminder. */ }
  if (!count) return scheduleCommunityPrompt();
  // Leave the weekly greeting for a later launch instead of stacking prompts.
  const card = $('#sponsorNotice'), image = $('#sponsorCode'), toggle = $('#sponsorShow');
  $('#sponsorCount').textContent = String(count);
  toggle.onclick = () => {
    if (!image.hasAttribute('src')) image.src = './images/weekly-appreciation.png';
    image.hidden = !image.hidden;
    toggle.setAttribute('aria-expanded',String(!image.hidden));
    toggle.textContent = image.hidden ? '查看赞赏码' : '收起赞赏码';
    $('#sponsorDismiss').textContent = image.hidden ? '暂不赞助' : '关闭';
  };
  $('#sponsorDismiss').onclick = () => { card.hidden = true; };
  card.onkeydown = event => { if (event.key === 'Escape') card.hidden = true; };
  if (authScreen.hidden) card.hidden = false;
}

function scheduleCommunityPrompt() {
  const overlay = $('#communityPromptOverlay');
  if (!overlay || state.preferences.communityPromptWeek === communityWeekKey()) return;
  window.setTimeout(() => {
    if (authScreen.hidden && !document.hidden && state.preferences.communityPromptWeek !== communityWeekKey()) {
      const week = communityWeekKey();
      state.preferences.communityPromptWeek = week;
      void savePreferences({ communityPromptWeek: week }).catch(() => {}).finally(() => {
        if (!authScreen.hidden || document.hidden || state.preferences.communityPromptWeek !== week) return;
        const image = overlay.querySelector('.community-prompt-image');
        if (image?.dataset.src && !image.hasAttribute('src')) image.src = image.dataset.src;
        overlay.hidden = false;
        $('#communityPromptBilibili')?.focus({ preventScroll: true });
        scheduleSiteBounds();
      });
    }
  }, 900);
}
function dismissCommunityPrompt() {
  const overlay = $('#communityPromptOverlay');
  if (!overlay || overlay.hidden) return;
  const week = state.preferences.communityPromptWeek || communityWeekKey();
  state.preferences.communityPromptWeek = week;
  overlay.hidden = true;
  scheduleSiteBounds();
  void savePreferences({ communityPromptWeek: week }).catch(() => {});
}
function chooseCommunityPrompt(channel) {
  const url = communityLinks[channel];
  if (!url) return;
  dismissCommunityPrompt();
  requestLink(url).catch((cause) => toast(cause?.message || '入口暂时无法打开。', 'error'));
}

function enterHome(profile) {
  if (state.username && state.username !== profile.username) {
    resetSettingsTab();
    browserTabs = browserTabs.filter(tab => tab.kind !== 'tool');
    toolSurfaces.clear(); mountedToolId = ''; replyTarget = null; loadedComments = []; commentsBefore = null;
    ++commentRequest;
    detailPage.replaceChildren(...detailTemplate.map(node => node.cloneNode(true)));
  }
  offlineMode = profile.offlineMode === true;
  state.username = profile.username || null;
  state.role = state.username ? profile.role || 'player' : null;

  setCommunityStatus(profile.community || { unlimited: state.role === 'root', nextAllowedAt: 0, serverNow: Date.now() / 1000 });
  state.displayName = state.username ? profile.displayName || '' : '';
  state.installed = new Set(Array.isArray(profile.installedFeatures) ? profile.installedFeatures : ['street-postcard']);
  state.installed.add('street-postcard');
  if (profile.preferences) state.preferences = { ...state.preferences, ...profile.preferences };

  applyTheme(state.preferences.theme);
  state.selected = state.preferences.selectedFeature || 'street-postcard';
  if (!features.some((feature) => feature.id === state.selected)) state.selected = 'street-postcard';
  state.preferences.selectedFeature = state.selected;
  updateAccountPresentation();
  authScreen.hidden = true;

  if(!pane||pane.startsWith('tool:cs2-'))void desktop?.findCs2Directory?.().then(async directory => {
    if (!directory) return;
    updateCs2PluginStatuses(await desktop.getCs2Status(directory));
  }).catch(() => {});
  enterWorkbench({state,features,browser:browser?.startBrowser,identity:updateAccountPresentation,logout:()=>{clearAccountPresentation();showAuth()},open:openFeature,page:showPage,toast,theme:applyTheme,settings:showSettings,update:acceptAppUpdateState});
  if(pane){void runAppUpdateAction('get','getAppUpdateState','暂时无法读取更新状态。');return}
  void loadOwnDisplayName();

  void runAppUpdateAction('get', 'getAppUpdateState', '暂时无法读取更新状态。');
  void scheduleStartupNotice();
}

async function submitLogin(event) {
  event.preventDefault();
  cancelAuthResume();
  if (authBusy || modeChanging) return;
  if (!/^[A-Za-z0-9_-]{4,24}$/.test($('#loginUsername').value.trim())) return invalidAuthField('loginUsername','请输入 4–24 位有效账号。');
  if (!$('#loginPassword').value) return invalidAuthField('loginPassword','请输入密码。');
  setAuthBusy(true); setAuthMessage('正在验证账号…');
  try {
    const username = $('#loginUsername').value.trim();
    const password = $('#loginPassword').value;
    const profile = await desktop.login({ username, password });
    resetAuthPasswords();
    enterHome(profile);
    toast(profile.recoveryWarning || '欢迎回到CS2人机工坊。');
  } catch (cause) { setAuthMessage(cause?.message || '登录暂时没有完成，请稍后重试。'); }
  finally { setAuthBusy(false); }
}

async function submitRegister(event) {
  event.preventDefault();
  cancelAuthResume();
  if (authBusy || modeChanging) return;
  const username=$('#registerUsername').value.trim(), password=$('#registerPassword').value;
  if (!/^[A-Za-z0-9_-]{4,24}$/.test(username) || username.toLowerCase()==='__deleted__') return invalidAuthField('registerUsername','账号需为 4–24 位字母、数字、下划线或短横线。');
  if (password.length<12 || password.length>128) return invalidAuthField('registerPassword','密码长度需为 12–128 位。');
  if (password!==$('#registerPasswordConfirm').value) return invalidAuthField('registerPasswordConfirm','两次输入的密码不一致，请重新确认。');
  setAuthBusy(true); setAuthMessage('正在创建账号…');
  try { const profile=await desktop.registerAccount({username,password});resetAuthPasswords();enterHome(profile);toast('账号已创建，欢迎来到工坊。','success'); }
  catch(cause) { setAuthMessage(cause?.message || '注册未完成，请稍后重试。'); }
  finally { setAuthBusy(false); }
}
async function submitQuickRegister(event) {
  event.preventDefault();
  cancelAuthResume();
  if (authBusy || modeChanging) return;
  setAuthBusy(true); setAuthMessage('正在生成账号并安全登录…');
  try {
    const credentials = await desktop.registerAccount();
    enterHome(credentials.profile);
    const dataUrl = credentialImage(credentials.username, credentials.password);
    pendingCredentials = { username: credentials.username, dataUrl };
    $('#credentialTextStatus').textContent = '';
    $('#credentialTextButton').disabled = false;
    $('#credentialTextButton').textContent = '保存为 TXT 文本';
    openCredentialDialog(dataUrl, '正在保存账号图片…');
    await savePendingCredentials();
  } catch (cause) { setAuthMessage(cause?.message || '注册暂时没有完成，请稍后重试。'); }
  finally { setAuthBusy(false); }
}

function showAuth() {
  $('#sponsorNotice').hidden = true;
  cancelAuthResume();
  if ($('#allTabsDialog').open) closeAllTabs();
  resetSettingsTab();
  $('#developerLoginButton').hidden = false;
  credentialsOverlay.hidden = true;
  showPage('none');
  authScreen.hidden = false;
  setAuthMode('login');
}

function clearAccountPresentation() {
  state.username = null; state.role = null; state.displayName = ''; state.profile = null; state.profileUsername = null;
  state.preferences.favorites = []; state.preferences.webBookmarks = [];
  appUpdateState = { name: appUpdateState.name, version: appUpdateState.version, githubUrl: appUpdateState.githubUrl };
  appUpdateError = ''; ++appUpdateRevision;
  pendingCredentials = null; lastCredentialPath = null;
  $('#accountPopover').hidden = true;
  ++commentRequest; loadedComments = []; commentsBefore = null; setReplyTarget();
  $('#commentList')?.replaceChildren();
  if ($('#commentInput')) $('#commentInput').value = '';
  for (const surface of toolSurfaces.values()) {
    surface.replyTarget = null; surface.loadedComments = []; surface.commentsBefore = null;
    surface.fragment.querySelector('#commentList')?.replaceChildren();
    const input = surface.fragment.querySelector('#commentInput'); if (input) input.value = '';
    const context = surface.fragment.querySelector('#commentReplyContext'); if (context) { context.hidden = true; context.replaceChildren(); }
  }
  $('#profileCustom').replaceChildren();
  for (const input of profilePage.querySelectorAll('input,textarea')) input.value = '';
  for (const input of settingsPage.querySelectorAll('.account-settings-card input')) input.value = '';
  updateAccountPresentation();
}

async function changeOfflineMode(enabled) {
  if (modeChanging || authBusy || typeof desktop?.setOfflineMode !== 'function') return;
  cancelAuthResume();
  modeChanging = true;
  const revision = ++modeRevision;
  const control = $('#accountModeButton'), entry = $('#enterOfflineButton');
  control.disabled = entry.disabled = true;
  try {
    const result = await desktop.setOfflineMode(enabled);
    if (revision !== modeRevision) return;
    offlineMode = result.offlineMode;
    clearAccountPresentation();
    resetAuthPasswords();
    if (offlineMode) {
      enterHome(result);
      if (result.warning) toast(result.warning, 'warning');
    } else {
      showAuth();
      if (result.warning) setAuthMessage(result.warning);
    }
  } catch (cause) {
    if (!authScreen.hidden) setAuthMessage(cause?.message || '暂时无法切换使用模式。');
    else toast(cause?.message || '暂时无法切换使用模式。', 'error');
  } finally { modeChanging = false; control.disabled = entry.disabled = false; if (offlineMode) control.focus({ preventScroll: true }); }
}

async function boot() {
  bindAppUpdate();
  const resumeAttempt = ++authResumeAttempt;
  authResumePending = true;
  setAuthResumeBlocking(true);
  let resolveResumeTimeout;
  const resumeTimeout = new Promise(resolve => { resolveResumeTimeout = resolve; });
  authResumeTimer = window.setTimeout(() => {
    if (resumeAttempt !== authResumeAttempt) return;
    authResumeTimer = null;
    setAuthResumeBlocking(false);
    setAuthMessage('自动登录核验超过 10 秒，你可以继续手动登录或注册。');
    $('#loginUsername').focus({ preventScroll: true });
    resolveResumeTimeout({ timedOut: true });
  }, authResumeTimeoutMs);
  $('#enterOfflineButton').addEventListener('click', () => void changeOfflineMode(true));
  $('#accountModeButton').addEventListener('click', () => void changeOfflineMode(!offlineMode));
  $('#enterOfflineButton').disabled = typeof desktop?.setOfflineMode !== 'function';
  const settingsGrid = settingsPage?.querySelector('.settings-grid');
  if (settingsGrid && !$('#communityLinksCard')) {
    settingsGrid.insertAdjacentHTML('beforeend', `<section class="settings-card community-links-card" id="communityLinksCard"><div class="community-links-copy"><h2>关注与交流</h2><p>关注我们的 B 站，或加入 QQ 群，获取新工具、活动与更新消息。</p><div class="community-links-actions"><a href="${communityLinks.bilibili}" target="_blank" rel="noreferrer">关注 B 站</a><a href="${communityLinks.qq}" target="_blank" rel="noreferrer">加入 QQ 群</a></div></div><img class="community-appreciation-image" loading="lazy" src="./images/weekly-appreciation.png" alt="CS2人机工坊赞赏码，图片文字为：你的帮助就像雪中送炭，让我感激涕零。" width="1171" height="1171" decoding="async" /></section>`);
  }
  if (settingsGrid && !$('#privacyToolsCard')) {
    settingsGrid.insertAdjacentHTML('beforeend', '<section class="settings-card privacy-tools-card" id="privacyToolsCard"><h2>隐私与本机数据</h2><p>清除站点数据可退出网页登录状态；清除应用数据会退出工坊账号并重置本机偏好。</p><div class="privacy-tools-actions"><button type="button" id="clearBrowserDataButton">清除网页浏览数据</button><button type="button" id="clearAppDataButton">清除全部应用数据</button></div></section>');
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || !/^https?:/i.test(link.getAttribute('href') || '')) return;
    event.preventDefault();
    requestLink(link.href).catch(cause => toast(cause?.message || '页面暂时无法打开。', 'error'));
  });

  $('#allTabsButton').addEventListener('click', () => showAllTabs().catch(() => { closeAllTabs(); toast('标签页列表暂时无法打开。', 'error'); }));
  $('#allTabsClose').addEventListener('click', closeAllTabs);
  $('#allTabsDialog').addEventListener('cancel', event => { event.preventDefault(); closeAllTabs(); });
  $('#allTabsDialog').addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  $('#allTabsDialog').addEventListener('click', event => { if (event.target === event.currentTarget) { const b = event.currentTarget.getBoundingClientRect(); if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) closeAllTabs(); } });
  $('#allTabsList').addEventListener('click', event => {
    const close = event.target.closest('[data-overview-close]');
    if (close) { closeBrowserTab(close.dataset.overviewClose).catch(() => toast('这个标签页暂时无法关闭。', 'error')); return; }
    const tab = event.target.closest('[data-overview-tab]');
    if (tab) { closeAllTabs(); activateBrowserTab(tab.dataset.overviewTab).catch(() => toast('这个标签页暂时无法打开。', 'error')); }
  });
  $('#websiteTabs').addEventListener('wheel', event => {
    const list = event.currentTarget;
    if (list.scrollWidth > list.clientWidth && Math.abs(event.deltaY) > Math.abs(event.deltaX)) { event.preventDefault(); list.scrollLeft += event.deltaY; }
  }, { passive: false });
  $('#browserTabs')?.addEventListener('click', (event) => {
    const close = event.target.closest('[data-close-browser-tab]');
    if (close) { closeBrowserTab(close.dataset.closeBrowserTab).catch(() => {}); return; }
    const tab = event.target.closest('[data-browser-tab]');
    if (tab) activateBrowserTab(tab.dataset.browserTab).catch(() => {});
  });
  let draggedTabId = '';
  $('#websiteTabs')?.addEventListener('dragstart', (event) => {
    const tab = event.target.closest('[data-sort-tab]');
    if (!tab) return;
    draggedTabId = tab.dataset.sortTab;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedTabId);
    tab.classList.add('is-dragging');
  });
  $('#websiteTabs')?.addEventListener('dragend', () => { draggedTabId = ''; $$('.browser-tab').forEach((tab) => tab.classList.remove('is-dragging', 'drop-before', 'drop-after')); });
  $('#websiteTabs')?.addEventListener('dragover', (event) => {
    const target = event.target.closest('[data-sort-tab]');
    if (!draggedTabId || !target || target.dataset.sortTab === draggedTabId) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    target.classList.toggle('drop-before', event.clientX < rect.left + rect.width / 2);
    target.classList.toggle('drop-after', event.clientX >= rect.left + rect.width / 2);
  });
  $('#websiteTabs')?.addEventListener('drop', (event) => {
    const target = event.target.closest('[data-sort-tab]');
    if (!draggedTabId || !target || target.dataset.sortTab === draggedTabId) return;
    event.preventDefault();
    const from = browserTabs.findIndex((tab) => tab.id === draggedTabId);
    const to = browserTabs.findIndex((tab) => tab.id === target.dataset.sortTab);
    if (from < 0 || to < 0) return;
    const [moved] = browserTabs.splice(from, 1);
    browserTabs.splice(to + (event.clientX >= target.getBoundingClientRect().left + target.offsetWidth / 2 ? 1 : 0), 0, moved);
    renderBrowserTabs();
  });

  $('#settingsButton')?.addEventListener('click', showSettings);
  $('#communityPromptBilibili')?.addEventListener('click', () => chooseCommunityPrompt('bilibili'));
  $('#communityPromptQq')?.addEventListener('click', () => chooseCommunityPrompt('qq'));
  $('#communityPromptDismiss')?.addEventListener('click', dismissCommunityPrompt);
  $('#openProfileFromSettingsButton')?.addEventListener('click', () => pane ? desktop.desk('home','profile-page') : openProfile());
  $('#profileSaveButton')?.addEventListener('click', saveProfile);
  $('#saveDisplayNameButton')?.addEventListener('click', saveDisplayName);
  $('#saveAccountButton')?.addEventListener('click', saveAccountChanges);
  $('#saveSettingsButton')?.addEventListener('click', saveSettings);
  $('#themeSelect')?.addEventListener('change', (event) => applyTheme(event.currentTarget.value));
  settingsPage?.addEventListener('input', (event) => {
    if (event.target.closest('.account-settings-card')) return;
    queueSettingsSave();
  });
  settingsPage?.addEventListener('change', (event) => {
    if (event.target.closest('.account-settings-card')) return;
    if (event.target.id === 'themeSelect') applyTheme(event.target.value);
    queueSettingsSave();
  });
  $('#chooseDownloadDirectoryButton')?.addEventListener('click', async () => {
    try {
      const directory = await desktop.chooseDownloadDirectory();
      if (directory) {
        const previous = state.preferences.downloadDirectory;
        state.preferences.downloadDirectory = directory;
        $('#downloadDirectorySetting').value = directory;
        try { await savePreferences({ downloadDirectory: directory });document.dispatchEvent(new CustomEvent('workshop:path',{detail:directory})); $('#settingsSaveStatus').textContent = '下载文件夹已更新。'; }
        catch { state.preferences.downloadDirectory = previous; $('#downloadDirectorySetting').value = previous; $('#settingsSaveStatus').textContent = '无法保存下载文件夹，请检查本机磁盘空间。'; }
      }
    } catch (cause) { $('#settingsSaveStatus').textContent = cause?.message || '无法选择网页下载文件夹。'; }
  });
  $('#openDownloadBaseUrlButton')?.addEventListener('click',()=>requestLink($('#downloadBaseUrlSetting').value).catch(e=>toast(e.message,'error')));

  if(pane==='settings'){
    $('#siteWarningOpen').addEventListener('click',confirmSetting);
    $('#siteWarningCancel').addEventListener('click',()=>{siteWarningOverlay.hidden=true});
  }

  $('#allowHttpSetting')?.addEventListener('change', (event) => {
    if (event.currentTarget.checked && !state.preferences.allowHttp) {
      event.currentTarget.checked = false;

      siteWarningOverlay.dataset.kind = 'http-setting';
      $('#siteWarningTitle').textContent = '开启 HTTP 明文网页';
      $('#siteWarningText').textContent = 'HTTP 站点不会加密传输内容。启用后会允许你访问明确许可的 HTTP 域名。';
      $('#siteWarningUrl').textContent = '仅使用你信任的地址';
      $('#siteWarningOpen').textContent = '确认开启 HTTP';
      siteWarningOverlay.hidden = false;
    }
  });
  $('#allowLocalNetworkSetting')?.addEventListener('change', (event) => {
    if (event.currentTarget.checked && !state.preferences.allowLocalNetwork) {
      event.currentTarget.checked = false;
      siteWarningOverlay.dataset.kind = 'local-setting';
      $('#siteWarningTitle').textContent = '开启本机与局域网访问';
      $('#siteWarningText').textContent = '本机和局域网网页可能访问路由器与附近设备。只在你信任相关地址时启用。';
      $('#siteWarningUrl').textContent = '仅应用于 HTTP / HTTPS 地址';
      $('#siteWarningOpen').textContent = '确认开启局域网';
      siteWarningOverlay.hidden = false;
    }
  });

  $('#manageWebExtensions')?.addEventListener('click',()=>desktop.desk('extensions').catch(e=>toast(e.message,'error')));
  $('#netdiskResolveButton')?.addEventListener('click', resolveNetdisk);
  $('#netdiskOpenButton')?.addEventListener('click', openNetdiskShare);
  $('#netdiskClearButton')?.addEventListener('click', () => { $('#netdiskInput').value = ''; currentNetdiskLinks = []; pendingNetdiskShare = null; $('#netdiskProviderLabel').textContent = '等待粘贴链接'; $('#netdiskResultList').innerHTML = '<div class="netdisk-empty">识别出的下载地址会显示在这里。</div>'; $('#netdiskCopyAllButton').disabled = true; $('#netdiskOpenButton').disabled = true; setNetdiskStatus('输入已清空。'); $('#netdiskInput').focus(); });
  $('#netdiskResultList')?.addEventListener('click', async (event) => { const button = event.target.closest('[data-netdisk-copy]'); if (!button) return; const item = currentNetdiskLinks[Number(button.dataset.netdiskCopy)]; if (!item?.url) return; try { await desktop.copyText(item.url); toast('下载地址已复制。'); } catch { toast('复制失败，请手动选择地址。'); } });
  $('#netdiskCopyAllButton')?.addEventListener('click', async () => { if (!currentNetdiskLinks.length) return; try { await desktop.copyText(currentNetdiskLinks.map((item) => item.url).join('\n')); toast(`已复制 ${currentNetdiskLinks.length} 个地址。`); } catch { toast('复制失败，请手动选择地址。'); } });

  $('#minimizeButton').addEventListener('click', () => desktop?.minimize());
  $('#trayButton')?.addEventListener('click', () => desktop?.minimizeToTray());
  $('#maximizeButton')?.addEventListener('click', async (event) => {
    const maximized = await desktop?.maximize();
    setMaximizedButton(event.currentTarget, maximized);
  });
  $('#exitButton')?.addEventListener('click', async () => {
    if(!pane)return desktop?.quit();
    if(pane==='settings'&&settingsSaveTimer){clearTimeout(settingsSaveTimer);settingsSaveTimer=0;await saveSettings({quiet:true})}
    return desktop.desk('close');
  });
  $('#closeButton')?.addEventListener('click', () => desktop?.closeToTray());

  $('#clearBrowserDataButton')?.addEventListener('click', () => showDataClearConfirmation('clear-browser-data'));
  $('#clearAppDataButton')?.addEventListener('click', () => showDataClearConfirmation('clear-app-data'));
  $('#openDownloadDirectorySettingButton')?.addEventListener('click', async () => {
    try { await desktop.openDownloadDirectory(); }
    catch (cause) { $('#settingsSaveStatus').textContent = cause?.message || '下载文件夹不可用，请重新选择。'; }
  });
  $('#authMinimizeButton').addEventListener('click', () => desktop?.minimize());
  $('#authTrayButton')?.addEventListener('click', () => desktop?.minimizeToTray());
  $('#authExitButton')?.addEventListener('click', () => desktop?.quit());
  loginForm.addEventListener('submit', submitLogin);
  const developerButton = $('#developerLoginButton');
  developerButton.hidden = false;
  developerButton.addEventListener('click', async () => {
    if (authBusy || modeChanging) return;
    cancelAuthResume();
    setAuthBusy(true); setAuthMessage('正在使用本机保存的主理人账号…');
    try { enterHome(await desktop.developerLogin()); toast('欢迎回来，工坊主理人。'); }
    catch (cause) { setAuthMessage(cause?.message || '主理人登录未完成，请稍后重试。'); }
    finally { setAuthBusy(false); }
  });
  registerForm.addEventListener('submit', submitRegister);
  $('#quickRegisterButton').addEventListener('click', submitQuickRegister);
  $$('[data-password-toggle]').forEach(button=>button.addEventListener('click',()=>{const input=$('#'+button.dataset.passwordToggle);const visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'隐藏':'显示';button.setAttribute('aria-label',visible?'隐藏密码':'显示密码');button.setAttribute('aria-pressed',String(visible));}));
  $$('.auth-form input').forEach(input=>input.addEventListener('input',()=>{cancelAuthResume();input.removeAttribute('aria-invalid');}));
  $$('[data-auth-view]').forEach((button) => button.addEventListener('click', () => {cancelAuthResume();setAuthMode(button.dataset.authView);}));
  $('#credentialRetryButton').addEventListener('click', savePendingCredentials);
  $('#credentialDoneButton').addEventListener('click', () => {
    if ($('#credentialTextButton').dataset.saving === 'true' || $('#credentialRetryButton').disabled) return;
    credentialsOverlay.hidden = true;
    if (credentialsOverlay.dataset.celebrate) { delete credentialsOverlay.dataset.celebrate; celebrateMilestone('account-created'); }
    pendingCredentials = null;
    desktop.forgetGeneratedCredentials?.().catch(()=>{});
    credentialDataUrl = null;
    $('#credentialsImage').removeAttribute('src');
    $('#wbMore')?.focus({preventScroll:true});
  });
  $('#credentialTextButton').addEventListener('click', async () => {
    const button=$('#credentialTextButton');
    if (!pendingCredentials || button.dataset.saving==='true') return;
    button.dataset.saving='true';button.disabled=true;$('#credentialDoneButton').disabled=true;
    $('#credentialTextStatus').textContent='正在保存 TXT 文本…';
    try { const result=await desktop.saveCredentialText();lastCredentialPath=result.path;$('#credentialTextStatus').textContent='TXT 已保存：'+result.path;button.textContent='TXT 已保存';$('#credentialOpenButton').hidden=false; }
    catch(cause) { $('#credentialTextStatus').textContent='TXT 保存失败：'+(cause?.message || '请重试。');button.disabled=false; }
    finally { delete button.dataset.saving;$('#credentialDoneButton').disabled=$('#credentialRetryButton').disabled; }
  });
  credentialsOverlay.addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const buttons=[...credentialsOverlay.querySelectorAll('button')].filter(button=>!button.hidden&&!button.disabled);
    if(!buttons.length){event.preventDefault();return;}
    if(event.shiftKey&&document.activeElement===buttons[0]){event.preventDefault();buttons.at(-1).focus();}
    else if(!event.shiftKey&&document.activeElement===buttons.at(-1)){event.preventDefault();buttons[0].focus();}
  });
  $('#credentialOpenButton').addEventListener('click', async () => {
    try { if (lastCredentialPath) await desktop.showCredentialImage(lastCredentialPath); }
    catch (cause) { $('#credentialsPath').textContent = cause?.message || '无法打开账号图片所在文件夹。'; }
  });
  $('#accountMenuButton').addEventListener('click', () => {
    const popover = $('#accountPopover'); popover.hidden = !popover.hidden;
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#accountCard')) $('#accountPopover').hidden = true;
  });
  $('#openCredentialsButton').addEventListener('click', async () => {
    $('#accountPopover').hidden = true;
    try {
      const latest = await desktop.latestCredentialImage();
      if (!latest) { toast('还没有找到账号图片。'); return; }
      lastCredentialPath = latest;
      await desktop.showCredentialImage(latest);
    } catch (cause) { toast(cause?.message || '无法打开账号图片。'); }
  });
  $('#logoutButton').addEventListener('click', async () => {
    $('#accountPopover').hidden = true;
    try { await desktop.logout(); clearAccountPresentation(); showAuth(); }
    catch (cause) { toast(cause?.message || '切换账号暂时没有完成。'); }
  });
  document.addEventListener('submit', async (event) => {
    if (event.target.id !== 'commentForm') return;
    event.preventDefault();
    if (!state.username) return;
    const feature = features.find((item) => item.id === state.selected);
    const body = $('#commentInput').value.trim();
    if (!feature || !body || communityBusy || communityUntil > Date.now()) return;
    communityBusy = true;
    const submit = $('#commentSubmit'); submit.disabled = true; submit.textContent = '正在寄出…';
    try {
      const result = await desktop.addComment(feature.id, body, replyTarget?.id);
      setCommunityStatus(result?.community);
      if (state.selected !== feature.id) return;
      $('#commentInput').value = ''; setReplyTarget();
      await loadComments(feature.id);
      if (result?.comment && !$('#commentList .comment-item')) renderComments([result.comment]);
      toast('留言已经寄出。');
    } catch (cause) { toast(cause?.message || '留言暂时没有寄出，请稍后再试。'); if (state.selected === feature.id) await loadComments(feature.id); }
    finally { communityBusy = false; renderCommunityStatus(); }
  });
  document.addEventListener('click', async event => {
    if (event.target.closest('[data-cancel-reply]')) { setReplyTarget(); return; }
    const reply = event.target.closest('[data-reply-comment]');
    if (reply) { setReplyTarget(loadedComments.find(c => String(c.id) === reply.dataset.replyComment)); $('#commentInput').focus(); return; }
    const more = event.target.closest('[data-more-comments]');
    if (more) { more.disabled = true; await loadComments(state.selected, true); return; }
    const remove = event.target.closest('[data-delete-comment]');
    if (!remove) return;
    const featureId = state.selected; const id = Number(remove.dataset.deleteComment);
    const confirmed = await cs2InstallChoice('删除这条内容？', '删除后将无法恢复。其他人的评论会保留，引用处会显示内容已删除。', [{ label: '保留内容', value: false }, { label: '确认删除', value: true, danger: true }]);
    if (!confirmed) return;
    remove.disabled = true;
    try { await desktop.deleteComment(featureId, id); if (state.selected === featureId) { if (replyTarget?.id === id) setReplyTarget(); await loadComments(featureId); } toast('内容已删除。'); }
    catch (cause) { toast(cause?.message || '删除失败，请稍后再试。', 'error'); remove.disabled = false; }
  });

  desktop?.onShowHome(() => {
    if (!state.username && !offlineMode) return;
    document.documentElement.dataset.effectsPaused = 'false';
    credentialsOverlay.hidden = true;
    showPage('desk');
  });
  desktop?.onWindowState((maximized) => {
    setMaximizedButton($('#maximizeButton'), maximized);
  });
  desktop?.isMaximized().then((maximized) => setMaximizedButton($('#maximizeButton'), maximized)).catch(() => {});
  $('.topbar')?.addEventListener('dblclick', (event) => {
    if (event.target.closest('button, a, input, .browser-tab, .window-actions')) return;
    desktop?.maximize().then((maximized) => setMaximizedButton($('#maximizeButton'), maximized)).catch(() => {});
  });

  showPage('none');

  let savedState = {};
  const bootRevision = modeRevision;
  try {
    savedState = await desktop?.getState() || {};
    if (resumeAttempt !== authResumeAttempt || bootRevision !== modeRevision) { cancelAuthResume(); return; }
    if (savedState.preferences) state.preferences = { ...state.preferences, ...savedState.preferences };
    if (Array.isArray(savedState.installedFeatures)) state.installed = new Set(savedState.installedFeatures);
  } catch { /* the UI can still start with its default dark palette */ }
  applyTheme(state.preferences.theme);

  if (resumeAttempt !== authResumeAttempt || bootRevision !== modeRevision) { cancelAuthResume(); return; }
  if (savedState.offlineMode) {
    completeAuthResume(resumeAttempt);
    enterHome({ ...savedState, username: null, offlineMode: true });
    return;
  }
  const resume = Promise.resolve().then(() => desktop?.resumeAccount()).then(
    profile => ({ profile }),
    cause => ({ cause }),
  );
  const result = await Promise.race([resume, resumeTimeout]);
  if (resumeAttempt !== authResumeAttempt || bootRevision !== modeRevision) return;
  if (result.timedOut) {
    resume.then(({ profile }) => {
      if (resumeAttempt !== authResumeAttempt || !profile || !completeAuthResume(resumeAttempt)) return;
      enterHome({ ...savedState, ...profile, preferences: { ...savedState.preferences, ...profile.preferences } });
    });
    return;
  }
  if (!completeAuthResume(resumeAttempt)) return;
  if (result.cause) {
    setAuthMode('login');
    setAuthMessage(result.cause?.message || '暂时无法连接账号服务。请检查网络后重试。');
    return;
  }
  if (result.profile) {
    enterHome({ ...savedState, ...result.profile, preferences: { ...savedState.preferences, ...result.profile.preferences } });
    return;
  }
  authScreen.hidden = false;
  setAuthMode('login');
}

function goBack() {
  if ($('#allTabsDialog').open) { closeAllTabs(); return; }
  if(isBrowser&&!$('#downloadsOverlay').hidden){browser.closeDownloadsDialog();return}
  if (!credentialsOverlay.hidden) { $('#credentialDoneButton').click(); return; }
  if (!authScreen.hidden) return;
  $('#accountPopover').hidden = true;
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') goBack();
});
if (reduceMotion.matches) document.documentElement.classList.add('reduced-motion');
boot().catch((cause) => {
  cancelAuthResume();
  authScreen.hidden = false;
  setAuthMessage(cause?.message || '页面初始化遇到问题，请重启应用后重试。');
});

function bindInventoryControls(surface) {
  const expectedVersion = features.find(feature => feature.id === 'cs2-inventory').version;
  const nodes = new Map([...surface.querySelectorAll('[id]'), ...detailPage.querySelectorAll('[id]')].map(node => ['#' + node.id, node]));
  const $ = selector => nodes.get(selector) || surface.querySelector(selector);
  const field = () => $('#inventoryDirectory');
  const status = () => $('#inventoryStatus');
  let installing = false, inventoryPresent = false;
  const refresh = async () => {
    if (!field()?.value) { if (status()) status().textContent = '请选择 CS2 游戏目录。'; return; }
    const directory=field().value;
    const result = await desktop.getCs2Status(directory);
    if (!status()||field()?.value!==directory) return;
    inventoryPresent = Boolean(result.inventory)&&!result.health?.inventory.repair;
    const h=result.health;
    const inventoryText=h?.inventory.repair?h.inventory.status:result.inventoryNeedsUpdate?'请更新 '+(result.inventoryVersion || '（版本未知）'):
      result.inventory?'已安装 v'+(result.inventoryVersion || expectedVersion):'未安装';
    status().textContent='饰品工坊：'+inventoryText+' · 人机增强：'+(h?.bots.status || (result.bots?'已安装':'未安装'))+
      ' · Demo 重玩：'+(h?.demo.status || (result.demo?'已安装':'未安装'));
    if (result.inventory && result.loaderEnabled === false) status().textContent += ' · 加载入口未启用，请在「检查插件环境」中开启；仅限本机练习。';
    if ($('#inventoryLaunch')) $('#inventoryLaunch').disabled = installing || !inventoryPresent;
    updateCs2PluginStatuses(result);
    const inventoryLabel = result.inventoryNeedsUpdate ? '请更新' : result.inventory ? (result.loaderEnabled===false?'已安装 · 入口关闭':'已安装') : '可安装';
    $('#detailStatus').textContent = inventoryLabel;
    $('#detailStatus').classList.toggle('is-installed', Boolean(result.inventory) && !result.inventoryNeedsUpdate);
    $('#detailStatus').classList.toggle('is-update', Boolean(result.inventoryNeedsUpdate));
    $('#detailState').textContent = inventoryLabel;
    showHealth($,result,'inventory','inventoryInstall','inventoryUninstall');
    await desktop.saveState({ installedFeatures: [...state.installed] });
  };
  void desktop.findCs2Directory().then(value => { if (value && field() && !field().dataset.chosen && !field().value) field().value = value; return refresh(); }).catch(cause => { if (status()) status().textContent = cause.message; });
  $('#inventoryChoose').addEventListener('click', async () => {
    try { const value = await desktop.chooseCs2Directory(); if (value && field()) { field().dataset.chosen = 'true'; field().value = value; await refresh(); } } catch (cause) { toast(cause.message, 'error'); }
  });
  $('#inventoryLaunch').addEventListener('click', async () => {
    if (installing) return;
    busy(true);
    try { await desktop.launchInventoryGame(field()?.value); await refresh(); }
    catch (cause) { toast(cause.message, 'error'); }
    finally { busy(false); }
  });
  $('#inventoryCopy').addEventListener('click', () => desktop.copyText('exec rain-alley-inventory.cfg').then(() => toast('已复制，请在本机地图控制台执行，再使用 !ws。')).catch(cause => toast(cause.message, 'error')));
  $('#inventoryWebsite').addEventListener('click', () => requestLink('https://inventory.cstrike.app/').catch(cause => toast(cause.message, 'error')));
  $('#inventoryFolder').addEventListener('click', () => desktop.openInventoryFolder(field()?.value).catch(cause => toast(cause.message, 'error')));
  $('#inventoryRefresh').onclick = () => refresh().catch(cause=>toast(cause.message,'error'));
  for (const [id,command] of [['inventoryCopyRefresh','!ws'],['inventoryCopySpray','!spray'],['inventoryCopyPlugins','css_plugins list']]) $('#' + id).onclick = () => desktop.copyText(command).then(()=>toast('已复制：' + command + (command.startsWith('!') ? '，请在游戏聊天中发送。' : '，请在本机服务器控制台执行。'))).catch(cause=>toast(cause.message,'error'));
  const busy = value => { installing = value; const controls = surface.querySelector('.inventory-controls'); controls.setAttribute('aria-busy',String(value)); for (const button of controls.querySelectorAll('button')) button.disabled = value; $('#inventoryLaunch').disabled = value || !inventoryPresent; };
  $('#inventoryInstall').addEventListener('click', async () => {
    const directory = field()?.value;
    if (!directory) { toast('请先选择 CS2 游戏目录。', 'warning'); return; }
    busy(true);
    try {
      if (status()) status().textContent = '正在校验资源并准备安装清单…';
      const result = await installWithPreferences(field(),keepBackup=>desktop.installInventory(directory, { preview: true, keepBackup }));
      if (result.cancelled) { if (status()) status().textContent = '安装已取消，未写入插件。'; return; }
      await refresh();
      const message = '饰品工坊已安装。进入本机地图后先执行 exec rain-alley-inventory.cfg，再在聊天中输入 !ws。' + (result.backup ? '备份：' + result.backup : '') + (result.cleanupPending?.length ? '部分临时文件待系统释放后清理。' : '');
      if (status()) status().textContent += '。' + message;
      toast(message, 'success', 7000);
      celebrateMilestone('cs2-installed');
    } catch (cause) { if (status()) status().textContent = cause.message; toast(cause.message, 'error', 7000); }
    finally { busy(false); }
  });
  $('#inventoryUninstall').addEventListener('click', async () => {
    const directory = field()?.value;
    if (!directory) { toast('请先选择 CS2 游戏目录。', 'warning'); return; }
    busy(true);
    try {
      const result = await removePlugin(field(),'inventory',desktop);
      if (!result) return;
      await refresh();
      if (status()) status().textContent += '。' + backupResult(result);
      toast('饰品工坊已卸载。'+backupResult(result),result.cleanupPending?.length?'warning':'success',7000);
    } catch (cause) { toast(cause.message, 'error', 7000); }
    finally { busy(false); }
  });
}

