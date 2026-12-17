const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { compareVersions, parseRelease, fetchRelease, createAppUpdater } = require('../src/app-update.cjs');

const version = '1.10.0';
const packageBytes = Buffer.alloc(2048, 17);
const manifest = { version, fileName: `CS2人机工坊-Setup-${version}.exe`, quarkUrl: 'https://pan.quark.cn/s/123456abcdef', sha256: createHash('sha256').update(packageBytes).digest('hex'), size: packageBytes.length };
const entry = (data = manifest) => ({ release: data });

test('release selection compares numeric versions and accepts only official Quark metadata', async () => {
  assert.ok(compareVersions('1.10.0','1.9.9') > 0);
  assert.deepEqual(parseRelease(entry(),'1.9.9'), manifest);
  assert.equal(parseRelease(entry(),'1.10.0'), null);
  assert.throws(() => parseRelease(entry({ ...manifest, quarkUrl:'https://pan.quark.cn.evil.example/s/123456abcdef' }),'1.9.9'));
  assert.throws(() => parseRelease(entry({ ...manifest, quarkUrl: 'https://vault.600318.xyz/too.exe' }),'1.9.9'));
  assert.throws(() => parseRelease(entry({ ...manifest, fileName:'../tool.exe' }),'1.9.9'));
  assert.throws(() => parseRelease(entry({ ...manifest, sha256:'bad' }),'1.9.9'));
  assert.throws(() => parseRelease({},'1.9.9'));
  assert.equal(await fetchRelease(async () => Response.json(entry(null)),'1.9.9'),null);
  await assert.rejects(fetchRelease(async () => new Response('x'.repeat(9*1024)),'1.9.9'));
});

test('only an exact verified candidate becomes installable and survives deferral', async () => {
  const root = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(),'alley-update-test-'));
  try {
    const staged = path.join(root,'staged'), downloaded = path.join(root,'downloaded.exe');
    let checks=0, ready=0;
    const options = { name:'CS2人机工坊', version:'1.9.9', directory:staged, supported:() => true,
      fetch: async (url, init) => { checks++; assert.equal(url,'https://auth.600318.xyz/api/updates/latest?product=cs2-bot-workshop'); assert.equal(init.redirect,'error'); return Response.json(entry()); }, onReady: () => { ready++; } };
    const updater = createAppUpdater(options);
    const [state] = await Promise.all([updater.check(),updater.check()]);
    assert.equal(checks,1);
    assert.equal(state.status,'available');
    assert.equal(updater.candidate('other.exe'),null);
    await fs.writeFile(downloaded,Buffer.alloc(2048));
    assert.equal(await updater.accept(downloaded,updater.candidate(manifest.fileName)),false);
    assert.equal(updater.snapshot().canInstall,false);
    await fs.writeFile(downloaded,packageBytes);
    assert.equal(await updater.accept(downloaded,updater.candidate(manifest.fileName)),true);
    assert.equal(ready,1);
    assert.equal(updater.snapshot().status,'downloaded');
    const reopened = createAppUpdater(options);
    assert.equal((await reopened.check()).canInstall,true);
    await fs.writeFile(path.join(staged,`${manifest.sha256}.exe`),Buffer.alloc(2048));
    assert.equal(await reopened.install(() => assert.fail('tampered file ran')),false);
    assert.equal(reopened.snapshot().canInstall,false);
    assert.equal(await reopened.accept(downloaded,reopened.candidate(manifest.fileName)),true);
    let launches=0;
    const [first, second] = await Promise.all([reopened.install(async (file, release) => { launches++; assert.deepEqual(await fs.readFile(file), packageBytes); assert.equal(release.version,version); }),reopened.install(() => assert.fail('duplicate install'))]);
    assert.deepEqual([first,second,launches],[true,false,1]);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test('offline checks leave the installed application usable', async () => {
  const updater = createAppUpdater({ name:'CS2人机工坊', version:'1.0.0', directory:'unused', supported:()=>false, fetch:async()=>{ throw new Error('offline'); } });
  assert.equal((await updater.check()).status,'error');
  assert.equal(updater.snapshot().version,'1.0.0');
  assert.equal(await updater.install(() => assert.fail()),false);
});

test('a verified download cannot be installed after the release is paused', async () => {
  const root = await fs.mkdtemp(path.join(process.env.PI_SCRATCH_DIR || os.tmpdir(),'alley-paused-test-'));
  try {
    await fs.writeFile(path.join(root,`${manifest.sha256}.exe`),packageBytes);
    let active = true;
    const updater = createAppUpdater({ name:'CS2人机工坊', version:'1.0.0', directory:root, supported:()=>true, fetch:async()=>Response.json(entry(active ? manifest : null)) });
    assert.equal((await updater.check()).canInstall,true);
    active = false;
    assert.equal(await updater.install(() => assert.fail('paused file executed')),false);
    assert.equal(updater.snapshot().latest,null);
    assert.match(updater.snapshot().message,/暂停/);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});
