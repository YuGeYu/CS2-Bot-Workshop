import { settingsLayout } from './plugin-layout.js';
import { mountBackupCard } from './cs2-preferences.js';
const $=s=>document.querySelector(s);
function node(tag,text,cls=''){const n=document.createElement(tag);n.className=cls;n.textContent=text;return n}
export async function mount(pane,ctx,btn,call){
 const desktop=window.alleyDesktop;
 if(pane==='settings'){
   const preferences=await call('settings');
   ctx.settings();
   const page=$('#settingsPage');
   const nav=node('nav','','wbSettingsNav');nav.setAttribute('aria-label','设置分类');$('#sceneStage').append(nav);
   const extras=node('div','','wbExtras');
   extras.innerHTML=`<section class="settings-card"><h2>网页打开方式</h2>
    <label class="setting-toggle"><span><strong>使用系统默认浏览器打开网页</strong><small>关闭时，普通链接在工坊独立窗口打开。开启后，交给 Windows 默认浏览器。</small></span><input id="wbSystemBrowser" type="checkbox"></label>
    <p>夸克更新、网盘助手与网页扩展仍在工坊浏览器中运行。</p><p id="wbWebStatus" role="status"></p></section>
    <section class="settings-card"><h2>消息通知</h2>
    <label>接收方式<select id="wbMode"><option value="workshop">工坊通知</option><option value="windows">Windows 通知</option><option value="off">关闭</option></select></label>
    <label><input type="checkbox" id="wbShake"> 收到消息时抖动窗口</label>
    <label>消息提示音<select id="wbSound"><option value="default">轻铃</option><option value="silent">静音</option><option value="custom">自选音频</option></select></label>
    <div id="wbSounds"></div><p id="wbFile"></p></section>
    <section class="settings-card"><h2>登录设置</h2><label><input type="checkbox" id="wbStart"> 电脑开机后自动启动 CS2人机工坊</label><p id="wbBoot"></p></section>
    <section class="settings-card"><h2>存储管理</h2><div id="wbPaths"></div>
    <h3>存储空间清理</h3><p>按需勾选，确认后清理。清除站点数据可能使网页退出登录，不会删除下载文件和本地作品。</p>
    <div id="wbClean"></div></section>`;
   const prefs=node('section','','settings-card plugin-settings');
   const host=node('div','','settings-backup');
   prefs.append(node('h2','插件与备份'),host);
   extras.append(prefs);
   mountBackupCard(host,host);
   host.querySelector('details').open=true;
   page.querySelector('.settings-heading').after(extras);
   extras.addEventListener('input',e=>e.stopPropagation());
   extras.addEventListener('change',e=>e.stopPropagation());
   const toggle=$('#wbSystemBrowser');
   toggle.checked=preferences.systemBrowser===true;
   toggle.onchange=async()=>{
     toggle.disabled=true;
     try{
       toggle.checked=await call('browserPreference',toggle.checked);
       $('#wbWebStatus').textContent=toggle.checked?'已保存 · 系统默认浏览器':'已保存 · 工坊独立窗口';
     }catch(e){toggle.checked=!toggle.checked;$('#wbWebStatus').textContent='保存失败：'+e.message}
     finally{toggle.disabled=false}
   };
   $('#wbMode').value=preferences.mode;$('#wbShake').checked=preferences.shake;
   $('#wbSound').value=preferences.sound;$('#wbFile').textContent=preferences.file||'支持 MP3、WAV，最大 4 MiB。';
   async function choose(){
     const p=await call('sound');if(!p){$('#wbSound').value=preferences.sound;return}
     Object.assign(preferences,p);$('#wbSound').value='custom';$('#wbFile').textContent=p.file;
   }
   $('#wbSounds').append(btn('选择声音',choose),btn('试听',()=>call('preview')));
   for(const el of [$('#wbMode'),$('#wbSound'),$('#wbShake')])el.onchange=async()=>{
     try{
       if($('#wbSound').value==='custom'&&!preferences.file)await choose();
       Object.assign(preferences,await call('notify',{mode:$('#wbMode').value,shake:$('#wbShake').checked,sound:$('#wbSound').value}));
       ctx.toast('通知设置已保存。');
     }catch(e){ctx.toast(e.message,'error')}
   };
   const boot=$('#wbStart');boot.checked=preferences.startup;boot.disabled=!preferences.packaged;
   $('#wbBoot').textContent=preferences.packaged?'当前 Windows 用户生效。':'请在安装版中设置开机启动。';
   boot.onchange=async()=>{try{boot.checked=await call('startup',boot.checked)}catch(e){boot.checked=!boot.checked;ctx.toast(e.message,'error')}};
   for(const [k,label] of [['downloads','下载文件'],['resources','资源缓存'],['data','应用数据'],['logs','运行日志']]){
     const row=node('div','','wbPath'),path=node('span',preferences.paths[k]||'尚未设置');
     row.append(node('strong',label),path,btn('打开目录',()=>call('location',k)));
     if(k==='downloads'){
       row.append(btn('更改目录',()=>$('#chooseDownloadDirectoryButton').click()));

       document.addEventListener('workshop:path',e=>path.textContent=e.detail);
     }
     $('#wbPaths').append(row);
   }
   for(const [key,label] of [['resources','工具资源包缓存（下次安装需重新选取）'],['ui','工坊界面缓存'],['cache','网页资源缓存'],['cookies','网页 Cookie'],['sites','网页本地数据']]){
     const row=node('label',''),box=document.createElement('input');box.type='checkbox';box.value=key;row.append(box,label);$('#wbClean').append(row);
   }
   $('#wbClean').append(btn('清理所选',async()=>{
     const boxes=[...document.querySelectorAll('#wbClean input:checked')];
     if(!boxes.length)return ctx.toast('请先选择清理类别。');
     if(!confirm('确认清理：'+boxes.map(b=>b.parentNode.textContent).join('、')+'？此操作无法撤销。'))return;
     await call('clean',boxes.map(b=>b.value));boxes.forEach(b=>b.checked=false);ctx.toast('所选内容已清理。');
   }));
   const about=$('#appUpdateAbout');
   $('#appUpdateAboutTitle').textContent='关于 CS2人机工坊';
   about.append(btn('查看稳定版与先行版',()=>call('open','updates')));
   const cards=[...page.querySelectorAll('.settings-card')];
   const order=['账号与公开资料','显示与窗口','插件与备份','网页打开方式','消息通知','存储管理','下载与文件','登录设置','浏览地址与站点权限','账号网页权限','隐私与本机数据','关注与交流','开源与致谢','关于 CS2人机工坊'];
   const title=c=>c.querySelector('h2')?.textContent.trim()||'其他设置';
   const rank=c=>order.includes(title(c))?order.indexOf(title(c)):order.length;
   const sorted=cards.filter(c=>!c.hidden).sort((a,b)=>rank(a)-rank(b));
   nav.append(node('h2','设置'));
   for(const card of sorted)nav.append(btn(title(card),b=>{
     for(const c of cards){c.hidden=c!==card;c.toggleAttribute('data-selected',c===card)}
     page.dataset.category=title(card);
     for(const link of nav.querySelectorAll('button'))link.setAttribute('aria-current',String(b===link));
     page.scrollTop=0;
   }));
   settingsLayout(page,nav,sorted,title);
   nav.querySelector('button')?.click();return;
 }
 const root=node('section','','wbStandalone');$('#sceneStage').append(root);
 const line=node('p','','wbStatus');line.setAttribute('role','status');
 const owner=ctx.state.role==='root';
 root.append(node('small','CS2 人机工坊   /   '+(pane==='updates'?'版本中心':'玩家服务')),node('h1',pane==='updates'?'检查更新':owner?'反馈收件箱':'反馈意见'),line);
 if(pane==='feedback'){
   if(!ctx.state.username){line.textContent='登录后即可提交意见。';return}
   if(owner){
     let cursor=0;
     const list=node('div',''),more=btn('继续查看',load);
     root.append(list,more);
     async function load(){
       more.disabled=true;
       try{
         const {entries}=await call('inbox',cursor);
         for(const msg of entries){
           const card=node('article','');cursor=msg.id;
           card.append(node('strong',msg.category+' · '+msg.username),node('p',msg.description),node('small',new Date(msg.created_at).toLocaleString()));list.append(card);
         }
         line.textContent=cursor?'按提交时间倒序排列。':'还没有新的反馈。';more.hidden=entries.length<50;
       }catch(e){line.textContent=e.message}finally{more.disabled=false}
     }
     await load();return;
   }
   line.textContent='请写明操作步骤与实际结果，切勿填写密码等隐私信息。';
   const form=node('form','');
   form.innerHTML=`<label>问题类型<select required><option>功能异常</option><option>性能与体验</option><option>安装与更新</option><option>建议与其他</option></select></label>
   <label>问题描述 · 20 至 200 字<textarea required placeholder="在哪个页面，进行了什么操作？原本期待什么，实际发生什么？"></textarea></label>
   <footer><small>两次反馈须间隔超过 24 小时</small><output>0 / 200</output><button class="wbPrimary" disabled>提交反馈</button></footer>`;
   root.append(form);
   const body=form.querySelector('textarea'),send=form.querySelector('button');
   const length=()=>[...body.value.trim()].length;
   body.oninput=()=>{form.querySelector('output').textContent=length()+' / 200';send.disabled=length()<20||length()>200};
   form.onsubmit=async e=>{
     e.preventDefault();if(send.disabled)return;
     body.disabled=send.disabled=true;
     try{await call('feedback',{category:form.querySelector('select').value,description:body.value.trim()});form.reset();line.textContent='反馈已送达，感谢你帮工坊改进。'}
     catch(err){line.textContent=err.message}finally{body.disabled=false;body.oninput()}
   };return;
 }
 const version=await call('version');
 root.append(node('p','当前版本   '+version,'wbVersion'));
 const list=node('div',''),refresh=btn('重新检查',load),install=btn('安装并重启',()=>desktop.installAppUpdate(),'wbPrimary');
 root.append(refresh,btn('校验已下载的安装包',()=>desktop.pickUpdate()),install,list);install.hidden=true;
 function state(s){
   install.hidden=!s.canInstall;
   if(s.canInstall)install.textContent='安装 '+s.latest.version+' 并重启';
   if(s.message)line.textContent=s.message;
 }
 desktop.onAppUpdateState(state);
 desktop.onDesk(e=>{if(e.type==='update')state(e.state)});
 async function load(){
   refresh.disabled=true;line.textContent='正在查询已开放版本…';
   try{
     const {entries}=await call('versions');
     if(!Array.isArray(entries))throw Error('当前服务器还未启用双通道版本列表。');
     list.replaceChildren();line.textContent='选择版本后在工坊内下载，校验通过后确认安装。';
     const stable=entries.find(r=>!r.version.includes('-')),early=entries.find(r=>r.version.includes('-'));
     async function choose(row){
       if(row!==stable&&row!==early&&!confirm('将切换到历史版本 '+row.version+'，确定继续？'))return;
       const result=await call('chooseRelease',row.version);state(result);
       if(result.canInstall)await desktop.installAppUpdate();
     }
     for(const [label,row] of [['最新稳定版',stable],['内测先行版',early],...entries.filter(r=>r!==stable&&r!==early).map(r=>['历史版本',r])]){
       const card=node('article','');card.append(node('small',label),node('h2',row?.version||'暂无开放版本'));
       if(row){card.append(node('p',row.notes||row.fileName));if(row.version!==version)card.append(btn('下载并更新',()=>choose(row)));else card.append(node('small','当前使用'))}
       list.append(card);
     }
     state(await desktop.getAppUpdateState());
   }catch(e){line.textContent=e.message}finally{refresh.disabled=false}
 }
 await load();
}
