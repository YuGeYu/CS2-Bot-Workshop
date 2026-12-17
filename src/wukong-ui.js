export function wukongMarkup() {
  return `<div class="demo-workbench wukong-workbench">
    <p class="cs2-download-note">MOD 文件已随CS2人机工坊附带并在安装时逐项校验。安装前请退出游戏。安装会备份旧版模块和被替换的共享文件，卸载会将本 MOD 两个目录移入恢复备份。共享 CSharpLoader、其他 MOD 和存档会保留。</p>
    <section class="demo-step">
      <h3>游戏安装位置</h3>
      <label>黑神话：悟空游戏根目录<input id="wukongDirectory" readonly placeholder="自动识别 Steam 库，或选择游戏根目录" /></label>
      <div class="inventory-actions"><button class="action-secondary" id="wukongChoose">选择目录</button><button class="action-secondary" id="wukongRefresh">重新检测</button><button class="action-secondary" id="wukongOpenFolder">打开游戏目录</button></div>
      <p class="cs2-download-note" id="wukongStatus" role="status" aria-live="polite">正在识别游戏目录…</p>
      <div class="inventory-actions"><button class="action-primary" id="wukongInstall">安装或修复 MOD</button><button class="action-secondary cs2-danger" id="wukongUninstall">卸载并备份 MOD</button></div>
    </section>
    <section class="demo-step">
      <h3>使用方式</h3>
      <p>进入单机可操作场景后短按 I，依次切换 〇、行者、斗战佛、齐天大圣。默认斗战佛，重启游戏后恢复默认。U 键不绑定本 MOD 功能。</p>
      <p>仅面向本机单机游戏。自动防御仍受游戏装备、资源、冷却和原生动作限制。安装文件校验不代表已完成游戏内实测。</p>
    </section>
    <a class="detail-inline-note" href="https://space.bilibili.com/1404249584" target="_blank" rel="noreferrer">凉拌娱乐 · 使用说明与反馈</a>
  </div>`;
}

export function bindWukongControls(surface, { desktop, choose, toast, onStatus }) {
  const $ = selector => surface.querySelector(selector);
  const field = $('#wukongDirectory');
  const status = $('#wukongStatus');
  const workbench = $('.wukong-workbench');
  let busy = false;
  let installed = false;

  const run = async operation => {
    if (busy) return;
    busy = true;
    const buttons = [...workbench.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    workbench.setAttribute('aria-busy', 'true');
    try { await operation(); }
    catch (cause) { status.textContent = cause.message; toast(cause.message, 'error', 7000); }
    finally { busy = false; buttons.forEach(button => { button.disabled = false; }); workbench.setAttribute('aria-busy', 'false'); }
  };

  const refresh = async () => {
    if (!field.value) {
      installed = false;
      status.textContent = '未找到游戏目录，请手动选择包含 b1.exe 的游戏根目录。';
      await onStatus({ installed: false, healthy: false });
      return;
    }
    const result = await desktop.getWukongStatus(field.value);
    installed = Boolean(result?.installed);
    if (!result) status.textContent = '未找到游戏目录，请手动选择包含 b1.exe 的游戏根目录。';
    else if (result.healthy) status.textContent = `已安装 · ${result.verifiedFiles}/${result.totalFiles} 个文件校验一致。共享加载器${result.loaderPresent ? '已保留' : '未检测到'}。`;
    else if (result.modules.some(item => item.present)) status.textContent = '检测到部分 MOD 文件或文件已被修改。可重新安装修复，或卸载并备份现有模块。';
    else status.textContent = `尚未安装。${result.loaderPresent ? '检测到共享加载器，安装时会备份被替换的文件。' : '安装将同时写入 MOD 与 CSharpLoader 文件。'}`;
    $('#wukongInstall').textContent = installed ? '重新安装或修复 MOD' : '安装 MOD';
    $('#wukongUninstall').disabled = !result?.modules.some(item => item.present);
    await onStatus(result || { installed: false, healthy: false });
  };

  const detect = async () => {
    const value = await desktop.findWukongDirectory();
    field.value = value || '';
    await refresh();
  };

  $('#wukongChoose').onclick = () => run(async () => {
    const value = await desktop.chooseWukongDirectory();
    if (value) { field.value = value; await refresh(); }
  });
  $('#wukongRefresh').onclick = () => run(detect);
  $('#wukongOpenFolder').onclick = () => run(async () => {
    if (!field.value) throw new Error('请先选择黑神话：悟空游戏根目录。');
    await desktop.openWukongDirectory(field.value);
  });
  $('#wukongInstall').onclick = () => run(async () => {
    if (!field.value) throw new Error('请先选择黑神话：悟空游戏根目录。');
    const confirmed = await choose('确认安装黑神话悟空 MOD？', '请先退出游戏。程序将校验 14 个随应用附带文件，把本 MOD 两个目录备份后更新，并备份所有被覆盖的共享文件。其他 MOD 和存档会保留。', [
      { label: '取消', value: false }, { label: '确认安装并保留备份', value: true, primary: true },
    ]);
    if (!confirmed) return;
    status.textContent = '正在校验资源、备份旧文件并安装，请稍候…';
    const result = await desktop.installWukong(field.value, true);
    if (result?.cancelled) return;
    await refresh();
    const message = `MOD 安装完成，${result.verifiedFiles} 个文件校验通过。恢复备份：${result.backup}`;
    status.textContent = message;
    toast(message, 'success', 7000);
  });
  $('#wukongUninstall').onclick = () => run(async () => {
    if (!field.value) throw new Error('请先选择黑神话：悟空游戏根目录。');
    const plan = await desktop.inspectWukongUninstall(field.value);
    if (!plan.files.length) { await refresh(); toast('没有找到可移入备份的 MOD 文件。'); return; }
    const confirmed = await choose('确认卸载凉拌华丽操作 MOD？', `将移出 ${plan.files.length} 个本 MOD 文件，保存在游戏目录内的恢复备份中。共享 CSharpLoader、其他 MOD、存档和游戏设置会保留。请先退出游戏。`, [
      { label: '取消', value: false }, { label: '确认卸载并备份', value: true, danger: true },
    ]);
    if (!confirmed) return;
    status.textContent = '正在移入恢复备份…';
    const result = await desktop.uninstallWukong(field.value, { confirmed: true, fingerprint: plan.fingerprint });
    await refresh();
    const message = `MOD 已卸载并备份。恢复位置：${result.backup}`;
    status.textContent = message;
    toast(message, 'success', 7000);
  });

  detect().catch(cause => { status.textContent = cause.message; });
}
