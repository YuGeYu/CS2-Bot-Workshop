const { app, BrowserWindow, WebContentsView, ipcMain, dialog, utilityProcess } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function registerPlayerTools({ ensureTrusted, requestApi, brandWindow, getToken, getParent, openWebsiteTab }) {
  const hosts = new Map();
  const schema = import('./player-tool-schema.js');
  let draftWrites = Promise.resolve();
  const draftPath = () => path.join(app.getPath('userData'), 'player-tool-draft.json');
  function requireSession() { if (!getToken()) throw new Error('登录后才能使用玩家作品社区。'); }
  const handle = (name, fn) => ipcMain.handle('community:' + name, (event, ...args) => { ensureTrusted(event); requireSession(); return fn(...args); });
  handle('list', (before, mine) => {
    if (before != null && (!Number.isSafeInteger(before) || before < 1)) throw new Error('分页位置无效。');
    return requestApi('/api/tools?' + new URLSearchParams({ ...(before ? {before:String(before)}:{}), ...(mine?{mine:'1'}:{}) }), {token:getToken()});
  });
  const validId = id => { if (!Number.isSafeInteger(id) || id < 1) throw new Error('工具编号无效。'); return id; };
  handle('get', id => requestApi('/api/tools/' + validId(id), {token:getToken()}));
  handle('publish', async input => {
    if (!getToken()) throw new Error('请登录后再发布工具。');
    const tool = (await schema).cleanTool(input);
    if (input.id) { validId(input.id); tool.revision = input.revision; }
    return requestApi('/api/tools' + (input.id?'/'+input.id:''), {method:input.id?'PUT':'POST',body:tool,token:getToken()});
  });
  handle('delete', id => requestApi('/api/tools/' + validId(id), {method:'DELETE',token:getToken()}));
  handle('load-draft', async () => { try { return JSON.parse(await fs.readFile(draftPath(),'utf8')); } catch { return null; } });
  handle('save-draft', draft => {
    const raw = JSON.stringify(draft);
    if (Buffer.byteLength(raw)>327680) throw new Error('草稿超过 320 KiB，请精简代码。');
    draftWrites = draftWrites.catch(()=>{}).then(async()=>{
    await fs.mkdir(path.dirname(draftPath()),{recursive:true});
    await fs.writeFile(draftPath()+'.tmp',raw,'utf8');
    await fs.rename(draftPath()+'.tmp',draftPath());
    return true;
    });
    return draftWrites;
  });
  handle('import', async kind => {
    if (!['html','backend'].includes(kind)) throw new Error('文件类型无效。');
    const picked = await dialog.showOpenDialog(getParent(), {title:kind==='html'?'导入 HTML 页面':'导入 JavaScript 后端',properties:['openFile'],filters:[{name:kind==='html'?'HTML 页面':'JavaScript 后端',extensions:kind==='html'?['html','htm']:['js','cjs']}]});
    if (picked.canceled) return null;
    const max = (await schema).TOOL_LIMITS[kind];
    if ((await fs.stat(picked.filePaths[0])).size > max) throw new Error('源码文件超过大小上限。');
    return fs.readFile(picked.filePaths[0],'utf8');
  });
  let dock, ticket=0;
  function closeDock(){
    ticket++;
    if(!dock)return;
    const {view,window}=dock;dock=null;
    if(!window.isDestroyed())window.contentView.removeChildView(view);
    if(!view.webContents.isDestroyed())view.webContents.close({waitForBeforeUnload:false});
  }
  ipcMain.handle('community:dock-bounds',(event,rect)=>{
    ensureTrusted(event);
    if(event.sender!==getParent()?.webContents)return;
    if(!rect){closeDock();return}
    if(!dock||dock.view.webContents.isDestroyed())return;
    const [w,h]=dock.window.getContentSize();
    const x=Math.min(w,Math.max(0,Math.round(rect.x))),y=Math.min(h,Math.max(0,Math.round(rect.y)));
    dock.view.setBounds({x,y,width:rect.hide?0:w-x,height:rect.hide?0:h-y});
  });
  ipcMain.handle('community:open', async (event,input,inline,navId) => {
    ensureTrusted(event); requireSession();
    const embedded=inline===true&&event.sender===getParent()?.webContents;
    if(embedded)closeDock();
    const current=ticket;
    let tool;
    if (typeof input === 'number') tool = (await requestApi('/api/tools/'+validId(input),{token:getToken()})).tool;
    else tool = { ...(await schema).cleanTool(input), owner:'本机草稿' };
    requireSession();
    if (tool.backend) { try { new (require('node:vm').Script)(tool.backend); } catch(cause) { throw new Error('后端 JavaScript 语法有误：'+cause.message); } }
    if(embedded&&current!==ticket)return;
    return openTool(tool,embedded,typeof input==='number'?'community-'+input:
      /^local-[a-f0-9-]{36}$/.test(navId)?navId:'');
  });
  function state(event) {
    requireSession();
    const host = hosts.get(event.sender.id);
    if (!host || event.senderFrame !== event.sender.mainFrame) throw new Error('不允许的工具调用。');
    return host;
  }
  ipcMain.handle('player-tool:choose', async (event, kind) => {
    const host = state(event);
    if (!['directory','file'].includes(kind)) throw new Error('选择类型无效。');
    const selected = await dialog.showOpenDialog(host.window,{title:host.tool.name+' · 选择'+(kind==='directory'?'目录':'文件'),properties:[kind==='directory'?'openDirectory':'openFile']});
    return selected.canceled ? null : selected.filePaths[0];
  });
  async function external(url) {
    const u = new URL(url);
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password || String(url).length>4096) throw new Error('仅支持网页和网盘链接。');
    return openWebsiteTab(u.href, '玩家工具 · 网页资源');
  }
  ipcMain.handle('player-tool:link', (event,url) => {state(event); return external(url);});
  ipcMain.handle('player-tool:call', async (event,action,args) => {
    const host = state(event);
    if (!host.tool.backend) throw new Error('这个作品没有后端功能。');
    if (host.busy) throw new Error('工具正在处理，请稍候。');
    if (typeof action !== 'string' || !/^[\w.-]{1,64}$/.test(action) || Buffer.byteLength(JSON.stringify(args) || '')>65536) throw new Error('操作名称或参数无效。');
    host.busy = true;
    try {
      if (!host.child) {
        const consent = await dialog.showMessageBox(host.window,{type:'question',title:'允许工具执行本机后端？',message:host.tool.name+' · '+host.tool.owner,detail:'此工具未经检验。后端拥有当前 Windows 用户的文件、网络及程序执行权限，可安装程序和修改文件。仅在信任作者与源码时允许。本次许可仅适用于当前工具窗口。关闭窗口会停止后端进程，已经启动的外部程序仍可能继续运行。',buttons:['取消','允许本次运行'],defaultId:0,cancelId:0,noLink:true});
        if (consent.response !== 1) throw new Error('已取消本机后端运行，仍可继续浏览页面。');
        if (host.window.isDestroyed()||event.sender.isDestroyed()) throw new Error('工具窗口已关闭。');
        const hash = crypto.createHash('sha256').update(host.tool.backend).digest('hex');
        const dir = path.join(app.getPath('userData'),'player-tools',hash);
        await fs.mkdir(dir,{recursive:true});
        await fs.writeFile(path.join(dir,'backend.cjs'),host.tool.backend,'utf8');
        host.child = utilityProcess.fork(path.join(__dirname,'player-tool-runner.cjs'),[path.join(dir,'backend.cjs'),dir],{cwd:dir,serviceName:'玩家工具：'+host.tool.name,stdio:'ignore',execArgv:['--max-old-space-size=128'],env:Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','PATH','USERPROFILE','APPDATA','LOCALAPPDATA'].filter(key=>process.env[key]).map(key=>[key,process.env[key]]))});
        const child = host.child;
        child.once('exit',()=>{if(host.child===child)host.child=null;});
      }
      return await new Promise((resolve,reject) => {
        const child = host.child;
        const cleanup = () => {clearTimeout(timer);child.removeListener('message',message);child.removeListener('exit',exit);host.pending=null;};
        const message = data => {if(data.id !== 1)return;cleanup();data.error?reject(new Error(data.error)):resolve(data.result);};
        const exit = () => {cleanup();host.child=null;reject(new Error('工具后端已退出。'));};
        const timer = setTimeout(()=>{cleanup();child.kill();host.child=null;reject(new Error('后端运行超过 60 秒，已停止；请将长任务拆分为多步。'));},60000);
        host.pending=()=>{cleanup();reject(new Error('工具窗口已关闭。'));};
        child.on('message',message);child.once('exit',exit);
        child.postMessage({id:1,action,args});
      });
    } finally {host.busy=false;}
  });
  ipcMain.on('player-tool:activity',event=>{
    const id=hosts.get(event.sender.id)?.navId;
    if(id&&event.senderFrame===event.sender.mainFrame)getParent()?.webContents.send('desk:event',{type:'activity',id});
  });
  async function openTool(tool,embedded,navId) {
    if (hosts.size >= 8) throw new Error('最多同时打开 8 个玩家作品，请先关闭一个窗口。');
    const options={width:1040,height:780,minWidth:480,minHeight:400,title:tool.name+' · 未经检验',icon:path.join(__dirname,'../assets/rain-alley.ico'),autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'player-tool-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,partition:'player-tool-'+crypto.randomUUID(),webSecurity:true,navigateOnDragDrop:false}};
    const win=embedded?new WebContentsView({webPreferences:options.webPreferences}):new BrowserWindow(options);
    if(embedded){
      const window=getParent();
      dock={view:win,window}; window.contentView.addChildView(win);
      win.setBounds({x:0,y:0,width:0,height:0});
    }else brandWindow(win);
    const host = { navId,window:embedded?getParent():win,embedded,tool,child:null,busy:false,pending:null };
    hosts.set(win.webContents.id,host);
    const isolatedSession = win.webContents.session;
    isolatedSession.setPermissionRequestHandler((_web,_permission,callback)=>callback(false));
    isolatedSession.setPermissionCheckHandler(()=>false);
    isolatedSession.on('will-download',event=>event.preventDefault());
    const csp = "default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src https: data:; font-src https:; connect-src https:; media-src https:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
    isolatedSession.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,'Content-Security-Policy':[csp]}}));
    const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    // Use an opaque data origin; no app origin, account cookies or account bridge.
    const banner = `<aside style="position:relative;z-index:2147483647;display:block!important;padding:14px 20px;background:linear-gradient(115deg,#e5edff,#fae5ef);color:#253049;font:14px/1.6 'Microsoft YaHei UI',sans-serif"><strong>${escape(tool.name)}</strong> · ${escape(tool.owner || '玩家作品')}<br>未经检验，请擦亮眼睛选择合适的那一个${(tool.links||[]).map((url,index)=>`<br><a href="${escape(url)}" target="_blank">资源网盘链接 ${index+1}</a>`).join('')}</aside>`;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${banner}${tool.html}</body></html>`;
    win.webContents.on('will-navigate',(event,url)=>{event.preventDefault();external(url).catch(()=>{});});
    win.webContents.setWindowOpenHandler(({url})=>{external(url).catch(()=>{});return {action:'deny'};});
    win.webContents.on('page-title-updated',event=>{event.preventDefault();});
    const webId = win.webContents.id;
    win.webContents.once('destroyed',()=>{hosts.delete(webId);host.pending?.();host.child?.kill();isolatedSession.closeAllConnections().catch(()=>{});});
    await win.webContents.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    return {opened:true};
  }
  return () => {closeDock();for(const host of hosts.values())if(!host.embedded&&!host.window.isDestroyed())host.window.destroy()};
}
module.exports = { registerPlayerTools };
