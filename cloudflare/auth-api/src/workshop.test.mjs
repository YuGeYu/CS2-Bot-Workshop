import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seed} from './community.test.mjs';
import {handleRequest} from './index.js';
test('workshop: feedback interval, inbox, separate channels, old version access',async()=>{
 const f=fixture(),now=Date.now;try{
 const owner=await seed(f,'WorkshopOwner','root'),player=await seed(f,'WorkshopPlayer');
 const request=(url,token,data)=>handleRequest(new Request('https://test.local/api/'+url,{method:data?'POST':'GET',headers:{authorization:'Bearer '+token},body:data?JSON.stringify(data):undefined}),f);
 const submit=n=>request('workshop/feedback',player,{category:'功能异常',description:'字'.repeat(n)});
 const start=now();Date.now=()=>start;
 for(const n of [19,201])assert.equal((await submit(n)).status,400);
 assert.deepEqual((await Promise.all([submit(20),submit(200)])).map(x=>x.status).sort(),[201,429]);
 f.db.exec('UPDATE workshop_feedback SET created_at=created_at-86400000');
 assert.equal((await submit(20)).status,429);
 f.db.exec('UPDATE workshop_feedback SET created_at=created_at-1');
 assert.equal((await submit(200)).status,201);
 assert.equal((await (await request('workshop/feedback',owner)).json()).entries.length,2);
 assert.notEqual((await request('workshop/feedback',player)).status,200);
 const product='cs2-bot-workshop',url='management/releases';
 const get=async params=>(await (await request('updates/latest?product='+product+'&'+params)).json());
 for(const version of ['1.0.4','1.0.4-先行版9','1.0.4-先行版14','1.0.3']){
 const payload={version,confirmVersion:version,sha256:'a'.repeat(64),size:2048,quarkUrl:'https://pan.quark.cn/s/123456abcdef',fileName:'CS2人机工坊-Setup-'+version+'.exe'};
 assert.equal((await request(url,owner,payload)).status,201)}
 assert.equal((await get('')).release.version,'1.0.4');
 assert.equal((await get('channel=early')).release.version,'1.0.4-先行版14');
 for(const version of ['1.0.3','1.0.4-先行版14'])for(const resume of [false,true]){
 assert.equal((await request(url+'/pause',owner,{version,confirmVersion:version,product,resume})).status,200);
 assert.equal(!!(await get('version='+encodeURIComponent(version))).release,resume);
 assert.equal((await get('channel=all')).entries.length,resume?4:3)}
 }finally{Date.now=now;f.db.close()}
});
