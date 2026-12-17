const { app, BrowserWindow, ipcMain, dialog, session, shell, Notification } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path');


module.exports = function desk({configureBrowser,openExternalPage,ensureTrusted,parent,brandWindow,api,version,selectRelease,preferences,toolsBusy,closeTab}){
  const windows=new Map(), owners=new Map();
  const folder=()=>app.getPath('userData');
  const send=(win,value)=>{if(win&&!win.isDestroyed())win.webContents.send('desk:event',value)};
  const broadcast=(value,except)=>{for(const w of [parent(),...windows.values()])if(w?.webContents!==except)send(w,value)};
  const owner=id=>owners.get(id)||parent();
  const closeAll=()=>{for(const w of [...windows.values()])if(!w.isDestroyed())w.destroy()};
  const prefsFile=()=>path.join(folder(),'workbench-settings.json');
  let prefs={systemBrowser:false,mode:'workshop',shake:false,sound:'default'};
  let ready=fs.readFile(prefsFile(),'utf8').then(s=>Object.assign(prefs,JSON.parse(s))).catch(()=>{});
  // Serialize independent controls so rapid changes never interleave JSON writes.
  let writing=Promise.resolve();
  function savePrefs(patch){
    const task=writing.then(async()=>{
      const next={...prefs,...patch};
      await fs.writeFile(prefsFile(),JSON.stringify(next));
      Object.assign(prefs,next);return {...prefs};
    });
    writing=task.catch(()=>{});return task;
  }
  const locations=()=>({data:folder(),logs:app.getPath('logs'),resources:path.join(folder(),'resource-packages'),downloads:preferences()?.downloadDirectory});
  async function notify(title,body){
    await ready;
    if(prefs.mode==='off')return;
    const win=parent();
    const native=prefs.mode==='windows'&&Notification.isSupported();
    if(native)new Notification({title,body,silent:true}).show();
    let audio='';
    if(prefs.sound==='custom'&&prefs.file){
      try{const stat=await fs.stat(prefs.file);if(stat.size<=4194304)audio='data:audio/'+(prefs.file.endsWith('.wav')?'wav':'mpeg')+';base64,'+(await fs.readFile(prefs.file)).toString('base64')}catch{}
    }
    send(win,{type:'notice',message:native?'':title+' · '+body,sound:prefs.sound,audio});
    if(prefs.shake&&win?.isVisible()&&!win.isMaximized()&&!win.isMinimized()&&!win.isFullScreen()&&!win.shaking){
      win.shaking=true;
      const [x,y]=win.getPosition();
      try{for(const dx of [-4,4,-3,3,0]){
        if(win.isDestroyed()||win.isMaximized())break;
        win.setPosition(x+dx,y);await new Promise(r=>setTimeout(r,42));
      }}finally{win.shaking=false}
    }
  }
  const browser=()=>windows.get('browser');
  let browserReady=false;
  const pending=[];
  async function route(request){
    await ready;
    await writing;
    if(request.type==='link'&&prefs.systemBrowser===true)return openExternalPage(request.url);
    if(browserReady&&browser()){
      send(browser(),request);
    }else pending.push(request);
    return open('browser');
  }
  async function open(key){
    if(!/^(browser|settings|feedback|updates|tool:[a-z0-9_-]{1,100})$/.test(key))throw Error('未知窗口。');
    const old=windows.get(key);
    if(old){if(old.isMinimized())old.restore();old.show();old.focus();return true}
    const tool=key.startsWith('tool:'),wide=tool||key==='browser'||key==='settings';
    const win=new BrowserWindow({width:wide?1320:850,height:wide?880:710,minWidth:wide?940:630,minHeight:560,
      show:false,frame:false,autoHideMenuBar:true,backgroundColor:'#1c2029',title:'CS2人机工坊',
      webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}});
    windows.set(key,win);brandWindow(win);
    if(key==='browser'){
      configureBrowser(win);
      win.webContents.on('did-start-navigation',(_event,_url,inPlace,mainFrame)=>{if(mainFrame&&!inPlace)browserReady=false});
    }
    win.on('maximize',()=>win.webContents.send('desktop:window-state',true));
    win.on('unmaximize',()=>win.webContents.send('desktop:window-state',false));
    win.on('restore',()=>win.webContents.send('desktop:resume'));
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    win.on('closed',()=>{
      windows.delete(key);
      if(key==='browser'){browserReady=false;pending.length=0}
      for(const [tab,w] of owners)if(w===win){closeTab(tab);owners.delete(tab)}
    });
    win.on('minimize',()=>win.webContents.send('desktop:suspend'));
    win.once('ready-to-show',()=>win.show());
    try{await win.loadURL('rainalley://app/index.html?pane='+encodeURIComponent(key))}catch(e){if(!win.isDestroyed())win.destroy();throw e}
    return true;
  }
  const isChild=sender=>[...windows.values()].some(w=>!w.isDestroyed()&&w.webContents===sender);
  ipcMain.handle('desk:run',async(event,action,arg)=>{
    ensureTrusted(event);
    const win=BrowserWindow.fromWebContents(event.sender);
    await ready;
    switch(action){
      case 'open':return open(arg);
      case 'close':if(isChild(event.sender))win.close();return true;
      case 'add':if(isChild(event.sender)&&Number.isSafeInteger(arg?.id))send(parent(),{type:'add',item:arg});return true;
      case 'activity':{
        const key=[...windows].find(([,w])=>win===w)?.[0];
        if(key?.startsWith('tool:'))send(parent(),{type:'activity',id:key.slice(5)});
        return true;
      }
      case 'browserReady':
        if(win!==browser())throw Error('请使用工坊浏览器。');
        browserReady=true;return pending.splice(0);
      case 'browserPreference':{
        return (await savePrefs({systemBrowser:arg===true})).systemBrowser;
      }
      case 'openLink':case 'share':{
        const url=new URL(arg);
        if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.href.length>4096)throw Error('网页地址无效。');
        return route({type:action==='share'?'share':'link',url:url.href});
      }
      case 'extensions':return route({type:'extensions'});
      case 'home':parent()?.show();parent()?.focus();send(parent(),{type:'home',id:arg});return true;
      case 'feedback':return api('/api/workshop/feedback',{method:'POST',body:arg});
      case 'inbox':return api('/api/workshop/feedback?before='+(Number(arg)||0));
      case 'versions':return api('/api/updates/latest?product=cs2-bot-workshop&channel=all');
      case 'version':return version();
      case 'chooseRelease':{
        const state=await selectRelease(arg);
        if(state.canInstall)return state;
        if(!state.latest||state.latest.version!==arg)throw Error('版本暂未开放，请刷新列表。');
        await route({type:'download',url:state.latest.quarkUrl});return state;
      }
      case 'settings':return {...prefs,paths:locations(),startup:app.getLoginItemSettings().openAtLogin,packaged:app.isPackaged};
      case 'startup':
        if(!app.isPackaged)throw Error('请在安装版中设置开机启动。');
        app.setLoginItemSettings({openAtLogin:arg===true,path:app.getPath('exe')});
        return app.getLoginItemSettings().openAtLogin;
      case 'sound':{
        const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'提示音（4 MiB 以内）',extensions:['mp3','wav']}]});
        if(r.canceled)return null;
        if((await fs.stat(r.filePaths[0])).size>4194304)throw Error('请选择 4 MiB 以内的声音。');
        return savePrefs({file:r.filePaths[0],sound:'custom'});
      }
      case 'notify':
        if(!['workshop','windows','off'].includes(arg.mode)||!['default','silent','custom'].includes(arg.sound))throw Error('通知选项无效。');
        return savePrefs({mode:arg.mode,sound:arg.sound,shake:!!arg.shake});
      case 'preview':await notify('工坊通知','提示音试听');return true;
      case 'location':{
        if(!['data','logs','downloads','resources'].includes(arg)||!locations()[arg])throw Error('目录尚未设置。');
        if(arg==='resources'||arg==='logs')await fs.mkdir(locations()[arg],{recursive:true});
        const err=await shell.openPath(locations()[arg]);if(err)throw Error(err);return true;
      }
      case 'clean':{
        const site=session.fromPartition('persist:rain-alley-sites');
        const jobs={resources:async()=>{
            if(toolsBusy())throw Error('工具正在使用资源包，请稍后清理。');
            const dir=locations().resources;
            const stat=await fs.lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e});
            if(!stat)return;
            if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('缓存目录异常，已停止清理。');
            if(path.resolve(preferences().downloadDirectory||'.')===path.resolve(dir))throw Error('缓存目录也是下载目录，已跳过清理。');
            for(const resource of Object.values(require('./external-resources.json'))){
              if(!/^[a-f0-9]{64}$/i.test(resource.sha256))continue;
              const file=path.join(dir,resource.sha256+'.zip');
              const info=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e});
              if(!toolsBusy()&&info?.isFile()&&info.size===resource.bytes)await fs.unlink(file);
            }
          },cache:()=>site.clearCache(),cookies:()=>site.clearStorageData({storages:['cookies']}),
          sites:()=>site.clearStorageData({storages:['localstorage','indexdb','cachestorage','serviceworkers']}),
          ui:()=>session.defaultSession.clearCache()};
        for(const k of new Set(arg))if(Object.hasOwn(jobs,k))await jobs[k]();
        return true;
      }
      default:throw Error('未知操作。');
    }

  });
  return {browser,route,dialogParent:()=>windows.get('updates')?.isFocused()?windows.get('updates'):parent(),isChild,closeAll,owner,owners,notify,broadcast,send};
};
