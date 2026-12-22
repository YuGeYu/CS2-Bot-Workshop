const fs=require('node:fs/promises'),path=require('path'),os=require('os'),test=require('node:test'),assert=require('node:assert/strict');
const {inspectUninstall,uninstallPayload}=require('../src/cs2-uninstaller.cjs');
for(const first of ['inventory','demo']){
 test('removing '+first+' before bots keeps the original game snapshot available',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'cs2-originals-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true,maxRetries:4}));
  const root=path.join(base,'game','csgo');
  const put=async(name,text)=>{const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,text);};
  const old='SearchPaths {\n Game csgo\n Game original\n}\n';
  await put('gameinfo.gi','SearchPaths {\n Game csgo/addons/metamod\n Game csgo\n}\n');
  await put('.rain-alley-bot-originals/gameinfo.gi',old);
  await put('addons/counterstrikesharp/plugins/BotAI/BotAI.dll','bot');
  const mod=first==='inventory'?'InventorySimulator':'DemoTracer';
  await put('addons/counterstrikesharp/plugins/'+mod+'/'+mod+'.dll','test');
  const remove=async plugin=>{
   const opts={root,plugin,removeShared:true,keepConfig:true};
   const plan=await inspectUninstall(opts);assert.ok(plan.files.length);
   await uninstallPayload({...opts,fingerprint:plan.fingerprint});
  };
  await remove(first);
  assert.equal(await fs.readFile(path.join(root,'.rain-alley-bot-originals/gameinfo.gi'),'utf8'),old);
  await remove('bots');
  assert.equal(await fs.readFile(path.join(root,'gameinfo.gi'),'utf8'),old);
 });
}
