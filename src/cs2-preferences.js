// Shared by the four local CS2 plugin pages. No game paths are persisted here.
const key = 'cs2.pluginPreferences.v1';
const defaults = { install:true, remove:true, config:true, framework:true };
const cards = new WeakMap();
const changes = 'cs2-preference-change';
let activeInstall = null;
let pendingSetup = null;
const el = (tag,text,cls) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};
function read() {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value && Object.keys(defaults).every(k=>typeof value[k]==='boolean')) return value;
  } catch { /* invalid or inaccessible storage requires an explicit choice */ }
  return null;
}
function save(value) {
  localStorage.setItem(key,JSON.stringify(value));
  window.dispatchEvent(new Event(changes));
}
function reveal(node) {
  node.scrollIntoView({block:'nearest',behavior:'instant'});
  node.focus({preventScroll:true});
}
function matches(expected) {
  const latest=read();
  if (!expected) return !latest;
  return !!latest && Object.keys(expected).every(k=>latest[k]===expected[k]);
}
function warnStale(ctx) {
  ctx.sync();
  ctx.notice.textContent='备份或卸载设置已变更。旧操作已取消，请按新设置重新操作。';
}
function waitForAction(container,accept,cancel,deadline=0,guard) {
  return new Promise(resolve=>{
    let done=false;
    const check=()=>{
      if(!done && guard && !matches(guard.expected)){
        warnStale(guard.ctx);
        finish(false);
      }
    };
    const finish = ok=>{
      if(done)return;
      done=true;
      window.removeEventListener(changes,check);
      window.removeEventListener('storage',check);
      observer.disconnect();
      clearTimeout(timer);
      container.removeEventListener('keydown',escape);
      resolve(ok);
    };
    const escape = e=>{if(e.key==='Escape'){e.stopPropagation();finish(false);}};
    const observer = new MutationObserver(()=>{if(!container.isConnected)finish(false);});
    observer.observe(document.body,{childList:true,subtree:true});
    const timer = deadline ? setTimeout(()=>finish(false),deadline) : null;
    container.addEventListener('keydown',escape);
    if(guard){
      window.addEventListener(changes,check);
      window.addEventListener('storage',check);
    }
    if(accept) accept.onclick=()=>{check();finish(true);};
    cancel.onclick=()=>finish(false);
    if(!container.isConnected)finish(false);
    else {check();if(!done)reveal(container);}
  });
}
function button(label,kind='action-secondary') {
  const b=el('button',label,kind);
  b.type='button';
  return b;
}
export function mountBackupCard(surface,field) {
  const card=el('section',null,'cs2-prefs');
  card.setAttribute('aria-label','插件备份偏好');
  const settings=el('details');
  const header=el('summary');
  const title=el('strong','备份与卸载');
  const summary=el('span');
  header.append(title,summary);
  const intro=el('p');
  const grid=el('div',null,'pref-grid');
  const advanced=el('details',null,'pref-advanced');
  advanced.append(el('summary','卸载时保留哪些内容'));
  const inputs={};
  const initial=read();
  const values=()=>Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.checked]));
  const warn=el('p',null,'pref-error');
  warn.setAttribute('role','status');
  for(const [id,label,description] of [
    ['install','安装时备份','保留覆盖或替换前的文件，重装也适用'],
    ['remove','卸载时备份','保留被删除的文件，方便日后恢复'],
    ['config','保留插件配置','选图配置始终保留，个人录像不受影响'],
    ['framework','保留共享框架','仅卸载人机时适用；存在已识别的依赖时自动保留']
  ]){
    const row=el('label',null,'pref-switch');
    const copy=el('span');
    copy.append(el('b',label),el('small',description));
    const input=el('input');
    input.type='checkbox'; input.role='switch'; input.checked=(initial||defaults)[id];
    input.setAttribute('aria-label',label);
    input.onchange=()=>{
      const current=read();
      if(!current)return;
      try {save({...current,[id]:input.checked});warn.textContent='';}
      catch {sync();warn.textContent='无法保存设置，已恢复之前的选择。';}
    };
    inputs[id]=input;
    row.append(copy,input);
    (id==='install'||id==='remove'?grid:advanced).append(row);
  }
  const setup=el('div',null,'pref-actions');
  const manual=button('保存设置','action-primary');
  manual.onclick=()=>{
    try{
      if(read()){sync();warn.textContent='设置已在其他窗口保存，请核对后修改。';return;}
      save(values());warn.textContent='';settings.open=false;
    }catch{warn.textContent='无法保存，请检查本地存储后重试。';}
  };
  const note=el('p','四个 CS2 插件共用此设置。关闭备份后，成功时清理临时副本；失败仍尝试回滚。卸载还原所需的游戏原件单独保留。');
  settings.append(header,intro,grid,advanced,note,warn,setup);
  const review=el('div');
  const notice=el('p',null,'pref-notice');
  notice.setAttribute('role','status');
  card.append(settings,notice,review);
  surface.prepend(card);
  function sync(){
    const prefs=read();
    if(prefs)for(const id of Object.keys(inputs))inputs[id].checked=prefs[id];
    if(!settings.classList.contains('is-first')){
      if(prefs)setup.replaceChildren();
      else setup.replaceChildren(manual);
    }
    summary.textContent=prefs?'安装 '+(prefs.install?'开':'关')+'   ·   卸载 '+(prefs.remove?'开':'关'):'首次使用 · 选择一次即可';
    intro.textContent=prefs?'修改后自动保存，下次操作生效。':'首次安装或卸载时一次选好，以后不再询问。';
  }
  sync();
  settings.ontoggle=()=>{if(settings.open&&read())sync();};
  // Retained tabs are re-synced when mounted; detached cards do not retain listeners.
  card.syncPrefs=sync;
  cards.set(field,{card,settings,setup,review,values,sync,warn,notice});
}
export function syncVisible(){
  for(const card of document.querySelectorAll('.cs2-prefs'))card.syncPrefs?.();
}
window.addEventListener(changes,syncVisible);
window.addEventListener('storage',e=>{if(e.key===key||e.key===null)syncVisible();});
async function options(field) {
  const ctx=cards.get(field);
  if(ctx?.review.firstChild)throw Error('请先完成当前操作。');
  if(!ctx||!ctx.card.isConnected)throw Error('请重新打开插件页面。');
  ctx.notice.textContent='';
  const stored=read();
  if(pendingSetup)throw Error('请先完成首次备份设置。');
  if(stored){ctx.sync();return stored;}
  pendingSetup=ctx;
  const {settings,setup,warn}=ctx;
  settings.open=true;settings.tabIndex=-1;
  const yes=button('保存并继续','action-primary'),no=button('取消操作');
  setup.replaceChildren(no,yes);
  settings.classList.add('is-first');
  settings.querySelector('summary').onclick=e=>e.preventDefault();
  try{
    if(!await waitForAction(settings,yes,no,0,{ctx,expected:null})){
      settings.open=false;
      return null;
    }
    if(read()){warnStale(ctx);return null;}
    const value=ctx.values();
    try{save(value);}catch{warn.textContent='设置保存失败，未执行文件操作。';return null;}
    settings.open=false;
    return value;
  }finally{
    pendingSetup=null;setup.replaceChildren();
    settings.classList.remove('is-first');
    settings.querySelector('summary').onclick=null;
    ctx.sync();
  }
}
function fileList(title,paths,open=false){
  const section=el('details');
  const pre=el('pre',paths.join('\n'));pre.tabIndex=0;
  section.append(el('summary',title+' · '+paths.length),pre);
  section.open=open;
  return section;
}
export async function showPlan(field,title,description,lists,action,danger=false,expected){
  const ctx=cards.get(field);
  if(!ctx?.card.isConnected)return false;
  if(ctx.review.firstChild || pendingSetup)throw Error('请先完成当前操作。');
  const {review,settings}=ctx;
  const panel=el('section',null,'pref-plan');
  panel.tabIndex=-1;
  const cancel=button(action?'取消':'返回检查');
  const accept=action?button(action,danger?'action-secondary cs2-danger':'action-primary'):null;
  const buttons=el('div',null,'pref-actions');
  buttons.append(cancel);if(accept)buttons.append(accept);
  panel.append(el('strong',title),el('p',description),...lists,buttons);
  review.replaceChildren(panel);
  settings.inert=true;settings.open=false;
  try{return await waitForAction(panel,accept,cancel,540000,expected?{ctx,expected}:null);}
  finally{panel.remove();settings.inert=false;}
}
export async function installWithPreferences(field,invoke){
  const directory=field.value;
  const prefs=await options(field);
  if(!prefs||field.value!==directory||!field.isConnected)return {cancelled:true};
  if(activeInstall)throw Error('请先完成当前安装。');
  activeInstall={field,directory,keep:prefs.install};
  try{return await invoke(prefs.install);}
  finally{activeInstall=null;}
}
export async function reviewInstall({root,label,plan}){
  if(!activeInstall)return false;
  const {field,directory,keep}=activeInstall;
  if(!field.isConnected||field.value!==directory)return false;
  const conflict=plan.conflicts.length>0;
  const groups=[['conflicts','无法识别的同名程序'],['replace','替换'],['retire','移除旧版文件'],['add','新增'],['keep','原样保留']];
  const lists=groups.filter(([k])=>plan[k].length).map(([k,title])=>fileList(title,plan[k],k==='conflicts'));
  const writes=[...plan.add,...plan.replace];
  const text=conflict?'来源未确认的同名程序不会被覆盖。请检查文件。':
    '新增 '+plan.add.length+' 项，替换 '+plan.replace.length+' 项，移除旧文件 '+plan.retire.length+' 项。'+
    (writes.some(p=>/^addons[\\/](metamod|counterstrikesharp[\\/](bin|api|dotnet))/i.test(p))?'\n写入共享框架文件。':'\n复用已有框架。')+
    (writes.includes('gameinfo.gi')?'将写入 gameinfo.gi 并开启共享入口，其他插件也可能加载。':'不修改加载入口。')+
    (label==='人机增强'?'安装后尝试打开 Panel。':'')+
    (keep?'\n安装备份已开启，保留被替换或移走的文件。':'\n安装备份已关闭，成功后不保留本次操作备份。');
  const accepted=await showPlan(field,conflict?'同名文件冲突':'安装'+label,text+'\n'+root,lists,conflict?null:'确认安装',false,{install:keep});
  return accepted&&field.value===directory&&field.isConnected;
}
export async function removePlugin(field,type,desktop){
  const directory=field.value;
  if(!directory)throw Error('请先选择 CS2 游戏目录。');
  const prefs=await options(field);
  if(!prefs||field.value!==directory||!field.isConnected)return null;
  const {remove:keepBackup,config:keepConfig}=prefs;
  const [label,inspect,remove]={
    bots:['人机增强',()=>desktop.inspectCs2Uninstall(directory,!prefs.framework,keepConfig),input=>desktop.uninstallCs2BotImprover(directory,input)],
    inventory:['饰品工坊',()=>desktop.inspectInventoryUninstall(directory,keepConfig),input=>desktop.uninstallInventory(directory,input)],
    demo:['回放插件',()=>desktop.inspectDemoUninstall(directory,keepConfig),input=>desktop.uninstallDemo(directory,input)],
    map:['选图工坊',()=>desktop.inspectMapRotationUninstall(directory),input=>desktop.uninstallMapRotation(directory,input.fingerprint,keepBackup)]
  }[type];
  const plan=await inspect();
  const restore=plan.restoreFiles||[];
  if(!plan.files.length&&!restore.length&&!plan.editGameinfo)throw Error('未找到可卸载的插件文件。');
  const lists=[];
  if(plan.files.length)lists.push(fileList('将移除',plan.files.map(f=>f.path)));
  if(restore.length)lists.push(fileList('恢复安装前的游戏文件',restore.map(f=>f.path)));
  const text='移除 '+plan.files.length+' 个文件，其中 '+(plan.changed||0)+' 个内容已改变。'+
    (type==='map'||keepConfig?'保留插件配置。':'同时移除清单内的可删除配置。')+
    (type==='bots'?(plan.removeShared?'\n将移除共享框架，并清除 Metamod 加载入口（包括恢复的旧配置）。':'\n保留共享框架。'+(plan.dependents?.length?'依赖：'+plan.dependents.join('、'):''))
    +(plan.keepLoader?'将保留或重新开启 Metamod 入口。':plan.editGameinfo?'将调整 gameinfo.gi。':''):'')+
    (keepBackup?'\n卸载备份已开启。':'\n卸载备份已关闭，移除的文件无法通过本次备份恢复。')+'\n'+directory;
  if(!await showPlan(field,'卸载'+label,text,lists,'确认卸载',true,{remove:keepBackup,config:keepConfig,framework:prefs.framework})||directory!==field.value||!field.isConnected)return null;
  const result=await remove({confirmed:true,keepBackup,keepConfig,removeShared:plan.removeShared===true,fingerprint:plan.fingerprint});
  return result.cancelled?null:result;
}
export function backupResult(result){
  return result.backup?'恢复备份：'+result.backup:result.cleanupPending?.length?'临时备份待清理：'+result.cleanupPending.join('、'):'未保留本次卸载备份。';
}

