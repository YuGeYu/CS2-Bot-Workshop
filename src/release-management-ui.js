const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp = value => new Date(value * 1000).toLocaleString('zh-CN');
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-先行版[1-9]\d{0,2})?$/;

export function mountReleasePanel(host, desktop, confirm, active) {
  host.innerHTML = `<h2 tabindex="-1">版本发布</h2><p>安装包先分享至夸克；发布后，工坊玩家可在关于页收到更新。请核对最终安装包，无需在这里上传文件。</p>
    <form class="release-editor" data-release-form><fieldset><legend>登记新版</legend>
      <label>稳定版 / 先行版<input name="version" required maxlength="32" placeholder="1.0.4 或 1.0.4-先行版14" autocomplete="off"></label>
      <p>安装包文件名：<strong data-file-name>等待版本号</strong></p>
      <label>夸克分享链接<input name="quarkUrl" type="url" maxlength="600" placeholder="https://pan.quark.cn/s/…" required></label>
      <label>安装包大小（字节）<input name="size" inputmode="numeric" type="number" min="1024" max="3221225472" step="1" required></label>
      <label>SHA-256 校验值<input name="sha256" pattern="[A-Fa-f0-9]{64}" maxlength="64" autocomplete="off" required></label>
      <label>更新说明（选填）<textarea name="notes" maxlength="1000" rows="3"></textarea></label>
      <button type="submit" data-release-publish disabled>核对并发布</button>
    </fieldset></form><p role="status" aria-live="polite" data-release-feedback>正在读取发布记录…</p>
    <h3>全部发布记录</h3><button type="button" data-release-refresh>刷新记录</button><section aria-label="版本历史" data-release-history></section>`;
  const find = selector => host.querySelector(selector);
  const form = find('form');
  const visible = () => active() && form.isConnected;
  let busy = false, ready = false;
  host.querySelector('h2').focus({preventScroll:true});
  const feedback = text => { if (visible()) find('[data-release-feedback]').textContent = text; };
  const sync = () => {
    if (!visible()) return;
    find('[data-release-publish]').disabled = !ready || busy;
    find('[data-release-refresh]').disabled = busy;
    host.querySelectorAll('[data-release-pause]').forEach(button => { button.disabled = busy; });
  };
  form.elements.version.oninput = () => {
    const v = form.elements.version.value.trim();
    find('[data-file-name]').textContent = versionPattern.test(v) ? `CS2人机工坊-Setup-${v}.exe` : '等待有效版本号';
  };
  function render(entries) {
    const product = item => item.fileName.startsWith('CS2人机工坊-') ? 'CS2人机工坊' : '雨巷来信';
    const current = i => entries.findIndex(row => !row.pausedAt && row.version.includes("-")===entries[i].version.includes("-") && product(row) === product(entries[i])) === i;
    find('[data-release-history]').innerHTML = entries.map((item, i) => `<article class="management-log"><strong>${esc(product(item))} ${esc(item.version)} · ${item.pausedAt ? '已暂停' : current(i) ? '当前发布' : '历史版本'}</strong><p>${item.source === 'agent' ? 'AI Agent' : '主理人'} · ${esc(item.actor)} · ${esc(stamp(item.publishedAt))}</p>
      ${item.notes ? `<p>${esc(item.notes)}</p>` : ''}${item.pausedAt ? `<p>${esc(stamp(item.pausedAt))} 由 ${esc(item.pausedBy)} 暂停</p>` : ''}
      <details><summary>包信息与校验</summary><p style="overflow-wrap:anywhere">${esc(item.fileName)} · ${esc(item.size)} 字节<br>SHA-256：${esc(item.sha256)}<br>分享：${esc(item.quarkUrl)}</p></details>
      ${`<button type="button" data-release-pause="${i}">${item.pausedAt?'恢复开放':'停止开放'}</button>`}</article>`).join('') || '<p>尚无发布记录。</p>';
    for (const pause of host.querySelectorAll('[data-release-pause]')) pause.onclick = () => action(async () => {
      const version = entries[Number(pause.dataset.releasePause)].version;
      const resume=!!entries[Number(pause.dataset.releasePause)].pausedAt,label=resume?'恢复开放':'停止开放';
      if(!await confirm(label+' '+version+'？','仅改变工坊内的版本列表与更新推送，不影响已安装的玩家。',[{label:'返回',value:false},{label:'确认'+label,value:true}])||!visible())return;
      await desktop.management({action:'release-pause',product:entries[Number(pause.dataset.releasePause)].fileName.startsWith('CS2人机工坊-')?'cs2-bot-workshop':'legacy',version,confirmVersion:version,resume});
      feedback(version+' 已'+label+'。');
      await refresh(false);
    });
  }
  async function refresh(showStatus = true) {
    const data = await desktop.management({action:'release-list'});
    if (!visible()) return;
    ready = true;
    render(data.entries);
    if (showStatus) feedback(`稳定版填 1.0.4，先行版填 1.0.4-先行版14。已发布的版本可暂停或恢复。`);
  }
  async function action(work) {
    if (busy || !visible()) return;
    busy = true; sync();
    try { await work(); }
    catch (cause) { feedback(cause.message || '操作未完成，请刷新记录后重试。'); }
    finally { busy = false; sync(); }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!ready) return;
    void action(async () => {
      const data = new FormData(form), version = String(data.get('version')).trim();
      if (!versionPattern.test(version)) { feedback('请填写 1.0.4 或 1.0.4-先行版14 等版本号。'); form.elements.version.focus(); return; }
      const quarkUrl = String(data.get('quarkUrl')).trim(), size = Number(data.get('size')), sha256 = String(data.get('sha256')).trim();
      if (!await confirm(`发布 ${version}？`, `玩家将收到更新。请核对「CS2人机工坊-Setup-${version}.exe」（${size} 字节），夸克链接：${quarkUrl}，SHA-256：${sha256}。发布后不可覆盖同版本。`, [{label:'返回修改',value:false},{label:'确认发布',value:true}]) || !visible()) return;
      await desktop.management({action:'release-publish',fileName:'CS2人机工坊-Setup-'+version+'.exe',version,confirmVersion:version,quarkUrl,size,sha256,notes:String(data.get('notes')).trim()});
      if (!visible()) return;
      form.reset(); form.elements.version.oninput();
      feedback(`${version} 已发布，客户端下次检查时将收到新版。`);
      await refresh(false);
    });
  };
  find('[data-release-refresh]').onclick = () => action(refresh);
  void action(refresh);
}
