// Keep the bound controls alive when grouping them. The install and map
// editors retain their original event handlers, IDs and keyboard handling.
const glyphs = {
 bots:'M8 6V4h8v2M4 8h16v12H4zM1 12h3m16 0h3M8 12v2m8-2v2m-6 3h4',
 inventory:'M3 8l5-5 4 3 4-3 5 5-3 4-2-1v10H8V11l-2 1z',
 demo:'M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM10 9l5 3-5 3z',
 'map-rotation':'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
 folder:'M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18',
 window:'M3 4h18v14H3zM9 21h6M12 18v3', bell:'M6 10a6 6 0 1112 0v4l2 3H4l2-3zM10 20q2 2 4 0',
 power:'M12 3v8M7 6a8 8 0 1010 0', web:'M3 12a9 9 0 1018 0 9 9 0 10-18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
 shield:'M12 3l8 3v6q-1 6-8 9-7-3-8-9V6zM9 12l2 2 4-4',
 backup:'M4 11a8 8 0 118 9M4 5v6h6M12 8v5l3 2',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 person:'M8 8a4 4 0 108 0 4 4 0 10-8 0M4 21a8 7 0 0116 0', lock:'M5 10h14v11H5zM8 10V7a4 4 0 018 0v3m-4 5v2',
 heart:'M12 21L4 13C-2 5 8 0 12 7c4-7 14-2 8 6z',code:'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
 info:'M3 12a9 9 0 1018 0 9 9 0 10-18 0M12 11v5m0-9v.3',search:'M4 10a6 6 0 1012 0 6 6 0 10-12 0M15 15l6 6'
};
export function symbol(name){
 const ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 svg.setAttribute('class','ui-glyph');path.setAttribute('d',glyphs[name]||glyphs.info);
 svg.append(path);return svg;
}
function make(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;
}
const row=(...items)=>{const n=make('div','plugin-row');n.append(...items.filter(Boolean));return n;};
const fold=(title,...items)=>{
 const d=make('details','plugin-fold');d.append(make('summary','',title),...items.filter(Boolean));return d;
};
export function polishPlugin(actions,feature,field){
 const card=actions.closest('.detail-card'),kind=feature.id.slice(4);
 const q=s=>actions.querySelector(s), id=name=>q('#'+name);
 const header=card.querySelector('.detail-hero');
 card.dataset.plugin=kind;
 card.querySelector('#detailIcon').replaceChildren(symbol(kind));
 const summary=card.querySelector('#detailSummary');
 const text={
   bots:'增强本地对局中的机器人行为，安装后用 Panel 管理。',
   inventory:'在本机练习或自建服务器中使用搭配好的饰品。',
   demo:'先安装回放插件，再用同版本的桌面端管理录像。',
   'map-rotation':'设置地图池，赛后按顺序轮换或由玩家投票。'
 };
 summary.textContent=text[kind];
 header.querySelector('.plugin-version')?.remove();
 const version=make('span','plugin-version','v'+feature.version);
 header.querySelector('.detail-title-line').append(version);
 const explainer=card.querySelector('#detailExplainer');
 const env=q('.workshop-environment');
 const dir=field.closest('label');
 const choose=id(({bots:'chooseCs2Directory',inventory:'inventoryChoose',demo:'demoChoose','map-rotation':'chooseMapRotationDirectory'})[kind]);
 const directory=row(dir,choose,id('inventoryRefresh')||id('demoRefresh'));
 directory.classList.add('plugin-path');
 const box=q('.cs2-install-controls')||q('.demo-step');
 box.classList.add('plugin-panel');
 const shared=q('.cs2-prefs');
 const hint=make('div','plugin-scope','仅限本机练习或自建服务器，不用于官方匹配。');
 const source=q('.detail-inline-note');
 const info=explainer.cloneNode(true);info.removeAttribute('id');explainer.hidden=true;
 const compact=fold('使用范围与项目来源',info,source);
 const tools=make('div','plugin-tools');
 tools.append(hint,env);
 env.querySelector('span').textContent='内置 Metamod 2.0.0-dev+1494 和 CSS 1.0.381，安装时自动校验。';
 const choosePath=()=>{field.title=field.value||field.placeholder;};
 field.addEventListener('pointerenter',choosePath);field.addEventListener('focus',choosePath);
 const prior=shared.nextElementSibling;
 if(kind==='bots'){
   const packageRow=row(id('cs2Archive').closest('label'),id('chooseCs2Archive'));
   packageRow.classList.add('plugin-path');
   const resources=row(id('downloadCs2Package'),id('netdiskCs2Package'));
   const result=id('cs2UninstallResult');
   const uninstall=id('uninstallCs2Package');
   const install=id('installCs2Package');
   uninstall.textContent='卸载插件';
   install.textContent='安装并打开 Panel';
   const bar=row(install,id('openCs2Panel'),uninstall);
   const hintZip=id('cs2ArchiveHint');
   const refresh=make('button','action-secondary','重新检测');
   refresh.id='botsRefresh';directory.append(refresh);
   box.replaceChildren(directory,packageRow,hintZip,bar,result);
   actions.append(fold('下载官方安装包',prior,resources));
 }else if(kind==='inventory'){
   const about=q('.cs2-uninstall-section');
   const commands=make('div','plugin-commands');
   const commandInfo=[
    ['inventoryCopy','启用饰品','exec rain-alley-inventory.cfg','控制台'],
    ['inventoryCopyRefresh','刷新库存','!ws','聊天栏'],
    ['inventoryCopySpray','使用涂鸦','!spray','聊天栏'],
    ['inventoryCopyPlugins','查看已加载插件','css_plugins list','控制台']
   ];
   for(const [control,label,command,where] of commandInfo){
     const b=id(control);b.textContent='复制';b.setAttribute('aria-label','复制'+label+'命令');
     commands.append(row(make('strong','',label),make('code','',command),make('small','',where),b));
   }
   const intro=q('.inventory-controls > .cs2-download-note');
   const folder=id('inventoryFolder');
   const bar=row(id('inventoryInstall'),id('inventoryLaunch'),id('inventoryWebsite'),id('inventoryUninstall'));
   box.replaceChildren(directory,id('inventoryStatus'),bar);
   actions.append(make('h3','plugin-label','游戏内命令'),commands,fold('使用指南与离线库存',about,folder),fold('内置运行库说明',intro));
 }else if(kind==='demo'){
   const intro=box.querySelector('.cs2-download-note');
   const bar=row(id('demoInstall'),id('demoUninstall'));
   const desktop=actions.querySelectorAll('.demo-step')[1];
   const runtime=fold('内置运行库说明',intro);
   box.replaceChildren(make('h3','plugin-label','01　回放插件'),directory,id('demoStatus'),bar,runtime);
   const desktopBar=row(id('demoGuiOpen'),id('demoGuiRelease'),id('demoGuiInstall'));
   const manage=fold('已有桌面端？定位与管理',desktop.querySelector('p:last-of-type'),row(id('demoGuiLocate'),id('demoGuiRefresh'),id('demoGuiFolder'),id('demoGuiUninstall')),id('demoSourcePage'));
   desktop.replaceChildren(make('h3','plugin-label','02　DemoTracer 桌面端'),id('demoGuiStatus'),desktopBar,manage);
   desktop.classList.add('plugin-panel');
 }else{
   const bar=row(id('installMapRotation'),id('mapRotationRuntimeRefresh'),id('uninstallMapRotation'));
   const status=id('mapRotationStatus'),warning=id('mapRotationRuntimeStatus');
   const note=q('.map-rotation-command-note');
   const toggle=q('.map-rotation-toggle'),strategy=q('.map-strategy'),pool=q('.map-rotation-pool');
   note.querySelector('h3').textContent='命令与赛制说明';
   box.replaceChildren(directory,status,warning,bar,toggle,strategy,pool,fold('游戏内命令与赛制说明',note));
 }
 actions.insertBefore(tools,shared);
 actions.append(compact);
}

const categories = {
 '账号与公开资料':['person','管理公开名称、账号和密码。'],
 '显示与窗口':['window','切换工坊外观，设置关闭窗口后的行为。'],
 '插件与备份':['backup','人机增强、饰品、回放与选图共用以下偏好。'],
 '网页打开方式':['web','选择普通链接的默认打开位置。'],
 '消息通知':['bell','设置接收方式、声音和窗口提醒。'],
 '存储管理':['folder','查找本机文件，按需清理缓存。'],
 '下载与文件':['download','管理网页下载权限与默认保存位置。'],
 '登录设置':['power','管理 Windows 登录时的启动选项。'],
 '浏览地址与站点权限':['shield','管理网页访问规则和外部应用跳转。'],
 '账号网页权限':['person','管理网页对账号信息的访问。'],
 '隐私与本机数据':['lock','查看数据范围，谨慎清理本机内容。'],
 '关注与交流':['heart','关注工坊动态，参与社区交流。'],
 '开源与致谢':['code','查看项目许可和第三方声明。'],
 '关于 CS2人机工坊':['info','查看当前版本与发布渠道。']
};
export function settingsLayout(page,nav,sorted,title){
 const heading=nav.querySelector('h2');
 const search=make('label','settings-search');
 const field=make('input','');field.type='search';field.placeholder='查找设置';field.setAttribute('aria-label','查找设置');
 search.append(symbol('search'),field);heading.after(search);
 const empty=make('p','settings-empty','没有匹配的设置');empty.hidden=true;nav.append(empty);
 const buttons=[...nav.querySelectorAll('button')];
 const items=buttons.map((button,i)=>{
   const card=sorted[i],name=title(card),[icon,sub]=categories[name]||['info',''];
   const h=card.querySelector('h2');
   button.prepend(symbol(icon));
   const subtitle=make('p','settings-sub',sub);
   h.after(subtitle);
   const words=[name,sub,name==='插件与备份'?'安装 卸载 删除 重装 还原':'',...Array.from(card.querySelectorAll('label,strong'),n=>n.textContent.trim())].join(' ').toLowerCase();
   return {button,words};
 });
 field.oninput=()=>{
   const word=field.value.trim().toLowerCase();
   for(const {button,words} of items)button.hidden=!words.includes(word);
   empty.hidden=items.some(({button})=>!button.hidden);
 };
 field.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='Enter'){items.find(x=>!x.button.hidden)?.button.click();}
   if(e.key==='Escape'){field.value='';field.oninput();e.stopPropagation();}
 };
 const select=page.querySelector('#themeSelect');
 const samples=make('div','theme-samples');
 samples.setAttribute('role','group');samples.setAttribute('aria-label','颜色主题');
 for(const option of select.options){
   const b=make('button','theme-sample');
   b.type='button';b.dataset.palette=option.value;
   b.append(make('span','theme-mini'),make('strong','',option.textContent),make('i',''));
   b.onclick=()=>{select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));};
   samples.append(b);
 }
 function update(){
   for(const b of samples.children)b.setAttribute('aria-pressed',String(b.dataset.palette===select.value));
 }
 select.addEventListener('change',update);update();
 select.closest('label').hidden=true;select.closest('label').after(samples);
 for(const el of page.querySelectorAll('.setting-toggle input[type=checkbox],#wbShake,#wbStart')){
   el.setAttribute('role','switch');el.closest('label')?.classList.add('preference-line');
 }
 const mode=page.querySelector('#wbMode');
 const sound=page.querySelector('#wbSound');
 const sync=()=>{
   const muted=mode.value==='off';
   sound.disabled=muted;
   page.querySelector('#wbShake').disabled=muted;
   for(const b of page.querySelectorAll('#wbSounds button'))b.disabled=muted;
 };
 mode.addEventListener('change',sync);sync();
}

