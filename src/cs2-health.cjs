const {shared,demoOverlap}=require('./cs2-ownership.cjs');
const families={
 bots:[require('./cs2-payload-manifest.json'),require('./cs2-legacy-payload-manifest.json')],
 inventory:[require('./inventory-releases.cjs').current,...require('./inventory-releases.cjs').historical],
 demo:[require('./demo-payload-manifest.json'),require('./demo-legacy-payload-manifest.json')],
 mapRotation:[require('./map-rotation-payload-manifest.json')]
};
const framework=[
 'addons/metamod/bin/win64/server.dll','addons/metamod/bin/win64/metamod.2.cs2.dll',
 'addons/counterstrikesharp/bin/win64/counterstrikesharp.dll','addons/metamod/counterstrikesharp.vdf'
];
const rules={};
for(const [id,releases] of Object.entries(families)){
 // Never infer ownership from retained configuration, shared libraries or a directory alone.
 const dedicated=p=>!demoOverlap(p) && (id!=='bots'||!shared(p)) &&
   !/^(cfg\/|addons\/counterstrikesharp\/configs\/)|(?:config|bot_info|map_whitelist|charm_placements).*\.json$/i.test(p) &&
   (/^addons\//i.test(p)||/^panel\.exe$/i.test(p));
 const current=releases[0].files.map(i=>i.path);
 const evidence=[...new Set(releases.flatMap(m=>m.files.map(i=>i.path)).filter(dedicated))];
 const required=current.filter(p=>dedicated(p)&&/\.(dll|exe|vdf|deps\.json)$/i.test(p));
 if(id==='bots') evidence.push('.rain-alley-bot-originals/gameinfo.gi');
 const overlap=current.filter(p=>demoOverlap(p)&&/\.dll$/i.test(p));
 rules[id]={evidence,required,overlap};
}
async function scan(root,io){
 const {checked}=require('./cs2-uninstaller.cjs');
 const present=async p=>{
   const info=await checked(root,p,io);
   return info?.isFile() ? (info.size>0?2:1) : 0;
 };
 const missingFramework=[];
 for(const p of framework)if(await present(p)!==2)missingFramework.push(p);
 const health={};
 for(const [id,{evidence,required,overlap}] of Object.entries(rules)){
   const found=[],missing=[];
   for(const p of evidence){
     const state=await present(p);
     if(state)found.push(p);
     if(state!==2&&required.includes(p))missing.push(p);
   }
   // Shared DLLs can be required, but cannot by themselves establish ownership.
   if(found.length)for(const p of overlap)if(await present(p)!==2)missing.push(p);
   const active=found.some(p=>/\.dll$/i.test(p));
   const status=!found.length?'未安装':!active?'存在残留文件':missing.length?'安装不完整':missingFramework.length?'共享框架缺失':'已安装';
   health[id]={status,active,found,missing:found.length?missing:[],missingFramework,
     repair:found.length>0&&status!=='已安装'};
 }
 return health;
}
module.exports={scan,rules,framework};

