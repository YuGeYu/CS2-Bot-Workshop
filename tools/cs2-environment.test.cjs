const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {environment} = require('../src/cs2-environment.cjs');
const {setLoader} = require('../src/cs2-loader.cjs');
const {installOfficialPayload} = require('../src/cs2-installer.cjs');
const {inspectUninstall,uninstallPayload} = require('../src/cs2-uninstaller.cjs');
const original = 'SearchPaths\r\n{\r\n Game csgo\r\n // Game csgo/addons/metamod\r\n Game keep\r\n}\r\n';
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(),'workshop-review-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true,maxRetries:5}));
  const root = path.join(base,'game','csgo');
  const file = name => path.join(root,name);
  const write = async (name,data) => {await fs.mkdir(path.dirname(file(name)),{recursive:true});await fs.writeFile(file(name),data);};
  await write('gameinfo.gi',original);
  const extract = async (_,stage)=>{
    await fs.mkdir(path.join(stage,'addons'));
    await fs.writeFile(path.join(stage,'addons','example.dll'),'new');
    await fs.writeFile(path.join(stage,'gameinfo.gi'),'');
  };
  return {root,file,write,install: confirmPlan=>installOfficialPayload({root,extract,entries:['addons','gameinfo.gi'],keepBackup:true,confirmPlan})};
}
test('cancel, block conflict and recheck stale approval before game writes',async t=>{
  const {root,write,file,install}=await fixture(t);
  await write('addons/example.dll','unknown');
  const result = await install(plan=>{
    assert.deepEqual(plan.conflicts,['addons/example.dll']);
    assert.deepEqual(plan.replace,['addons/example.dll','gameinfo.gi']);
    return false;
  });
  assert.ok(result.cancelled);
  assert.equal(await fs.readFile(file('addons/example.dll'),'utf8'),'unknown');
  assert.deepEqual((await fs.readdir(root)).sort(),['addons','gameinfo.gi']);
  assert.equal((await install(()=>true)).cancelled,true,'approval cannot override a binary conflict');
  await fs.unlink(file('addons/example.dll'));
  await assert.rejects(install(async ()=>{await write('gameinfo.gi',original+'// changed');return true;}),/预览后文件已改变/);
  assert.equal(await fs.readFile(file('gameinfo.gi'),'utf8'),original+'// changed');
});
test('confirmed install backs up only targets; toggling keeps comments and detects stale edits',async t=>{
  const {root,file,write,install}=await fixture(t);
  await write('addons/other/unknown.dll','other');
  const result = await install(plan=>{assert.deepEqual(plan.add,['addons/example.dll']);return true;});
  assert.equal(await fs.readFile(path.join(result.backup,'gameinfo.gi'),'utf8'),original);
  const state=await environment(root);
  assert.equal(state.enabled,true);
  const changed=await setLoader(root,false,state.digest);
  assert.equal((await environment(root)).enabled,false);
  const disabled = await fs.readFile(file('gameinfo.gi'),'utf8');
  assert.match(disabled,/Game\tcsgo\/overrides\/botprofile\.vpk/);
  assert.equal(disabled.replace(/\r?\n\t\t\tGame\tcsgo\/overrides\/botprofile\.vpk/,''),original);
  assert.ok((await fs.readFile(path.join(changed.backup,'gameinfo.gi'),'utf8')).includes('Game keep'));
  await assert.rejects(setLoader(root,true,state.digest),/已改变/);
  assert.equal(await fs.readFile(file('addons/other/unknown.dll'),'utf8'),'other');
});
test('map-only dependency keeps loading entry and framework; foreign CSS folders block removal',async t=>{
  const {root,file,write}=await fixture(t);
  const map='addons/counterstrikesharp/plugins/MapRotation/MapRotation.dll';
  await write(map,'map');
  await write('addons/metamod/metaplugins.ini','runtime');
  await write('addons/BotVision/bin/win64/BotVision.dll','bot');
  const params={root,removeShared:true,keepConfig:false};
  const plan=await inspectUninstall(params);
  assert.deepEqual(plan.dependents,['选图工坊']);
  assert.equal(plan.removeShared,false);
  await uninstallPayload({...params,fingerprint:plan.fingerprint});
  assert.ok((await environment(root)).enabled);
  await fs.access(file('addons/metamod/metaplugins.ini'));
  await fs.unlink(file(map));
  await write('addons/counterstrikesharp/plugins/Community/Test.dll','third party');
  assert.equal((await inspectUninstall(params)).removeShared,false);
});

