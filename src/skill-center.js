const labels = {
  absent:'未检测到', current:'已安装 · 文件一致', incomplete:'文件不完整',
  different:'与内置版不同', unreadable:'无法读取'
};
const markup = `
<div class="sk-wrap">
  <header>
    <div>
      <small>CS2人机工坊　/　AI 创作</small>
      <h1>工坊创作 Skill</h1>
      <p>让你的 AI Agent 制作本地工具，或把作品发布到「玩家来信」。</p>
    </div>
    <button type="button" id="skDownload" data-run="download" disabled>下载 Skill 包 ↓</button>
  </header>
  <div class="sk-meta"><span id="skVersion"></span><span id="skAccount"></span></div>
  <p id="skSaved" hidden></p>
  <output id="skMessage" role="status"></output>
  <section>
    <div class="sk-bar"><h2>安装状态</h2><div>
      <button type="button" data-run="choose">选择其他目录</button>
      <button type="button" data-run="status">刷新状态</button>
    </div></div>
    <div id="skRows"></div>
    <p>仅在本机核对安装文件，不会修改目录。文件一致不代表 Agent 已启用技能。</p>
  </section>
  <section>
    <h2>开始创作</h2>
    <ol>
      <li>准备 Node.js 20 或更高版本。解压 ZIP，把整个 <code>cs2-workshop-tools</code> 文件夹放进 Agent 的 skills 目录。</li>
      <li>确认上方对应路径中直接包含 <code>SKILL.md</code>，重启 Agent 或新开对话，再刷新状态。</li>
      <li>打开工坊并登录，将下方示例发送给 Agent。安装或公开发布时，在工坊内确认即可。</li>
    </ol>
    <div class="sk-sample"><span id="skPrompt"></span><button type="button" id="skCopy">复制示例</button></div>
    <details><summary>安装包校验信息</summary><code id="skHash"></code></details>
  </section>
</div>`;

let busy = false;
export async function openSkillCenter(page,desktop) {
  if (busy) return;
  if (!page.querySelector('.sk-wrap')) page.innerHTML = markup;
  const get = id => page.querySelector('#'+id);
  const notice = text => { get('skMessage').textContent = text; };
  const download = get('skDownload');
  async function run(action) {
    if (busy) return;
    busy = true;
    page.querySelectorAll('[data-run]').forEach(b=>b.disabled=true);
    notice(action==='download'?'请选择保存位置…':'正在检查…');
    try {
      const result = await desktop.skillCenter(action);
      if (result.canceled) { notice('已取消，未做更改。'); return; }
      const {version,rows,saved,ready,account,sha256,executable} = result;
      download.dataset.ready = String(ready);
      get('skVersion').textContent = '内置版 v'+version+(ready?' · ZIP 已校验':' · 安装包异常');
      get('skAccount').textContent = account?'工坊已登录 · '+account:'未登录 · 可下载，登录后可安装工具和发布作品';
      get('skSaved').hidden = !saved;
      get('skSaved').textContent = saved ? '已下载至 '+saved : '';
      get('skHash').textContent = 'SHA-256 · '+sha256;
      get('skRows').replaceChildren(...rows.map(({label,dir,state})=>{
        const line = document.createElement('div');
        line.innerHTML = '<div><strong></strong><code></code></div><span></span>';
        line.querySelector('strong').textContent = label;
        line.querySelector('code').textContent = dir;
        line.querySelector('span').textContent = labels[state];
        line.dataset.state = state;
        return line;
      }));
      get('skPrompt').textContent = '用 $cs2-workshop-tools 做一个训练地图抽签器，添加到我的本地导航，不要公开发布。'+(executable?'工坊路径：'+executable:'');
      notice(result.message || (ready ? (action==='status' ? '状态已更新。' : '') : '请重新获取完整的工坊客户端。'));
    } catch(e) { notice(e.message || '读取失败，请刷新重试。'); }
    finally {
      busy=false;
      page.querySelectorAll('[data-run]').forEach(b=>b.disabled=false);
      download.disabled=download.dataset.ready!=='true';
    }
  }
  page.querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>run(b.dataset.run));
  get('skCopy').onclick=async()=>{
    try { await desktop.copyText(get('skPrompt').textContent); notice('示例已复制。'); }
    catch { notice('复制失败，请手动选择示例文本。'); }
  };
  await run('status');
}
