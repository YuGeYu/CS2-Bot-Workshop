const $=s=>document.querySelector(s), desk=window.alleyDesktop;
const call=(action,arg)=>desk.desk(action,arg);
export const pane=new URLSearchParams(location.search).get('pane')||'';
const paths={
 nav:'M4 5h16v14H4z M10 5v14 M6.8 9h.1 M6.8 12h.1',
 more:'M4 6h16M4 12h16M4 18h16',add:'M5 12h14M12 5v14',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
 fold:'M4 7h16v13H4zM3 4h18v3H3zM9 12h6',
 pin:'M8 3h8l-1 7 4 5H5l4-5zM12 15v6',
 bots:'M4 7h16v12H4zM12 3v4M9 12v2M15 12v2M2 11v4M22 11v4',
 map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
 skin:'M3 8l5-5 4 3 4-3 5 5-3 4-2-1v10H8V11l-2 1z',
 mail:'M3 5h18v14H3zM3 6l9 7 9-7',local:'M8 7l-5 5 5 5m8-10 5 5-5 5M14 4l-4 16',
 web:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M3 12h18M12 3q-8 9 0 18 8-9 0-18',
 note:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',tool:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 1 1 16 0z',
};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]||paths.tool}"/></svg>`;
function btn(label,fn,cls=''){
 const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;
 b.onclick=async()=>{try{await fn(b)}catch(e){report(e)}};return b;
}
let report=console.warn, ctx, model, key, folded=false, current='',dock=false;
const name=()=>ctx.state.displayName||ctx.state.username||'离线玩家';
const sync=()=>{localStorage.setItem(key,JSON.stringify(model));render()};
const helper='fold-helper';
const tools=()=>[...ctx.features.filter(t=>t.kind!=='website'&&t.id!=='street-postcard'),...model.extra];
function promote(id){
 if(pane||!model||!(ctx.features.some(t=>t.id===id&&t.kind!=='website')||model.extra.some(t=>t.id===id)))return;
 const inside=model.folded.includes(id);
 const pins=inside?model.inner:model.pins;
 const list=pins.includes(id)?pins:inside?model.folded:model.order;
 if(list[0]===id)return;
 const i=list.indexOf(id);if(i>=0)list.splice(i,1);
 list.unshift(id);
 try{sync()}catch(e){report(e)}
}
function listenForActivity(){
 if(pane&&!pane.startsWith('tool:'))return;
 let lastSignal=0;
 const act=e=>{
   if(!current||dock||!e.isTrusted||!e.target.closest('.workspace,.cs2-modal-overlay')||e.target.closest('.subpage-heading,.back-button'))return;
   if(e.type==='click'&&!e.target.closest('button:not(:disabled),a[href],[role=button],summary,[data-action],canvas'))return;
   if(pane){
     if(e.type==='input'&&Date.now()-lastSignal<250)return;
     lastSignal=Date.now();void call('activity').catch(report);
   }else promote(current);
 };
 for(const type of ['input','change','submit','click'])document.addEventListener(type,act,true);
}
function load(){
 key='workshop:v1:'+(ctx.state.username||'@offline');
 try{model=JSON.parse(localStorage.getItem(key))}catch{}
 model??={};
 for(const field of ['order','pins','folded','inner','extra'])if(!Array.isArray(model[field]))model[field]=[];
 const valid=new Set(tools().map(t=>t.id));
 model.folded=model.folded.filter(id=>valid.has(id));
}
function menu(anchor,items,event){
 const m=$('#wbMenu');m.replaceChildren();
 for(const [label,action] of items)if(action)m.append(btn(label,()=>{m.hidden=true;bounds();return action()}));
 m.hidden=false;
 const box=anchor.getBoundingClientRect();
 m.style.left=Math.max(6,Math.min(event?.clientX??box.right+8,innerWidth-m.offsetWidth-8))+'px';
 m.style.top=Math.max(6,Math.min(event?.clientY??box.top,innerHeight-m.offsetHeight-8))+'px';
 m.querySelector('button')?.focus();bounds();
}
function more(b){
 const online=!!ctx.state.username;
 menu(b,[
 ['工坊浏览器',()=>call('open','browser')],['检查更新',()=>call('open','updates')],['反馈意见',()=>call('open','feedback')],['设置',()=>call('open','settings')],
 ['切换账号',online&&(()=>$('#logoutButton').click())],[online?'切换离线':'登录账号',()=>$('#accountModeButton').click()],
 ['查看账号图片',online&&(()=>$('#openCredentialsButton').click())],
 ['工坊后台',ctx.state.role==='root'&&(()=>$('#managementEntry').click())]
 ]);
}
function bounds(){
 if(!dock)return;
 const r=$('#wbLanding').getBoundingClientRect();
 void desk.dockBounds({x:r.left,y:r.top,hide:!!document.querySelector('dialog[open],[aria-modal="true"]:not(dialog):not([hidden])')}).catch(report);
}
async function launch(t,alone=false){
 if(t.id===helper){folded=true;$('#wbSearch').value='';render();$('#wbList').scrollTop=0;return}
 if(t.source!=='community'&&t.source!=='local')return alone?call('open','tool:'+t.id):ctx.open(t.id);
 if(!ctx.state.username)throw Error('请先登录，再打开玩家工具。');
 const input=t.source==='community'?t.number:t.content;
 if(alone)return desk.communityOpen(input,false,t.id);
 ctx.page('dock');current=t.id;render();dock=true;
 try{await desk.communityOpen(input,true,t.id);bounds()}catch(e){if(dock)ctx.page('desk');throw e}
}
function context(t,b,e){
 const list=folded?model.inner:model.pins, pinned=list.includes(t.id);
 const remove=()=>{for(const k of ['pins','folded','inner','order'])model[k]=model[k].filter(id=>id!==t.id)};
 menu(b,[
 [pinned?'取消置顶':'置顶',()=>{if(pinned)list.splice(list.indexOf(t.id),1);else list.unshift(t.id);sync()}],
 ['以独立窗口打开',t.id!==helper&&(()=>launch(t,true))],
 [folded?'移回默认导航':'折叠该工具',t.id!==helper&&(()=>{remove();if(!folded)model.folded.push(t.id);sync()})],
 ['编辑本地工具',t.source==='local'&&(()=>editor(t))],
 [t.source==='local'?'删除本地工具':'移出导航',['local','community'].includes(t.source)&&(()=>{if(!confirm('确认移除「'+t.name+'」？'+(t.source==='local'?'本机源码也将删除。':'')))return;
 remove();model.extra=model.extra.filter(i=>i.id!==t.id);if(current===t.id)ctx.page('desk');sync()})]
 ],e);
}
function render(){
 if(pane||!model||!$('#wbList'))return;
 $('#wbName').textContent=name();$('#wbAvatar').textContent=[...name()][0];
 const q=$('#wbSearch').value.trim().toLowerCase();
 const list=$('#wbList');list.replaceChildren();
 const all=tools();
 if(model.folded.length)all.push({id:helper,name:'折叠助手',summary:'已收起 '+model.folded.length+' 件工具'});
 if(!model.folded.length)folded=false;
 $('#wbSearch').placeholder=folded?'搜索折叠工具':'搜索工具';
 if(folded)list.append(btn('‹  返回',()=>{folded=false;render()},'wbBack'));
 const pins=folded?model.inner:model.pins;
 const shown=all.filter(t=>model.folded.includes(t.id)===folded&&[t.name,t.summary,t.owner].join(' ').toLowerCase().includes(q));
 function group(title,items){
 if(!items.length)return;
 const label=document.createElement('h3');label.textContent=title;list.append(label);
 for(const t of items){
 const b=btn('',()=>launch(t),'wbTool');
 const symbol=({'fold-helper':'fold','cs2-bots':'bots','cs2-inventory':'skin','cs2-map-rotation':'map','workshop-skill':'local','player-letters':'mail',notebook:'note','profile-page':'user'})[t.id]|| (t.source==='local'?'local':t.source==='community'?'mail':t.kind==='website'?'web':'tool');
 b.innerHTML=`<i data-tone="${all.indexOf(t)%5}">${icon(symbol)}</i><span><strong></strong><small></small></span>${pins.includes(t.id)?icon('pin'):''}`;
 b.querySelector('strong').textContent=t.name;b.title=t.name;
 b.querySelector('small').textContent=t.summary||t.owner||'本地工具';
 b.dataset.id=t.id;b.setAttribute('aria-current',String(t.id===current));
 b.oncontextmenu=e=>{e.preventDefault();context(t,b,e)};list.append(b);
 }}
 group(folded?'折叠置顶':'置顶',pins.map(id=>shown.find(t=>t.id===id)).filter(Boolean));
 const ranks=new Map((folded?model.folded:model.order).map((id,i)=>[id,i]));
 group(folded?'折叠工具':'我的工具',shown.filter(t=>!pins.includes(t.id))
   .sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity)));
 if(!list.querySelector('.wbTool'))list.insertAdjacentHTML('beforeend','<p>没有匹配的工具</p>');
}
async function editor(item){
 if(!ctx.state.username)throw Error('请先登录，再创建本地工具。');
 const dialog=$('#wbEditor'),f=dialog.querySelector('form');
 f.elements.title.value=item?.name||'';
 f.elements.summary.value=item?.summary||'';
 f.elements.html.value=item?.content.html||'<h1>我的工具</h1>\n<button onclick="this.textContent=new Date().toLocaleTimeString()">查看时间</button>';
 f.elements.backend.value=item?.content.backend||'';
 f.querySelector('output').textContent='';
 dialog.showModal();
 f.onsubmit=async e=>{
 e.preventDefault();
 try{
 const {cleanTool}=await import('./player-tool-schema.js');
 const content=cleanTool({name:f.elements.title.value,description:f.elements.summary.value||'本地工具',html:f.elements.html.value,backend:f.elements.backend.value});
 const next={id:item?.id||'local-'+crypto.randomUUID(),source:'local',name:content.name,summary:content.description,content};
 const before=model.extra;model.extra=item?before.map(t=>t.id===item.id?next:t):[...before,next];
 try{sync()}catch(err){model.extra=before;throw err}
 dialog.close();folded=false;$('#wbSearch').value='';render();ctx.toast('已存本机，未向社区发布。');
 }catch(err){f.querySelector('output').textContent=err.message}
 };
}
function sidebar(){
 if($('#wbSide'))return;
 $('#sceneStage').insertAdjacentHTML('beforeend',`<aside id="wbSide">
 <div class="wbRail"><button id="wbNav" aria-label="导航栏" title="导航栏">${icon('nav')}</button>
 <button id="wbMore" title="更多" aria-label="更多">${icon('more')}</button></div>
 <div class="wbPanel"><button id="wbPlayer"><i id="wbAvatar"></i><strong id="wbName"></strong></button>
 <div class="wbFind"><label>${icon('search')}<input type="search" id="wbSearch" placeholder="搜索工具" aria-label="搜索工具"></label>
 <button id="wbAdd" title="制作本地工具" aria-label="制作本地工具">${icon('add')}</button></div><nav id="wbList" aria-label="工具导航"></nav></div></aside>
 <div id="wbMenu" aria-label="操作菜单" aria-modal="true" hidden></div>
 <dialog id="wbEditor"><form><h2>制作本地工具</h2><p>源码留在本机，发布请到「玩家来信」。</p>
 <input name="title" required maxlength="60" placeholder="工具名称"><input name="summary" maxlength="2000" placeholder="一句话介绍">
 <label>HTML 页面<textarea name="html" required spellcheck="false"></textarea></label>
 <label>JavaScript 后端（可选）<textarea name="backend" spellcheck="false"></textarea></label>
 <output></output><footer><button type="button">取消</button><button class="wbPrimary">保存到本机</button></footer></form></dialog>`);
 document.body.append($('#wbMenu'),$('#wbEditor'));
 $('#wbEditor footer button').onclick=()=>$('#wbEditor').close();
 $('#wbNav').onclick=()=>{document.body.classList.toggle('wbSlim');bounds()};
 $('#wbMore').onclick=e=>more(e.currentTarget);
 $('#wbPlayer').onclick=()=>ctx.state.username?ctx.open('profile-page'):$('#accountModeButton').click();
 $('#wbAdd').onclick=()=>editor().catch(report);
 $('#wbSearch').oninput=render;
 $('#wbSearch').onkeydown=e=>{if(e.key==='Enter')$('#wbList .wbTool')?.click()};
 function dismiss(){if(!$('#wbMenu').hidden){$('#wbMenu').hidden=true;bounds()}}
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#wbMenu'))dismiss()},true);
 addEventListener('keydown',e=>{if(e.key==='Escape')dismiss()});
 addEventListener('blur',dismiss);
 addEventListener('workshop:add',({detail:t})=>{
 if(!Number.isSafeInteger(t.id)||!ctx.state.username)return;
 const id='community-'+t.id;
 if(model.extra.some(i=>i.id===id))return ctx.toast('这件作品已在导航中。');
 model.extra.push({id,number:t.id,name:t.name,owner:t.owner,source:'community'});
 try{folded=false;$('#wbSearch').value='';sync();ctx.toast('已加入工具导航。')}catch(e){model.extra.pop();report(e)}
 });
 addEventListener('storage',e=>{if(e.key===key){load();render()}});
 new ResizeObserver(bounds).observe($('#wbLanding'));
 new MutationObserver(bounds).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open']});
}
export function pageChange(page,id){
 if(!ctx)return;
 if(page==='none'){
   $('#wbEditor')?.close();
   if($('#wbMenu'))$('#wbMenu').hidden=true;
 }
 if(dock&&page!=='dock'){dock=false;void desk.dockBounds(null).catch(report)}
 $('#wbLanding').hidden=!['desk','dock'].includes(page);
 current=['desk','management','settings','none','new-tab'].includes(page)?'':id;
 document.querySelectorAll('.wbTool[data-id]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.id===current)));
 if(page==='none')document.body.classList.remove('wbActive');
}
export function updateName(){if(ctx&&$('#wbName')){$('#wbName').textContent=name();$('#wbAvatar').textContent=[...name()][0]}}
export function enterWorkbench(options){
 ctx=options;report=e=>ctx.toast(e.message||String(e),'error');
 document.body.classList.add('wbActive');
 if(!$('#wbLanding')){
 $('#sceneStage').insertAdjacentHTML('beforeend','<section id="wbLanding" hidden><img alt="" src="./app-icon.png"></section>');
 listenForActivity();
 desk.onDesk(async event=>{
 try{
 if(event.type==='agent-install'&&!pane){
   const {id,user,content}=event;
   try{
     if(!model||!user||ctx.state.username!==user||key!=='workshop:v1:'+user)throw Error('请先登录并进入工坊。');
     if(model.extra.some(t=>t.id===id))throw Error('已添加该工具。');
     model.extra.push({id,source:'local',name:content.name,summary:content.description,content});
     try{localStorage.setItem(key,JSON.stringify(model))}catch(e){model.extra.pop();throw e}
   }catch(e){desk.agentInstalled(id,e.message);return}
   desk.agentInstalled(id,'');
   folded=false;$('#wbSearch').value='';render();ctx.toast('已添加本地工具：'+content.name);
 }
 if(event.type==='prefs'){
   const changed=ctx.state.preferences.theme!==event.prefs.theme||ctx.state.preferences.lightweight!==event.prefs.lightweight;
   Object.assign(ctx.state.preferences,event.prefs);if(changed)ctx.theme(event.prefs.theme)
 }
 if(event.type==='signedOut')ctx.logout();
 if(event.type==='activity')promote(event.id);
 if(event.type==='display'){ctx.state.displayName=event.name;ctx.identity()}
 if(event.type==='identity'){
   ctx.state.username=event.username;ctx.state.role=event.role;
   if(!pane&&event.prior!==event.username){
     const old=key;key='workshop:v1:'+event.username;sync();localStorage.removeItem(old);
   }
   ctx.identity();
 }
 if(event.type==='add')dispatchEvent(new CustomEvent('workshop:add',{detail:event.item}));
 if(event.type==='home')await ctx.open(event.id);

 if(event.type==='update'&&pane)ctx.update(event.state);
 if(event.type==='notice'){
 if(event.message)ctx.toast(event.message);
 if(event.audio)await new Audio(event.audio).play();
 else if(event.sound!=='silent'){const audio=new AudioContext(),osc=audio.createOscillator(),g=audio.createGain();osc.frequency.value=740;osc.connect(g);g.connect(audio.destination);g.gain.value=.075;g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.32);osc.onended=()=>audio.close();osc.start();osc.stop(audio.currentTime+.33)}
 }
 }catch(e){report(e)}
 });
 }
 if(!pane){sidebar();folded=false;model=null;load();$('#wbSearch').value='';render();ctx.page('desk');return}
 document.body.dataset.pane=pane.split(':')[0];
 $('#exitButton').title='关闭窗口';$('#exitButton').setAttribute('aria-label','关闭窗口');
 const id=pane.slice(5),title=({browser:'工坊浏览器',settings:'设置',updates:'检查更新',feedback:'反馈意见'})[pane]||ctx.features.find(t=>t.id===id)?.name||'工具';
 document.title=title+' · CS2人机工坊';$('.brand-copy strong').textContent=document.title;
 if(pane==='browser'){void ctx.browser().catch(report);return}
 if(pane==='tool:player-letters')addEventListener('workshop:add',e=>void call('add',e.detail).then(()=>ctx.toast('已发送到主窗口。')).catch(report));
 if(pane.startsWith('tool:'))void ctx.open(id).catch(report);
 else{
 ctx.page('desk');
 import('./workbench-pages.js').then(mod=>mod.mount(pane,ctx,btn,call)).catch(report);
 }
}
