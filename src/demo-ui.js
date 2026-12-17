import { features } from './features.js';

const demoVersion = features.find(feature => feature.id === 'cs2-demo').version;

export function demoMarkup() {
  return `<div class="demo-workbench">
    <section class="demo-step">
      <span class="page-eyebrow">PLAYBACK / ${demoVersion}</span>
      <h3>安装 CS2 回放插件</h3>
      <p class="cs2-download-note">工坊附带轻量 Playback 插件包。插件与 DemoTracer 桌面端请保持同一版本。首次安装若缺少 CS2 共享运行库，请先获取运行库 ZIP。</p>
      <label>CS2 游戏目录<input id="demoDirectory" readonly placeholder="自动识别或选择 CS2 游戏目录" /></label>
      <div class="demo-actions">
        <button class="action-secondary" id="demoChoose">选择目录</button>
        <button class="action-secondary" id="demoRefresh">重新检测</button>
        <button class="action-secondary" id="demoRuntimeDownload">获取共享运行库 · 夸克网盘</button>
      </div>
      <p id="demoStatus" role="status" class="cs2-download-note">选择 CS2 游戏目录后可检测已安装的 Playback 插件。</p>
      <div class="demo-actions">
        <button class="action-primary" id="demoInstall">安装／更新回放插件</button>
        <button class="action-secondary cs2-danger" id="demoUninstall">卸载回放插件…</button>
      </div>
    </section>
    <section class="demo-step">
      <span class="page-eyebrow">DESKTOP / ${demoVersion}</span>
      <h3>获取 DemoTracer 桌面端</h3>
      <p id="demoGuiStatus" role="status" class="cs2-download-note">正在查找已安装的程序…</p>
      <div class="demo-actions">
        <button class="action-primary" id="demoGuiOpen">打开 DemoTracer</button>
        <button class="action-secondary" id="demoGuiRelease">从 GitHub 下载 ${demoVersion}</button>
        <button class="action-secondary" id="demoGuiInstall">选择已下载的安装包</button>
        <button class="action-secondary" id="demoGuiLocate">定位已安装程序</button>
        <button class="action-secondary" id="demoGuiRefresh">重新检测</button>
        <button class="action-secondary" id="demoGuiFolder">打开 GUI 安装目录</button>
        <button class="action-secondary cs2-danger" id="demoGuiUninstall">卸载 DemoTracer GUI…</button>
      </div>
      <p class="cs2-download-note">GitHub 页面提供与 Playback ${demoVersion} 配套的官方桌面端。安装时请选择从该版本页下载的 EXE，工坊会先校验文件。</p>
      <button class="action-secondary" id="demoSourcePage">查看源码、许可与第三方声明</button>
    </section>
    <a class="detail-inline-note" href="https://github.com/unicbm/demotracer" target="_blank" rel="noreferrer">上游项目 · unicbm/DemoTracer · AGPL-3.0-only</a>
  </div>`;
}

export function bindDemoControls(surface, { desktop, choose, toast, onStatus, onCelebrate = () => {} }) {
  const $ = selector => surface.querySelector(selector);
  const workbench = $('.demo-workbench');
  const field = $('#demoDirectory');
  const status = $('#demoStatus');
  const guiStatus = $('#demoGuiStatus');
  let busy = false;
  let guiTarget = null;
  let playbackInstalled = false;

  const syncGuiButtons = () => {
    for (const id of ['#demoGuiOpen', '#demoGuiFolder', '#demoGuiUninstall']) {
      $(id).disabled = busy || !guiTarget;
    }
  };

  const run = async (operation, statusElement = status) => {
    if (busy) return;
    busy = true;
    workbench.setAttribute('aria-busy', 'true');
    workbench.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      await operation();
    } catch (cause) {
      statusElement.textContent = cause?.message || '操作失败，请稍后重试。';
      toast(statusElement.textContent, 'error', 7000);
    } finally {
      busy = false;
      workbench.setAttribute('aria-busy', 'false');
      syncGuiButtons();
      $('#demoInstall').disabled = !field.value;
      $('#demoUninstall').disabled = !field.value || !playbackInstalled;
    }
  };

  const refresh = async () => {
    if (!field.value) {
      status.textContent = '请选择 CS2 游戏目录。';
      return;
    }
    const result = await desktop.getCs2Status(field.value);
    playbackInstalled = result.demo === true;
    status.textContent = 'Playback：' + (result.demo
      ? (result.demoVersion ? '已安装 ' + result.demoVersion + (result.demoVersion !== demoVersion ? '（可更新）' : '') : '已安装（版本未知，可重新安装）')
      : '未安装') + ' · 人机增强：' + (result.bots ? '已安装' : '未安装') + ' · 饰品工坊：' + (result.inventory ? '已安装' : '未安装');
    $('#demoInstall').disabled = false;
    $('#demoUninstall').disabled = !result.demo;
    await onStatus(result);
  };

  const refreshGui = async () => {
    const info = await desktop.demoGuiStatus();
    guiTarget = info?.executable || null;
    guiStatus.textContent = guiTarget
      ? '已找到 GUI ' + (info.version || '（版本未知）') + '：' + guiTarget + (info.version !== demoVersion ? `。请从 GitHub 更新为 ${demoVersion}，并与 Playback 保持同版。` : '。版本与 Playback 一致。')
      : '尚未找到已安装的 GUI。可从 GitHub 获取官方安装包，也可定位已有程序。';
    syncGuiButtons();
  };

  $('#demoInstall').disabled = !field.value;
  $('#demoUninstall').disabled = !field.value;
  $('#demoGuiOpen').disabled = true;
  $('#demoGuiFolder').disabled = true;
  $('#demoGuiUninstall').disabled = true;

  void desktop.findCs2Directory?.().then(async value => {
    if (!field?.isConnected || field.dataset.chosen || field.value) return;
    if (!value) {
      status.textContent = '未识别到 CS2 游戏目录，请选择游戏目录后检测 Playback。';
      return;
    }
    field.value = value;
    await refresh();
  }).catch(cause => { status.textContent = cause.message; });
  void refreshGui().catch(cause => { guiStatus.textContent = cause.message; });

  $('#demoChoose').addEventListener('click', () => run(async () => {
    field.dataset.chosen = 'true';
    const value = await desktop.chooseCs2Directory();
    if (value) {
      field.value = value;
      await refresh();
    }
  }));
  $('#demoRefresh').addEventListener('click', () => run(refresh));
  $('#demoRuntimeDownload').addEventListener('click', () => run(async () => {
    await desktop.downloadResource('cs2-runtime');
    toast('已打开 CS2 共享运行库下载页面。', 'success');
  }));
  $('#demoInstall').addEventListener('click', () => run(async () => {
    if (!field.value) throw new Error('请先选择 CS2 游戏目录。');
    const cleanOtherPlugins = await choose('清理其他 CS2 插件？', '安装回放插件会清理其他插件，保留工坊的人机增强、饰品工坊及共享组件。选择“否”会取消整个安装。请先关闭 CS2 和 Panel。', [{ label: '否，取消安装', value: false }, { label: '是，继续安装', value: true, primary: true }]);
    if (!cleanOtherPlugins) return;
    const keepBackup = await choose('保留文件备份？', '备份保存在所选游戏目录下。不保留备份时，安装失败也会尝试恢复原文件；恢复失败会保留恢复资料。', [{ label: '取消安装', value: null }, { label: '不保留备份', value: false }, { label: '保留备份', value: true, primary: true }]);
    if (keepBackup === null) return;
    status.textContent = '正在校验并安装 Playback 插件，请稍候…首次使用时可能需要选择共享运行库 ZIP。';
    const result = await desktop.installDemo(field.value, { cleanOtherPlugins, keepBackup });
    if (result.cancelled) return;
    await refresh();
    const message = '回放插件已安装。' + (result.backup ? '备份：' + result.backup : '') + (result.cleanupPending?.length ? '部分临时文件待系统释放后清理。' : '');
    status.textContent = message;
    toast(message, 'success', 7000);
    onCelebrate('cs2-installed');
  }));
  $('#demoUninstall').addEventListener('click', () => run(async () => {
    if (!field.value) throw new Error('请先选择 CS2 游戏目录。');
    const keepConfig = await choose('保留回放配置？', '卸载只移除回放组件；GUI、原始 Demo、回放库和个人文件会保留。', [{ label: '取消卸载', value: null }, { label: '移除附带配置', value: false }, { label: '保留配置', value: true, primary: true }]);
    if (keepConfig === null) return;
    const plan = await desktop.inspectDemoUninstall(field.value, keepConfig);
    if (!plan.files.length) { toast('未找到可卸载的回放文件。'); return; }
    const confirmed = await choose('确认卸载回放插件？', '将移走 ' + plan.files.length + ' 个文件，其中 ' + plan.changed + ' 个与附带资源不同。移除文件会存入恢复备份。请先关闭 CS2 和 Panel。', [{ label: '取消卸载', value: false }, { label: '确认卸载', value: true, danger: true }]);
    if (!confirmed) return;
    const result = await desktop.uninstallDemo(field.value, { keepConfig, confirmed, fingerprint: plan.fingerprint });
    if (result.cancelled) return;
    await refresh();
    status.textContent += '。恢复备份：' + result.backup;
    toast('回放插件已卸载，恢复备份：' + result.backup, 'success', 7000);
  }));

  $('#demoGuiRelease').addEventListener('click', () => run(async () => {
    await desktop.openDemoRelease();
    guiStatus.textContent = `已打开 GitHub 官方 ${demoVersion} 发布页。下载 EXE 后选择“选择已下载的安装包”。`;
  }, guiStatus));
  $('#demoSourcePage').addEventListener('click', () => run(async () => {
    await desktop.openDemoSource();
    guiStatus.textContent = '已打开 DemoTracer 源码、许可与第三方声明页面。';
  }, guiStatus));
  $('#demoGuiRefresh').addEventListener('click', () => run(refreshGui, guiStatus));
  $('#demoGuiInstall').addEventListener('click', () => run(async () => {
    guiStatus.textContent = '正在校验并安装 DemoTracer，请稍候…';
    const result = await desktop.installDemoGui();
    await refreshGui();
    if (!result.cancelled) toast('DemoTracer 已安装并打开。', 'success');
  }, guiStatus));
  $('#demoGuiLocate').addEventListener('click', () => run(async () => {
    await desktop.locateDemoGui();
    await refreshGui();
  }, guiStatus));
  $('#demoGuiOpen').addEventListener('click', () => run(() => desktop.launchDemoGui(), guiStatus));
  $('#demoGuiFolder').addEventListener('click', () => run(() => desktop.openDemoGuiFolder(), guiStatus));
  $('#demoGuiUninstall').addEventListener('click', () => run(async () => {
    guiStatus.textContent = '等待官方卸载程序完成，请保留个人回放资料…';
    const result = await desktop.uninstallDemoGui();
    if (!result.cancelled) toast(result.removed ? 'DemoTracer GUI 已卸载。' : '程序仍在，请关闭 GUI 后重试或在 Windows 设置中检查。', result.removed ? 'success' : 'warning');
    await refreshGui();
  }, guiStatus));
}
