import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from './index.js';
import { fixture, seed } from './community.test.mjs';

const key = `ra_release_${'a'.repeat(64)}`;
const release = version => ({ version, confirmVersion: version, quarkUrl:'https://pan.quark.cn/s/123456abcdef', size:2048, sha256:'B'.repeat(64), notes:'本次更新' });
const paths = { public:'/api/updates/latest', owner:'/api/management/releases', pause:'/api/management/releases/pause', agent:'/api/release-agent/releases' };

test('owner and Agent share an atomic release ledger; only the owner can pause', async () => {
  const f = fixture(); try {
    f.APP_RELEASE_AGENT_KEY = key;
    const owner = await seed(f,'ReleaseOwner','root');
    const admin = await seed(f,'ReleaseMod');
    f.db.prepare('INSERT INTO community_moderators VALUES (?)').run('ReleaseMod');
    const call = (route, token, body) => handleRequest(new Request(`https://test.local${paths[route]}`, { method: body ? 'POST' : 'GET', headers: token ? {authorization:`Bearer ${token}`} : {}, ...(body ? {body:JSON.stringify(body)} : {}) }),f);
    const latest = async () => (await (await call('public')).json()).release;
    assert.equal(await latest(),null);
    assert.equal((await call('public',null,release('1.2.0'))).status,405);
    assert.equal((await call('owner',admin)).status,403);
    assert.equal((await call('owner',admin,release('1.2.0'))).status,403);
    assert.equal((await call('owner',key,release('1.2.0'))).status,401);
    assert.equal((await call('agent',owner,release('1.2.0'))).status,401);
    assert.equal((await call('agent',`ra_release_${'b'.repeat(64)}`,release('1.2.0'))).status,401);
    for (const invalid of [release('1.0.0'),release('1.0.0-beta'),{...release('1.2.0'),size:'2048'},{...release('1.2.0'),confirmVersion:''},{...release('1.2.0'),quarkUrl:'https://pan.quark.cn.example.org/s/123456abcdef'}]) assert.equal((await call('agent',key,invalid)).status,400);
    assert.equal((await call('owner',owner,release('1.9.0'))).status,201);
    const before = await latest();
    assert.equal(before.version,'1.9.0');
    assert.equal(before.sha256,'b'.repeat(64));
    assert.equal(before.fileName,'雨巷来信-Setup-1.9.0.exe');
    assert.equal(before.actor,undefined);
    const attempts = await Promise.all([call('agent',key,release('1.10.0')),call('owner',owner,release('1.10.0'))]);
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
    assert.equal((await call('agent',key,release('1.9.1'))).status,409);
    assert.equal((await call('agent',key,release('1.11.0'))).status,201);
    assert.equal((await latest()).version,'1.11.0');
    assert.equal((await call('pause',key,release('1.11.0'))).status,401);
    assert.equal((await call('pause',admin,release('1.11.0'))).status,403);
    assert.equal((await call('pause',owner,release('1.10.0'))).status,409);
    assert.equal((await call('pause',owner,release('1.11.0'))).status,200);
    assert.equal(await latest(),null);
    assert.equal((await call('agent',key,release('1.11.0'))).status,409);
    const history = (await (await call('agent',key)).json()).entries;
    assert.deepEqual(history.map(row=>row.version),['1.11.0','1.10.0','1.9.0']);
    assert.equal(history[0].source,'agent');
    assert.equal(history[0].pausedBy,'ReleaseOwner');
    assert.equal(history.at(-1).source,'owner');
    assert.equal((await call('owner',owner,release('1.11.1'))).status,201);
    assert.equal((await latest()).version,'1.11.1');
    paths.workshop = paths.public + '?product=cs2-bot-workshop';
    const workshop = async () => (await (await call('workshop')).json()).release;
    assert.equal(await workshop(),null);
    const next = {...release('1.12.0'), fileName:'CS2人机工坊-Setup-1.12.0.exe'};
    assert.equal((await call('owner',owner,{...next,fileName:'wrong.exe'})).status,400);
    assert.equal((await call('owner',owner,next)).status,201);
    assert.equal((await workshop()).fileName,next.fileName);
    assert.equal((await latest()).fileName,'雨巷来信-Setup-1.11.1.exe');
  } finally { f.db.close(); }
});
