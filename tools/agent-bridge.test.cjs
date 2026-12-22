const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID,createHash} = require('node:crypto');
const createBridge = require('../src/agent-bridge.cjs');
const tool={name:'训练',description:'计数',html:'<p>0</p>'};
for(const [label,change,pattern] of [
  ['logged out',{user:null},/登录/],
  ['cancel',{response:0},/取消/],
  ['account changed',{switchUser:true},/账号/],
  ['expired',{expired:true},/过期/],
  ['update denied',{tool:{...tool,id:1}},/新建/],
  ['invalid backend',{tool:{...tool,backend:'module.exports = ('}},/Unexpected/],
  ['file changed',{tamper:true},/变化/],
  ['invalid link',{tool:{...tool,links:['http:\/\/example.org']}},/网盘/],
])test(label,async()=>{
  const id=randomUUID(), base=path.join(require('node:os').tmpdir(),'cs2-workshop-'+id);
  const raw=JSON.stringify({mode:'publish',tool:change.tool||tool,expires:Date.now()+(change.expired?-1:60000)});
  const win={isDestroyed:()=>false},state={user:'Player',...change};
  let published=0;
  const handle=createBridge({parent:()=>win,account:()=>state.user,
    dialog:{showMessageBox:async()=>{if(change.switchUser)state.user='PlayerB';return {response:change.response??1}}},
    publish:()=>{published++;return {id:1,revision:1}}
  });
  await fs.writeFile(base+'.json',raw+(change.tamper?' ':''),{flag:'wx'});
  await handle(id+':'+createHash('sha256').update(raw).digest('hex'));
  const reply=JSON.parse(await fs.readFile(base+'.reply','utf8'));
  await fs.unlink(base+'.reply');
  assert.equal(published,0);assert.equal(reply.ok,false);assert.match(reply.error,pattern);
});
test('schema matches workshop',async()=>assert.deepEqual(await fs.readFile('src/player-tool-schema.js'),await fs.readFile('skills/cs2-workshop-tools/scripts/schema.mjs')));
