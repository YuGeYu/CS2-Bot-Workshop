import { api, attr, escape, toast } from './app-support.js';
import { mountNotebookPane } from './notebook.js';

// A retained pane owns its editor state, requests and timers for one note only.
// Switching tabs changes visibility; it never transfers mutable editor state.
export async function mountNotebookWorkspace(root) {
  const entries = new Map();
  const metadata = new Map();
  let activeId = 'list';
  let sequence = 0;
  let disposed = false;
  let listController;
  let listScroll = 0;
  let savingAll = false;
  const scrollHost = root.closest('#notebookPage');
  root.innerHTML = `<section class="notebook notebook-workspace" aria-label="多篇笔记工作区">
    <header class="notebook-desk-head"><div class="notebook-desk-brand"><span class="notebook-desk-mark" aria-hidden="true"><i class="fas fa-feather-pointed"></i></span><div><span class="notebook-kicker">笔记本</span><p>灵感慢慢生长，字句静静收藏。</p></div></div><div class="notebook-desk-meta"><span data-notebook-open-count>笔记列表</span><span><i class="fas fa-lock" aria-hidden="true"></i> 仅存本机</span></div></header>
    <div class="notebook-commandbar"><div class="notebook-command-primary"><button class="copy-btn" type="button" data-workspace-list><i class="fas fa-book-open" aria-hidden="true"></i> 笔记列表</button><button class="footer-btn" type="button" data-workspace-create disabled><i class="fas fa-plus" aria-hidden="true"></i> 新建即写</button></div><div class="notebook-command-secondary"><label class="notebook-quick-switch"><span>跳转笔记</span><select data-workspace-switch aria-label="跳转到已打开的笔记"><option value="list">笔记列表</option></select></label><button class="copy-btn" type="button" data-workspace-save-all disabled><i class="fas fa-floppy-disk" aria-hidden="true"></i> 全部保存</button></div></div>
    <div class="notebook-workspace-bar"><div class="notebook-tabs" role="tablist" aria-label="已打开的笔记" data-notebook-tabs></div><button class="copy-btn notebook-refresh" type="button" data-notebook-refresh title="刷新笔记列表"><i class="fas fa-rotate" aria-hidden="true"></i><span>刷新列表</span></button></div>
    <div class="notebook-workspace-hint"><span><i class="fas fa-layer-group" aria-hidden="true"></i> 多篇同页，各自留稿</span><span>自动保存 · Ctrl+S 保存本篇</span></div>
    <div class="notebook-workspace-panel" id="notebook-panel-list" role="tabpanel" aria-labelledby="notebook-tab-list" data-notebook-list-panel></div>
    <div data-notebook-note-panels></div>
  </section>`;
  const tabs = root.querySelector('[data-notebook-tabs]');
  const listPanel = root.querySelector('[data-notebook-list-panel]');
  const panels = root.querySelector('[data-notebook-note-panels]');
  const label = entry => entry.title.trim() || '无标题';
  const stateLabel = entry => entry.closing ? '正在关闭' : entry.loading ? '正在读取' : entry.error ? '读取失败' : entry.status || '待打开';

  function renderTabs() {
    if (disposed) return;
    root.querySelector('[data-notebook-open-count]').textContent = entries.size ? `${entries.size} 篇已打开` : '笔记列表';
    const tabScroll = tabs.scrollLeft;
    const focused = document.activeElement?.closest?.('[data-workspace-tab]')?.dataset.workspaceTab;
    tabs.innerHTML = `<button type="button" role="tab" id="notebook-tab-list" aria-controls="notebook-panel-list" aria-selected="${activeId === 'list'}" tabindex="${activeId === 'list' ? '0' : '-1'}" data-workspace-tab="list"><i class="fas fa-book-open" aria-hidden="true"></i><span>笔记列表</span></button>${[...entries.values()].map(entry => `<div class="notebook-tab-item ${activeId === entry.id ? 'is-active' : ''}" data-tab-item="${attr(entry.key)}"><button type="button" role="tab" id="notebook-tab-${entry.key}" aria-controls="notebook-panel-${entry.key}" aria-selected="${activeId === entry.id}" tabindex="${activeId === entry.id ? '0' : '-1'}" data-workspace-tab="${attr(entry.id)}" title="${attr(label(entry))}"><span class="notebook-tab-title">${escape(label(entry))}</span><span class="notebook-tab-state" data-tab-state="${attr(entry.key)}" data-state="${attr(entry.kind || '')}" aria-label="${attr(stateLabel(entry))}">${escape(stateLabel(entry))}</span></button><button type="button" class="notebook-tab-close" data-workspace-close="${attr(entry.id)}" aria-label="关闭 ${attr(label(entry))}" title="关闭笔记" ${entry.closing ? 'disabled' : ''}><i class="fas fa-xmark" aria-hidden="true"></i></button></div>`).join('')}`;
    tabs.scrollLeft = tabScroll;
    syncCommands();
    if (focused) tabs.querySelector(`[data-workspace-tab="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  function updateTab(entry) {
    if (disposed || !entries.has(entry.id)) return;
    const tab = document.getElementById(`notebook-tab-${entry.key}`);
    if (!tab) return;
    tab.title = label(entry);
    tab.querySelector('.notebook-tab-title').textContent = label(entry);
    const status = tab.querySelector('.notebook-tab-state');
    status.textContent = stateLabel(entry);
    status.dataset.state = entry.kind || '';
    status.setAttribute('aria-label', stateLabel(entry));
    const close = tabs.querySelector(`[data-workspace-close="${CSS.escape(entry.id)}"]`);
    close?.setAttribute('aria-label', `关闭 ${label(entry)}`);
    const picker = root.querySelector('[data-workspace-switch]');
    const item = [...(picker?.options || [])].find(option => option.value === entry.id);
    if (item) item.textContent = `${label(entry)} · ${stateLabel(entry)}`;
  }

  function syncCommands() {
    const picker = root.querySelector('[data-workspace-switch]');
    picker.innerHTML = `<option value="list">笔记列表</option>${[...entries.values()].map(entry => `<option value="${attr(entry.id)}">${escape(label(entry))} · ${escape(stateLabel(entry))}</option>`).join('')}`;
    picker.value = activeId;
    const create = root.querySelector('[data-workspace-create]');
    if (!listController) create.disabled = true;
    const save = root.querySelector('[data-workspace-save-all]');
    save.disabled = savingAll || !entries.size;
  }

  async function saveAll() {
    if (savingAll || disposed || !entries.size) return;
    savingAll = true;
    const button = root.querySelector('[data-workspace-save-all]');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      backupAll();
      const work = [...entries.values()];
      const outcomes = await Promise.allSettled(work.map(async entry => {
        await entry.pending;
        if (!entry.controller) return;
        await entry.controller.save();
        return entry.controller.pending() ? entry : null;
      }));
      if (disposed) return;
      const pending = outcomes.map((result, index) => result.status === 'rejected' ? work[index] : result.value).filter(Boolean);
      if (pending.length) {
        activate(pending[0].id, true);
        toast(`${pending.length} 篇尚待同步，草稿均已留住；请先处理提示，再次保存。`, 'error');
      } else toast('已打开的修改均已保存，可以安心继续编写。');
    } finally {
      savingAll = false;
      if (!disposed) { button.removeAttribute('aria-busy'); syncCommands(); }
    }
  }

  function register(noteId) {
    if (entries.has(noteId)) return entries.get(noteId);
    const key = String(++sequence);
    const pane = document.createElement('div');
    pane.className = 'notebook-workspace-panel';
    pane.id = `notebook-panel-${key}`;
    pane.hidden = true;
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', `notebook-tab-${key}`);
    panels.appendChild(pane);
    const entry = { id: noteId, key, pane, title: metadata.get(noteId)?.title || '', status: '', controller: null, pending: null, loading: false, error: false, scroll: 0, focus: null };
    entries.set(noteId, entry);
    return entry;
  }

  async function ensureLoaded(entry) {
    if (entry.controller) return entry.controller;
    if (entry.pending) return entry.pending;
    entry.loading = true;
    entry.error = false;
    entry.pane.innerHTML = '<p class="notebook-loading" role="status">正在读取，稍候即到…</p>';
    updateTab(entry);
    entry.pending = (async () => {
      try {
        const note = entry.initialNote || await api(`/api/notebook/notes/${encodeURIComponent(entry.id)}`);
        entry.initialNote = null;
        if (disposed || !entries.has(entry.id)) return;
        entry.title = note.title || '';
        entry.controller = await mountNotebookPane(entry.pane, {
          initialNote: note,
          initialMode: entry.startEditing ? 'edit' : 'view',
          managed: true,
          onBack: () => activate('list'),
          onStatus: (status, kind) => { entry.status = status; entry.kind = kind; updateTab(entry); },
          onTitle: title => { entry.title = title; updateTab(entry); },
          onSaved: saved => {
            if (disposed || !entries.has(entry.id)) return;
            if (!entry.controller?.pending()) entry.title = saved.title || '';
            metadata.set(saved.id, { ...metadata.get(saved.id), ...saved });
            listController?.updateNote(saved);
            updateTab(entry);
          },
          onIdentity: note => {
            if (disposed) return;
            entries.delete(entry.id);
            entry.id = note.id;
            entry.title = note.title || '';
            entries.set(entry.id, entry);
            if (!entry.pane.hidden) activeId = entry.id;
            metadata.set(note.id, note);
            listController?.updateNote(note);
            renderTabs();
          }
        });
        // A navigation may have disposed the workspace while the pane mounted.
        if (disposed || !entries.has(entry.id)) entry.controller?.dispose();
        return entry.controller;
      } catch (error) {
        if (disposed || !entries.has(entry.id)) return;
        entry.error = true;
        entry.pane.innerHTML = `<div class="notebook-error" role="alert"><p>${escape(error.message)}</p><button class="copy-btn" type="button" data-tab-retry>重新读取</button></div>`;
        entry.pane.querySelector('[data-tab-retry]').addEventListener('click', () => ensureLoaded(entry));
      } finally {
        entry.loading = false;
        entry.pending = null;
        updateTab(entry);
      }
    })();
    return entry.pending;
  }

  function activate(id, focusTab = false) {
    if (disposed) return;
    if (id !== 'list' && !entries.has(id)) return;
    if (activeId === id) {
      if (focusTab) tabs.querySelector(`[data-workspace-tab="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      const current = entries.get(id);
      if (current) ensureLoaded(current);
      return;
    }
    const previous = entries.get(activeId);
    if (activeId !== id) {
      if (previous) {
        previous.scroll = scrollHost.scrollTop;
        previous.focus = previous.pane.contains(document.activeElement) ? document.activeElement : null;
        previous.controller?.backup();
        previous.controller?.save().catch(console.error);
        previous.pane.querySelectorAll('video, audio').forEach(media => media.pause());
      } else listScroll = scrollHost.scrollTop;
    }
    activeId = id;
    listPanel.hidden = id !== 'list';
    entries.forEach(entry => { entry.pane.hidden = entry.id !== id; });
    renderTabs();
    const current = entries.get(id);
    scrollHost.scrollTop = current?.scroll || (id === 'list' ? listScroll : 0);
    if (current) ensureLoaded(current);
    const tab = tabs.querySelector(`[data-workspace-tab="${CSS.escape(id)}"]`);
    revealActiveTab();
    if (focusTab) tab?.focus({ preventScroll: true });
    else if (current?.focus?.isConnected) current.focus.focus({ preventScroll: true });
  }

  function revealActiveTab() {
    if (disposed) return;
    const tab = tabs.querySelector(`[data-workspace-tab="${CSS.escape(activeId)}"]`);
    if (!tab) return;
    const item = tab.closest('.notebook-tab-item') || tab;
    const bounds = item.getBoundingClientRect();
    const viewport = tabs.getBoundingClientRect();
    if (bounds.left < viewport.left) tabs.scrollLeft -= viewport.left - bounds.left;
    else if (bounds.right > viewport.right) tabs.scrollLeft += bounds.right - viewport.right;
  }

  function openMany(ids) {
    if (!ids.length || disposed) return;
    // Only the active note fetches its body. A large selection opens light tabs,
    // rather than flooding D1 or downloading every media document at once.
    ids.forEach(id => register(id));
    activate(ids[0], true);
  }

  async function closeEntry(id) {
    const entry = entries.get(id);
    if (!entry || entry.closing) return;
    entry.closing = true;
    renderTabs();
    try {
      await entry.pending;
      if (entry.controller && !await entry.controller.prepareClose()) {
        activate(id, true);
        toast('草稿已留，标签暂留；处理草稿后再关闭。', 'error');
        return;
      }
      entry.controller?.dispose();
      const ids = [...entries.keys()];
      const index = ids.indexOf(id);
      entries.delete(id);
      entry.pane.remove();
      if (activeId === id) activate(ids[index + 1] || ids[index - 1] || 'list', true);
      else renderTabs();
    } finally {
      entry.closing = false;
      if (entries.has(id)) renderTabs();
    }
  }

  function onTabsClick(event) {
    const close = event.target.closest('[data-workspace-close]');
    if (close) { closeEntry(close.dataset.workspaceClose).catch(error => toast(error.message, 'error')); return; }
    const tab = event.target.closest('[data-workspace-tab]');
    if (tab) activate(tab.dataset.workspaceTab, true);
  }
  function onTabsKeydown(event) {
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const buttons = [...tabs.querySelectorAll('[role="tab"]')];
    const index = buttons.indexOf(tab);
    let next;
    if (event.key === 'ArrowRight') next = buttons[(index + 1) % buttons.length];
    if (event.key === 'ArrowLeft') next = buttons[(index - 1 + buttons.length) % buttons.length];
    if (event.key === 'Home') next = buttons[0];
    if (event.key === 'End') next = buttons.at(-1);
    if (event.key === 'Delete' && tab.dataset.workspaceTab !== 'list') { event.preventDefault(); closeEntry(tab.dataset.workspaceTab).catch(error => toast(error.message, 'error')); }
    if (next) { event.preventDefault(); activate(next.dataset.workspaceTab, true); }
  }
  function backupAll() { entries.forEach(entry => entry.controller?.backup()); }
  function onBeforeUnload(event) {
    backupAll();
    if ([...entries.values()].some(entry => entry.controller?.pending())) { event.preventDefault(); event.returnValue = ''; }
  }
  async function prepareClose() {
    backupAll();
    const results = await Promise.all([...entries.values()].map(async entry => {
      await entry.pending;
      return !entry.controller || await entry.controller.prepareClose();
    }));
    return results.every(Boolean);
  }
  function pause() {
    backupAll();
    entries.forEach(entry => {
      entry.pane.querySelectorAll('audio,video').forEach(media => media.pause());
      entry.controller?.save().catch(console.error);
    });
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    backupAll();
    entries.forEach(entry => { entry.controller?.save().catch(console.error); entry.controller?.dispose(); });
    listController?.dispose();
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', dispose);
    observer.disconnect();
    resizeObserver.disconnect();
  }
  const observer = new MutationObserver(() => { if (!root.isConnected || !root.contains(tabs)) dispose(); });
  observer.observe(document.body, { childList: true, subtree: true });
  const resizeObserver = new ResizeObserver(revealActiveTab);
  resizeObserver.observe(tabs);
  tabs.addEventListener('click', onTabsClick);
  tabs.addEventListener('keydown', onTabsKeydown);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', dispose);
  root.querySelector('[data-workspace-list]').addEventListener('click', () => activate('list', true));
  root.querySelector('[data-workspace-switch]').addEventListener('change', event => activate(event.target.value, true));
  root.querySelector('[data-workspace-save-all]').addEventListener('click', () => saveAll().catch(error => toast(error.message, 'error')));
  root.querySelector('[data-workspace-create]').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!listController || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try { await listController.createNote(); }
    catch (error) { toast(error.message, 'error'); }
    finally { button.disabled = false; button.removeAttribute('aria-busy'); }
  });
  root.querySelector('[data-notebook-refresh]').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!listController || button.disabled) return;
    button.disabled = true;
    try { await listController.reload(); }
    catch (error) { toast(error.message, 'error'); }
    finally { button.disabled = false; }
  });
  renderTabs();
  listController = await mountNotebookPane(listPanel, {
    managed: true,
    onCreated: note => {
      metadata.set(note.id, note);
      const entry = register(note.id);
      entry.initialNote = note;
      entry.startEditing = true;
      activate(note.id);
    },
    onOpen: id => openMany([id]),
    onOpenMany: openMany,
    // Explicit deletion must not run prepareClose(), which saves the note.
    onDeleted(ids) {
      if (disposed) return;
      for (const id of ids) {
        metadata.delete(id);
        const entry = entries.get(id);
        if (!entry) continue;
        entries.delete(id);
        entry.controller?.dispose();
        entry.pane.remove();
      }
      if (activeId !== 'list' && !entries.has(activeId)) activate('list', true);
      else renderTabs();
    },
    onListChange: payload => {
      metadata.clear();
      payload.notes.forEach(note => metadata.set(note.id, note));
      entries.forEach(entry => {
        const note = metadata.get(entry.id);
        if (note) {
          entry.controller?.applyMetadata(note).catch(error => toast(error.message, 'error'));
          if (!entry.controller?.pending()) entry.title = note.title || '';
        } else entry.controller?.markMissing();
        updateTab(entry);
      });
    }
  });
  if (disposed) listController?.dispose();
  else root.querySelector('[data-workspace-create]').disabled = false;
  return { dispose, prepareClose, pause };
}
