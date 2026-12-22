const developerVault = require('./developer-vault.cjs');
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  protocol,
  session,
  safeStorage,
  shell,
  Notification,
  Tray,
  Menu,
  dialog,
  clipboard,
} = require('electron');
const crypto = require('node:crypto');
const cs2Payload = () => require('./cs2-payload-manifest.json');
const inventoryReleases = () => require('./inventory-releases.cjs');
const mapRotationPayload = () => require('./map-rotation-payload-manifest.json');
const wukongInstaller = () => require('./wukong-installer.cjs');
const mapRotationCatalog = require('./map-rotation-maps.json');
const mapRotationModes = ['competitive', 'casual', 'wingman', 'deathmatch', 'armsrace', 'retakes', 'rush'];
const mapRotationById = new Map(mapRotationCatalog.map(map => [map.id, map]));
const DEFAULT_MAP_ROTATION_IDS = mapRotationModes.flatMap(mode => mapRotationCatalog.filter(map => map.default && map.modes.includes(mode)).map(map => `${mode}|${map.id}`));
function cleanMapRotationIds(value) {
  if (!Array.isArray(value)) return [...DEFAULT_MAP_ROTATION_IDS];
  const selected = new Set();
  const legacyIds = [...new Set(value.filter(id => typeof id === 'string' && mapRotationById.has(id)))];
  for (const id of value) {
    if (typeof id !== 'string' || !id.includes('|')) continue;
    const [mode, mapId, ...extra] = id.split('|');
    const map = mapRotationById.get(mapId);
    if (!extra.length && map?.modes.includes(mode)) selected.add(id);
  }
  if (legacyIds.length) {
    for (const mode of mapRotationModes) {
      for (const id of legacyIds) {
        if (mapRotationById.get(id).modes.includes(mode)) selected.add(`${mode}|${id}`);
      }
    }
  }
  const ids = [...selected];
  return ids.length ? ids : [...DEFAULT_MAP_ROTATION_IDS];
}
const { externalProtocol } = require('./external-protocol.cjs');
const { spawn, spawnSync } = require('node:child_process');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { isPrivateNetworkHost } = require('./site-policy.cjs');
const { resolveNetdiskInput, providerFor, isSharePageUrl, isLinkSwiftAuthorizeUrl, isLinkSwiftOAuthPageUrl, PROVIDER_HOSTS } = require('./netdisk-resolver.cjs');
const webExtensions = () => require('./web-extensions.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'rainalley', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// Explorer resolves taskbar branding from every shortcut sharing an AppUserModelID.
// A development Electron shortcut must never compete with the installed client.
const APP_MODEL_ID = app.isPackaged ? 'cn.rainalley.letters' : 'cn.rainalley.letters.development';
app.setAppUserModelId(APP_MODEL_ID);
app.setName('CS2人机工坊');
// Preserve the existing profile and single-instance lock, except for isolated previews.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = path.join(app.getPath('appData'), '雨巷来信');
  fsSync.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
}
// Electron's lock is scoped to the current user-data directory. Production
// shortcuts share the default profile; isolated development previews stay separate.
const agentJob = process.argv.find(arg => arg.startsWith('--workshop-job='))?.slice('--workshop-job='.length);
if (!app.requestSingleInstanceLock({agentJob:agentJob || ''})) app.exit(0);
// Use Chromium's default hardware compositing for the interface. Chromium
// handles driver blocklists and software fallback when the GPU is unavailable.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const USERNAME_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
const NETDISK_PAGE_HOSTS = new Set([...PROVIDER_HOSTS]);
const NETDISK_API_HOSTS = new Set([
  'baidupcs.com', 'pcs.baidu.com', 'openapi.baidu.com', 'pan.baidu.com', 'yun.baidu.com', 'api.aliyundrive.com', 'personal-kd-njs.yun.139.com',
  'api.cloud.189.cn', 'api-pan.xunlei.com', 'drive-pc.quark.cn', 'pc-api.uc.cn', 'www.123pan.com',
  'login.123pan.com', 'aliyundrive.com', 'aliyundrive.net', 'alipan.com', 'alicloudccp.com', 'aliyundrive.cloud', 'cmecloud.cn',
  '189.cn', 'xunlei.com', 'quark.cn', 'uc.cn', '123pan.com', '123pan.cn', '123684.com', '123865.com', '123952.com', '123912.com', 'cjjd19.com',
]);
const CATALOG_SITE_HOSTS = ['maomaochongmiao.600318.xyz', 'mistport.600318.xyz', 'career.600318.xyz', 'usc.600318.xyz'];
const TRUSTED_SITE_HOSTS = new Set(['pig.600318.xyz', 'vault.600318.xyz', 'api.600318.xyz', 'bilibili.com', 'fanyi.baidu.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', ...CATALOG_SITE_HOSTS, ...NETDISK_PAGE_HOSTS, ...NETDISK_API_HOSTS]);
const ACCOUNT_API_HOSTS = new Set(['auth.600318.xyz', 'rain-alley-auth.600318.workers.dev']);
const DEFAULT_STATE = Object.freeze({
  selectedFeature: 'street-postcard', installedFeatures: ['street-postcard'], muted: true, lightweight: false, theme: 'dark',
  favorites: [], history: [], navigationPolicy: 'allowlist', allowedHosts: [...TRUSTED_SITE_HOSTS], blockedHosts: [],
  allowHttp: false, allowLocalNetwork: false, allowPopups: false, downloadsEnabled: true, downloadBaseUrl: 'https://vault.600318.xyz/',
  downloadDirectory: '', wukongDirectory: '', allowedPermissions: [], closeToTray: true, webBookmarks: [], communityPromptWeek: '', autoExpandSearchInput: true,
});
let windowRef;
let trayRef;
let websiteView;
const websiteViews = new Map();
const websiteTabIds = new Set();
let activeWebsiteId = '';
let fullscreenWebsiteId = '';
const normalWebsiteBounds = new Map();
const activeDownloads = new Map();
const downloadHistory = new Map();
const claimedDownloadPaths = new Set();
let suppressDownloadHistory = false;
let quitting = false;
let wasMaximized = false;
let authSession;
let offlineMode = false;
let sessionEpoch = 0;
let accountRequests = new AbortController();
const hasAccount = () => !offlineMode && Boolean(authSession?.token && authSession.expiresAt > Date.now() / 1000);
function ensureUiRuntimeSession() {
  if (process.env.RAIN_ALLEY_UI_RUNTIME !== '1' || hasAccount()) return;
  authSession = { username: 'RAINTEST', token: 'ui-runtime-test', expiresAt: Date.now() / 1000 + 3600, role: 'player' };
}
function requireAccount() { if (!hasAccount()) throw new Error('请先登录工坊账号。'); }
function checkSessionEpoch(epoch) { if (offlineMode || epoch !== sessionEpoch) throw new Error('使用模式已切换，请重新登录。'); }
const { createAppUpdater, launchUpdate } = require('./app-update.cjs');
const updateTabs = new Map();
let appUpdater, updatePrompt, selectedVersion='';
function workshopVersion(){
  const base=app.getVersion();
  if(!app.isPackaged)return base;
  try {
    const stamp=fsSync.readFileSync(path.join(path.dirname(app.getPath('exe')),'rain-alley-installed-version.txt'),'utf8').trim().replace('-ea.','-先行版');
    if(stamp.split('-')[0]===base && /-先行版[1-9]\d{0,2}$/.test(stamp))return stamp;
  }catch{}
  return base;
}
const desk=require('./workbench-main.cjs')({
  configureBrowser(win){
    win.on('resize',fitFullscreenWebsite);
    win.on('enter-full-screen',fitFullscreenWebsite);
    win.on('leave-full-screen',exitWebsiteFullscreen);
  },
  async openExternalPage(value){
    const url=normalizeSiteUrl(value,{allowUnsafeProtocol:true});
    if(!siteAllowed(url)){
      if(!siteAllowed(url,{...appState,navigationPolicy:'allow-all'}))throw Error('此地址已被站点规则拦截。');
      const result=await dialog.showMessageBox(BrowserWindow.getFocusedWindow()||windowRef,{
        type:'question',message:'用系统浏览器访问许可列表外的站点？',detail:url.origin,
        buttons:['取消','仅此一次'],cancelId:0,defaultId:0
      });
      if(result.response!==1)return false;
    }
    await shell.openExternal(url.href);return true;
  },
  ensureTrusted,parent:()=>windowRef,brandWindow,preferences:()=>appState,toolsBusy:()=>toolOperations.size>0,version:workshopVersion,closeTab:closeWebsite,
  api:(route,options)=>{requireAccount();return requestApi(route,{...options,token:authSession.token})},
  async selectRelease(version){
    requireAccount();
    if(typeof version!=='string'||!/^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-先行版[1-9]\d{0,2})?$/.test(version))throw Error('版本格式有误。');
    if(updatePrompt)throw Error('请先处理当前安装。');
    if(selectedVersion!==version){selectedVersion=version;appUpdater=null;updateTabs.clear()}
    const updater=getAppUpdater(), result=await updater.check(true);
    if(updater!==appUpdater)throw Error('版本选择已变化。');
    if(result.status==='error')throw Error(result.message);
    const candidate=updater.candidate('CS2人机工坊-Setup-'+version+'.exe');
    if(candidate && appState?.downloadDirectory && isInstalledForUpdate()){
      const file=path.join(appState.downloadDirectory,candidate.fileName);
      const stat=await fs.lstat(file).catch(()=>null);
      if(stat?.isFile()&&stat.size===candidate.size&&updater===appUpdater)
        await updater.accept(file,candidate,false);
    }
    if(updater!==appUpdater)throw Error('版本选择已变化。');
    return updater.snapshot();
  }
});
const updateWorkspace = () => path.join(app.getPath('userData'), 'app-updates');
function isInstalledForUpdate() {
  const executable = app.getPath('exe');
  return process.platform === 'win32' && app.isPackaged && path.basename(executable) === 'CS2人机工坊.exe' &&
    fsSync.existsSync(path.join(path.dirname(executable), 'Uninstall.exe'));
}
function signedOutUpdate() {
  return { name: app.getName(), version: workshopVersion(), githubUrl: 'https://github.com/YuGeYu/CS2-Bot-Workshop', latest: null, status: 'idle', message: '登录后可检查应用更新。', canInstall: false };
}
function resetAccountRuntime() {
  desk.closeAll();selectedVersion='';
  ++sessionEpoch;
  accountRequests.abort();
  accountRequests = new AbortController();
  authSession = null;
  generatedCredentials = null;
  updateTabs.clear();
  appUpdater = null;
  closePlayerTools();
  windowRef?.webContents.send('desktop:app-update-state', signedOutUpdate());
}
function getAppUpdater() {
  if (appUpdater) return appUpdater;
  const epoch = sessionEpoch, signal = accountRequests.signal;
  const choice=selectedVersion;
  const allowed = () => hasAccount() && sessionEpoch === epoch && choice===selectedVersion;
  return appUpdater = createAppUpdater({
    name: app.getName(), version: workshopVersion(), chosen:selectedVersion, directory: updateWorkspace(),
    fetch: (url, options) => {
      if (!allowed()) throw new Error('登录后可检查应用更新。');
      return net.fetch(url, { ...options, signal: AbortSignal.any([options.signal, signal]) });
    },
    supported: () => allowed() && isInstalledForUpdate(),
    publish: state => { if (allowed()){ windowRef?.webContents.send('desktop:app-update-state', state);desk.broadcast({type:'update',state}); } },
    onReady: async () => {
      if (!allowed()) return;
      if (!windowRef?.isVisible() || !isInstalledForUpdate()) {
        showDownloadNotification('新版已下载', '可在设置 → 关于中查看安装方式。');
        return;
      }
      await promptAppUpdate();
    },
  });
}
async function promptAppUpdate() {
  if (!hasAccount()) return false;
  if(toolOperations.size){showDownloadNotification('更新已就绪','请在工具操作结束后安装。');return false}
  const epoch = sessionEpoch;
  if (updatePrompt) return updatePrompt;
  const updater = getAppUpdater(), state = updater.snapshot();
  if (!state.canInstall || !windowRef || windowRef.isDestroyed()) return false;
  updatePrompt = (async () => {
    const result = await dialog.showMessageBox(desk.dialogParent(), {
      type: 'question', title: '新版已下载完成', message: `是否现在安装 ${state.latest.version}？`,
      detail: '安装时会关闭CS2人机工坊，完成后自动打开新版。选择稍后，不影响当前使用。',
      buttons: ['确认安装更新', '稍后再说'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (toolOperations.size || !hasAccount() || sessionEpoch !== epoch || result.response !== 0 || updater.snapshot().latest?.version !== state.latest.version) return false;
    return updater.install(async (file, release) => {
      requireAccount(); checkSessionEpoch(epoch);
      await launchUpdate({ file, release, executable: app.getPath('exe'), workspace: updateWorkspace(), profile:app.commandLine.hasSwitch('user-data-dir') ? app.getPath('userData') : '' });
      quitting = true;
      app.quit();
    }, state.latest.version);
  })().finally(() => { updatePrompt = null; });
  return updatePrompt;
}
const closePlayerTools = require('./player-tools-main.cjs').registerPlayerTools({ ensureTrusted, requestApi, brandWindow, getToken: () => hasAccount() ? authSession.token : null, getParent: () => windowRef, openWebsiteTab: requestWebsiteTab });
let appState;
let appStatePromise;
let appStateWriteQueue = Promise.resolve();
let apiBaseUrl = '';
let linkSwiftValues = {};
let linkSwiftValuesPromise;
const toolLauncher = require('./tool-launcher.cjs').createToolLauncher();
const toolOperations = new Set();
function handleToolOperation(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    ensureTrusted(event);
    const resource = channel.startsWith('xcmusic:') ? 'xcmusic' : channel.startsWith('bilidesk:') ? 'bilidesk' : channel.startsWith('demo:gui-') ? 'demo-gui' : channel.startsWith('wukong:') ? 'wukong' : 'cs2';
    if (toolOperations.has(resource)) throw new Error('相关工具正在启动、安装或卸载，请等待当前操作完成。');
    toolOperations.add(resource);
    try { return await handler(event, ...args); } finally { toolOperations.delete(resource); }
  });
}
const linkSwiftRequests = new Map();
let resourceStore;
function getResourceStore() {
  if (!resourceStore) resourceStore = require('./resource-store.cjs').createResourceStore({
    cache: path.join(app.getPath('userData'), 'resource-packages'),
    resources: require('./external-resources.json'),
    chooseFile: async resource => {
      const result = await dialog.showOpenDialog(windowRef, { title: '选择从夸克下载的 ' + resource.fileName, properties: ['openFile'], filters: [{ name: resource.fileName, extensions: ['zip'] }] });
      return result.canceled ? null : result.filePaths[0];
    },
  });
  return resourceStore;
}
handleToolOperation('resources:download', async (event, id) => {
  ensureTrusted(event);
  const resource = getResourceStore().get(id);
  const url = new URL(resource.quarkUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'pan.quark.cn') throw new Error('资源分享地址无效。');
  return requestWebsiteTab(url.href, '资源包 · ' + resource.fileName);
});
// Web links belong to the app tab strip, never the operating-system browser.
// The renderer still runs the normal navigation/confirmation policy before loading.
function requestWebsiteTab(value, title = '') {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('网页地址无效。');
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持不含账号密码的网页地址。');
  if (!windowRef || windowRef.isDestroyed() || windowRef.webContents.isDestroyed()) throw new Error('工坊窗口尚未就绪，请稍后再试。');
  return desk.route({type:'link',url:url.href});
}

function ensureBrowser(event){
  ensureTrusted(event);
  if(event.sender!==desk.browser()?.webContents)throw Error('网页只能在工坊浏览器中打开。');
}
let xcMusicManager;
function getXCMusicManager() {
  if (!xcMusicManager) {
    const testing = process.env.RAIN_ALLEY_TEST_MODE === '1';
    const local = process.env.LOCALAPPDATA || app.getPath('appData');
    xcMusicManager = require('./xcmusic-manager.cjs').createManager({
      root: testing ? path.join(app.getPath('userData'), 'tools', 'XCMusic') : path.join(local, 'RainAlleyTools', 'XCMusic'),
      assets: path.join(__dirname, '..', 'assets', 'clients'),
      manifest: require('./xcmusic-payload-manifest.json'),
      archiveProvider: () => getResourceStore().acquire('xcmusic'),
      defaultProfile: path.join(app.getPath('appData'), 'xc-music'),
      profile: testing ? path.join(app.getPath('userData'), 'xcmusic-preview-profile') : null,
    });
  }
  return xcMusicManager;
}
for (const operation of ['status', 'install', 'launch', 'uninstall']) {
  handleToolOperation('xcmusic:' + operation, async event => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('仅主页面可管理客户端。');
    return getXCMusicManager()[operation]();
  });
}
let biliDeskManager;
function getBiliDeskManager() {
  if (!biliDeskManager) {
    const testing = process.env.RAIN_ALLEY_TEST_MODE === '1';
    const local = process.env.LOCALAPPDATA || app.getPath('appData');
    biliDeskManager = require('./bilidesk-manager.cjs').createManager({
      root: testing ? path.join(app.getPath('userData'), 'tools', 'BiliDesk') : path.join(local, 'RainAlleyTools', 'BiliDesk'),
      assets: path.join(__dirname, '..', 'assets', 'clients'),
      manifest: require('./bilidesk-payload-manifest.json'),
      archiveProvider: () => getResourceStore().acquire('bilidesk'),
      defaultProfile: path.join(local, 'BiliDesk'),
      profile: testing ? path.join(app.getPath('userData'), 'bilidesk-preview-profile') : null,
    });
  }
  return biliDeskManager;
}
for (const operation of ['status', 'install', 'launch', 'uninstall']) {
  handleToolOperation('bilidesk:' + operation, async event => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('仅主页面可管理客户端。');
    return getBiliDeskManager()[operation]();
  });
}
handleToolOperation('bilidesk:folder', async () => {
  const manager = getBiliDeskManager();
  if (!(await manager.status()).installed) throw new Error('请先安装客户端。');
  const error = await shell.openPath(manager.directory); if (error) throw new Error(error);
  return true;
});
handleToolOperation('bilidesk:source', async () => {
  const manager = getBiliDeskManager(); await manager.status();
  const target = path.join(manager.root, '开源与许可'); await fs.mkdir(target, { recursive: true });
  if ((await fs.lstat(target)).isSymbolicLink()) throw new Error('源码导出目录包含链接，已停止操作。');
  for (const name of ['BiliDesk-1.6.2-source.zip', 'BiliDesk-LICENSE.txt', 'BiliDesk-NOTICES.txt']) {
    const destination = path.join(target, name);
    if (!fsSync.existsSync(destination)) await fs.copyFile(path.join(__dirname, '..', 'assets', 'clients', name), destination, fsSync.constants.COPYFILE_EXCL);
  }
  const error = await shell.openPath(target); if (error) throw new Error(error); return true;
});
handleToolOperation('xcmusic:folder', async () => {
  const manager = getXCMusicManager();
  if (!(await manager.status()).installed) throw new Error('请先安装客户端。');
  const error = await shell.openPath(manager.directory); if (error) throw new Error(error);
  return true;
});
handleToolOperation('xcmusic:source', async () => {
  // Export from asar to a normal path before opening Explorer.
  const manager = getXCMusicManager(); await manager.status();
  const target = path.join(manager.root, '开源与许可'); await fs.mkdir(target, { recursive: true });
  if ((await fs.lstat(target)).isSymbolicLink()) throw new Error('源码导出目录包含链接，已停止操作。');
  for (const name of ['XCMusic-0.3.1-source.zip', 'XCMusic-LICENSE.txt', 'XCMusic-NOTICES.txt']) {
    const destination = path.join(target, name);
    if (!fsSync.existsSync(destination)) await fs.copyFile(path.join(__dirname, '..', 'assets', 'clients', name), destination, fsSync.constants.COPYFILE_EXCL);
  }
  const error = await shell.openPath(target); if (error) throw new Error(error); return true;
});
const linkSwiftContents = new Map();
const linkSwiftAuthWindows = new Set();
const linkSwiftWanted = new Set();
const linkSwiftEpoch = new Map();
const linkSwiftVersions = new Map();
const linkSwiftOperations = new Map();
const linkSwiftInjections = new Map();
const linkSwiftAuthOwners = new Map();
let webExtensionServices;
function getWebExtensionServices() {
  if (!webExtensionServices) {
    const store = webExtensions().createExtensionStore({ file: path.join(app.getPath('userData'), 'web-extensions.json'), confirm: async script => {
      const result = await dialog.showMessageBox(windowRef, { type:'warning', title:'启用自定义网页扩展？', message:script.name, detail:'适用网站：\n'+script.matches.join('\n')+'\n\n扩展可读取、修改这些网页的内容。JavaScript 也可能导致网页卡顿，请只使用你信任的源码。扩展无 Node、文件系统或工坊账号接口；启停或修改会重新加载受影响网页，请先保存网页草稿。', buttons:['取消','信任源码并启用'], defaultId:0, cancelId:0, noLink:true });
      return result.response === 1;
    } });
    const runtime = webExtensions().createExtensionRuntime({ store, views:() => websiteViews.values(), allowed:value => { try { return siteAllowed(new URL(value)); } catch { return false; } }, beforeReload:invalidateWebDocument });
    webExtensionServices = {store,runtime};
  }
  return webExtensionServices;
}
function linkSwiftState(contents) {
  let url;try { url = contents && !contents.isDestroyed() ? new URL(contents.getURL()) : null; } catch { url = null; }
  const provider = url && providerFor(url);
  return { enabled:Boolean(contents && linkSwiftWanted.has(contents.id)), active:linkSwiftEnabledFor(contents), supported:Boolean(url?.protocol==='https:' && provider && isSharePageUrl(url)), provider:provider?.name || '' };
}
function invalidateWebDocument(contents) {
  linkSwiftEpoch.set(contents.id,(linkSwiftEpoch.get(contents.id)||0)+1);
  abortLinkSwiftRequests(contents);
  webExtensionServices?.runtime.navigation(contents);
}
function closeLinkSwiftAuthorizations(contents) {
  for (const auth of [...linkSwiftAuthWindows]) if (linkSwiftAuthOwners.get(auth)===contents.id && !auth.isDestroyed()) auth.close();
}
function setLinkSwiftEnabled(tabId, enabled) {
  if (typeof enabled!=='boolean') return Promise.reject(new Error('助手开关值无效。'));
  const contents=websiteViews.get(tabId || activeWebsiteId)?.webContents;
  if (!contents || contents.isDestroyed()) return Promise.reject(new Error('请先打开网页标签。'));
  const version=(linkSwiftVersions.get(contents.id)||0)+1;linkSwiftVersions.set(contents.id,version);
  const wasEnabled=linkSwiftWanted.has(contents.id)||linkSwiftEnabledFor(contents)||linkSwiftOperations.has(contents.id);
  if (!enabled) { linkSwiftWanted.delete(contents.id);invalidateWebDocument(contents);closeLinkSwiftAuthorizations(contents); }
  const previous=linkSwiftOperations.get(contents.id)||Promise.resolve();
  const next=previous.catch(()=>{}).then(async()=>{
    if (contents.isDestroyed()) throw new Error('网页标签已关闭。');
    if (linkSwiftVersions.get(contents.id)!==version) return {...linkSwiftState(contents),reloaded:false};
    if (!enabled) { if(wasEnabled) contents.reload();return {...linkSwiftState(contents),reloaded:wasEnabled}; }
    const state=linkSwiftState(contents);if(!state.supported) throw new Error('LinkSwift 仅适用于受支持的 HTTPS 网盘页面；其他网页可以使用自定义扩展。');
    linkSwiftWanted.add(contents.id);
    try { const result=await injectLinkSwiftInto(contents,providerFor(new URL(contents.getURL())));return {...result,...linkSwiftState(contents),reloaded:false}; }
    catch(error) { if(linkSwiftVersions.get(contents.id)===version){linkSwiftWanted.delete(contents.id);invalidateWebDocument(contents);if(!contents.isDestroyed())contents.reload();}throw error; }
  });
  linkSwiftOperations.set(contents.id,next);
  next.finally(()=>{if(linkSwiftOperations.get(contents.id)===next)linkSwiftOperations.delete(contents.id);}).catch(()=>{});
  return next;
}
ipcMain.handle('extensions:state', async (event,tabId) => {
  ensureBrowser(event);const contents=websiteViews.get(typeof tabId==='string'?tabId:activeWebsiteId)?.webContents;
  return {tabId:tabId || '',url:contents&&!contents.isDestroyed()?contents.getURL():'',linkSwift:linkSwiftState(contents),scripts:await getWebExtensionServices().runtime.state(contents)};
});
ipcMain.handle('extensions:linkswift-status', (event,tabId) => {ensureBrowser(event);return linkSwiftState(websiteViews.get(tabId || activeWebsiteId)?.webContents);});
ipcMain.handle('extensions:linkswift', (event,tabId,enabled) => {ensureBrowser(event);return setLinkSwiftEnabled(tabId,enabled);});
ipcMain.handle('extensions:save', async (event,input) => {ensureBrowser(event);const {store,runtime}=getWebExtensionServices();return runtime.reloadChanged(await store.save(input));});
ipcMain.handle('extensions:enable', async (event,id,enabled) => {ensureBrowser(event);const {store,runtime}=getWebExtensionServices();return runtime.reloadChanged(await store.setEnabled(id,enabled));});
ipcMain.handle('extensions:delete', async (event,id) => {ensureBrowser(event);const {store,runtime}=getWebExtensionServices();return runtime.reloadChanged(await store.remove(id));});
ipcMain.handle('extensions:import', async event => {
  ensureBrowser(event);const result=await dialog.showOpenDialog(desk.browser(),{title:'导入网页用户脚本或样式',properties:['openFile'],filters:[{name:'网页扩展（JavaScript / CSS）',extensions:['js','css']}]});
  if(result.canceled)return null;const file=result.filePaths[0],stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>webExtensions().LIMITS.js+webExtensions().LIMITS.css)throw new Error('请选择不超过 160 KiB 的普通 JS/CSS 文本文件。');
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await fs.readFile(file));}catch{throw new Error('文件不是有效的 UTF-8 文本，请转换编码后再试。');}
  return webExtensions().importExtension(path.basename(file),text);
});

function randomReadable(length, alphabet) {
  let result = '';
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  while (result.length < length) {
    for (const byte of crypto.randomBytes(Math.max(16, length - result.length))) {
      if (byte < limit) result += alphabet[byte % alphabet.length];
      if (result.length === length) break;
    }
  }
  return result;
}

function apiUrl(route) {
  if (!apiBaseUrl) throw new Error('云端服务还没有部署。');
  return new URL(route, apiBaseUrl).toString();
}

async function requestApi(route, { method = 'GET', body, token } = {}) {
  const epoch = sessionEpoch;
  checkSessionEpoch(epoch);
  if (!['/api/login', '/api/register', '/api/session', '/api/logout'].includes(route)) requireAccount();
  let response;
  try {
    // Use Chromium's native resolver/proxy/certificate stack, matching the desktop
    // network path. Node's resolver may be intercepted separately on Windows.
    response = await net.fetch(apiUrl(route), {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.any([AbortSignal.timeout(15_000), accountRequests.signal]),
      redirect: 'error',
    });
  } catch (cause) {
    throw new Error(cause?.name === 'TimeoutError' ? '连接超时，请检查网络后重试。' : '暂时无法连接账号服务，请检查网络后重试。');
  }
  let payload;
  try { payload = await response.json(); } catch { throw new Error('账号服务返回了无法识别的结果。'); }
  checkSessionEpoch(epoch);
  if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : `请求失败（${response.status}）。`);
  return payload;
}

function statePath() {
  return path.join(app.getPath('userData'), 'preferences.json');
}

function linkSwiftValuesPath() {
  return path.join(app.getPath('userData'), 'linkswift-values.enc');
}

async function loadLinkSwiftValues() {
  if (linkSwiftValuesPromise) return linkSwiftValuesPromise;
  linkSwiftValuesPromise = (async () => {
    if (!safeStorage.isEncryptionAvailable()) return linkSwiftValues;
    try {
      const encrypted = await fs.readFile(linkSwiftValuesPath(), 'utf8');
      const parsed = JSON.parse(safeStorage.decryptString(Buffer.from(encrypted, 'base64')));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) linkSwiftValues = parsed;
    } catch { /* first run, unavailable, or damaged encrypted settings use a clean store */ }
    return linkSwiftValues;
  })();
  return linkSwiftValuesPromise;
}

let linkSwiftWriteQueue = Promise.resolve();
function saveLinkSwiftValues() {
  if (!safeStorage.isEncryptionAvailable()) return Promise.resolve(false);
  const next = linkSwiftWriteQueue.then(async () => {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    const encrypted = safeStorage.encryptString(JSON.stringify(linkSwiftValues)).toString('base64');
    const temporary = `${linkSwiftValuesPath()}.${process.pid}.tmp`;
    await fs.writeFile(temporary, encrypted, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporary, linkSwiftValuesPath());
    return true;
  });
  linkSwiftWriteQueue = next.catch(() => {});
  return next;
}

function linkSwiftEnabledFor(contents) {
  return Boolean(contents && linkSwiftContents.get(contents.id) === contents);
}

function abortLinkSwiftRequests(contents = null) {
  const prefix = contents ? `${contents.id}:` : null;
  for (const [key, controller] of linkSwiftRequests) {
    if (prefix && !key.startsWith(prefix)) continue;
    controller.abort();
    linkSwiftRequests.delete(key);
  }
  if (contents) {
    linkSwiftContents.delete(contents.id);
    if (!contents.isDestroyed()) contents.send('site:linkswift-disabled');
    return;
  }
  for (const active of linkSwiftContents.values()) if (!active.isDestroyed()) active.send('site:linkswift-disabled');
  linkSwiftContents.clear();
}

function enableLinkSwiftContents(contents) {
  if (!contents || contents.isDestroyed()) throw new Error('网盘页面已关闭。');
  linkSwiftContents.set(contents.id, contents);
  contents.send('site:linkswift-enabled');
}

function isBaiduAuthenticationUrl(value) {
  try {
    const url = value instanceof URL ? value : new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && (host === 'baidu.com' || host.endsWith('.baidu.com'));
  } catch { return false; }
}

function createLinkSwiftAuthorizationWindow(url, sourceContents) {
  if (!sourceContents || !linkSwiftEnabledFor(sourceContents) || !isLinkSwiftAuthorizeUrl(url)) throw new Error('LinkSwift 授权地址未通过校验。');
  ensureSiteSession();
  const authWindow = new BrowserWindow({
    icon: shellIconPath(),
    parent: desk.browser()||windowRef,
    title: '百度网盘授权 · CS2人机工坊',
    width: 720,
    height: 760,
    minWidth: 540,
    minHeight: 480,
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      partition: 'persist:rain-alley-sites',
      preload: path.join(__dirname, 'site-preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  const contents = authWindow.webContents;
  linkSwiftAuthWindows.add(authWindow);
  linkSwiftAuthOwners.set(authWindow,sourceContents.id);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, nextUrl) => { if (!isBaiduAuthenticationUrl(nextUrl)) event.preventDefault(); });
  contents.on('will-redirect', (event, nextUrl) => { if (!isBaiduAuthenticationUrl(nextUrl)) event.preventDefault(); });
  contents.on('did-start-navigation', (_event, _nextUrl, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) invalidateWebDocument(contents);
  });
  contents.on('did-finish-load', () => {
    let current;
    try { current = new URL(contents.getURL()); } catch { return; }
    if (!isLinkSwiftOAuthPageUrl(current)) return;
    if (!linkSwiftWanted.has(sourceContents.id) || sourceContents.isDestroyed()) return;
    const provider = providerFor(current);
    if (provider?.id !== 'baidu') return;
    injectLinkSwiftInto(contents, provider, { allowOAuthPage: true }).catch(() => {
      desk.browser()?.webContents.send('desktop:linkswift-auth-failed');
    });
  });
  authWindow.on('closed', () => {
    abortLinkSwiftRequests(contents);
    linkSwiftAuthWindows.delete(authWindow);
    linkSwiftAuthOwners.delete(authWindow);linkSwiftEpoch.delete(contents.id);
  });
  authWindow.loadURL(url.toString()).catch(() => {
    if (!authWindow.isDestroyed()) authWindow.close();
  });
  return authWindow;
}

async function loadAppState() {
  if (appState) return appState;
  if (appStatePromise) return appStatePromise;
  appStatePromise = (async () => {
    let saved = {};
    try {
      const value = JSON.parse(await fs.readFile(statePath(), 'utf8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) saved = value;
    } catch { /* first launch or damaged preferences fall back to safe defaults */ }
    const installed = Array.isArray(saved.installedFeatures)
      ? [...new Set(['street-postcard', ...saved.installedFeatures.filter((id) => typeof id === 'string' && id !== 'rain-alley' && /^[a-z0-9-]{2,40}$/.test(id))])]
      : [...DEFAULT_STATE.installedFeatures];
    appState = {
      selectedFeature: typeof saved.selectedFeature === 'string' && saved.selectedFeature !== 'rain-alley' && /^[a-z0-9-]{2,40}$/.test(saved.selectedFeature) ? saved.selectedFeature : DEFAULT_STATE.selectedFeature,
      offlineMode: saved.offlineMode === true,
      installedFeatures: installed,
      muted: typeof saved.muted === 'boolean' ? saved.muted : DEFAULT_STATE.muted,
      lightweight: typeof saved.lightweight === 'boolean' ? saved.lightweight : DEFAULT_STATE.lightweight,
      theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : DEFAULT_STATE.theme,
      autoExpandSearchInput: saved.autoExpandSearchInput !== false,
      favorites: cleanFeatureIds(saved.favorites),
      history: cleanFeatureIds(saved.history).slice(0, 300),
      communityPromptWeek: typeof saved.communityPromptWeek === 'string' && /^\d{4}-W\d{2}$/.test(saved.communityPromptWeek) ? saved.communityPromptWeek : DEFAULT_STATE.communityPromptWeek,
      navigationPolicy: ['allowlist', 'blocklist', 'allow-all', 'deny-all'].includes(saved.navigationPolicy) ? saved.navigationPolicy : DEFAULT_STATE.navigationPolicy,
      // Add newly published catalog sites once; preserve later user removals.
      allowedHosts: cleanHosts([...cleanHosts(saved.catalogSites20261101 ? saved.allowedHosts : [...cleanHosts(saved.allowedHosts, TRUSTED_SITE_HOSTS), ...CATALOG_SITE_HOSTS], TRUSTED_SITE_HOSTS), 'bilibili.com'], TRUSTED_SITE_HOSTS),
      catalogSites20261101: true,
      blockedHosts: cleanHosts(saved.blockedHosts, []),
      allowExternalProtocols: saved.allowExternalProtocols === true,
      allowHttp: saved.allowHttp === true, allowLocalNetwork: saved.allowLocalNetwork === true, allowPopups: saved.allowPopups === true, downloadsEnabled: saved.downloadsEnabled !== false,
      downloadBaseUrl: cleanOptionalHttpsUrl(saved.downloadBaseUrl, DEFAULT_STATE.downloadBaseUrl),
      downloadDirectory: typeof saved.downloadDirectory === 'string' && path.isAbsolute(saved.downloadDirectory) ? saved.downloadDirectory.slice(0, 1000) : '',
      cs2Archive: typeof saved.cs2Archive === 'string' && path.isAbsolute(saved.cs2Archive) ? saved.cs2Archive.slice(0, 1000) : '',
      celebrationAt: Number.isFinite(saved.celebrationAt) ? saved.celebrationAt : 0,
      cs2Directory: typeof saved.cs2Directory === 'string' && path.isAbsolute(saved.cs2Directory) ? saved.cs2Directory.slice(0, 1000) : '',
      mapRotationStrategy: saved.mapRotationStrategy === 'banpick' ? 'banpick' : 'rotation',
      mapRotationDefaultEnabled: saved.mapRotationDefaultEnabled === true,
      mapRotationMaps: cleanMapRotationIds(saved.mapRotationMaps),
      wukongDirectory: typeof saved.wukongDirectory === 'string' && path.isAbsolute(saved.wukongDirectory) ? saved.wukongDirectory.slice(0, 1000) : '',
      allowedPermissions: cleanPermissions(saved.allowedPermissions), closeToTray: saved.closeToTray !== false,
      webBookmarks: cleanWebBookmarks(saved.webBookmarks),
    };
    return appState;
  })();
  return appStatePromise;
}

function saveAppState(input) {
  const next = appStateWriteQueue.then(() => writeAppState(input));
  appStateWriteQueue = next.catch(() => {});
  return next;
}

async function writeAppState(input) {
  const previous = await loadAppState();
  if (!input || typeof input !== 'object' || Array.isArray(input)) return previous;
  const next = {
    catalogSites20261101: true,
    offlineMode: typeof input.offlineMode === 'boolean' ? input.offlineMode : previous.offlineMode,
    selectedFeature: typeof input.selectedFeature === 'string' && /^[a-z0-9-]{2,40}$/.test(input.selectedFeature) ? input.selectedFeature : previous.selectedFeature,
    installedFeatures: Array.isArray(input.installedFeatures)
      ? [...new Set(['street-postcard', ...input.installedFeatures.filter((id) => typeof id === 'string' && /^[a-z0-9-]{2,40}$/.test(id))])]
      : previous.installedFeatures,
    muted: typeof input.muted === 'boolean' ? input.muted : previous.muted,
    lightweight: typeof input.lightweight === 'boolean' ? input.lightweight : previous.lightweight,
    theme: input.theme === 'light' || input.theme === 'dark' ? input.theme : previous.theme,
    autoExpandSearchInput: typeof input.autoExpandSearchInput === 'boolean' ? input.autoExpandSearchInput : previous.autoExpandSearchInput,
    favorites: Array.isArray(input.favorites) ? cleanFeatureIds(input.favorites) : previous.favorites,
    history: Array.isArray(input.history) ? cleanFeatureIds(input.history).slice(0, 300) : previous.history,
    communityPromptWeek: typeof input.communityPromptWeek === 'string' && /^\d{4}-W\d{2}$/.test(input.communityPromptWeek) ? input.communityPromptWeek : previous.communityPromptWeek,
    navigationPolicy: ['allowlist', 'blocklist', 'allow-all', 'deny-all'].includes(input.navigationPolicy) ? input.navigationPolicy : previous.navigationPolicy,
    allowedHosts: Array.isArray(input.allowedHosts) ? cleanHosts(input.allowedHosts, []) : previous.allowedHosts,
    blockedHosts: Array.isArray(input.blockedHosts) ? cleanHosts(input.blockedHosts, []) : previous.blockedHosts,
    allowHttp: typeof input.allowHttp === 'boolean' ? input.allowHttp : previous.allowHttp,
    allowLocalNetwork: typeof input.allowLocalNetwork === 'boolean' ? input.allowLocalNetwork : previous.allowLocalNetwork,
    allowPopups: typeof input.allowPopups === 'boolean' ? input.allowPopups : previous.allowPopups,
    allowExternalProtocols: typeof input.allowExternalProtocols === 'boolean' ? input.allowExternalProtocols : previous.allowExternalProtocols,
    downloadsEnabled: typeof input.downloadsEnabled === 'boolean' ? input.downloadsEnabled : previous.downloadsEnabled,
    downloadBaseUrl: typeof input.downloadBaseUrl === 'string' ? cleanOptionalHttpsUrl(input.downloadBaseUrl, previous.downloadBaseUrl) : previous.downloadBaseUrl,
    downloadDirectory: typeof input.downloadDirectory === 'string' && path.isAbsolute(input.downloadDirectory) ? input.downloadDirectory.slice(0, 1000) : previous.downloadDirectory,
    cs2Archive: input.cs2Archive === '' ? '' : typeof input.cs2Archive === 'string' && path.isAbsolute(input.cs2Archive) ? input.cs2Archive.slice(0, 1000) : previous.cs2Archive,
    celebrationAt: Number.isFinite(input.celebrationAt) ? Math.max(previous.celebrationAt || 0, input.celebrationAt) : previous.celebrationAt,
    cs2Directory: typeof input.cs2Directory === 'string' && path.isAbsolute(input.cs2Directory) ? input.cs2Directory.slice(0, 1000) : previous.cs2Directory,
    mapRotationStrategy: ['banpick', 'rotation'].includes(input.mapRotationStrategy) ? input.mapRotationStrategy : previous.mapRotationStrategy,
    mapRotationDefaultEnabled: typeof input.mapRotationDefaultEnabled === 'boolean' ? input.mapRotationDefaultEnabled : previous.mapRotationDefaultEnabled,
    mapRotationMaps: Array.isArray(input.mapRotationMaps) ? cleanMapRotationIds(input.mapRotationMaps) : previous.mapRotationMaps,
    wukongDirectory: typeof input.wukongDirectory === 'string' && path.isAbsolute(input.wukongDirectory) ? input.wukongDirectory.slice(0, 1000) : previous.wukongDirectory,
    allowedPermissions: Array.isArray(input.allowedPermissions) ? cleanPermissions(input.allowedPermissions) : previous.allowedPermissions,
    closeToTray: typeof input.closeToTray === 'boolean' ? input.closeToTray : previous.closeToTray,
    webBookmarks: Array.isArray(input.webBookmarks) ? cleanWebBookmarks(input.webBookmarks) : previous.webBookmarks,
  };
  await fs.mkdir(path.dirname(statePath()), { recursive: true });
  const temporary = `${statePath()}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporary, statePath());
  appState = next;
  return next;
}

function cleanFeatureIds(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((id) => typeof id === 'string' && /^[a-z0-9-]{2,40}$/.test(id)).slice(0, 600))];
}

function cleanHosts(values, fallback = []) {
  if (!Array.isArray(values)) return [...fallback];
  return [...new Set(values.map((host) => typeof host === 'string' ? host.trim().toLowerCase().replace(/^\.+|\.+$/g, '') : '')
    .filter((host) => host.length <= 253 && /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)).slice(0, 300))];
}

function cleanWebBookmarks(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const result = [];
  for (const item of values.slice(0, 300)) {
    if (!item || typeof item !== 'object' || typeof item.url !== 'string' || item.url.length > 1200) continue;
    let url;
    try { url = new URL(item.url); } catch { continue; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || isPrivateNetworkHost(url.hostname)) continue;
    const normalized = url.toString();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
    const hostname = url.hostname.toLowerCase();
    const createdAt = Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now();
    const lastUsedAt = Number.isFinite(Number(item.lastUsedAt)) ? Number(item.lastUsedAt) : createdAt;
    result.push({ url: normalized, hostname, title: title || hostname, createdAt, lastUsedAt });
  }
  return result.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

function cleanPermissions(values) {
  const allowed = new Set(['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal']);
  return Array.isArray(values) ? [...new Set(values.filter((item) => allowed.has(item)))] : [];
}

function cleanOptionalHttpsUrl(value, fallback) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString().slice(0, 600) : fallback;
  } catch { return fallback; }
}

function siteAllowed(url, current = appState || DEFAULT_STATE) {
  if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && current.allowHttp)) || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!current.allowLocalNetwork && isPrivateNetworkHost(host)) return false;
  if (current.blockedHosts.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) return false;
  if (current.navigationPolicy === 'deny-all') return false;
  if (current.navigationPolicy === 'allow-all') return true;
  if (current.navigationPolicy === 'blocklist') return true;
  if (host === 'bilibili.com' || host.endsWith('.bilibili.com')) return current.allowedHosts.includes('bilibili.com');
  return current.allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

async function persistSession(username, token, expiresAt, role = 'player', epoch = sessionEpoch) {
  let encryptedToken;
  if (safeStorage.isEncryptionAvailable()) encryptedToken = safeStorage.encryptString(token).toString('base64');
  const current = await loadAppState();
  checkSessionEpoch(epoch);
  const data = {
    username,
    expiresAt,
    ...(encryptedToken ? { encryptedToken } : {}),
  };
  // This small commit is synchronous so the mode switch cannot interleave with it.
  fsSync.mkdirSync(app.getPath('userData'), { recursive: true });
  const temporary = path.join(app.getPath('userData'), `session.${process.pid}.tmp`);
  fsSync.writeFileSync(temporary, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  fsSync.renameSync(temporary, path.join(app.getPath('userData'), 'session.json'));
  authSession = { username, token, expiresAt, role };
  if (process.env.RAIN_ALLEY_TEST_MODE !== '1') setTimeout(() => { if (epoch === sessionEpoch) void checkForAccountUpdate(); }, 300).unref();
  return { username, role, installedFeatures: [...current.installedFeatures], preferences: visiblePreferences(current) };
}

async function readPersistedSession() {
  try {
    const saved = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'session.json'), 'utf8'));
    if (!saved?.username || !saved?.encryptedToken || !safeStorage.isEncryptionAvailable()) return null;
    const token = safeStorage.decryptString(Buffer.from(saved.encryptedToken, 'base64'));
    return { username: saved.username, token, expiresAt: saved.expiresAt };
  } catch { return null; }
}

async function clearPersistedSession() {
  resetAccountRuntime();
  try { await fs.unlink(path.join(app.getPath('userData'), 'session.json')); } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
}

function ensureTrusted(event) {
  if (!windowRef || (event.sender !== windowRef.webContents && !desk.isChild(event.sender)) || event.senderFrame!==event.sender.mainFrame || !/^rainalley:\/\/app\/index\.html(?:[?#]|$)/.test(event.senderFrame.url)) throw new Error('不允许的桌面调用。');
}

let generatedCredentials = null;
async function registerCustomAccount(input) {
  const username = typeof input?.username === 'string' ? input.username.trim() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  if (!/^[A-Za-z0-9_-]{4,24}$/.test(username) || username.toLowerCase() === '__deleted__') throw new Error('账号需为 4–24 位字母、数字、下划线或短横线。');
  if (password.length < 12 || password.length > 128) throw new Error('密码长度需为 12–128 位。');
  const response = await requestApi('/api/register', { method: 'POST', body: { username, password } });
  generatedCredentials = null;
  return persistSession(response.account.username, response.session.token, response.session.expiresAt, response.account.role);
}
async function createAccount() {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const username = `YX${randomReadable(8, USERNAME_ALPHABET)}`;
    const password = randomReadable(20, PASSWORD_ALPHABET);
    try {
      const response = await requestApi('/api/register', { method: 'POST', body: { username, password } });
      const profile = await persistSession(response.account.username, response.session.token, response.session.expiresAt, response.account.role);
      generatedCredentials = { username: response.account.username, password };
      return { username: response.account.username, password, profile };
    } catch (cause) {
      if (attempt < 5 && /已被使用/u.test(cause.message)) continue;
      throw cause;
    }
  }
  throw new Error('暂时无法生成新账号，请稍后重试。');
}

async function updateAccount(input) {
  if (!authSession?.token) throw new Error('登录后才能修改账号资料。');
  const response = await requestApi('/api/account', {
    method: 'PUT',
    body: {
      currentPassword: typeof input?.currentPassword === 'string' ? input.currentPassword : '',
      ...(typeof input?.newUsername === 'string' ? { newUsername: input.newUsername.trim() } : {}),
      ...(typeof input?.newPassword === 'string' && input.newPassword ? { newPassword: input.newPassword } : {}),
    },
    token: authSession.token,
  });
  const priorUser=authSession.username;
  await persistSession(response.account.username, authSession.token, response.session?.expiresAt || authSession.expiresAt, response.account.role);
  let recoveryWarning = '';
  desk.broadcast({type:'identity',prior:priorUser,username:response.account.username,role:response.account.role});
  if (response.account.role === 'root') {
    try { await developerVault.write({ username: response.account.username, password: input.newPassword || input.currentPassword }); }
    catch { recoveryWarning = '账号已修改，但本机恢复凭据未更新，请记住新账号和密码。'; }
  }
  return { username: response.account.username, role: response.account.role, recoveryWarning };
}

function getCredentialFolder() {
  return path.join(app.getPath('pictures'), 'CS2人机工坊');
}

async function saveCredentialImage(dataUrl, username) {
  if (typeof dataUrl !== 'string' || dataUrl.length > 2_500_000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    throw new Error('账号图片格式无效，请重新生成。');
  }
  const safeName = typeof username === 'string' && /^YX[A-Za-z0-9]{8}$/.test(username) ? username : 'account';
  const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  if (data.length < 256 || data.length > 1_750_000 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('无法保存账号图片，请重新生成。');
  }
  const folder = getCredentialFolder();
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, `${safeName}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
  await fs.writeFile(file, data, { flag: 'wx', mode: 0o600 });
  return { path: file };
}

function normalizeSiteUrl(value, { allowUnsafeProtocol = false } = {}) {
  if (typeof value !== 'string' || value.length > 600) throw new Error('这个站点尚未开放。');
  let url;
  try { url = new URL(value); } catch { throw new Error('站点地址无效。'); }
  if (isPrivateNetworkHost(url.hostname) && !appState?.allowLocalNetwork) throw new Error('本机、局域网及内部网络地址默认关闭。请先在设置里开启局域网访问。');
  if (!siteAllowed(url) && !allowUnsafeProtocol) throw new Error('这个站点暂时不在允许范围内。请检查站点权限，或确认后加入许可列表。');
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持普通 HTTP 或 HTTPS 网页，不支持本地文件和其他协议。');
  if (url.protocol === 'http:' && !appState?.allowHttp && !allowUnsafeProtocol) throw new Error('HTTP 明文站点默认已关闭，请先在设置里启用并确认风险。');
  return url;
}

function exitWebsiteFullscreen() {
  if (!fullscreenWebsiteId) return;
  const id = fullscreenWebsiteId;
  fullscreenWebsiteId = '';
  const view = websiteViews.get(id);
  if (view && !view.webContents.isDestroyed()) {
    view.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(() => {});
    const bounds = normalWebsiteBounds.get(id);
    if (bounds) view.setBounds(bounds);
  }
  const host=desk.owner(id);
  if (host && !host.isDestroyed()) {
    host.setFullScreen(false);
    host.webContents.send('desktop:site-fullscreen-exited');
  }
}
function fitFullscreenWebsite() {
  const view = websiteViews.get(fullscreenWebsiteId);
  if (!view || !windowRef || view.webContents.isDestroyed()) return;
  const [width, height] = desk.owner(fullscreenWebsiteId).getContentSize();
  view.setBounds({ x: 0, y: 0, width, height });
}
function hideWebsiteViews(visibleId = '',host=desk.owner(visibleId)) {
  if (fullscreenWebsiteId && desk.owner(fullscreenWebsiteId)===host && fullscreenWebsiteId !== visibleId) exitWebsiteFullscreen();
  for (const [id, view] of websiteViews) {
    if(desk.owner(id)!==host)continue;
    if (!view.webContents.isDestroyed()) view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    if (id === visibleId) websiteView = view;
  }
  if (!visibleId) websiteView = null;
}
function websiteBounds(input, tabId = activeWebsiteId, host=windowRef) {
  if (!windowRef || !input || typeof input !== 'object') return false;
  const values = ['x', 'y', 'width', 'height'].map((key) => Number(input[key]));
  if (!values.every(Number.isFinite)) return false;
  const view = typeof tabId === 'string' ? websiteViews.get(tabId) : null;
  if (!view || view.webContents.isDestroyed()) { hideWebsiteViews("",host); return true; }
  const [x, y, width, height] = values;
  // Renderer resize reports must not shrink a native fullscreen player.
  if (fullscreenWebsiteId === tabId && width > 0 && height > 0) { fitFullscreenWebsite(); return true; }
  if (fullscreenWebsiteId === tabId) exitWebsiteFullscreen();
  hideWebsiteViews(tabId);
  if (width < 1 || height < 1) return true;
  const [contentWidth, contentHeight] = host.getContentSize();
  const left = Math.max(0, Math.min(contentWidth - 1, Math.round(x)));
  const top = Math.max(0, Math.min(contentHeight - 1, Math.round(y)));
  view.setBounds({ x: left, y: top, width: Math.max(1, Math.min(contentWidth - left, Math.round(width))), height: Math.max(1, Math.min(contentHeight - top, Math.round(height))) });
  normalWebsiteBounds.set(tabId, view.getBounds());
  return true;
}
function activateWebsiteTab(tabId) {
  if (!websiteTabIds.has(tabId)) return null;
  const view = websiteViews.get(tabId);
  activeWebsiteId = tabId;
  hideWebsiteViews(tabId);
  if (!view || view.webContents.isDestroyed()) return { id: tabId, url: '', title: '新标签页', canGoBack: false, canGoForward: false };
  const history = view.webContents.navigationHistory;
  const currentUrl = view.webContents.getURL();
  let fallbackTitle = '新标签页';
  try { fallbackTitle = new URL(currentUrl).hostname || fallbackTitle; } catch { /* an empty new tab has no URL yet */ }
  return { id: tabId, url: currentUrl, title: view.webContents.getTitle() || fallbackTitle, canGoBack: history.canGoBack(), canGoForward: history.canGoForward(), loading: contentsLoading(view.webContents) };
}

function contentsLoading(contents) {
  try { return contents.isLoading(); } catch { return false; }
}
function createWebsiteView(tabId) {
  ensureSiteSession();
  const view = new WebContentsView({
    webPreferences: {
      partition: 'persist:rain-alley-sites',
      preload: path.join(__dirname, 'site-preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  const contents = view.webContents;
  contents.on('enter-html-full-screen', () => {
    if (tabId !== activeWebsiteId || view.getBounds().width < 1) {
      contents.executeJavaScript('document.exitFullscreen()').catch(() => {});
      return;
    }
    normalWebsiteBounds.set(tabId, view.getBounds());
    fullscreenWebsiteId = tabId;
    desk.owner(tabId).setFullScreen(true);
    fitFullscreenWebsite();
    contents.focus();
  });
  contents.on('leave-html-full-screen', () => { if (fullscreenWebsiteId === tabId) exitWebsiteFullscreen(); });
  contents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && fullscreenWebsiteId === tabId) exitWebsiteFullscreen();
  });
  const notify = (channel, detail = {}) => {
    const host=desk.owners.get(tabId);
    if(host&&!host.isDestroyed())host.webContents.send(channel,{tabId,...detail});
  };
  desk.owner(tabId).contentView.addChildView(view);
  websiteTabIds.add(tabId);
  websiteViews.set(tabId, view);
  view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  contents.setWindowOpenHandler(({ url: nextUrl }) => {
    let safe;
    try { safe = new URL(nextUrl); } catch { notify('desktop:site-blocked', { url: nextUrl }); return { action: 'deny' }; }
    const current = (() => { try { return new URL(contents.getURL()); } catch { return null; } })();
    if (linkSwiftEnabledFor(contents) && providerFor(current)?.id === 'baidu' && isLinkSwiftAuthorizeUrl(safe)) {
      try { createLinkSwiftAuthorizationWindow(safe, contents); } catch { notify('desktop:linkswift-auth-failed'); }
      return { action: 'deny' };
    }
    if (!siteAllowed(safe) || !appState.allowPopups) notify('desktop:site-navigation-requested', { url: safe.toString(), host: safe.hostname });
    else contents.loadURL(safe.toString());
    return { action: 'deny' };
  });
  contents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isInPlace || !isMainFrame) return;
    if (fullscreenWebsiteId === tabId) exitWebsiteFullscreen();
    invalidateWebDocument(contents);
  });
  contents.on('will-navigate', (event, nextUrl) => {
    let url;
    try { url = new URL(nextUrl); } catch { event.preventDefault(); notify('desktop:site-blocked', { url: nextUrl }); return; }
    if (!siteAllowed(url)) { event.preventDefault(); notify('desktop:site-navigation-requested', { url: url.toString(), host: url.hostname }); }
  });
  contents.on('will-redirect', (event, nextUrl) => {
    let url;
    try { url = new URL(nextUrl); } catch { event.preventDefault(); notify('desktop:site-blocked', { url: nextUrl }); return; }
    if (!siteAllowed(url)) { event.preventDefault(); notify('desktop:site-navigation-requested', { url: url.toString(), host: url.hostname }); }
  });
  const reportNavigation = (nextUrl) => {
    const history = contents.navigationHistory;
    notify('desktop:site-navigated', { url: nextUrl, canGoBack: history.canGoBack(), canGoForward: history.canGoForward() });
  };
  contents.on('did-navigate', (_event, nextUrl) => reportNavigation(nextUrl));
  contents.on('did-navigate-in-page', (_event, nextUrl) => reportNavigation(nextUrl));
  contents.on('did-fail-load', (_event, code, description) => { if (code !== -3) notify('desktop:site-failed', { description: description || '检查网络后可重新载入，或者返回功能目录。' }); });
  contents.on('did-finish-load', () => {
    notify('desktop:site-loaded');
    notify('desktop:site-title', { url: contents.getURL(), title: contents.getTitle() });
    if (linkSwiftWanted.has(contents.id) && linkSwiftState(contents).supported) void injectLinkSwiftInto(contents,providerFor(new URL(contents.getURL()))).catch(()=>{});
    void getWebExtensionServices().runtime.apply(contents).catch(()=>{});
  });
  contents.on('page-title-updated', (_event, title) => notify('desktop:site-title', { url: contents.getURL(), title }));
  contents.once('destroyed', () => {
    if (fullscreenWebsiteId === tabId) exitWebsiteFullscreen();
    normalWebsiteBounds.delete(tabId);
    websiteViews.delete(tabId);
    updateTabs.delete(contents.id);
    linkSwiftContents.delete(contents.id);
    linkSwiftWanted.delete(contents.id);linkSwiftEpoch.delete(contents.id);linkSwiftVersions.delete(contents.id);linkSwiftOperations.delete(contents.id);closeLinkSwiftAuthorizations(contents);webExtensionServices?.runtime.forget(contents);
    linkSwiftInjections.delete(contents.id);
    if (activeWebsiteId === tabId) {
      activeWebsiteId = [...websiteViews.keys()].at(-1) || '';
      websiteView = activeWebsiteId ? websiteViews.get(activeWebsiteId) : null;
    }
  });
  return view;
}
async function openWebsite(value, approvedByUser = false, tabId = null, beforeLoad) {
  const url = normalizeSiteUrl(value, { allowUnsafeProtocol: approvedByUser });
  if (tabId == null) tabId = crypto.randomUUID();
  if (typeof tabId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(tabId)) throw new Error('网页标签地址无效。');
  if (!siteAllowed(url)) {
    if (!approvedByUser || appState.navigationPolicy !== 'allowlist' || appState.blockedHosts.some((blocked) => url.hostname === blocked || url.hostname.endsWith('.' + blocked))) {
      desk.browser()?.webContents.send('desktop:site-blocked', { tabId, url: url.toString(), host: url.hostname });
      throw new Error('这个站点不符合当前权限设置。');
    }
    appState = await saveAppState({ allowedHosts: [...appState.allowedHosts, url.hostname] });
  }
  if (url.protocol === 'http:' && !appState.allowHttp) throw new Error('已为你拦截 HTTP 明文网页。请先到设置里开启 HTTP 并再次确认。');
  if(!desk.browser()||desk.owners.get(tabId)!==desk.browser())throw Error('网页窗口已关闭。');
  const view = websiteViews.get(tabId) || createWebsiteView(tabId);
  websiteTabIds.add(tabId);
  activeWebsiteId = tabId;
  websiteView = view;
  hideWebsiteViews(tabId);
  beforeLoad?.(view.webContents);
  await view.webContents.loadURL(url.toString());
  return { id: tabId, url: url.toString(), title: view.webContents.getTitle() || url.hostname, canGoBack: view.webContents.navigationHistory.canGoBack(), canGoForward: view.webContents.navigationHistory.canGoForward(), loading: contentsLoading(view.webContents) };
}
function showDownloadNotification(title, filename) {
  void desk.notify(title,filename).catch(()=>{});
}
async function ensureDownloadDirectory() {
  const current = appState?.downloadDirectory;
  if (current && path.isAbsolute(current)) {
    try {
      const stat = await fs.stat(current);
      await fs.access(current, fsSync.constants.W_OK);
      if (stat.isDirectory()) return current;
    } catch { /* a moved or removed folder must be selected again */ }
  }
  if (process.env.RAIN_ALLEY_TEST_MODE === '1') {
    const testDirectory = path.join(app.getPath('userData'), 'test-downloads');
    await fs.mkdir(testDirectory, { recursive: true });
    appState = await saveAppState({ downloadDirectory: testDirectory });
    return testDirectory;
  }
  while (true) {
    const result = await dialog.showOpenDialog({
      title: '选择CS2人机工坊下载文件夹',
      buttonLabel: '使用此文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!result.canceled && result.filePaths[0]) {
      const selected = path.resolve(result.filePaths[0]);
      try {
        await fs.access(selected, fsSync.constants.W_OK);
        appState = await saveAppState({ downloadDirectory: selected });
        return selected;
      } catch {
        const choice = await dialog.showMessageBox({
          type: 'error',
          title: '无法使用这个文件夹',
          message: 'CS2人机工坊需要一个可写入的下载文件夹。请改选其他位置。',
          buttons: ['重新选择', '退出应用'],
          defaultId: 0,
          cancelId: 1,
        });
        if (choice.response !== 0) throw new Error('没有设置可用的下载文件夹。');
        continue;
      }
    }
    const choice = await dialog.showMessageBox({
      type: 'info',
      title: '还需要选择下载文件夹',
      message: '网页下载会保存到你选择的位置。首次使用前，请先指定一个文件夹。',
      buttons: ['重新选择', '退出应用'],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice.response !== 0) throw new Error('启动前必须先选择下载文件夹。');
  }
}
// Install the permission and download handlers before the first site is created.
let siteConfigured = false;
function ensureSiteSession() {
  if (siteConfigured) return;
  configureSiteSession();
  siteConfigured = true;
}
function configureSiteSession() {
  const siteSession = session.fromPartition('persist:rain-alley-sites');
  const permitted = (permission, origin, contents) => {
    try {
      // writeText requires sanitized-write; never grant clipboard reads here.
      if (permission === 'clipboard-sanitized-write') return siteAllowed(new URL(origin));
      if (permission === 'fullscreen') {
        const active = websiteViews.get(activeWebsiteId);
        return active?.webContents === contents && active.getBounds().width > 0 && siteAllowed(new URL(origin)) && siteAllowed(new URL(contents.getURL()));
      }
      const mapped = permission === 'media' || permission === 'mediaKeySystem' ? 'media' : permission === 'geolocation' ? 'geolocation' : permission === 'notifications' ? 'notifications' : permission === 'clipboard-read' ? 'clipboard-read' : permission;
      return appState?.allowedPermissions.includes(mapped) === true && siteAllowed(new URL(origin));
    } catch { return false; }
  };
  siteSession.setPermissionCheckHandler((contents, permission, origin) => permitted(permission, origin, contents));
  siteSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(permitted(permission, details.requestingUrl || contents?.getURL() || '', contents)));
  siteSession.on('will-download', (event, item, contents) => {
    if (!appState?.downloadsEnabled) { event.preventDefault(); item.cancel(); desk.browser()?.webContents.send('desktop:download-blocked'); return; }
    const folder = appState.downloadDirectory;
    if (!folder || !path.isAbsolute(folder) || !fsSync.existsSync(folder)) { event.preventDefault(); item.cancel(); desk.browser()?.webContents.send('desktop:download-folder-missing'); return; }
    const requested = path.basename(item.getFilename()).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 180) || 'download';
    const update = contents && updateTabs.get(contents.id);
    const updater = update && getAppUpdater();
    const release = update && !contents.isDestroyed() && contents.getURL().startsWith('https://pan.quark.cn/') ? updater.candidate(requested) : null;
    const updateRelease = release && release.version === update?.version ? release : null;
    const extension = path.extname(requested);
    const stem = extension ? requested.slice(0, -extension.length) : requested;
    let filename = requested;
    let index = 1;
    let target = path.join(folder, filename);
    while (fsSync.existsSync(target) || claimedDownloadPaths.has(target)) {
      filename = `${stem} (${index++})${extension}`;
      target = path.join(folder, filename);
    }
    claimedDownloadPaths.add(target);
    item.setSavePath(target);
    const id = crypto.randomUUID();
    activeDownloads.set(id, item);
    const report = (status) => {
      const entry = { id, name: filename, path: target, status, received: item.getReceivedBytes(), total: item.getTotalBytes(), canResume: item.canResume() };
      if (!suppressDownloadHistory) {
        downloadHistory.set(id, entry);
        if (downloadHistory.size > 100) downloadHistory.delete(downloadHistory.keys().next().value);
      }
      desk.browser()?.webContents.send('desktop:download-update', entry);
    };
    report('started');
    showDownloadNotification('开始下载', filename);
    item.on('updated', (_event, state) => report(item.isPaused() ? 'paused' : state === 'interrupted' ? 'interrupted' : 'progress'));
    item.once('done', (_event, state) => {
      activeDownloads.delete(id);
      claimedDownloadPaths.delete(target);
      const status = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'failed';
      report(status);
      if (status === 'completed') showDownloadNotification('下载完成', filename);
      if (status === 'completed' && updateRelease) void updater.accept(target, updateRelease).catch(() => {});
      else if (status === 'failed') showDownloadNotification('下载未完成', filename);
    });
  });
}
function closeWebsite(tabId = '') {
  const closing = (tabId ? [tabId] : [...websiteTabIds]).map((id) => [id, websiteViews.get(id)]);
  if (tabId && !websiteTabIds.has(tabId)) return false;
  if (!tabId && !websiteTabIds.size) return false;
  for (const [id, view] of closing) {
    if (fullscreenWebsiteId === id) exitWebsiteFullscreen();
    if (view) {
      linkSwiftWanted.delete(view.webContents.id);invalidateWebDocument(view.webContents);closeLinkSwiftAuthorizations(view.webContents);
      const host=desk.owner(id);if(host&&!host.isDestroyed())host.contentView.removeChildView(view);
      view.webContents.close();
      websiteViews.delete(id);
    }
    websiteTabIds.delete(id);desk.owners.delete(id);
  }
  if (!tabId) {
    for (const authWindow of [...linkSwiftAuthWindows]) if (!authWindow.isDestroyed()) authWindow.close();
    linkSwiftAuthWindows.clear();
  }
  if (!websiteTabIds.has(activeWebsiteId)) activeWebsiteId = [...websiteTabIds].at(-1) || '';
  websiteView = activeWebsiteId ? websiteViews.get(activeWebsiteId) : null;
  if (!websiteViews.size) activeWebsiteId = '';
  return true;
}
function showHome() {
  if (!windowRef) { createWindow(); return; }
  if (windowRef.isMinimized()) windowRef.restore();
  if (!windowRef.isVisible()) windowRef.show();
  windowRef.focus();
  windowRef.webContents.send('desktop:show-home');
}

function closeWindowToTray() {
  if (!windowRef) return false;
  closeWebsite();
  desk.closeAll();closePlayerTools();
  const closingWindow = windowRef;
  windowRef = null;
  closingWindow.destroy();
  return true;
}

function minimizeToTray() {
  if (!windowRef) return false;
  hideWebsiteViews();
  windowRef.webContents.send('desktop:suspend');
  windowRef.hide();
  return true;
}

function createTray() {
  if (trayRef) return;
  const iconPath = shellIconPath();
  const image = nativeImage.createFromPath(iconPath);
  trayRef = new Tray(image.isEmpty() ? iconPath : image);
  trayRef.setToolTip('CS2人机工坊 · 人机增强、库存换肤、选图工坊');
  const menu = Menu.buildFromTemplate([
    { label: '打开工坊主页', click: showHome },
    { type: 'separator' },
    { label: '退出CS2人机工坊', click: () => { quitting = true; closeWebsite(); app.quit(); } },
  ]);
  trayRef.setContextMenu(menu);
  trayRef.on('click', showHome);
  trayRef.on('double-click', showHome);
}

async function registerAppProtocol() {
  protocol.handle('rainalley', (request) => {
    const url = new URL(request.url);
    if (url.host !== 'app') return new Response('Forbidden', { status: 403 });
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return new Response('Bad request', { status: 400 }); }
    if (pathname.startsWith('/notebook-media/')) {
      return getNotebookStore().serveMedia(pathname.slice('/notebook-media/'.length), request)
        .catch(() => new Response(null, { status: 404 }));
    }
    if (pathname === '/app-icon.png') return net.fetch(pathToFileURL(path.join(__dirname, '..', 'assets', 'workshop-ui.png')).toString());
    const root = path.resolve(__dirname);
    const target = path.resolve(root, `.${pathname}`);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(target).toString());
  });
}

const notebookDirectory = () => path.join(app.getPath('userData'), 'notebook');
let notebookStore;
function getNotebookStore() {
  return notebookStore ??= require('./notebook/local-store.cjs').createNotebookStore(notebookDirectory());
}

ipcMain.handle('notebook:request', (event, route, method, value) => {
  ensureTrusted(event);
  if (typeof route !== 'string' || route.length > 1000 || !route.startsWith('/api/notebook')
    || !['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method) || !value || typeof value !== 'object') {
    return { ok: false, status: 400, message: '无效的本机笔记操作。' };
  }
  try { return { ok: true, data: getNotebookStore().request(route, method, value) }; }
  catch (error) {
    if (error.status) return { ok: false, status: error.status, message: error.message };
    console.error('[notebook]', error.code || error.name);
    return { ok: false, status: 500, message: '暂时无法读写本机笔记，请检查磁盘空间或文件权限。' };
  }
});

ipcMain.handle('notebook:import', async (event, kind) => {
  ensureTrusted(event);
  if (!['stickers','media'].includes(kind)) throw new Error('无效的媒体来源。');
  const { formats } = require('./notebook/local-store.cjs');
  const stickers = kind === 'stickers';
  const extensions = Object.keys(formats).filter(ext => !stickers || formats[ext].startsWith('image/')).map(ext => ext.slice(1));
  const selection = await dialog.showOpenDialog(windowRef, { title: stickers ? '导入本机表情包' : '导入本机图片、视频或音频',
    properties: ['openFile','multiSelections'], filters: [{ name: stickers ? '图片' : '媒体文件', extensions }] });
  return selection.canceled ? { imported: [], rejected: [] } : getNotebookStore().importMedia(selection.filePaths, stickers);
});

ipcMain.handle('notebook:media-file-url', (event, id) => {
  ensureTrusted(event);
  return getNotebookStore().fileUrl(id);
});

ipcMain.handle('notebook:copy', (event, value) => {
  ensureTrusted(event);
  if (typeof value !== 'string' || value.length > 600000) throw new Error('复制内容无效。');
  clipboard.writeText(value);
});

ipcMain.handle('notebook:export-draft', async (event, title, value) => {
  ensureTrusted(event);
  if (typeof title !== 'string' || typeof value !== 'string' || value.length > 210000) throw new Error('导出的草稿内容无效。');
  const name = title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 110) || '笔记草稿';
  const result = await dialog.showSaveDialog(windowRef, { title: '保存笔记草稿', defaultPath: name + '.txt', filters: [{ name:'文本文档', extensions:['txt'] }] });
  if (result.canceled || !result.filePath) return false;
  await fs.writeFile(result.filePath, value, 'utf8');
  return true;
});

function repairAppShortcuts(icon) {
  const programs = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  let migratedIdentity = false;
  // Older previews registered Electron.lnk with the production identity. Preserve
  // its target and arguments, but move only our own stale registration to dev.
  const legacyElectron = path.join(programs, 'Electron.lnk');
  try {
    const shortcut = shell.readShortcutLink(legacyElectron);
    const developmentExe = path.resolve(shortcut.target);
    if (shortcut.appUserModelId === 'cn.rainalley.letters'
      && path.basename(developmentExe).toLowerCase() === 'electron.exe'
      && fsSync.existsSync(path.resolve(path.dirname(developmentExe), '..', '..', '..', 'assets', 'rain-alley.ico'))) {
      migratedIdentity = shell.writeShortcutLink(legacyElectron, 'update', { appUserModelId: 'cn.rainalley.letters.development' });
    }
  } catch (cause) { if (fsSync.existsSync(legacyElectron)) console.warn('[shortcut-migration]', cause.message); }
  const pinned = path.join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
  const matchingPins = fsSync.existsSync(pinned) ? fsSync.readdirSync(pinned).filter(name => name.endsWith('.lnk')).map(name => path.join(pinned, name)).filter(file => { try { return path.resolve(shell.readShortcutLink(file).target).toLowerCase() === process.execPath.toLowerCase(); } catch { return false; } }) : [];
  const shortcuts = [...matchingPins, path.join(app.getPath('desktop'), 'CS2人机工坊.lnk'), path.join(programs, 'CS2人机工坊', 'CS2人机工坊.lnk')];
  const legacyApp = path.join(programs, '雨巷来信.lnk');
  if (fsSync.existsSync(legacyApp)) shortcuts.push(legacyApp);
  for (const file of shortcuts) {
    try {
      if (fsSync.existsSync(file) && path.resolve(shell.readShortcutLink(file).target).toLowerCase() !== process.execPath.toLowerCase()) continue;
      fsSync.mkdirSync(path.dirname(file), { recursive: true });
      shell.writeShortcutLink(file, 'replace', { target: process.execPath, cwd: path.dirname(process.execPath), icon, iconIndex: 0, appUserModelId: APP_MODEL_ID, description: 'CS2人机工坊 · 人机增强、库存换肤、选图工坊' });
    } catch (cause) { console.warn('[shortcut-repair]', cause.message); }
  }
  if (migratedIdentity && process.platform === 'win32') {
    // Explorer caches the old AppID -> Electron association even after the link
    // changes. Broadcast the documented shell notification once, before showing
    // the first window. No Explorer restart or global icon-cache deletion.
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const refresh = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public class RainAlleyShell { [DllImport("shell32.dll")] public static extern void SHChangeNotify(uint e,uint f,IntPtr a,IntPtr b); }\'; [RainAlleyShell]::SHChangeNotify(0x08000000,0x1000,[IntPtr]::Zero,[IntPtr]::Zero)'],
    { windowsHide: true, timeout: 15000, encoding: 'utf8' });
    if (refresh.error || refresh.status !== 0) console.warn('[shortcut-refresh]', refresh.error?.message || 'Windows shell notification failed');
  }
}

let shellIconFile;
function shellIconPath() {
  if (shellIconFile && fsSync.existsSync(shellIconFile)) return shellIconFile;
  // Content-address the path so Explorer cannot reuse a stale Electron icon cache entry.
  const bytes = fsSync.readFileSync(path.join(__dirname, '..', 'assets', 'rain-alley.ico'));
  const target = path.join(app.getPath('userData'), 'rain-alley-shell-' + crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.ico');
  fsSync.mkdirSync(path.dirname(target), { recursive: true });
  fsSync.writeFileSync(target, bytes);
  shellIconFile = target;
  return target;
}

function brandWindow(window) {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'workshop-ui.png'));
  if (!icon.isEmpty()) window.setIcon(icon);
  window.setAppDetails({ appId: APP_MODEL_ID, appIconPath: shellIconPath(), appIconIndex: 0, relaunchDisplayName: app.isPackaged ? 'CS2人机工坊' : 'CS2人机工坊 · 开发预览', relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"` });
}

function createWindow() {
  if (windowRef) { showHome(); return; }
  const shellIcon = shellIconPath();
  if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) repairAppShortcuts(shellIcon);
  windowRef = new BrowserWindow({
    width: 1700,
    height: 1000,
    minWidth: 1050,
    minHeight: 760,
    center: true,
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    show: false,
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    autoHideMenuBar: true,
    title: 'CS2人机工坊 · 人机增强、库存换肤、选图工坊',
    icon: shellIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  // The normal close button hides to tray. The installer requests a real
  // quit only after confirmation (see InstallerGuard.cs), even when hidden.
  if (process.platform === 'win32' && app.isPackaged) {
    windowRef.hookWindowMessage(0x8357, () => {
      setImmediate(() => {
        if (!quitting && !toolOperations.size && !updatePrompt) app.quit();
      });
    });
  }
  // Give both native window icons and Explorer relaunch metadata a stable
  // filesystem path, including when assets are packaged in ASAR.
  // Decode the PNG explicitly; Windows shell ICO extraction is separate from HWND icons.
  brandWindow(windowRef);
  // Explicit shell relaunch metadata prevents Explorer from choosing the
  // development Electron executable as this window's taskbar identity.
  windowRef.loadURL('rainalley://app/index.html');
  // The renderer no longer owns a continuously animated 3D scene. Keep
  // background throttling enabled so hidden/tray windows release scheduler
  // time immediately instead of competing with the rest of the desktop.
  windowRef.webContents.setBackgroundThrottling(true);
  windowRef.webContents.on('console-message', (event) => {
    if (event.level >= 2) console.log(`[renderer:${event.level}] ${event.message.slice(0, 220)} (${event.sourceId}:${event.lineNumber})`);
  });
  windowRef.webContents.on('render-process-gone', (_event, details) => console.error(`[renderer-gone] ${details.reason}`));
  windowRef.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  windowRef.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('rainalley://app/')) event.preventDefault(); });
  windowRef.once('ready-to-show', () => {
    createTray();
    if (wasMaximized) windowRef.maximize();
    windowRef.show();
    const updateToken = process.env.RAIN_ALLEY_UPDATE_READY;
    delete process.env.RAIN_ALLEY_UPDATE_READY;
    if (app.isPackaged && /^[a-f0-9]{32}$/.test(updateToken || '')) {
      void fs.writeFile(path.join(updateWorkspace(), `started-${updateToken}`), app.getVersion(), { flag: 'wx' }).catch(cause => console.error('[update-ready]', cause.message));
    }
  });
  windowRef.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (appState?.closeToTray !== false) closeWindowToTray();
    else windowRef.minimize();
  });
  windowRef.on('closed', () => { windowRef = null; });
  windowRef.on('show', () => { windowRef?.webContents.send('desktop:resume'); });
  windowRef.on('minimize', () => {
    hideWebsiteViews();
    windowRef?.webContents.send('desktop:suspend');
  });
  windowRef.on('restore', () => windowRef?.webContents.send('desktop:resume'));
  windowRef.on('maximize', () => { wasMaximized = true; windowRef?.webContents.send('desktop:window-state', true); });
  windowRef.on('unmaximize', () => { wasMaximized = false; windowRef?.webContents.send('desktop:window-state', false); });
}

ipcMain.handle('window:minimize', (event) => { ensureTrusted(event); BrowserWindow.fromWebContents(event.sender)?.minimize(); return true; });
ipcMain.handle('window:minimize-to-taskbar', (event) => { ensureTrusted(event); BrowserWindow.fromWebContents(event.sender)?.minimize(); return true; });
ipcMain.handle('window:minimize-to-tray', (event) => { ensureTrusted(event); return minimizeToTray(); });
ipcMain.handle('window:restore', (event) => { ensureTrusted(event); if (!BrowserWindow.fromWebContents(event.sender)) return false; if (BrowserWindow.fromWebContents(event.sender).isMinimized()) BrowserWindow.fromWebContents(event.sender).restore(); BrowserWindow.fromWebContents(event.sender).show(); BrowserWindow.fromWebContents(event.sender).focus(); return true; });
ipcMain.handle('window:maximize', (event) => {
  ensureTrusted(event);
  if (!BrowserWindow.fromWebContents(event.sender)) return false;
  if (BrowserWindow.fromWebContents(event.sender).isMaximized()) BrowserWindow.fromWebContents(event.sender).unmaximize(); else BrowserWindow.fromWebContents(event.sender).maximize();
  return BrowserWindow.fromWebContents(event.sender).isMaximized();
});
ipcMain.handle('window:is-maximized', (event) => { ensureTrusted(event); return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false; });
ipcMain.handle('window:close', (event) => { ensureTrusted(event); closeWindowToTray(); return true; });
ipcMain.on('window:close-to-tray', (event) => { ensureTrusted(event); closeWindowToTray(); });
ipcMain.handle('window:quit', (event) => { ensureTrusted(event); quitting = true; closeWebsite(); app.quit(); return true; });
ipcMain.handle('window:toggle-always-on-top', (event, value) => { ensureTrusted(event); windowRef?.setAlwaysOnTop(Boolean(value), 'floating'); return windowRef?.isAlwaysOnTop() ?? false; });
require('./skill-center.cjs').registerSkillCenter({
  ipcMain,dialog,BrowserWindow,app,ensureTrusted,
  account:()=>hasAccount()?authSession.username:'',
  downloads:()=>appState?.downloadDirectory
});
const recordWorkshopUse = require('./usage-counter.cjs').createUsageCounter();
ipcMain.handle('app:record-use', async event => {
  ensureTrusted(event);
  if (event.sender !== windowRef.webContents) return null;
  return recordWorkshopUse(app.getPath('userData')).catch(() => null);
});
ipcMain.handle('app:version', (event) => { ensureTrusted(event); return workshopVersion(); });
ipcMain.handle('app-update:state', event => { ensureTrusted(event); return hasAccount() ? getAppUpdater().snapshot() : signedOutUpdate(); });
ipcMain.handle('app-update:check', event => { ensureTrusted(event); return hasAccount() ? getAppUpdater().check(true) : signedOutUpdate(); });
ipcMain.handle('app-update:pick',async event=>{
  ensureTrusted(event);requireAccount();
  const updater=getAppUpdater(), latest=updater.snapshot().latest;
  if(!latest)throw Error('请先选择一个开放版本。');
  const candidate=updater.candidate('CS2人机工坊-Setup-'+latest.version+'.exe');
  if(!candidate)throw Error('请检查版本或直接安装已校验的文件。');
  const r=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'选择已下载的工坊安装包',properties:['openFile'],filters:[{name:'安装包',extensions:['exe']}]});
  if(r.canceled)return;
  if(updater!==appUpdater||!await updater.accept(r.filePaths[0],candidate))throw Error('安装包校验失败，请确认版本和文件完整性。');
});
ipcMain.handle('app-update:install', event => { ensureTrusted(event); return promptAppUpdate(); });
ipcMain.handle('app-update:open', async (event, tabId) => {
  ensureBrowser(event);
  requireAccount();
  const release = getAppUpdater().snapshot().latest;
  if (!release || desk.owners.get(tabId)!==desk.browser() || websiteViews.has(tabId) || typeof tabId !== 'string') throw new Error('请重新检查更新后打开专用下载标签。');
  return openWebsite(release.quarkUrl, false, tabId, contents => {
    updateTabs.set(contents.id, release);
    linkSwiftWanted.add(contents.id);
  });
});
ipcMain.handle('app:theme', (event) => { ensureTrusted(event); return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'; });
function visiblePreferences(state) {
  return { ...state, favorites: hasAccount() ? state.favorites : [], webBookmarks: hasAccount() ? state.webBookmarks : [], installedFeatures: [...state.installedFeatures] };
}
ipcMain.handle('app:get-state', async (event) => {
  ensureTrusted(event);
  ensureUiRuntimeSession();
  const state = await loadAppState();
  return {
    username: hasAccount() ? authSession.username : null,
    offlineMode,
    maximized: windowRef?.isMaximized() ?? false,
    windowMinimized: windowRef?.isMinimized() ?? false,
    windowVisible: windowRef?.isVisible() ?? false,
    installedFeatures: [...state.installedFeatures],
    preferences: visiblePreferences(state),
  };
});
ipcMain.handle('app:save-state', async (event, value) => {
  ensureTrusted(event);
  const { offlineMode: _ignored, ...preferences } = value || {};
  const epoch = sessionEpoch;
  ensureUiRuntimeSession();
  const next = appStateWriteQueue.then(() => {
    if (Object.hasOwn(preferences, 'favorites') || Object.hasOwn(preferences, 'webBookmarks')) {
      requireAccount(); checkSessionEpoch(epoch);
    }
    return writeAppState(preferences);
  });
  appStateWriteQueue = next.catch(() => {});
  const result = await next;
  desk.broadcast({type:'prefs',prefs:visiblePreferences(result)},event.sender);
  return visiblePreferences(result);
});
ipcMain.handle('app:claim-celebration', async (event, key) => {
  ensureTrusted(event);
  if (!['cs2-installed', 'account-created', 'bilidesk-installed', 'xcmusic-installed'].includes(key)) return false;
  const next = appStateWriteQueue.then(async () => {
    const current = await loadAppState();
    if (Date.now() - current.celebrationAt < 60 * 60 * 1000) return false;
    await writeAppState({ celebrationAt: Date.now() });
    return true;
  });
  appStateWriteQueue = next.then(() => {}, () => {});
  return next;
});
ipcMain.handle('clipboard:write', async (event, value) => { ensureTrusted(event); await clipboard.writeText(typeof value === 'string' ? value.slice(0, 100_000) : ''); return true; });
ipcMain.handle('account:offline-mode', async (event, enabled) => {
  ensureTrusted(event);
  if (typeof enabled !== 'boolean') throw new Error('使用模式无效。');
  offlineMode = enabled;
  let warning = '';
  try { await clearPersistedSession(); }
  catch { warning = '本机登录记录暂时无法清除。'; }
  try { await saveAppState({ offlineMode: enabled }); }
  catch { warning = '本次使用模式已切换，但无法记住下次启动的选择。'; }
  const state = await loadAppState();
  return { offlineMode, warning, installedFeatures: [...state.installedFeatures], preferences: visiblePreferences(state) };
});
ipcMain.handle('account:resume', async (event) => {
  ensureTrusted(event);
  if (offlineMode) return null;
  const epoch = sessionEpoch;
  if (authSession && authSession.expiresAt > Math.floor(Date.now() / 1000)) return { username: authSession.username, role: authSession.role };
  authSession = null;
  const saved = await readPersistedSession();
  if (epoch !== sessionEpoch) return null;
  if (!saved || saved.expiresAt <= Math.floor(Date.now() / 1000)) { await clearPersistedSession(); return null; }
  try {
    const response = await requestApi('/api/session', { token: saved.token });
    return await persistSession(response.account.username, saved.token, saved.expiresAt, response.account.role, epoch);
  } catch (cause) {
    if (epoch === sessionEpoch && /登录已失效/u.test(cause.message)) await clearPersistedSession();
    throw cause;
  }
});
ipcMain.handle('account:register', async (event, input) => { ensureTrusted(event); return input === undefined ? createAccount() : registerCustomAccount(input); });
ipcMain.handle('account:login', async (event, input) => {
  ensureTrusted(event);
  const epoch = sessionEpoch;
  const username = typeof input?.username === 'string' ? input.username.trim() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  const response = await requestApi('/api/login', { method: 'POST', body: { username, password } });
  let recoveryWarning = '';
  if (response.account.role === 'root') {
    try { await developerVault.write({ username: response.account.username, password }); }
    catch { recoveryWarning = '登录成功，但本机恢复凭据未保存，请记住账号和密码。'; }
  }
  const profile = await persistSession(response.account.username, response.session.token, response.session.expiresAt, response.account.role, epoch);
  return { ...profile, recoveryWarning };
});
ipcMain.handle('account:developer-available', async (event) => {
  ensureTrusted(event);
  try { return Boolean(await developerVault.read()); } catch { return false; }
});
ipcMain.handle('account:developer-login', async (event) => {
  ensureTrusted(event);
  const epoch = sessionEpoch;
  const credentials = await developerVault.read();
  checkSessionEpoch(epoch);
  if (!credentials) throw new Error('这台设备尚未保存主理人凭据。');
  const response = await requestApi('/api/login', { method: 'POST', body: credentials });
  if (response.account.role !== 'root') throw new Error('主理人账号尚未启用，请在确认部署后完成账号初始化。');
  return persistSession(response.account.username, response.session.token, response.session.expiresAt, response.account.role, epoch);
});
ipcMain.handle('account:update', async (event, input) => { ensureTrusted(event); return updateAccount(input); });
ipcMain.handle('account:management', async (event, input = {}) => {
  ensureTrusted(event);
  if (!authSession?.token) throw new Error('请重新登录后进入后台。');
  if (input.action === 'list') return requestApi('/api/management/users?' + new URLSearchParams({ q: String(input.q || ''), after: String(input.after || ''), role: String(input.role || 'all'), status: String(input.status || 'all') }), { token: authSession.token });
  if (input.action === 'signup-ips') return requestApi('/api/management/signup-ips?' + new URLSearchParams({ q: String(input.q || ''), after: String(input.after || '') }), { token: authSession.token });
  if (input.action === 'audit') return requestApi('/api/management/audit', { token: authSession.token });
  if (input.action === 'release-list') return requestApi('/api/management/releases', { token: authSession.token });
  if (input.action === 'release-publish' || input.action === 'release-pause') {
    return requestApi(input.action === 'release-pause' ? '/api/management/releases/pause' : '/api/management/releases', { method: 'POST', body: input, token: authSession.token });
  }
  if (!/^[A-Za-z0-9_-]{4,24}$/.test(input.username || '')) throw new Error('账号格式无效。');
  return requestApi('/api/management/users/' + encodeURIComponent(input.username), { method: input.action === 'delete' ? 'DELETE' : 'PATCH', body: input, token: authSession.token });
});
ipcMain.handle('account:logout', async (event) => {
  generatedCredentials = null;
  ensureTrusted(event);
  if (authSession?.token) {
    try { await requestApi('/api/logout', { method: 'POST', token: authSession.token }); } catch { /* clearing the local session remains available offline */ }
  }
  await clearPersistedSession();
  return true;
});
ipcMain.handle('account:save-credential-image', async (event, value) => {
  ensureTrusted(event);
  requireAccount();
  return saveCredentialImage(value?.dataUrl, value?.username);
});
ipcMain.handle('account:save-credential-text', async (event) => {
  ensureTrusted(event);
  const credentials = generatedCredentials;
  if (!credentials || authSession?.username !== credentials.username) throw new Error('本次账号凭据已关闭，请使用已保存的账号图片。');
  const folder = getCredentialFolder();
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, `${credentials.username}-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
  // UTF-8 BOM and CRLF keep Chinese labels readable in Windows text editors.
  // Only export the in-memory generated account; never accept a path/password from a webpage.
  const text = '\uFEFFCS2人机工坊 · 私密账号凭据\r\n\r\n账号：' + credentials.username + '\r\n密码：' + credentials.password + '\r\n\r\n请勿公开分享此文件。修改密码后，本文件中的旧密码将失效。\r\n';
  await fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return { path: file };
});
ipcMain.handle('account:forget-generated-credentials', (event) => { ensureTrusted(event); generatedCredentials = null; });
ipcMain.handle('account:latest-credential-image', async (event) => {
  ensureTrusted(event);
  requireAccount();
  try {
    const folder = getCredentialFolder();
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const candidates = await Promise.all(entries
      .filter((entry) => entry.isFile() && /^YX[A-Za-z0-9]{8}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.png$/.test(entry.name))
      .map(async (entry) => {
        const filePath = path.join(folder, entry.name);
        return { path: filePath, modified: (await fs.stat(filePath)).mtimeMs };
      }));
    return candidates.sort((a, b) => b.modified - a.modified)[0]?.path || null;
  } catch (cause) {
    if (cause.code === 'ENOENT') return null;
    throw new Error('读取账号图片文件夹失败。');
  }
});
ipcMain.handle('account:show-credential-image', async (event, value) => {
  ensureTrusted(event);
  requireAccount();
  if (typeof value?.path !== 'string') throw new Error('没有可打开的账号图片。');
  const absolute = path.resolve(value.path);
  if (!absolute.startsWith(`${getCredentialFolder()}${path.sep}`)) throw new Error('账号图片路径无效。');
  shell.showItemInFolder(absolute);
  return true;
});
ipcMain.handle('module:get-comments', async (event, featureId, before) => {
  ensureTrusted(event);
  if (!authSession?.token || typeof featureId !== 'string' || !/^[a-z0-9-]{2,40}$/.test(featureId)) throw new Error('登录后才能查看留言。');
  if (before != null && (!Number.isSafeInteger(before) || before < 1)) throw new Error('留言游标无效。');
  return requestApi(`/api/modules/${encodeURIComponent(featureId)}/comments${before == null ? '' : '?before=' + before}`, { token: authSession.token });
});
ipcMain.handle('module:add-comment', async (event, input) => {
  ensureTrusted(event);
  if (!authSession?.token || typeof input?.featureId !== 'string' || !/^[a-z0-9-]{2,40}$/.test(input.featureId)) throw new Error('登录后才能寄出留言。');
  return requestApi(`/api/modules/${encodeURIComponent(input.featureId)}/comments`, { method: 'POST', body: { body: input.body, replyToId: input.replyToId }, token: authSession.token });
});
ipcMain.handle('module:delete-comment', async (event, input) => {
  ensureTrusted(event);
  if (!authSession?.token || !/^[a-z0-9-]{2,40}$/.test(input?.featureId || '') || !Number.isSafeInteger(input?.id) || input.id < 1) throw new Error('删除请求无效，请重新登录后再试。');
  return requestApi(`/api/modules/${encodeURIComponent(input.featureId)}/comments/${input.id}`, { method: 'DELETE', token: authSession.token });
});
ipcMain.handle('profile:get-public', async (event, username) => {
  ensureTrusted(event);
  if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{4,24}$/.test(username)) throw new Error('个人页面地址无效。');
  return requestApi(`/api/profiles/${encodeURIComponent(username)}`, { token: authSession?.token });
});
ipcMain.handle('profile:save-own', async (event, profile) => {
  ensureTrusted(event);
  if (!authSession?.token) throw new Error('登录后才能编辑自己的个人页面。');
  const saved=await requestApi(`/api/profiles/${encodeURIComponent(authSession.username)}`, { method:'PUT',body:profile,token:authSession.token });
  desk.broadcast({type:'display',name:saved.profile?.displayName||''},event.sender);
  return saved;
});
ipcMain.handle('downloads:choose-directory', async (event) => {
  ensureTrusted(event);
  const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), { title: '选择网页下载文件夹', properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});
ipcMain.handle('downloads:open-directory', async (event) => {
  ensureTrusted(event);
  const folder = appState?.downloadDirectory;
  if (!folder || !path.isAbsolute(folder) || !fsSync.existsSync(folder)) throw new Error('下载文件夹不可用，请在设置中重新选择。');
  const error = await shell.openPath(folder);
  if (error) throw new Error(error);
  return true;
});
ipcMain.handle('downloads:list', (event) => { ensureTrusted(event); return [...downloadHistory.values()].reverse(); });
ipcMain.handle('downloads:control', (event, id, action) => {
  ensureTrusted(event);
  const item = activeDownloads.get(id);
  if (!item || !['progressing', 'interrupted'].includes(item.getState())) return false;
  if (action === 'pause') item.pause();
  else if (action === 'resume' && item.canResume()) item.resume();
  else if (action === 'cancel') item.cancel();
  else return false;
  return true;
});
ipcMain.handle('downloads:open-file', async (event, id) => {
  ensureTrusted(event);
  const entry = downloadHistory.get(id);
  if (!entry?.path || entry.status !== 'completed' || !fsSync.existsSync(entry.path)) throw new Error('下载文件暂时不可用。');
  const error = await shell.openPath(entry.path);
  if (error) throw new Error(error);
  return true;
});
ipcMain.handle('app:clear-data', async (event) => {
  ensureTrusted(event);
  const userData = path.resolve(app.getPath('userData'));
  const downloadDirectory = appState?.downloadDirectory ? path.resolve(appState.downloadDirectory) : '';
  if (downloadDirectory && (downloadDirectory === userData || userData.startsWith(`${downloadDirectory}${path.sep}`))) {
    throw new Error('下载文件夹位于应用数据目录内侧，无法安全清除应用数据并同时保留下载内容。请先在设置中改选其他下载文件夹。');
  }
  closeWebsite();
  await Promise.all([appStateWriteQueue, linkSwiftWriteQueue, webExtensionServices?.store.idle()]);
  const siteSession = session.fromPartition('persist:rain-alley-sites');
  const defaultSession = session.defaultSession;
  const clearSession = async (targetSession) => {
    await Promise.all([
      targetSession.clearStorageData(),
      targetSession.clearCache(),
      targetSession.clearAuthCache(),
      targetSession.clearHostResolverCache(),
    ]);
  };
  await Promise.all([clearSession(siteSession), clearSession(defaultSession)]);
  await fs.rm(getCredentialFolder(), { recursive: true, force: true });
  const preserve = downloadDirectory.startsWith(`${userData}${path.sep}`) ? downloadDirectory : '';
  let lockedProfileEntries = 0;
  async function clearExceptDownloads(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (target === notebookDirectory()) continue;
      if (preserve && (target === preserve || preserve.startsWith(`${target}${path.sep}`))) {
        if (target !== preserve) await clearExceptDownloads(target);
        continue;
      }
      try { await fs.rm(target, { recursive: true, force: true }); }
      catch (cause) {
        if (!['EBUSY', 'ENOTEMPTY'].includes(cause.code)) throw cause;
        lockedProfileEntries += 1;
      }
    }
  }
  await clearExceptDownloads(userData);
  desk.send(windowRef,{type:'signedOut'});
  resetAccountRuntime();
  offlineMode = false;
  appState = null;
  appStatePromise = null;
  appStateWriteQueue = Promise.resolve();
  linkSwiftValues = {};
  linkSwiftValuesPromise = null;
  webExtensionServices = null;
  downloadHistory.clear();
  suppressDownloadHistory = true;
  return { downloadsPreserved: Boolean(preserve), lockedProfileEntries };
});
ipcMain.handle('cs2:choose-directory', async (event) => {
  ensureTrusted(event);
  const result = await dialog.showOpenDialog(windowRef, { title: '选择 Counter-Strike 2 游戏目录', properties: ['openDirectory'] });
  const selected = result.canceled ? null : normalizeCs2Directory(result.filePaths[0] || null);
  if (selected) appState = await saveAppState({ cs2Directory: selected });
  return selected;
});
function normalizeCs2Directory(input) {
  if (!input || !path.isAbsolute(input)) return null;
  let candidate = path.resolve(input);
  const looksLikeCsgo = path.basename(candidate).toLowerCase() === 'csgo' && path.basename(path.dirname(candidate)).toLowerCase() === 'game';
  const hasCsgo = fsSync.existsSync(path.join(candidate, 'game', 'csgo'));
  if (!looksLikeCsgo && hasCsgo) candidate = path.join(candidate, 'game', 'csgo');
  return candidate;
}
function findSteamExecutable() {
  const registered = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamExe'], { encoding: 'utf8', windowsHide: true });
  const executable = registered.stdout?.match(/SteamExe\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
  if (executable && fsSync.existsSync(executable)) return executable;
  const pathQuery = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true });
  const steamPath = pathQuery.stdout?.match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
  const fallback = steamPath && path.join(steamPath.replaceAll('/', '\\'), 'steam.exe');
  if (fallback && fsSync.existsSync(fallback)) return fallback;
  throw new Error('未能定位 Steam 客户端，请先安装或启动 Steam。');
}
function launchSteamApp(appId, args) {
  const executable = findSteamExecutable();
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-applaunch', String(appId), ...args], { detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', () => reject(new Error('Steam 启动失败，请确认 Steam 客户端可正常运行。')));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

function findCs2Installations() {
  const candidates = new Set();
  const roots = new Set([
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Steam'),
  ]);
  const registered = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true });
  const steamPath = registered.stdout?.match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
  if (steamPath) roots.add(path.resolve(steamPath.replaceAll('/', '\\')));
  for (const steamRoot of roots) {
    candidates.add(path.join(steamRoot, 'steamapps', 'common', 'Counter-Strike Global Offensive', 'game', 'csgo'));
    try {
      const libraryFile = fsSync.readFileSync(path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const match of libraryFile.matchAll(/"path"\s*"([^"]+)"/g)) candidates.add(path.join(match[1].replaceAll('\\\\', '\\'), 'steamapps', 'common', 'Counter-Strike Global Offensive', 'game', 'csgo'));
    } catch { /* a Steam root may not exist or use libraryfolders.vdf */ }
  }
  return [...candidates].find((candidate) => fsSync.existsSync(path.join(candidate, 'gameinfo.gi')) || fsSync.existsSync(path.join(path.dirname(candidate), 'csgo.exe'))) || null;
}
ipcMain.handle('cs2:find-directory', async (event) => {
  ensureTrusted(event);
  const saved = appState?.cs2Directory;
  if (saved && fsSync.existsSync(path.join(saved, 'gameinfo.gi'))) return saved;
  const found = findCs2Installations();
  if (found) appState = await saveAppState({ cs2Directory: found });
  return found;
});
function findWukongInstallations() {
  const candidates = new Set();
  const roots = new Set([
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Steam'),
  ]);
  const registered = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true });
  const steamPath = registered.stdout?.match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
  if (steamPath) roots.add(path.resolve(steamPath.replaceAll('/', '\\')));
  for (const steamRoot of roots) {
    candidates.add(path.join(steamRoot, 'steamapps', 'common', 'BlackMythWukong'));
    try {
      const libraryFile = fsSync.readFileSync(path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const match of libraryFile.matchAll(/"path"\s+"([^"]+)"/g)) candidates.add(path.join(match[1].replaceAll('\\\\', '\\'), 'steamapps', 'common', 'BlackMythWukong'));
    } catch { /* Steam may use another library or be unavailable. */ }
  }
  return [...candidates].find(candidate => fsSync.existsSync(path.join(candidate, 'b1.exe')) && fsSync.existsSync(path.join(candidate, 'b1', 'Binaries', 'Win64'))) || null;
}
ipcMain.handle('wukong:choose-directory', async event => {
  ensureTrusted(event);
  const result = await dialog.showOpenDialog(windowRef, { title: '选择黑神话：悟空游戏根目录', properties: ['openDirectory'] });
  const selected = result.canceled ? null : await wukongInstaller().validateGameRoot(result.filePaths[0]);
  if (selected) appState = await saveAppState({ wukongDirectory: selected });
  return selected;
});
ipcMain.handle('wukong:find-directory', async event => {
  ensureTrusted(event);
  const saved = appState?.wukongDirectory;
  if (saved && await wukongInstaller().validateGameRoot(saved).then(() => true).catch(() => false)) return saved;
  const found = findWukongInstallations();
  if (found) appState = await saveAppState({ wukongDirectory: found });
  return found;
});
ipcMain.handle('wukong:status', async (event, directory) => {
  ensureTrusted(event);
  return typeof directory === 'string' && directory ? wukongInstaller().status(directory) : null;
});
async function requireWukongClosed() {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'if (Get-Process -Name b1,b1-Win64-Shipping -ErrorAction SilentlyContinue) { exit 9 }'], { encoding: 'utf8', windowsHide: true, timeout: 12000 });
  if (result.error || result.status !== 0) throw new Error('请先正常退出黑神话：悟空，再进行 MOD 文件操作。程序不会强制关闭游戏。');
}
handleToolOperation('wukong:install', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.confirmed !== true) return { cancelled: true };
  const root = await wukongInstaller().validateGameRoot(input.directory);
  await requireWukongClosed();
  const result = await wukongInstaller().install(root);
  await saveAppState({ wukongDirectory: root });
  return { ...result, directory: root };
});
ipcMain.handle('wukong:inspect-uninstall', async (event, directory) => {
  ensureTrusted(event);
  return wukongInstaller().inspectUninstall(directory);
});
handleToolOperation('wukong:uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.confirmed !== true) return { cancelled: true };
  const root = await wukongInstaller().validateGameRoot(input.directory);
  await requireWukongClosed();
  const result = await wukongInstaller().uninstall(root, { fingerprint: input.fingerprint });
  await saveAppState({ wukongDirectory: root });
  return { ...result, directory: root };
});
ipcMain.handle('wukong:open-directory', async (event, directory) => {
  ensureTrusted(event);
  const root = await wukongInstaller().validateGameRoot(directory);
  const error = await shell.openPath(root);
  if (error) throw new Error(error);
});
ipcMain.handle('cs2:choose-archive', async (event) => {
  ensureTrusted(event);
  const result = await dialog.showOpenDialog(windowRef, { title: '选择 CS2 Bot Improver 官方 ZIP', properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }] });
  const selected = result.canceled ? null : result.filePaths[0] || null;
  if (selected) await saveAppState({ cs2Archive: selected });
  return selected;
});
ipcMain.handle('cs2:get-archive', async (event) => {
  ensureTrusted(event);
  const saved = (await loadAppState()).cs2Archive;
  const available = saved && await fs.stat(saved).then((info) => info.isFile()).catch(() => false);
  return { path: saved || '', available: Boolean(available) };
});
handleToolOperation('cs2:open-panel', async (event, directory) => {
  ensureTrusted(event);
  if (typeof directory !== 'string') throw new Error('CS2 游戏目录无效。');
  const root = normalizeCs2Directory(directory);
  if (!root) throw new Error('CS2 游戏目录无效。');
  const target = path.join(root, cs2Payload().panelFile);
  if (!fsSync.existsSync(target)) throw new Error('所选游戏目录中还没有 Panel，请先安装官方插件包。');
  return toolLauncher.launch('panel', target, /^Panel(?: v1\..*)?\.exe$/i, '人机增强 Panel');
});
handleToolOperation('cs2:install', async (event, input = {}) => {
  ensureTrusted(event);
  let root = typeof input.directory === 'string' ? normalizeCs2Directory(input.directory) : '';
  let archive = typeof input.archive === 'string' && input.archive.trim() ? path.resolve(input.archive) : '';
  if (!root || !path.isAbsolute(root)) throw new Error('请先选择 CS2 游戏目录。');
  if (input.preview !== true) return { cancelled: true };
  appState = await saveAppState({ cs2Directory: root });
  if (!archive) {
    archive = path.join(app.getPath('userData'), `cs2-bot-improver-v${cs2Payload().version}.zip`);
    if (!fsSync.existsSync(archive)) {
      const response = await net.fetch(cs2Payload().packageUrl, { signal: AbortSignal.timeout(300000) });
      if (!response.ok) throw new Error(`官方插件下载失败（${response.status}），请检查网络后重试。`);
      await fs.mkdir(path.dirname(archive), { recursive: true });
      const temporary = `${archive}.${process.pid}.tmp`;
      await fs.writeFile(temporary, Buffer.from(await response.arrayBuffer()));
      await fs.rename(temporary, archive);
    }
  }
  if (!path.isAbsolute(archive) || !fsSync.existsSync(archive)) throw new Error('没有找到官方插件 ZIP 文件。');
  const digest = await new Promise((resolve, reject) => { const hash = crypto.createHash('sha256'); const stream = fsSync.createReadStream(archive); stream.on('data', (chunk) => hash.update(chunk)); stream.once('error', reject); stream.once('end', () => resolve(hash.digest('hex').toUpperCase())); });
  if (digest !== cs2Payload().archiveSha256.toUpperCase()) throw new Error(`文件校验未通过。请从官方 v${cs2Payload().version} Release 下载 CS2BotImprover.zip。`);
  const structureOkay = path.basename(root).toLowerCase() === 'csgo' && path.basename(path.dirname(root)).toLowerCase() === 'game'
    && fsSync.existsSync(path.join(root, 'gameinfo.gi')) && fsSync.existsSync(path.join(path.dirname(root), 'bin', 'win64'));
  if (!structureOkay) {
    const choice = await dialog.showMessageBox(windowRef, { type: 'warning', title: '请确认 CS2 游戏目录', message: '所选位置看起来不像 CS2 的 game\\csgo 目录。', detail: '你仍可以继续安装；程序会把官方包文件放入当前选择的目录。', buttons: ['仍然继续', '返回选择'], defaultId: 1, cancelId: 1 });
    if (choice.response !== 0) return { cancelled: true };
  }
  await saveAppState({ cs2Archive: archive });
  return runCs2Install(root, archive, input.keepBackup !== false, installationReview(event, root, '人机增强'));
});

let cs2InstallRunning = false;
function installationReview(event, root, label) {
  const sender = event.sender;
  return async plan => {
    if (sender.isDestroyed()) return false;
    const id = crypto.randomUUID();
    const approved = await new Promise(resolve => {
      const finish = value => {
        clearTimeout(timer);
        ipcMain.off('cs2:review-result', respond);
        sender.off('destroyed', cancel);
        sender.off('did-start-navigation', cancel);
        resolve(value);
      };
      const respond = (reply, token, accepted) => {
        if (reply.sender === sender && reply.senderFrame === sender.mainFrame && token === id) finish(accepted === true);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 600000);
      ipcMain.on('cs2:review-result', respond);
      sender.once('destroyed', cancel);
      sender.once('did-start-navigation', cancel);
      sender.send('cs2:review', {id,root,label,plan});
    });
    if (!approved || plan.conflicts.length) return false;
    requireGameClosed();
    return true;
  };
}
ipcMain.handle('cs2:environment', async (event, directory) => {
  ensureTrusted(event);
  return require('./cs2-environment.cjs').environment(normalizeCs2Directory(directory));
});
handleToolOperation('cs2:set-loader', async (event, {directory,enabled,digest}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(directory);
  const state = await require('./cs2-environment.cjs').environment(root);
  if (typeof enabled !== 'boolean' || state.digest !== digest) throw new Error('环境已变化，请重新检查。');
  if (enabled && !state.compatible) throw new Error('框架未通过工坊校验，未启用入口。');
  requireGameClosed();
  return require('./cs2-loader.cjs').setLoader(root,enabled,digest);
});
async function runtimeArchive() {
  return require('./runtime-overlay.cjs').bundledArchive();
}
function requireGameClosed() {
  const processes = spawnSync('tasklist.exe', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
  if (processes.status !== 0) throw new Error('无法检查游戏运行状态，请稍后重试。');
  if (/"(?:cs2|Panel(?: v1\.[^"]*)?)\.exe"/i.test(processes.stdout)) throw new Error('请先关闭 CS2 和人机增强 Panel。');
}
handleToolOperation('inventory:install', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.preview !== true) return { cancelled: true };
  const root = normalizeCs2Directory(input.directory);
  if (!root || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game' || !fsSync.existsSync(path.join(root, 'gameinfo.gi'))) throw new Error('请选择有效的 CS2 game\\csgo 目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    requireGameClosed();
    const reuseRuntime = await require('./runtime-overlay.cjs').hasCompatibleRuntime(root);
    const runtime = reuseRuntime ? null : await runtimeArchive();
    if (!reuseRuntime && !runtime) return { cancelled: true };
    requireGameClosed();
    const result = await require('./inventory-installer.cjs').installInventory({ root, archive: path.join(__dirname, '..', 'assets/plugins', inventoryReleases().archiveName), runtimeArchive: runtime, keepBackup: input.keepBackup !== false, confirmPlan: installationReview(event, root, '饰品工坊') });
    if (result.cancelled) return result;
    await saveAppState({ cs2Directory: root });
    return result;
  } finally { cs2InstallRunning = false; }
});
const demoRelease = () => require('./demo-payload-manifest.json');
ipcMain.handle('demo:open-release', async event => {
  ensureTrusted(event);
  return requestWebsiteTab(demoRelease().guiReleaseUrl);
});
ipcMain.handle('demo:open-source', async event => {
  ensureTrusted(event);
  return requestWebsiteTab(demoRelease().sourceUrl);
});
handleToolOperation('demo:install', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.preview !== true) return { cancelled: true };
  const root = normalizeCs2Directory(input.directory);
  if (!root || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game' || !fsSync.existsSync(path.join(root, 'gameinfo.gi'))) throw new Error('请选择有效的 CS2 game\\csgo 目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    requireGameClosed();
    const reuseRuntime = await require('./runtime-overlay.cjs').hasCompatibleRuntime(root);
    const runtime = reuseRuntime ? null : await runtimeArchive(); requireGameClosed();
    if (!reuseRuntime && !runtime) return { cancelled: true };
    const result = await require('./demo-installer.cjs').installDemo({ root, archive: path.join(__dirname, '..', 'assets/plugins', demoRelease().archiveName), runtimeArchive: runtime, keepBackup: input.keepBackup !== false, confirmPlan: installationReview(event, root, 'Demo 重玩') });
    if (result.cancelled) return result;
    await saveAppState({ cs2Directory: root }); return result;
  } finally { cs2InstallRunning = false; }
});
ipcMain.handle('demo:inspect-uninstall', async (event, input = {}) => {
  ensureTrusted(event); const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请选择游戏目录。');
  return require('./cs2-uninstaller.cjs').inspectUninstall({ root, plugin: 'demo', keepConfig: input.keepConfig !== false });
});
handleToolOperation('demo:uninstall', async (event, input = {}) => {
  ensureTrusted(event); if (input.confirmed !== true) return { cancelled: true };
  const root = normalizeCs2Directory(input.directory); if (!root) throw new Error('请选择游戏目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try { requireGameClosed(); return await require('./cs2-uninstaller.cjs').uninstallPayload({ root, keepBackup: input.keepBackup !== false, plugin: 'demo', keepConfig: input.keepConfig !== false, fingerprint: input.fingerprint }); }
  finally { cs2InstallRunning = false; }
});
const demoGui = require('./demo-gui.cjs');
const demoGuiRecord = () => path.join(app.getPath('userData'), 'demotracer-gui.json');
const demoLocalData = () => process.env.LOCALAPPDATA || app.getPath('appData');
ipcMain.handle('demo:gui-status', async event => { ensureTrusted(event); return demoGui.guiStatus(demoGuiRecord(), demoLocalData()); });
handleToolOperation('demo:gui-locate', async event => {
  ensureTrusted(event); const result = await dialog.showOpenDialog(windowRef, { title: '选择已安装的 cs2-demotracer-gui.exe', properties: ['openFile'], filters: [{ name: '已安装的 DemoTracer', extensions: ['exe'] }] });
  return result.canceled ? null : demoGui.rememberGui(demoGuiRecord(), result.filePaths[0]);
});
let demoGuiInstalling = false;
handleToolOperation('demo:gui-install', async event => {
  ensureTrusted(event); if (demoGuiInstalling) throw new Error('DemoTracer GUI 正在安装，请稍候。');
  demoGuiInstalling = true;
  try {
    const existing = await demoGui.findGui(demoGuiRecord(), demoLocalData());
    if (existing) {
      const answer = await dialog.showMessageBox(windowRef, { type: 'question', title: '更新 DemoTracer', message: `安装或更新为 DemoTracer ${demoRelease().version}？`, detail: '已有程序：' + existing + '\n仅打开程序请使用“打开 DemoTracer”。更新前请关闭 DemoTracer，个人回放库保留。', buttons: ['取消', '继续更新'], defaultId: 0, cancelId: 0 });
      if (answer.response !== 1) return { cancelled: true };
    }
    toolLauncher.assertClosed(/^cs2-demotracer-gui\.exe$/i, 'DemoTracer');
    const result = await dialog.showOpenDialog(windowRef, { title: `选择官方 ${demoGui.installerName} 安装包`, properties: ['openFile'], filters: [{ name: '官方安装包', extensions: ['exe'] }] });
    if (result.canceled) return { cancelled: true };
    const installer = result.filePaths[0];
    const target = await demoGui.installGui(installer, existing ? path.dirname(existing) : path.join(demoLocalData(), 'Programs', 'DemoTracer'), demoGuiRecord());
    await demoGui.launchGui(target); return { executable: target };
  } finally { demoGuiInstalling = false; }
});
ipcMain.handle('demo:gui-folder', async event => {
  ensureTrusted(event); const target = await demoGui.findGui(demoGuiRecord(), demoLocalData());
  if (!target) throw new Error('请先安装或定位 DemoTracer。');
  const error = await shell.openPath(path.dirname(target)); if (error) throw new Error(error); return true;
});
handleToolOperation('demo:gui-uninstall', async event => {
  ensureTrusted(event); if (demoGuiInstalling) throw new Error('DemoTracer 正在安装或卸载，请稍候。');
  demoGuiInstalling = true;
  try {
    const target = await demoGui.findGui(demoGuiRecord(), demoLocalData());
    if (!target) throw new Error('未找到 DemoTracer，请先重新检测或定位程序。');
    toolLauncher.assertClosed(/^cs2-demotracer-gui\.exe$/i, 'DemoTracer');
    const answer = await dialog.showMessageBox(windowRef, { type: 'warning', title: '卸载 DemoTracer GUI', message: '卸载 DemoTracer GUI？', detail: '请先关闭 DemoTracer。将打开官方卸载程序；请保留个人数据，不要勾选删除 Demo 或回放库。CS2 回放插件单独管理。', buttons: ['取消', '打开官方卸载程序'], defaultId: 0, cancelId: 0 });
    if (answer.response !== 1) return { cancelled: true };
    toolLauncher.assertClosed(/^cs2-demotracer-gui\.exe$/i, 'DemoTracer');
    return await demoGui.uninstallGui(target, demoGuiRecord());
  } finally { demoGuiInstalling = false; }
});
handleToolOperation('demo:gui-launch', async event => {
  ensureTrusted(event); const target = await demoGui.findGui(demoGuiRecord(), demoLocalData());
  if (!target) throw new Error('未找到已安装的 DemoTracer，请先安装或定位程序。');
  return demoGui.launchGui(target);
});
ipcMain.handle('inventory:inspect-uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  return require('./cs2-uninstaller.cjs').inspectUninstall({ root, plugin: 'inventory', keepConfig: input.keepConfig !== false });
});
handleToolOperation('inventory:uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.confirmed !== true) return { cancelled: true };
  const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try { requireGameClosed(); return await require('./cs2-uninstaller.cjs').uninstallPayload({ root, keepBackup: input.keepBackup !== false, plugin: 'inventory', keepConfig: input.keepConfig !== false, fingerprint: input.fingerprint }); }
  finally { cs2InstallRunning = false; }
});
ipcMain.handle('inventory:open-folder', async (event, directory) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(directory);
  if (!root || !fsSync.existsSync(path.join(root, 'gameinfo.gi'))) throw new Error('请选择有效的 CS2 游戏目录。');
  const target = path.join(root, 'cfg');
  const { checked } = require('./cs2-uninstaller.cjs');
  if (!await checked(root, 'cfg/rain-alley-inventory.cfg')) throw new Error('请先完成库存插件安装。');
  const error = await shell.openPath(target); if (error) throw new Error(error);
});
handleToolOperation('inventory:launch', async (event, directory) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(directory || appState?.cs2Directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    requireGameClosed();
    const env = await require('./cs2-environment.cjs').environment(root);
    if (!env.enabled) throw new Error('Metamod 入口已关闭。请先在「插件环境」中确认启用，再启动饰品工坊。');
    if (!env.compatible || !env.files.find(item => item.name === '饰品工坊')?.digest) throw new Error('请先检查饰品工坊及共享框架。');
    return await toolLauncher.launchGame(() => launchSteamApp(730, ['-insecure', '+map', 'de_dust2', '+exec', 'rain-alley-inventory.cfg']), '');
  } finally { cs2InstallRunning = false; }
});
ipcMain.handle('cs2:status', async (event, directory) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(directory);
  if (!root) return {};
  let demoVersion = null;
  let inventoryVersion = null;
  const botsDll = 'addons/counterstrikesharp/plugins/BotAI/BotAI.dll';
  const inventoryDll = 'addons/counterstrikesharp/plugins/InventorySimulator/InventorySimulator.dll';
  const mapRotationDll = 'addons/counterstrikesharp/plugins/MapRotation/MapRotation.dll';
  const installedPluginHash = async relative => {
    try {
      const hash = crypto.createHash('sha256');
      for await (const chunk of fsSync.createReadStream(path.join(root, relative))) hash.update(chunk);
      return hash.digest('hex');
    }
    catch { return null; }
  };
  const [botsHash, inventoryHash, mapRotationHash] = await Promise.all([
    installedPluginHash(botsDll), installedPluginHash(inventoryDll), installedPluginHash(mapRotationDll),
  ]);
  const currentHash = (manifest, relative) => manifest.files.find(item => item.path === relative)?.sha256 || null;
  if (inventoryHash) inventoryVersion = [inventoryReleases().current, ...inventoryReleases().historical].find(manifest => manifest.files.some(item => item.path === inventoryDll && item.sha256 === inventoryHash))?.version || null;
  try { demoVersion = JSON.parse(await fs.readFile(path.join(root,'addons/demotracer-install.v1.json'),'utf8')).bundle_version; } catch {}
  const loaderEnabled = await fs.readFile(path.join(root, 'gameinfo.gi'), 'utf8').then(require('./cs2-loader.cjs').hasMetamodEntry).catch(() => false);
  let mapRotationStrategy = 'rotation';
  let mapRotationEnabled = null;
  let mapRotationMaps = null;
  try {
    const config = JSON.parse(await fs.readFile(path.join(root, 'addons/counterstrikesharp/configs/plugins/MapRotation/MapRotation.json'), 'utf8'));
    if (config.strategy === 'banpick') mapRotationStrategy = 'banpick';
    mapRotationEnabled = config.enabled === true;
    mapRotationMaps = cleanMapRotationIds(config.maps);
  } catch {}
  const health = await require('./cs2-health.cjs').scan(root);
  const bots = Boolean(botsHash);
  const inventory = Boolean(inventoryHash);
  const mapRotation = Boolean(mapRotationHash);
  return {
    loaderEnabled, health,
    inventoryVersion,
    inventoryNeedsUpdate: inventory && inventoryHash !== currentHash(inventoryReleases().current, inventoryDll),
    botsNeedsUpdate: bots && botsHash !== currentHash(cs2Payload(), botsDll),
    mapRotationNeedsUpdate: mapRotation && mapRotationHash !== currentHash(mapRotationPayload(), mapRotationDll),
    demoVersion: typeof demoVersion === 'string' ? demoVersion.slice(0,40) : null,
    demo: fsSync.existsSync(path.join(root, 'addons/counterstrikesharp/plugins/DemoTracer/DemoTracer.dll')),
    bots,
    inventory,
    mapRotation,
    mapRotationStrategy,
    mapRotationEnabled,
    mapRotationMaps,
  };
});
handleToolOperation('map-rotation:install', async (event, input = {}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(input.directory);
  if (!root || path.basename(root).toLowerCase() !== 'csgo' || path.basename(path.dirname(root)).toLowerCase() !== 'game' || !fsSync.existsSync(path.join(root, 'gameinfo.gi'))) throw new Error('请选择有效的 CS2 game\\csgo 目录。');
  if (cs2InstallRunning) throw new Error('CS2 插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    requireGameClosed();
    const withRuntime = !await require('./runtime-overlay.cjs').hasCompatibleRuntime(root);
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : appState?.mapRotationDefaultEnabled === true;
    const strategy = input.strategy ?? appState?.mapRotationStrategy ?? 'rotation';
    const maps = cleanMapRotationIds(input.maps || appState?.mapRotationMaps);
    const result = await require('./map-rotation-installer.cjs').installMapRotation({ root, withRuntime, keepBackup: input.keepBackup !== false, enabled, maps, strategy, confirmPlan: installationReview(event, root, '选图工坊') });
    if (result.cancelled) return result;
    await saveAppState({ cs2Directory: root, mapRotationStrategy: strategy, mapRotationDefaultEnabled: enabled, mapRotationMaps: maps });
    return result;
  }
  finally { cs2InstallRunning = false; }
});
ipcMain.handle('map-rotation:runtime-status', async (event, directory) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(directory);
  if (!root) return { compatible: false };
  return { compatible: await require('./runtime-overlay.cjs').hasCompatibleRuntime(root) };
});
ipcMain.handle('map-rotation:inspect-uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  return require('./map-rotation-installer.cjs').inspectMapRotation({ root });
});
handleToolOperation('map-rotation:uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  if (cs2InstallRunning) throw new Error('CS2 插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try { requireGameClosed(); return await require('./map-rotation-installer.cjs').uninstallMapRotation({ root, fingerprint: input.fingerprint, keepBackup: input.keepBackup !== false }); }
  finally { cs2InstallRunning = false; }
});
handleToolOperation('map-rotation:set-enabled', async (event, input = {}) => {
  ensureTrusted(event);
  const root = normalizeCs2Directory(input.directory);
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  const result = await require('./map-rotation-installer.cjs').setMapRotationEnabled({ root, enabled: input.enabled, maps: input.maps, strategy: input.strategy });
  await saveAppState({ mapRotationStrategy: input.strategy, mapRotationDefaultEnabled: result.enabled, mapRotationMaps: result.maps });
  return result;
});
ipcMain.handle('app:open-source-notices', async (event) => {
  ensureTrusted(event);
  return fs.readFile(path.join(app.getAppPath(), 'THIRD_PARTY_NOTICES.md'), 'utf8');
});
ipcMain.handle('cs2:inspect-uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  const root = typeof input.directory === 'string' ? normalizeCs2Directory(input.directory) : null;
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  return require('./cs2-uninstaller.cjs').inspectUninstall({ root, keepConfig: input.keepConfig !== false, removeShared: input.removeShared === true });
});
handleToolOperation('cs2:uninstall', async (event, input = {}) => {
  ensureTrusted(event);
  if (input.confirmed !== true) return { cancelled: true };
  const root = typeof input.directory === 'string' ? normalizeCs2Directory(input.directory) : null;
  if (!root) throw new Error('请先选择 CS2 游戏目录。');
  if (cs2InstallRunning) throw new Error('插件安装或卸载正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    const processes = spawnSync('tasklist.exe', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    if (processes.status !== 0) throw new Error('暂时无法检查游戏是否运行，请稍后重试。');
    if (/"(?:cs2|Panel(?: v1\.[^"]*)?)\.exe"/i.test(processes.stdout)) throw new Error('请先关闭 CS2 和人机增强 Panel，再进行卸载。');
    const result = await require('./cs2-uninstaller.cjs').uninstallPayload({ root, keepBackup: input.keepBackup !== false, keepConfig: input.keepConfig !== false, removeShared: input.removeShared === true, fingerprint: input.fingerprint });
    return result;
  } finally { cs2InstallRunning = false; }
});
async function runCs2Install(root, archive, keepBackup, confirmPlan) {
  if (cs2InstallRunning) throw new Error('另一个安装正在进行，请稍候。');
  cs2InstallRunning = true;
  try {
    const processes = spawnSync('tasklist.exe', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    if (processes.status !== 0) throw new Error('暂时无法检查游戏是否运行，请稍后重试。');
    if (/"(?:cs2|Panel(?: v1\.[^"]*)?)\.exe"/i.test(processes.stdout)) throw new Error('请先关闭 CS2 和人机增强 Panel，再进行安装。');
    const result = await require('./cs2-installer.cjs').installOfficialPayload({ root, archive, keepBackup, confirmPlan });
    if (result.cancelled) return result;
    const panelTarget = path.join(root, cs2Payload().panelFile);
    let panelOpened = false;
    try { await toolLauncher.launch('panel', panelTarget, /^Panel(?: v1\..*)?\.exe$/i, '人机增强 Panel'); panelOpened = true; } catch { /* installation succeeded; manual launch remains available */ }
    return { ...result, panel: panelTarget, panelOpened };
  } finally { cs2InstallRunning = false; }
}
ipcMain.handle('netdisk:resolve', async (event, input) => {
  ensureTrusted(event);
  return resolveNetdiskInput(input);
});

function netdiskAllowedHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return [...NETDISK_API_HOSTS].some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
    || [...NETDISK_PAGE_HOSTS].some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

async function netdiskRequest(options = {}, bridgeId, sourceContents) {
  if (!linkSwiftEnabledFor(sourceContents)) throw new Error('请先在支持的网盘页面中启用 LinkSwift。');
  let currentPage;
  try { currentPage = new URL(sourceContents.getURL()); } catch { throw new Error('当前网页地址无效。'); }
  const sourceProvider = providerFor(currentPage);
  if (!sourceProvider || (!isSharePageUrl(currentPage) && !isLinkSwiftOAuthPageUrl(currentPage))) throw new Error('只有受支持的网盘或百度授权页面可以调用 LinkSwift。');
  const method = String(options.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'HEAD'].includes(method)) throw new Error('LinkSwift 请求方法不受支持。');
  let target;
  try { target = new URL(String(options.url || '')); } catch { throw new Error('LinkSwift 请求地址无效。'); }
  const targetProvider = providerFor(target);
  if (target.protocol !== 'https:' || target.username || target.password || !netdiskAllowedHost(target.hostname) || targetProvider?.id !== sourceProvider.id) throw new Error('LinkSwift 请求地址不在当前网盘的许可范围内。');
  if (String(options.data || '').length > 1_000_000) throw new Error('LinkSwift 请求体过大。');
  const requestKey = `${sourceContents.id}:${String(bridgeId)}`;
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 20_000);
  linkSwiftRequests.set(requestKey, controller);
  try {
    const baseHeaders = {};
    if (options.headers && typeof options.headers === 'object') {
      for (const [key, value] of Object.entries(options.headers)) {
        const name = String(key).trim().toLowerCase();
        if (!/^[a-z0-9-]{1,60}$/.test(name) || ['host', 'origin', 'content-length', 'cookie', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest'].includes(name)) continue;
        const text = String(value ?? '');
        if (text.length <= 4000) baseHeaders[name] = text;
      }
    }
    baseHeaders.accept = baseHeaders.accept || '*/*';
    baseHeaders.referer = baseHeaders.referer || sourceContents.getURL();
    baseHeaders['user-agent'] = baseHeaders['user-agent'] || 'RainAlley-LinkSwift/1.1.3';
    let response;
    let current = target;
    let requestMethod = method;
    let requestData = String(options.data || '');
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      const currentProvider = providerFor(current);
      if (current.protocol !== 'https:' || current.username || current.password || !netdiskAllowedHost(current.hostname) || currentProvider?.id !== sourceProvider.id) throw new Error('LinkSwift 跳转地址不在当前网盘的许可范围内。');
      const headers = { ...baseHeaders };
      if (current.origin !== target.origin) {
        delete headers.authorization;
        delete headers['proxy-authorization'];
      }
      const cookies = await sourceContents.session.cookies.get({ url: current.toString() }).catch(() => []);
      if (cookies.length) headers.cookie = cookies.map((item) => `${item.name}=${item.value}`).join('; ');
      try {
        response = await fetch(current.toString(), { method: requestMethod, headers, body: requestMethod === 'GET' || requestMethod === 'HEAD' ? undefined : requestData, redirect: 'manual', signal: controller.signal });
      } catch (cause) {
        if (timedOut) throw new Error('LinkSwift 请求超时。');
        if (controller.signal.aborted) throw new Error('LinkSwift 请求已取消。');
        throw new Error('LinkSwift 请求失败。');
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('location');
      if (!location || redirects === 5) throw new Error('LinkSwift 跳转次数超出限制。');
      current = new URL(location, current);
      if ([301, 302, 303].includes(response.status) && requestMethod === 'POST') { requestMethod = 'GET'; requestData = ''; }
    }
    const responseHeadersObject = Object.fromEntries(response.headers.entries());
    const responseHeaders = Object.entries(responseHeadersObject).map(([key, value]) => `${key}: ${value}`).join('\r\n');
    const chunks = [];
    let size = 0;
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        let item;
        try { item = await reader.read(); } catch (cause) {
          if (timedOut) throw new Error('LinkSwift 响应读取超时。');
          if (controller.signal.aborted) throw new Error('LinkSwift 请求已取消。');
          throw new Error('LinkSwift 响应读取失败。');
        }
        const { done, value } = item;
        if (done) break;
        size += value.byteLength;
        if (size > 4_000_000) { await reader.cancel(); throw new Error('LinkSwift 响应过大，已停止读取。'); }
        chunks.push(Buffer.from(value));
      }
    }
    const rawBody = Buffer.concat(chunks);
    const responseType = ['arraybuffer', 'blob'].includes(String(options.responseType || '').toLowerCase())
      ? String(options.responseType).toLowerCase() : 'text';
    const binary = responseType === 'text' ? null : rawBody.toString('base64');
    const responseText = rawBody.toString('utf8');
    return {
      status: response.status,
      statusText: response.statusText,
      readyState: 4,
      finalUrl: response.url || current.toString(),
      responseHeaders,
      responseHeadersObject,
      responseText,
      response: responseType === 'text' ? responseText : binary,
      responseType,
      responseBase64: binary,
    };
  } finally {
    clearTimeout(timeout);
    linkSwiftRequests.delete(requestKey);
  }
}

ipcMain.handle('site:netdisk-request', async (event, message = {}) => {
  if (!linkSwiftEnabledFor(event.sender) || !Number.isSafeInteger(message.id) || message.id < 1) throw new Error('不允许的网盘页面请求。');
  return netdiskRequest(message.options || {}, message.id, event.sender);
});
ipcMain.on('site:netdisk-abort', (event, id) => {
  if (!linkSwiftEnabledFor(event.sender) || !Number.isSafeInteger(id) || id < 1) return;
  linkSwiftRequests.get(`${event.sender.id}:${String(id)}`)?.abort();
});
ipcMain.on('site:linkswift-storage', (event, message = {}) => {
  if (!linkSwiftEnabledFor(event.sender)) return;
  let current;
  try { current = new URL(event.sender.getURL()); } catch { return; }
  const provider = providerFor(current);
  if (!provider || (!isSharePageUrl(current) && !isLinkSwiftOAuthPageUrl(current)) || !message || typeof message.key !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(message.key) || ['__proto__', 'prototype', 'constructor'].includes(message.key)) return;
  loadLinkSwiftValues().catch(() => {});
  linkSwiftValues[provider.id] ||= {};
  let syncMessage;
  if (message.action === 'delete') delete linkSwiftValues[provider.id][message.key];
  else if (message.action === 'set') {
    let raw;
    try { raw = JSON.stringify(message.value); } catch { return; }
    if (raw === undefined || raw.length > 64_000) return;
    const store = linkSwiftValues[provider.id];
    if (!Object.prototype.hasOwnProperty.call(store, message.key) && Object.keys(store).length >= 200) return;
    const nextValue = JSON.parse(raw);
    if (JSON.stringify({ ...store, [message.key]: nextValue }).length > 500_000) return;
    Object.defineProperty(store, message.key, { value: nextValue, enumerable: true, configurable: true, writable: true });
    syncMessage = { action: 'set', key: message.key, value: nextValue };
  }
  else return;
  if (message.action === 'delete') syncMessage = { action: 'delete', key: message.key };
  for (const contents of linkSwiftContents.values()) {
    if (contents === event.sender || contents.isDestroyed()) continue;
    let recipient;try{recipient=new URL(contents.getURL());}catch{continue;}
    if(providerFor(recipient)?.id!==provider.id || (!isSharePageUrl(recipient)&&!isLinkSwiftOAuthPageUrl(recipient)))continue;
    contents.send('site:linkswift-storage-sync', syncMessage);
  }
  saveLinkSwiftValues().catch(() => {});
});
ipcMain.handle('site:clipboard', async (event, value) => {
  if (!linkSwiftEnabledFor(event.sender)) throw new Error('不允许的网页剪贴板请求。');
  let currentPage;
  try { currentPage = new URL(event.sender.getURL()); } catch { throw new Error('当前网页地址无效。'); }
  if (!providerFor(currentPage) || (!isSharePageUrl(currentPage) && !isLinkSwiftOAuthPageUrl(currentPage))) throw new Error('当前网页不是受支持的网盘或授权页面。');
  const text = typeof value === 'string' ? value.slice(0, 100_000) : '';
  await clipboard.writeText(text);
  return true;
});
function injectLinkSwiftInto(contents,provider,options={}) {
  if(!contents||contents.isDestroyed())return Promise.reject(new Error('网页标签已关闭。'));
  const epoch=linkSwiftEpoch.get(contents.id)||0,previous=linkSwiftInjections.get(contents.id);
  if(previous?.epoch===epoch)return previous.promise;
  const promise=performLinkSwiftInjection(contents,provider,options);
  linkSwiftInjections.set(contents.id,{epoch,promise});
  promise.finally(()=>{if(linkSwiftInjections.get(contents.id)?.promise===promise)linkSwiftInjections.delete(contents.id);}).catch(()=>{});
  return promise;
}
async function performLinkSwiftInjection(contents, provider, { allowOAuthPage = false } = {}) {
  if (!contents || contents.isDestroyed()) throw new Error('请先打开网盘分享页。');
  const epoch=linkSwiftEpoch.get(contents.id)||0;
  const stillAllowed=()=>!contents.isDestroyed() && (linkSwiftEpoch.get(contents.id)||0)===epoch && (allowOAuthPage ? linkSwiftWanted.has(linkSwiftAuthOwners.get(BrowserWindow.fromWebContents(contents))) : linkSwiftWanted.has(contents.id));
  let current;
  try { current = new URL(contents.getURL()); } catch { throw new Error('当前网页地址无效。'); }
  const currentProvider = provider || providerFor(current);
  const pageAllowed = isSharePageUrl(current) || (allowOAuthPage && isLinkSwiftOAuthPageUrl(current));
  if (current.protocol !== 'https:' || !currentProvider || !pageAllowed) throw new Error('当前页面不是受支持的网盘分享页。');
  const marker = await contents.executeJavaScript('Boolean(window.__rainAlleyLinkSwiftInjected)', true).catch(() => false);
  if(!stillAllowed())throw new Error('助手已关闭或页面已跳转，请重新选择。');
  if (marker) { enableLinkSwiftContents(contents); return { injected: true, reused: true, provider: currentProvider.name }; }
  await loadLinkSwiftValues();
  const state = linkSwiftValues[currentProvider.id] || {};
  const resources = {
    SwalLigt: await fs.readFile(path.join(__dirname, 'linkswift', 'sweetalert2-11.4.8.min.css'), 'utf8'),
    SwalDark: await fs.readFile(path.join(__dirname, 'linkswift', 'sweetalert2-theme-dark-5.0.26.min.css'), 'utf8'),
  };
  const setup = `(function(){
      if (window.__rainAlleyLinkSwiftBridge) return;
      window.__rainAlleyLinkSwiftBridge = true;
      window.__rainAlleyLinkSwiftStore = window.__rainAlleyLinkSwiftStore || Object.assign(Object.create(null), ${JSON.stringify(state)});
      window.__rainAlleyLinkSwiftResources = ${JSON.stringify(resources)};
      var seq = 0, pending = new Map();
      window.addEventListener('message', function(event){ if(event.source!==window || event.origin!==location.origin)return; var data = event && event.data; if (!data) return; if (data.__rainAlleyLinkSwiftStorageSync === true && typeof data.key === 'string') { if (data.action === 'delete') delete window.__rainAlleyLinkSwiftStore[data.key]; else if (data.action === 'set') Object.defineProperty(window.__rainAlleyLinkSwiftStore, data.key, {value:data.value, enumerable:true, configurable:true, writable:true}); return; } if (data.__rainAlleyLinkSwiftResponse !== true) return; var task = pending.get(data.id); if (!task) return; pending.delete(data.id); data.ok ? task.resolve(data.result) : task.reject(new Error(data.error || '请求失败')); });
      function request(options,onId){ return new Promise(function(resolve,reject){ var id = ++seq; if(onId) onId(id); pending.set(id,{resolve:resolve,reject:reject}); window.postMessage({__rainAlleyLinkSwiftRequest:true,id:id,options:options}, '*'); setTimeout(function(){ if(pending.has(id)){ pending.delete(id); reject(new Error('请求超时')); } }, 25000); }); }
      window.GM_info = { script: { author: 'hmjz100、油小猴', name: 'LinkSwift', version: '1.1.3', icon: '' }, scriptHandler: 'Rain Alley', version: '1.0' };
      window.GM_getValue = function(key, fallback){ return Object.prototype.hasOwnProperty.call(window.__rainAlleyLinkSwiftStore,key) ? window.__rainAlleyLinkSwiftStore[key] : fallback; };
      window.GM_setValue = function(key,value){ window.__rainAlleyLinkSwiftStore[key] = value; window.postMessage({__rainAlleyLinkSwiftStorage:true,action:'set',key:String(key),value:value}, '*'); };
      window.GM_deleteValue = function(key){ delete window.__rainAlleyLinkSwiftStore[key]; window.postMessage({__rainAlleyLinkSwiftStorage:true,action:'delete',key:String(key)}, '*'); };
      window.GM_setClipboard = function(value){ window.postMessage({__rainAlleyLinkSwiftClipboard:true,value:String(value||'')}, '*'); };
      window.GM_registerMenuCommand = function(){}; window.GM_openInTab = function(url){ window.open(String(url||''), '_blank'); }; window.GM_getResourceText = function(name){ return window.__rainAlleyLinkSwiftResources[String(name || '')] || ''; };
      window.GM_xmlhttpRequest = function(options){
        var callbacks = options || {}, aborted = false, settled = false, requestId = 0;
        var promise = request({url:callbacks.url,method:callbacks.method,headers:callbacks.headers,data:callbacks.data,responseType:callbacks.responseType}, function(id){requestId=id;});
        if (callbacks.onloadstart) callbacks.onloadstart({readyState: 1});
        promise.then(function(result){
          if (aborted || settled) return;
          settled = true;
          var payload = Object.assign({}, result, { responseText: result.responseText, responseHeaders: result.responseHeaders });
          if (result.responseBase64 && result.responseType === 'arraybuffer') {
            var raw = atob(result.responseBase64), bytes = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
            payload.response = bytes.buffer;
          } else if (result.responseBase64 && result.responseType === 'blob') {
            var encoded = atob(result.responseBase64), data = new Uint8Array(encoded.length);
            for (var j = 0; j < encoded.length; j += 1) data[j] = encoded.charCodeAt(j);
            var contentType = result.responseHeadersObject && (result.responseHeadersObject['content-type'] || result.responseHeadersObject['Content-Type']) || 'application/octet-stream';
            payload.response = new Blob([data], { type: contentType });
          } else payload.response = result.response;
          if (callbacks.onprogress) callbacks.onprogress({ loaded: result.responseText ? result.responseText.length : 0, total: result.responseText ? result.responseText.length : 0, lengthComputable: true });
          if (callbacks.onreadystatechange) callbacks.onreadystatechange(Object.assign({}, payload, { readyState: 2 }));
          if (aborted) return;
          if (result.responseType === 'text' && String(callbacks.responseType || '').toLowerCase() === 'json') { try { payload.response = JSON.parse(result.responseText); } catch { payload.response = null; } }
          if (callbacks.onreadystatechange) callbacks.onreadystatechange(Object.assign({}, payload, { readyState: 4 }));
          callbacks.onload && callbacks.onload(payload);
        }).catch(function(error){
          if (aborted || settled) return;
          settled = true;
          callbacks.onerror && callbacks.onerror({ error: String(error && error.message || error) });
        });
        return { abort:function(){ if(aborted || settled) return; aborted = true; settled = true; window.postMessage({__rainAlleyLinkSwiftAbort:true,id:requestId}, '*'); callbacks.onabort && callbacks.onabort({}); } };
      };
    })();
    window.__rainAlleyLinkSwiftInjected = true;`;
  const files = ['jquery-3.6.0.min.js', 'sweetalert2-11.4.8.min.js', 'md5-0.7.3.min.js', 'sha256-0.11.1.min.js', 'LinkSwift-1.1.3.user.js'];
  const scripts = [setup, ...await Promise.all(files.map((file) => fs.readFile(path.join(__dirname, 'linkswift', file), 'utf8')))];
  if(!stillAllowed() || contents.getURL()!==current.href)throw new Error('助手已关闭或页面已跳转，请重新选择。');
  enableLinkSwiftContents(contents);
  try {
    await contents.executeJavaScript(scripts.join('\n'), true);
  } catch (cause) {
    abortLinkSwiftRequests(contents);
    throw cause;
  }
  return { injected: true, reused: false, provider: currentProvider.name, version: '1.1.3' };
}

ipcMain.handle('site:inject-linkswift', async (event, tabId) => {
  ensureBrowser(event);

  return setLinkSwiftEnabled(tabId,true);
});

ipcMain.handle('site:register-tab', (event, tabId) => { ensureBrowser(event); if (typeof tabId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(tabId)) throw new Error('网页标签地址无效。'); desk.owners.set(tabId,BrowserWindow.fromWebContents(event.sender));websiteTabIds.add(tabId); return true; });
ipcMain.handle('site:activate', (event, tabId) => { ensureBrowser(event); if (typeof tabId !== 'string') return null; return activateWebsiteTab(tabId); });
ipcMain.handle('site:open', async (event, value, approved, tabId) => { ensureBrowser(event); if(desk.owners.get(tabId)!==desk.browser())throw Error('请先创建网页标签。');return openWebsite(value, approved === true, tabId); });
ipcMain.handle('clock:sync-network-time', async (event) => {
  ensureTrusted(event);
  const requestStartedAt = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let timeout;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    let request;
    try {
      request = net.request({ method: 'HEAD', url: 'https://www.baidu.com/' });
      request.setHeader('Cache-Control', 'no-cache, no-store, max-age=0');
      request.setHeader('Pragma', 'no-cache');
    } catch {
      finish(null);
      return;
    }
    timeout = setTimeout(() => {
      request.abort();
      finish(null);
    }, 5000);
    request.on('response', (response) => {
      const responseReceivedAt = Date.now();
      const rawDate = response.headers.date;
      const serverTime = Date.parse(Array.isArray(rawDate) ? rawDate[0] : rawDate);
      if (response.statusCode < 200 || response.statusCode >= 300 || !Number.isFinite(serverTime)) {
        finish(null);
        return;
      }
      finish({ serverTime, requestStartedAt, responseReceivedAt });
    });
    request.on('error', () => finish(null));
    request.end();
  });
});
ipcMain.handle('home:quote', async (event) => {
  ensureTrusted(event);
  const response = await net.fetch('https://v1.hitokoto.cn/?c=k&encode=json&max_length=48', {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('哲理语句服务暂不可用。');
  const result = await response.json();
  const text = typeof result?.hitokoto === 'string' ? result.hitokoto.trim() : '';
  if (!text || text.length > 120 || result.type !== 'k') throw new Error('哲理语句响应格式无效。');
  const author = typeof result.from_who === 'string' ? result.from_who.trim() : '';
  const work = typeof result.from === 'string' ? result.from.trim() : '';
  const source = [author, work].filter(Boolean).join(' · ').slice(0, 100);
  return { text, source, type: result.type };
});
ipcMain.handle('site:open-external-protocol', async (event, value, approved) => {
  ensureBrowser(event);
  if (approved !== true) throw new Error('请先确认外部应用地址。');
  const url = externalProtocol(value, appState?.allowExternalProtocols);
  try { await shell.openExternal(url); } catch { throw new Error('未能打开对应应用，请确认电脑已安装该应用并注册此协议。'); }
  return true;
});
ipcMain.handle('site:set-bounds', (event, value, tabId) => { ensureBrowser(event); return websiteBounds(value, tabId, BrowserWindow.fromWebContents(event.sender)); });
// Native child views sit above DOM dialogs. Capture before hiding the child so
// the current page remains visible under the modal without accepting input.
ipcMain.handle('site:capture-background', async (event, tabId) => {
  ensureBrowser(event); const view = websiteViews.get(tabId || activeWebsiteId);
  if (!view || view.webContents.isDestroyed() || tabId !== activeWebsiteId) return null;
  const bounds = view.getBounds(); if (!bounds.width || !bounds.height) return null;
  const snapshot = await view.webContents.capturePage();
  if (view.webContents.isDestroyed() || tabId !== activeWebsiteId) return null;
  return { dataUrl: snapshot.toDataURL(), bounds };
});
ipcMain.handle('site:close', (event, tabId) => { ensureBrowser(event); const result = closeWebsite(typeof tabId === 'string' ? tabId : ''); desk.browser()?.webContents.send('desktop:site-closed', { tabId }); return result; });
ipcMain.handle('site:clear-data', async (event) => {
  ensureTrusted(event);
  const siteSession = session.fromPartition('persist:rain-alley-sites');
  await Promise.all([siteSession.clearStorageData(), siteSession.clearCache(), siteSession.clearAuthCache()]);
  for (const view of websiteViews.values()) if (!view.webContents.isDestroyed()) view.webContents.reload();
  return true;
});
ipcMain.handle('site:reload', (event, tabId) => { ensureBrowser(event); const view = websiteViews.get(tabId || activeWebsiteId); if (view) return view.webContents.reload(); return false; });
ipcMain.handle('site:go-back', (event, tabId) => { ensureBrowser(event); const contents = websiteViews.get(tabId || activeWebsiteId)?.webContents; if (contents?.navigationHistory.canGoBack()) { contents.navigationHistory.goBack(); return true; } return false; });
ipcMain.handle('site:go-forward', (event, tabId) => { ensureBrowser(event); const contents = websiteViews.get(tabId || activeWebsiteId)?.webContents; if (contents?.navigationHistory.canGoForward()) { contents.navigationHistory.goForward(); return true; } return false; });

async function checkForAccountUpdate() {
  if (!hasAccount()) return;
  const updater = getAppUpdater();
  await updater.check();
  if (updater !== appUpdater || !hasAccount()) return;
  const failure = path.join(updateWorkspace(), 'install-failed.txt');
  if (fsSync.existsSync(failure)) { updater.reportFailure(); await fs.rm(failure, { force: true }).catch(() => {}); }
}
app.whenReady().then(async () => {
  try {
    await registerAppProtocol();
    const configPath = path.join(__dirname, 'cloudflare-config.json');
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    const parsedApi = new URL(config.apiBaseUrl);
    if (parsedApi.protocol !== 'https:' || !ACCOUNT_API_HOSTS.has(parsedApi.hostname) || parsedApi.username || parsedApi.password || parsedApi.pathname !== '/') {
      throw new Error('Cloudflare API 地址必须是受信任的 HTTPS 账号服务域名。');
    }
    apiBaseUrl = parsedApi.toString().replace(/\/$/, '');
  } catch (cause) {
    console.error(`[cloudflare-config] ${String(cause?.message || 'missing').slice(0, 160)}`);
  }
  offlineMode = (await loadAppState()).offlineMode;
  await ensureDownloadDirectory();
  createWindow();
  if (agentJob) void acceptAgentJob(agentJob);
  if (process.env.RAIN_ALLEY_TEST_MODE !== '1') setInterval(() => void checkForAccountUpdate(), 6 * 60 * 60 * 1000).unref();
  app.on('activate', showHome);
}).catch((cause) => { console.error(`[startup-failed] ${String(cause?.message || 'unknown').slice(0, 180)}`); app.quit(); });

app.on('before-quit', () => { quitting = true;desk.closeAll(); closeWebsite(); });
app.on('window-all-closed', () => { if (quitting) app.quit(); });
const acceptAgentJob = require('./agent-bridge.cjs')({
  ipcMain, dialog, parent:()=>windowRef, account:()=>hasAccount()?authSession.username:null,
  publish:body=>requestApi('/api/tools',{method:'POST',body,token:authSession.token})
});
app.on('second-instance', (_event,_argv,_cwd,data) => {
  if (data?.agentJob) void acceptAgentJob(data.agentJob);
  if (!app.isReady()) return; // The first startup will create and show its window.
  if (!windowRef || windowRef.isDestroyed()) { createWindow(); return; }
  if (windowRef.isMinimized()) windowRef.restore();
  windowRef.show(); windowRef.focus();
  // Preserve the current tool, form and native view instead of navigating home.
});


