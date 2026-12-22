import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {cleanTool} from './schema.mjs';

async function run([mode,dir,exe,...extra]) {
  if (!['check','local','publish'].includes(mode)||!dir||extra.length)
    throw Error('node workshop.mjs check|local|publish 项目目录 [工坊exe路径]');
  const read = async name => (await fs.readFile(path.join(dir,name),'utf8')).replace(/^\uFEFF/,'');
  const meta = JSON.parse(await read('tool.json'));
  if (!meta || typeof meta!=='object'||Array.isArray(meta)||Object.keys(meta).some(k=>!['name','description','links'].includes(k)))
    throw Error('tool.json 只允许 name、description、links。');
  let backend='';
  try { backend=await read('backend.cjs'); } catch(e) { if(e.code!=='ENOENT')throw e; }
  const tool=cleanTool({...meta,html:await read('index.html'),backend});
  if(tool.backend)new Script(tool.backend);
  const raw=JSON.stringify(tool), bytes=Buffer.byteLength(raw);
  if(bytes>327680)throw Error('JSON 超过 320 KiB。');
  const sha256=createHash('sha256').update(raw).digest('hex');
  if(mode==='check')return {ok:true,name:tool.name,bytes,backend:!!tool.backend,sha256};
  exe=exe||path.join(process.env.LOCALAPPDATA,'Programs','CS2人机工坊','CS2人机工坊.exe');
  if(!path.isAbsolute(exe)||path.basename(exe)!=='CS2人机工坊.exe')throw Error('请指定已安装的 CS2人机工坊.exe 绝对路径。');
  await fs.access(exe);
  const id=randomUUID(), base=path.join(os.tmpdir(),'cs2-workshop-'+id);
  const expires=Date.now()+120000;
  const payload=JSON.stringify({mode,expires,tool});
  const digest=createHash('sha256').update(payload).digest('hex');
  await fs.writeFile(base+'.json',payload,{flag:'wx'});
  try {
    const child=spawn(exe,['--workshop-job='+id+':'+digest],{stdio:'ignore',detached:true,windowsHide:true});
    await new Promise((resolve,reject)=>child.once('spawn',resolve).once('error',reject));
    child.unref();
    while(Date.now()<expires+15000){
      await wait(250);
      try {
        const result=JSON.parse(await fs.readFile(base+'.reply','utf8'));
        if(!result.ok)throw Error(result.error);
        if(mode==='local'?result.id!=='local-'+id:!Number.isSafeInteger(result.id)||!Number.isSafeInteger(result.revision))throw Error('回执无效。');
        return {ok:true,mode,id:result.id,revision:result.revision,sha256};
      } catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}
      if(Date.now()>expires-110000) {
        try {await fs.access(base+'.json');} catch {continue;}
        throw Error('工坊未接收请求。请确认已打开并登录，且版本支持 Agent。');
      }
    }
    throw Error('回执超时，请检查导航或我的作品，不要自动重试。');
  } finally {
    for(const suffix of ['.json','.reply'])await fs.unlink(base+suffix).catch(()=>{});
  }
}
run(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r))).catch(e=>{
 console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;
});
