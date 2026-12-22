const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Script } = require('node:vm');

module.exports = function createAgentBridge({ ipcMain, dialog, parent, account, publish }) {
  let busy = false;
  function install(win, data) {
    return new Promise((resolve, reject) => {
      const channel = 'agent:installed:' + data.id;
      const timer = setTimeout(() => finish('未收到本机回执，请检查导航。'), 10000);
      function finish(error) {
        clearTimeout(timer);
        ipcMain.removeListener(channel, reply);
        if (error) reject(Error(error));
        else resolve({ id: data.id });
      }
      function reply(event, error) {
        if (!win.isDestroyed() && event.sender === win.webContents && event.senderFrame === event.sender.mainFrame) finish(error);
      }
      ipcMain.on(channel, reply);
      try { win.webContents.send('desk:event', { type:'agent-install', ...data }); }
      catch (err) { finish(err.message); }
    });
  }

  async function processJob(file, id, digest) {
    if (busy) throw Error('请等待上一项工坊请求结束。');
    busy = true;
    try {
      const user = account(), win = parent();
      if (!user || !win || win.isDestroyed()) throw Error('请先打开工坊并登录。');
      if ((await fs.stat(file)).size > 330000) throw Error('请求过大。');
      const raw = await fs.readFile(file);
      if (require('node:crypto').createHash('sha256').update(raw).digest('hex') !== digest) throw Error('请求内容已变化。');
      const { mode, tool, expires } = JSON.parse(raw.toString('utf8'));
      const valid = () => Number.isSafeInteger(expires) && Date.now() < expires && expires <= Date.now()+125000;
      if (!valid() || !['local','publish'].includes(mode) || !tool || 'id' in tool || 'revision' in tool) throw Error('请求过期或格式错误，仅支持新建。');
      const content = (await import('./player-tool-schema.js')).cleanTool(tool);
      if (Buffer.byteLength(JSON.stringify(content)) > 327680) throw Error('作品超过 320 KiB。');
      if (content.backend) new Script(content.backend);
      const online = mode === 'publish';
      const action = online ? '公开发布到玩家来信' : '添加到本机导航';
      const { response } = await dialog.showMessageBox(win, {
        type:'question', buttons:['取消',action], defaultId:0, cancelId:0,
        message: user + ' · ' + action + '？',
        detail: [online ? '页面、后端源码及链接将公开。' : '仅本机保存，不会上传。',
          content.backend ? '含本机后端，运行前请检查源码。' : '仅页面',
          '作品：'+content.name.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' '),
          content.description.slice(0,160)].join('\n')
      });
      if (response !== 1) throw Error('已取消。');
      if (!valid() || win !== parent() || account() !== user) throw Error('请求已过期或账号发生变化。');
      if (!online) return await install(win,{id:'local-'+id,user,content});
      const result = await publish(content);
      if (!Number.isSafeInteger(result?.id) || !Number.isSafeInteger(result.revision)) throw Error('未收到发布编号，请先检查我的作品。');
      return {id:result.id,revision:result.revision};
    } finally { busy = false; }
  }

  return async job => {
    if (typeof job !== 'string' || !/^[a-f0-9-]{36}:[a-f0-9]{64}$/.test(job)) return;
    const [id,digest] = job.split(':');
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) return;
    const base = path.join(os.tmpdir(),'cs2-workshop-'+id);
    try { await fs.rename(base+'.json',base+'.pending'); }
    catch { return; }
    try {
      let result;
      try { result = {ok:true,...await processJob(base+'.pending',id,digest)}; }
      catch (err) { result = {ok:false,error:String(err.message).slice(0,400)}; }
      await fs.writeFile(base+'.reply',JSON.stringify(result),{flag:'wx'});
    } catch { /* The caller may already have exited. */ }
    finally { await fs.unlink(base+'.pending').catch(()=>{}); }
  };
};
