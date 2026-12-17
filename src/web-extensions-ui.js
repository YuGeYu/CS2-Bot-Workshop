/* Web extensions: an in-place workbench, never a route. Reuses airlight tokens.
 * Native integration must keep website bounds at zero while this dialog is open.
 * No persistence or script execution occurs in this renderer. */
let dialog;
let current;
let opening = false;
let draft = null;
let baseline = '';

const blank = () => ({ name: '', description: '', matches: [], js: '', css: '', enabled: false });
const snapshot = value => JSON.stringify(value);
const fieldIds = ['extensionName', 'extensionDescription', 'extensionMatches', 'extensionJs', 'extensionCss', 'extensionEnabled'];
const $ = id => dialog.querySelector(`#${id}`);
const button = (text, action) => {
  const node = document.createElement('button');
  node.type = 'button'; node.textContent = text;
  if (action) node.addEventListener('click', action);
  return node;
};

function createDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.id = 'webExtensionsDialog';
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'extensionsTitle');
  dialog.innerHTML = `
    <header class="we-header">
      <div><p class="we-eyebrow">当前网页 · 扩展管理</p><h2 id="extensionsTitle">各有所用，启停随心</h2></div>
      <button type="button" id="extensionsClose" aria-label="关闭网页扩展管理">关闭 <span aria-hidden="true">×</span></button>
    </header>
    <div class="we-scroll">
      <p id="extensionsUrl" class="we-url"></p>
      <section class="we-card we-link" aria-labelledby="linkSwiftHeading">
        <div class="we-section-heading"><div><h3 id="linkSwiftHeading">LinkSwift <span class="we-badge" id="linkSwiftStatus">读取中</span></h3><p>此标签单独授权，随时开启，随时收回。</p></div>
          <label class="we-toggle"><input type="checkbox" role="switch" id="linkSwiftToggle" aria-describedby="linkSwiftHelp"><span>启用</span></label>
        </div>
        <p id="linkSwiftHelp" class="we-help">支持 8 种网盘，仅处理你有权访问的文件。关闭将立即撤销权限，并重载网页以清除已注入脚本。</p>
        <p id="linkSwiftProvider" class="we-help"></p>
      </section>
      <p class="we-warning">启停、保存或删除扩展，可能重载匹配网页；请先保存网站草稿，免得心血遗落。</p>
      <div class="we-workspace">
        <section class="we-card we-library" aria-labelledby="extensionListHeading">
          <div class="we-section-heading"><h3 id="extensionListHeading">自定义扩展</h3><span class="we-badge" id="extensionCount">—</span></div>
          <div class="we-actions"><button type="button" id="extensionNew">＋ 新建</button><button type="button" id="extensionImport">导入文件</button></div>
          <p class="we-help">导入只填入草稿，检查源码后再保存。</p>
          <div id="customExtensionList" aria-label="已保存的自定义扩展"></div>
          <button type="button" id="extensionRetry" hidden>重新读取</button>
        </section>
        <section class="we-card we-editor" aria-labelledby="extensionEditorHeading">
          <div class="we-section-heading"><h3 id="extensionEditorHeading">新建扩展</h3><span id="extensionDraftStatus" class="we-badge">未保存</span></div>
          <div id="extensionDraftPrompt" class="we-inline-confirm" hidden><p>草稿尚未保存。是否放下修改，继续操作？</p><div class="we-actions"><button type="button" data-discard>放下草稿，继续</button><button type="button" data-keep>继续编辑</button></div></div>
          <form id="extensionForm" novalidate>
            <label for="extensionName">扩展名称</label><input id="extensionName" required maxlength="60" placeholder="给扩展起个名字 · 最多 60 字" autocomplete="off">
            <label for="extensionDescription">说明 <span class="we-optional">可选 · 最多 500 字</span></label><textarea id="extensionDescription" rows="2" maxlength="500" placeholder="记下用途，方便回顾"></textarea>
            <div class="we-field-heading"><label for="extensionMatches">目标规则 · 每行一条</label><button type="button" id="extensionUseCurrent">填入当前站点</button></div>
            <textarea id="extensionMatches" rows="3" required spellcheck="false" placeholder="https://example.com/*\n*://*.example.com/path*" aria-describedby="extensionRulesHelp"></textarea>
            <p id="extensionRulesHelp" class="we-help">仅支持 http / https；可用 *://*.example.com/path*。不接受全网通配（如 *://*/*）、本地、file 或 app 地址。当前站点按钮会填入 https://主机名/*。</p>
            <div class="we-field-heading"><label for="extensionJs">JavaScript</label><button type="button" id="extensionTemplate">填入阅读 CSS 示例</button></div>
            <textarea id="extensionJs" class="we-code" rows="7" spellcheck="false" autocapitalize="off" aria-describedby="extensionSecurity" placeholder="// 标准网页 DOM JavaScript；可留空，仅使用 CSS"></textarea>
            <label for="extensionCss">CSS</label><textarea id="extensionCss" class="we-code" rows="6" spellcheck="false" autocapitalize="off" placeholder="/* 样式仅用于匹配的网页 */"></textarea>
            <p id="extensionSecurity" class="we-help">仅运行标准网页 DOM JavaScript，不承诺兼容 Tampermonkey GM API。在隔离 world 中执行，无 Node 或工坊账号 API；仍能读取目标网页内容。只保存、启用你信任的源码。</p>
            <label class="we-checkbox" for="extensionEnabled"><input type="checkbox" id="extensionEnabled">保存并启用（可能弹出系统权限确认）</label>
            <div class="we-save"><span class="we-help">新扩展默认关闭，示例也不会自动运行。</span><button type="submit" id="extensionSave" class="we-primary">保存扩展</button></div>
          </form>
        </section>
      </div>
    </div>
    <footer class="we-footer"><p id="extensionFeedback" role="status" aria-live="polite" aria-atomic="true"></p></footer>`;
  document.body.append(dialog);
  $('extensionsClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { event.preventDefault(); dialog.close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) cleanup(); });
  $('extensionNew').addEventListener('click', () => requestDraft(() => fillDraft(blank())));
  $('extensionImport').addEventListener('click', () => requestDraft(importDraft));
  $('extensionRetry').addEventListener('click', () => run(loadState));
  $('extensionTemplate').addEventListener('click', () => {
    if ($('extensionCss').value.trim()) { feedback('CSS 已有内容，请自行保留或清空后再填入示例。'); return; }
    $('extensionCss').value = '/* 阅读样式示例：保存前请检查目标规则与页面效果 */\narticle, main { line-height: 1.85; }\narticle p, main p { max-width: 72ch; }\n::selection { background: #a6ebd0; color: #101012; }';
    updateDraft(); feedback('阅读 CSS 已填入草稿；尚未保存，也未执行。');
  });
  $('extensionUseCurrent').addEventListener('click', () => {
    const host = currentHost();
    if (!host) return;
    const rules = $('extensionMatches').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const rule = `https://${host}/*`;
    if (!rules.includes(rule)) rules.push(rule);
    $('extensionMatches').value = rules.join('\n'); updateDraft();
    feedback('已填入 HTTPS 站点规则；若当前网页使用 HTTP，请按需调整。');
  });
  $('linkSwiftToggle').addEventListener('change', () => {
    const enabled = $('linkSwiftToggle').checked;
    run(async ctx => {
      const result = await ctx.desktop.setLinkSwiftEnabled(ctx.tabId, enabled);
      if (!isCurrent(ctx)) return;
      await loadState(ctx); if (!isCurrent(ctx)) return;
      feedback(result.enabled ? 'LinkSwift 已获此标签授权，支持站点刷新后仍按此选择启用。' : 'LinkSwift 已关闭，权限已收回。' + (result.reloaded ? ' 网页已重载。' : ''));
    });
  });
  $('extensionForm').addEventListener('submit', event => { event.preventDefault(); saveDraft(); });
  fieldIds.forEach(id => $(id).addEventListener('input', () => {
    $(id).removeAttribute('aria-invalid'); updateDraft();
  }));
  return dialog;
}

function isCurrent(ctx) { return current === ctx && dialog.open; }
function feedback(message, error = false) {
  $('extensionFeedback').textContent = message;
  $('extensionFeedback').dataset.tone = error ? 'error' : 'normal';
}
function currentHost() {
  try { const url = new URL(current?.state?.url); return /^https?:$/.test(url.protocol) ? url.hostname : null; } catch { return null; }
}
function readDraft() {
  return { ...(draft?.id ? { id: draft.id } : {}), name: $('extensionName').value, description: $('extensionDescription').value,
    matches: $('extensionMatches').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean), js: $('extensionJs').value,
    css: $('extensionCss').value, enabled: $('extensionEnabled').checked };
}
function updateDraft() {
  draft = readDraft();
  $('extensionDraftStatus').textContent = snapshot(draft) !== baseline ? '尚有修改' : (draft.id ? '已保存' : '未保存');
}
function fillDraft(value) {
  draft = { ...blank(), ...value, matches: [...(value.matches || [])] };
  ['Name', 'Description', 'Js', 'Css'].forEach(key => { $(`extension${key}`).value = draft[key.toLowerCase()] || ''; });
  $('extensionMatches').value = draft.matches.join('\n'); $('extensionEnabled').checked = Boolean(draft.enabled);
  fieldIds.forEach(id => $(id).removeAttribute('aria-invalid'));
  baseline = snapshot(readDraft()); draft = readDraft();
  $('extensionEditorHeading').textContent = draft.id ? '编辑扩展' : '新建扩展';
  updateDraft(); renderList();
}
function requestDraft(action) {
  if (!current || current.busy) return;
  if (snapshot(readDraft()) === baseline) { action(); return; }
  const prompt = $('extensionDraftPrompt'); prompt.hidden = false;
  const discard = prompt.querySelector('[data-discard]');
  discard.onclick = () => { prompt.hidden = true; action(); };
  prompt.querySelector('[data-keep]').onclick = () => { prompt.hidden = true; $('extensionName').focus(); };
  discard.focus();
}
function controls() {
  const ctx = current;
  if (!ctx) return;
  dialog.setAttribute('aria-busy', String(ctx.busy));
  dialog.querySelectorAll('button, input, textarea').forEach(node => {
    if (node.id !== 'extensionsClose') node.disabled = ctx.busy || (!ctx.loaded && node.id !== 'extensionRetry');
  });
  const link = ctx.state?.linkSwift;
  $('linkSwiftToggle').disabled = ctx.busy || !ctx.loaded || (!link?.enabled && !link?.supported);
  $('extensionUseCurrent').disabled = ctx.busy || !ctx.loaded || !currentHost();
}
async function run(action) {
  const ctx = current;
  if (!ctx || ctx.busy) return;
  const focused = document.activeElement;
  const focusedId = focused?.id;
  const rowId = focused?.closest('[data-extension-id]')?.dataset.extensionId;
  const rowAction = focused?.hasAttribute('data-extension-enable') ? '[data-extension-enable]' : '[data-extension-edit]';
  ctx.busy = true; controls(); feedback('正在处理，请稍候…');
  try { await action(ctx); }
  catch (error) {
    if (isCurrent(ctx)) {
      feedback(`操作未完成：${friendlyError(error)} 编辑草稿仍在，可稍后重试。`, true);
      $('extensionRetry').hidden = false;
      if (!ctx.loaded) $('customExtensionList').textContent = '未能读取列表，请点击「重新读取」。';
      renderLink();
    }
  } finally {
    if (isCurrent(ctx)) {
      ctx.busy = false; controls();
      // Disabled controls can lose focus; restore the logical action after refresh.
      if ([document.body, dialog].includes(document.activeElement)) {
        const row = [...$('customExtensionList').children].find(node => node.dataset.extensionId === rowId);
        const target = focusedId ? $(focusedId) : row?.querySelector(rowAction);
        if (target && !target.disabled && !target.hidden) target.focus({ preventScroll: true });
      }
    }
  }
}
function friendlyError(error) {
  const text = typeof error?.message === 'string' ? error.message : '';
  // Do not expose IPC stacks or arbitrarily long native diagnostics.
  const reason = text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '').split('\n')[0].slice(0, 250);
  if (/语法有误|扩展名称|扩展过大|请至少填写|网站规则|具体域名|UTF-8|GM 权限|扩展配置/.test(reason)) return reason;
  if (/denied|permission|权限/i.test(text)) return '未获得所需权限。';
  if (/cancel|取消/i.test(text)) return '操作已取消。';
  if (/invalid|规则|匹配|格式/i.test(text)) return '内容或目标规则未通过检查，请核对后再试。';
  return '暂时无法完成请求，请检查网页状态或稍后重试。';
}
async function loadState(ctx) {
  const state = await ctx.desktop.webExtensionsState(ctx.tabId);
  if (!isCurrent(ctx)) return;
  if (!state || !Array.isArray(state.scripts) || !state.linkSwift) throw new Error('Invalid state');
  ctx.state = state; ctx.loaded = true;
  $('extensionsUrl').textContent = state.url || '当前标签尚无网页地址';
  $('extensionRetry').hidden = true;
  renderLink(); renderList();
  feedback('已读取扩展状态。更改前，请先保存网站草稿。');
}
function renderLink() {
  const link = current?.state?.linkSwift;
  $('linkSwiftToggle').checked = Boolean(link?.enabled);
  $('linkSwiftStatus').textContent = !link ? '尚未读取' : link.active ? '当前已生效' : link.enabled ? '已授权 · 暂未生效' : '已关闭';
  $('linkSwiftStatus').dataset.active = String(Boolean(link?.active));
  $('linkSwiftProvider').textContent = !link ? '' : link.supported
    ? `当前站点支持${link.provider ? ` · ${link.provider}` : ''}。仅对此标签生效，不代表其他网页获得授权。`
    : '当前站点不支持新启用；若此前已授权，仍可随时关闭。';
}
function renderList() {
  const list = $('customExtensionList');
  const focused = list.contains(document.activeElement) ? document.activeElement : null;
  const focusId = focused?.closest('[data-extension-id]')?.dataset.extensionId;
  const focusAction = focused?.hasAttribute('data-extension-enable') ? '[data-extension-enable]' : '[data-extension-edit]';
  list.replaceChildren();
  const scripts = current?.state?.scripts || [];
  $('extensionCount').textContent = `${scripts.length} 项`;
  if (!scripts.length) {
    const empty = document.createElement('p'); empty.className = 'we-empty';
    empty.textContent = current?.loaded ? '尚无自定义扩展。新建一份，从你信任的源码开始。' : '正在读取扩展列表…';
    list.append(empty);
  }
  scripts.forEach((script, index) => {
    const row = document.createElement('article'); row.dataset.extensionId = script.id;
    row.className = 'we-extension'; row.dataset.selected = String(draft?.id === script.id);
    row.style.setProperty('--we-order', Math.min(index, 5));
    const edit = button(script.name || '未命名扩展', () => requestDraft(() => { fillDraft(script); $('extensionName').focus(); }));
    edit.dataset.extensionEdit = ''; edit.className = 'we-extension-title';
    edit.setAttribute('aria-pressed', String(draft?.id === script.id));
    const desc = document.createElement('p'); desc.className = 'we-help'; desc.textContent = script.description || '暂无说明';
    const status = document.createElement('p'); status.className = 'we-script-status';
    status.textContent = script.lastError ? `运行失败：${script.lastError}` : script.active ? '已启用 · 当前网页已生效' : script.enabled ? '已启用 · 当前网页未生效' : '已关闭';
    status.dataset.tone = script.lastError ? 'error' : script.active ? 'active' : 'normal';
    const actions = document.createElement('div'); actions.className = 'we-actions';
    const toggle = button(script.enabled ? '停用' : '启用', () => run(async ctx => {
      const result = await ctx.desktop.setWebExtensionEnabled(script.id, !script.enabled);
      if (!isCurrent(ctx)) return;
      if (result.cancelled) { feedback('已取消授权，扩展未作更改。'); return; }
      await loadState(ctx); if (!isCurrent(ctx)) return;
      if (draft?.id === script.id && snapshot(readDraft()) === baseline) {
        const saved = ctx.state.scripts.find(item => item.id === script.id); if (saved) fillDraft(saved);
      }
      feedback(`扩展已${script.enabled ? '停用' : '启用'}。${reloadMessage(result)}`);
    }));
    toggle.dataset.extensionEnable = ''; toggle.setAttribute('aria-label', `${script.enabled ? '停用' : '启用'} ${script.name}`);
    const remove = button('删除', () => {
      confirm.hidden = !confirm.hidden;
      if (!confirm.hidden) confirm.querySelector('button').focus();
    }); remove.dataset.extensionDelete = ''; remove.setAttribute('aria-label', `删除 ${script.name}`);
    const confirm = document.createElement('div'); confirm.className = 'we-inline-confirm'; confirm.hidden = true;
    const confirmText = document.createElement('p'); confirmText.textContent = '确定删除？已保存内容将移除，匹配网页可能重载。';
    const yes = button('确认删除', () => run(async ctx => {
      const result = await ctx.desktop.deleteWebExtension(script.id);
      if (!isCurrent(ctx)) return;
      if (!result.removed) { feedback('未删除扩展，请刷新列表后重试。', true); return; }
      // Preserve an unsaved editor even if its stored extension was removed.
      if (draft?.id === script.id) {
        const pending = readDraft(); delete pending.id; fillDraft(pending);
        baseline = snapshot(blank()); updateDraft();
      }
      await loadState(ctx); if (!isCurrent(ctx)) return;
      feedback(`扩展已删除。${reloadMessage(result)}`);
      $('extensionNew').focus();
    })); yes.className = 'we-danger';
    confirm.append(confirmText, yes, button('保留', () => { confirm.hidden = true; remove.focus(); }));
    actions.append(toggle, remove); row.append(edit, desc, status, actions, confirm); list.append(row);
  });
  if (focusId) {
    const row = [...list.children].find(node => node.dataset.extensionId === focusId);
    row?.querySelector(focusAction)?.focus({ preventScroll: true });
  }
  controls();
}
function reloadMessage(result) { return result.reloaded ? `已重载 ${result.reloaded} 个匹配网页。` : '匹配网页如有变化，将按后端结果更新。'; }
async function importDraft() {
  await run(async ctx => {
    const value = await ctx.desktop.importWebExtension();
    if (!isCurrent(ctx)) return;
    if (!value) { feedback('已取消导入，原草稿未改动。'); return; }
    fillDraft({ ...blank(), name: value.name || '', description: value.description || '', matches: value.matches || [], js: value.js || '', css: value.css || '', enabled: false });
    baseline = snapshot(blank()); updateDraft();
    feedback('已导入待检查草稿；尚未保存，也未运行。请核对规则与源码。');
  });
  if (current && dialog.open) $('extensionName').focus();
}
function saveDraft() {
  draft = readDraft();
  let invalid;
  let message;
  if (!draft.name.trim()) { invalid = 'extensionName'; message = '请先填写扩展名称。'; }
  else if (!draft.matches.length || draft.matches.some(rule => !/^(https?|\*):\/\/(\*\.)?[^/*\s:]+(?::\d+)?\/[^\s]*$/.test(rule))) {
    invalid = 'extensionMatches'; message = '请填写有效目标规则；仅限 http / https 与具体主机，不支持全网通配或非网页协议。';
  } else if (!draft.js.trim() && !draft.css.trim()) { invalid = 'extensionJs'; message = '请至少填写一段 JavaScript 或 CSS。'; }
  if (invalid) { $(invalid).setAttribute('aria-invalid', 'true'); $(invalid).focus(); feedback(message, true); return; }
  const value = { ...draft, name: draft.name.trim() };
  run(async ctx => {
    const result = await ctx.desktop.saveWebExtension(value);
    if (!isCurrent(ctx)) return;
    if (result.cancelled) { feedback('已取消权限确认，草稿仍在，未保存或运行。'); return; }
    if (!result.script) throw new Error('Missing saved script');
    fillDraft(result.script);
    await loadState(ctx); if (!isCurrent(ctx)) return;
    feedback(`扩展已保存${result.script.enabled ? '并启用' : '，保持关闭'}。${reloadMessage(result)}`);
  });
}
function cleanup() {
  const ctx = current; if (!ctx) return;
  draft = readDraft();
  ctx.image?.removeAttribute('src'); ctx.image?.remove(); ctx.image = null;
  $('extensionDraftPrompt').hidden = true;
  current = null;
  try { Promise.resolve(ctx.onClose?.()).catch(() => {}); } catch { /* Parent owns restoring native bounds. */ }
  if (ctx.trigger?.isConnected) ctx.trigger.focus({ preventScroll: true });
}

/** Opens a reusable native-view-safe modal. Host must load web-extensions.css. */
export async function openWebExtensions({ desktop, tabId, onClose }) {
  createDialog();
  if (!dialog.open && current) cleanup();
  if (opening || dialog.open) { if (dialog.open) $('extensionsClose').focus(); return dialog; }
  opening = true;
  const ctx = { desktop, tabId, onClose, trigger: document.activeElement, busy: false, loaded: false, state: null, image: null };
  try {
    let capture = await Promise.resolve().then(() => desktop.captureWebsiteBackground(tabId)).catch(() => null);
    // Never show a DOM dialog behind a still-visible native WebContentsView.
    await desktop.setWebsiteBounds({ x: 0, y: 0, width: 0, height: 0 }, tabId);
    if (capture?.dataUrl && /^data:image\//.test(capture.dataUrl)) {
      const image = document.createElement('img'); image.alt = ''; image.className = 'we-website-background'; image.src = capture.dataUrl;
      const b = capture.bounds;
      if (b && [b.x, b.y, b.width, b.height].every(Number.isFinite)) Object.assign(image.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` });
      document.body.append(image); ctx.image = image;
    }
    capture = null; // Release data URL even while the initial state request is pending.
    current = ctx;
    $('extensionsUrl').textContent = '正在读取当前网页…';
    $('extensionRetry').hidden = true; $('extensionDraftPrompt').hidden = true;
    if (!draft) fillDraft(blank()); else { renderList(); updateDraft(); }
    renderLink(); dialog.showModal(); $('extensionsClose').focus();
    await run(async active => {
      try { await loadState(active); }
      catch (error) { if (isCurrent(active)) $('extensionRetry').hidden = false; throw error; }
    });
    return dialog;
  } catch (error) {
    if (dialog.open) dialog.close();
    else {
      ctx.image?.removeAttribute('src'); ctx.image?.remove();
      if (current === ctx) current = null;
      try { await onClose?.(); } catch { /* Parent can retry its own bounds restoration. */ }
      ctx.trigger?.focus?.({ preventScroll: true });
    }
    throw new Error('暂时无法打开扩展管理：未能安全收起原生网页，请稍后重试。', { cause: error });
  } finally { opening = false; }
}
