import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seed} from './community.test.mjs';
import {handleRequest} from './index.js';
const req=(path,token,body,method='PATCH')=>new Request('https://test.local/api/'+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
test('management privileges, mute expiry, rename persistence, protected staff and account deletion',async()=>{
 const f=fixture();try{
 const root=await seed(f,'RainAlleyRoot','root'), admin=await seed(f,'AdminUser'), player=await seed(f,'PlayerOne'), other=await seed(f,'PlayerTwo');
 const call=(target,body,token=root,method='PATCH')=>handleRequest(req('management/users/'+target,token,body,method),f);
 assert.equal((await handleRequest(req('management/users',player,null,'GET'),f)).status,403);
 assert.equal((await call('AdminUser',{action:'role',role:'admin'})).status,200);
 assert.equal((await call('PlayerOne',{action:'role',role:'admin'},admin)).status,409);
 assert.equal((await call('RainAlleyRoot',{action:'mute',minutes:10},admin)).status,403);
 assert.equal((await call('AdminUser',{action:'mute',minutes:10},admin)).status,409);
 let rows=await (await handleRequest(req('management/users',admin,null,'GET'),f)).json();
 assert.deepEqual(rows.users.map(x=>x.username),['PlayerOne','PlayerTwo']);
 assert.ok(!JSON.stringify(rows).includes('password_hash'));
 assert.equal((await call('PlayerOne',{action:'mute',minutes:10,reason:'测试禁言'},admin)).status,200);
 assert.equal((await call('PlayerTwo',{action:'mute',minutes:43201},admin)).status,400);
 assert.equal((await handleRequest(req('modules/tool-one/comments',player,{body:'blocked'},'POST'),f)).status,403);
 assert.equal((await handleRequest(req('account',player,{currentPassword:'TestingPassword#123',newUsername:'RenamedPlayer'},'PUT'),f)).status,200);
 assert.equal((await handleRequest(req('modules/tool-two/comments',player,{body:'still blocked'},'POST'),f)).status,403);
 f.db.prepare('UPDATE account_status SET muted_until=1 WHERE username=?').run('RenamedPlayer');
 assert.equal((await handleRequest(req('modules/tool-one/comments',player,{body:'expired'},'POST'),f)).status,201);
 const post=f.db.prepare('SELECT id FROM comments WHERE username=?').get('RenamedPlayer');
 assert.equal((await handleRequest(req('modules/tool-one/comments',other,{body:'keep reply',replyToId:post.id},'POST'),f)).status,201);
 assert.equal((await call('RenamedPlayer',{confirmUsername:'wrong'},admin,'DELETE')).status,400);
 assert.equal((await call('RenamedPlayer',{confirmUsername:'RenamedPlayer'},admin,'DELETE')).status,200);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM comments WHERE username=?').get('PlayerTwo').n,1);
 assert.equal((await handleRequest(req('session',player,null,'GET'),f)).status,401);
 assert.equal((await call('AdminUser',{action:'role',role:'player'})).status,200);
 assert.equal((await call('PlayerTwo',{action:'mute',minutes:10},admin)).status,403);
 assert.equal((await call('PlayerTwo',{action:'status',disabled:true})).status,200);
 assert.equal((await handleRequest(req('session',other,null,'GET'),f)).status,401);
 assert.equal((await handleRequest(req('login','',{username:'PlayerTwo',password:'TestingPassword#123'},'POST'),f)).status,403);
 assert.equal((await call('PlayerTwo',{action:'status',disabled:false})).status,200);
 assert.equal((await call('PlayerTwo',{action:'sessions'})).status,200);
 assert.equal((await handleRequest(req('session',other,null,'GET'),f)).status,401);
 assert.ok(f.db.prepare('SELECT COUNT(*) n FROM management_audit').get().n>=7);
 }finally{f.db.close();}
});

test('session activity creates missing status, preserves moderation, and rejects disabled accounts', async () => {
  const f = fixture(); try {
    const token = await seed(f, 'ActivityUser');
    const session = () => handleRequest(req('session', token, null, 'GET'), f);
    const status = () => f.db.prepare('SELECT * FROM account_status WHERE username=?').get('ActivityUser');
    assert.equal(status(), undefined);
    assert.equal((await session()).status, 200);
    assert.ok(status().last_seen_at > 0);
    f.db.exec("UPDATE account_status SET last_seen_at=1, last_login_at=7, muted_until=9999999999, mute_reason='测试禁言'");
    assert.equal((await session()).status, 200);
    const active = status();
    assert.ok(active.last_seen_at > 1);
    assert.equal(active.last_login_at, 7);
    assert.equal(active.muted_until, 9999999999);
    assert.equal(active.mute_reason, '测试禁言');
    f.db.exec('UPDATE account_status SET disabled=1, last_seen_at=1');
    assert.equal((await session()).status, 401);
    assert.equal(status().last_seen_at, 1);
    f.db.exec('UPDATE account_status SET disabled=0');
    assert.equal((await session()).status, 200);
    f.db.exec('UPDATE sessions SET expires_at=1; UPDATE account_status SET last_seen_at=1');
    assert.equal((await session()).status, 401);
    assert.equal(status().last_seen_at, 1);
  } finally { f.db.close(); }
});

test('only the root can inspect registration IPs and matching account groups', async () => {
 const f=fixture();try{
  const root=await seed(f,'RainAlleyRoot','root'),admin=await seed(f,'AdminUser');
  f.db.prepare('INSERT INTO community_moderators(username) VALUES (?)').run('AdminUser');
  for(const username of ['PlayerOne','PlayerTwo','PlayerThree']){
   await seed(f,username);
   f.db.prepare('UPDATE accounts SET signup_ip=? WHERE username=?').run('192.0.2.25',username);
  }
  const call=(token,path)=>handleRequest(req(path,token,null,'GET'),f);
  const denied=await call(admin,'management/signup-ips');
  assert.equal(denied.status,403);
  const result=await (await call(root,'management/signup-ips')).json();
  assert.equal(result.total,1);
  assert.equal(result.groups[0].ip,'192.0.2.25');
  assert.equal(result.groups[0].accountCount,3);
  assert.deepEqual(result.groups[0].accounts.map(account=>account.username),['PlayerOne','PlayerTwo','PlayerThree']);
  assert.equal(result.untrackedAccounts,1);
  const byUsername=await (await call(root,'management/signup-ips?q=PlayerTwo')).json();
  assert.deepEqual(byUsername.groups[0].accounts.map(account=>account.username),['PlayerOne','PlayerTwo','PlayerThree']);
  const rootUsers=await (await call(root,'management/users')).json();
  assert.equal(rootUsers.users.find(user=>user.username==='PlayerOne').signupIp,'192.0.2.25');
  const adminUsers=await (await call(admin,'management/users')).json();
  assert.ok(adminUsers.users.every(user=>user.signupIp===null));
  assert.ok(!JSON.stringify(adminUsers).includes('192.0.2.25'));
 }finally{f.db.close();}
});
