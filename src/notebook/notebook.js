import { api, attr, escape, toast, confirmNotebook, readLocalSettings, saveLocalSettings } from './app-support.js';
import { createMediaBlock, createTextBlock, decodeNotebookContent, encodeNotebookContent, notebookPlainText } from './notebook-content.js';

const SORTS = [
  ['updated', '最近修改'],
  ['created-desc', '最新创建'],
  ['created-asc', '最早创建'],
  ['title', '标题 A-Z']
];

function html(value) {
  return escape(String(value ?? ''));
}

function readSettings() {
  const value = readLocalSettings();
  return {
    view: value.view === 'list' ? 'list' : 'grid',
    sort: SORTS.some(([sort]) => sort === value.sort) ? value.sort : 'updated',
    fontSize: Math.max(14, Math.min(28, Number(value.fontSize) || 18))
  };
}

function dateLabel(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}

function excerpt(note) {
  return String(note.excerpt || '').trim() || (Number(note.body_length || 0) ? '包含本机媒体资源' : '空白笔记');
}

function sortNotes(notes, sort) {
  const sorted = [...notes];
  sorted.sort((left, right) => {
    if (Number(right.is_pinned) !== Number(left.is_pinned)) return Number(right.is_pinned) - Number(left.is_pinned);
    if (sort === 'created-desc') return right.created_at.localeCompare(left.created_at);
    if (sort === 'created-asc') return left.created_at.localeCompare(right.created_at);
    if (sort === 'title') return String(left.title || '').localeCompare(String(right.title || ''), 'zh-CN', { numeric: true, sensitivity: 'base' });
    return right.updated_at.localeCompare(left.updated_at);
  });
  return sorted;
}

function groupOptions(groups, selected, includeEmpty = true) {
  return `${includeEmpty ? '<option value="">未分组</option>' : ''}${groups.map(group => `<option value="${attr(group.id)}" ${group.id === selected ? 'selected' : ''}>${html(group.name)}</option>`).join('')}`;
}

function noteCard(note, selected) {
  const title = String(note.title || '').trim() || '无标题';
  return `<article class="notebook-card ${Number(note.is_pinned) ? 'is-pinned' : ''} ${selected.has(note.id) ? 'is-selected' : ''}" data-notebook-card="${attr(note.id)}">
    <label class="notebook-select"><input type="checkbox" data-note-select="${attr(note.id)}" ${selected.has(note.id) ? 'checked' : ''}><span class="sr-only">选择 ${html(title)}</span></label>
    ${Number(note.is_pinned) ? '<span class="notebook-pin-label"><i class="fas fa-thumbtack" aria-hidden="true"></i> 置顶</span>' : ''}
    <button class="notebook-card-open" type="button" data-note-open="${attr(note.id)}"><span class="notebook-card-title">${html(title)}</span><span class="notebook-card-excerpt">${html(excerpt(note))}</span></button>
    <div class="notebook-card-meta"><span>${html(note.group_name || '未分组')}</span><time datetime="${attr(note.updated_at)}">${html(dateLabel(note.updated_at))}</time></div>
    <div class="notebook-card-actions"><button class="notebook-icon-button" type="button" data-note-edit="${attr(note.id)}" aria-label="编辑 ${html(title)} 信息" title="编辑信息"><i class="fas fa-pen" aria-hidden="true"></i></button><button class="notebook-icon-button" type="button" data-note-pin="${attr(note.id)}" data-pinned="${Number(note.is_pinned) ? '1' : '0'}" aria-label="${Number(note.is_pinned) ? '取消置顶' : '置顶'} ${html(title)}" title="${Number(note.is_pinned) ? '取消置顶' : '置顶'}"><i class="fas fa-thumbtack" aria-hidden="true"></i></button><button class="notebook-icon-button is-danger" type="button" data-note-delete="${attr(note.id)}" aria-label="删除 ${html(title)}" title="删除"><i class="fas fa-trash" aria-hidden="true"></i></button></div>
  </article>`;
}

function notebookMediaUrl(assetId) {
  return `/notebook-media/${encodeURIComponent(assetId)}`;
}

function findTextMatches(text, query) {
  const value = String(text || '');
  const needle = String(query || '').trim();
  if (!needle) return [];
  const lowered = value.toLocaleLowerCase('zh-CN');
  const search = needle.toLocaleLowerCase('zh-CN');
  const matches = [];
  let offset = 0;
  while (offset <= lowered.length - search.length) {
    const index = lowered.indexOf(search, offset);
    if (index < 0) break;
    matches.push({ start: index, end: index + search.length });
    offset = index + Math.max(1, search.length);
  }
  return matches;
}

function highlightedText(text, query, current = null) {
  const value = String(text || '');
  const matches = findTextMatches(value, query);
  if (!matches.length) return html(value).replaceAll('\n', '<br>');
  let output = '';
  let offset = 0;
  for (const match of matches) {
    output += html(value.slice(offset, match.start)).replaceAll('\n', '<br>');
    output += `<mark class="notebook-search-hit ${current?.start === match.start && current?.end === match.end ? 'is-current' : ''}">${html(value.slice(match.start, match.end))}</mark>`;
    offset = match.end;
  }
  output += html(value.slice(offset)).replaceAll('\n', '<br>');
  return output;
}

function notebookBlockControls(block, index, total) {
  return `<div class="notebook-block-controls"><span>${block.type === 'text' ? '文字' : block.mediaKind === 'image' ? (block.sticker ? '表情包' : '图片') : block.mediaKind === 'video' ? '视频' : '音频'}</span><button class="notebook-icon-button" type="button" data-block-up="${attr(block.id)}" aria-label="上移区块" title="上移" ${index === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up" aria-hidden="true"></i></button><button class="notebook-icon-button" type="button" data-block-down="${attr(block.id)}" aria-label="下移区块" title="下移" ${index === total - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down" aria-hidden="true"></i></button><button class="notebook-icon-button" type="button" data-block-add-text="${attr(block.id)}"><i class="fas fa-plus" aria-hidden="true"></i> 在后面写字</button><button class="notebook-icon-button is-danger" type="button" data-block-delete="${attr(block.id)}" aria-label="删除区块"><i class="fas fa-trash" aria-hidden="true"></i></button></div>`;
}

function notebookContentBlock(block, index, total, fontSize, { mode = 'edit', query = '', activeMatch = null } = {}) {
  const copy = `<button class="copy-btn notebook-block-copy" type="button" data-block-copy="${attr(block.id)}"><i class="fas fa-copy" aria-hidden="true"></i> ${block.type === 'text' ? '复制本段' : '复制链接'}</button>`;
  const controls = mode === 'edit' ? notebookBlockControls(block, index, total).replace('</span>', `</span>${copy}`) : `<div class="notebook-block-controls notebook-view-controls"><span>第 ${index + 1} 段</span>${copy}</div>`;
  if (block.type === 'text') {
    const rows = Math.max(2, Math.min(16, String(block.text).split('\n').length + 1));
    if (mode === 'view') {
      const match = activeMatch?.type === 'text' && activeMatch.blockId === block.id ? activeMatch : null;
      return `<section class="notebook-content-block notebook-text-content notebook-text-view-block" data-notebook-block="${attr(block.id)}">${controls}<div class="notebook-text-view" data-notebook-text-view="${attr(block.id)}" style="font-size:${fontSize}px">${highlightedText(block.text, query, match)}</div></section>`;
    }
    return `<section class="notebook-content-block notebook-text-content" data-notebook-block="${attr(block.id)}">${controls}<textarea data-notebook-text-block="${attr(block.id)}" rows="${rows}" maxlength="200000" spellcheck="true" placeholder="从这里开始写…" style="font-size:${fontSize}px">${html(block.text)}</textarea></section>`;
  }
  const source = notebookMediaUrl(block.assetId);
  const name = html(block.name || (block.mediaKind === 'image' ? (block.sticker ? '本机表情包' : '本机图片') : block.mediaKind === 'video' ? '本机视频' : '本机音频'));
  const image = block.mediaKind === 'image';
  const presentation = image ? block.presentation : 'inline';
  let preview;
  if (block.mediaKind === 'video') preview = `<video src="${attr(source)}" controls preload="none" playsinline aria-label="${name}"></video>`;
  else if (block.mediaKind === 'audio') preview = `<audio src="${attr(source)}" controls preload="none" aria-label="${name}"></audio>`;
  else if (presentation === 'inline') preview = `<img src="${attr(source)}" alt="${name}" loading="lazy" style="opacity:${(Number(block.opacity) || 80) / 100}">`;
  else preview = `<img class="notebook-media-thumbnail" src="${attr(source)}" alt="${name}" loading="lazy">`;
  const imageControls = image && mode === 'edit' ? `<label class="notebook-media-setting"><span>图片显示</span><select data-notebook-presentation="${attr(block.id)}"><option value="inline" ${presentation === 'inline' ? 'selected' : ''}>整行显示</option><option value="overlay" ${presentation === 'overlay' ? 'selected' : ''}>悬浮于文字上方</option><option value="background" ${presentation === 'background' ? 'selected' : ''}>铺在文字下方</option></select></label><label class="notebook-media-setting notebook-opacity-setting"><span>透明度</span><input type="range" min="10" max="100" step="1" value="${Number(block.opacity) || 80}" data-notebook-opacity="${attr(block.id)}"><output>${Number(block.opacity) || 80}%</output></label>` : '';
  return `<section class="notebook-content-block notebook-media-content ${image ? `is-image is-${presentation}` : `is-${block.mediaKind}`}" data-notebook-block="${attr(block.id)}">${controls}<div class="notebook-media-name"><i class="fas ${image ? 'fa-image' : block.mediaKind === 'video' ? 'fa-film' : 'fa-music'}" aria-hidden="true"></i> ${name}</div><div class="notebook-media-preview">${preview}</div>${imageControls}</section>`;
}

function notebookPageMediaLayers(blocks) {
  return blocks.filter(block => block.type === 'media' && block.mediaKind === 'image' && block.presentation !== 'inline')
    .map(block => `<div class="notebook-page-media-layer is-${block.presentation}" style="--note-media-opacity:${(Number(block.opacity) || 80) / 100}" aria-hidden="true"><img src="${attr(notebookMediaUrl(block.assetId))}" alt="" loading="lazy"></div>`).join('');
}

function emptyState(groupName, search) {
  if (search) return `<div class="notebook-empty"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><h2>没有找到匹配的笔记</h2><p>换个关键词试试。</p></div>`;
  return `<div class="notebook-empty"><i class="fas fa-note-sticky" aria-hidden="true"></i><h2>${groupName ? `${html(groupName)}里还没有笔记` : '还没有笔记'}</h2><p>新建一篇笔记，再打开它开始编写。</p><button class="footer-btn" type="button" data-note-create><i class="fas fa-plus" aria-hidden="true"></i> 新建笔记</button></div>`;
}

export async function mountNotebookTool(root) {
  const { mountNotebookWorkspace } = await import('./notebook-workspace.js');
  return mountNotebookWorkspace(root);
}

export async function mountNotebookPane(root, options = {}) {
  const settings = readSettings();
  let payload;
  let activeGroup = 'all';
  let search = '';
  let selectedIds = new Set();
  let activeNoteId = '';
  let activeNote = null;
  let editorTitle = '';
  let editorBlocks = [];
  let editorMode = 'view';
  let searchQuery = '';
  let searchResults = [];
  let searchResultIndex = 0;
  let pickerKind = 'stickers';
  let pickerMediaKind = 'all';
  let pickerQuery = '';
  let pickerOffset = 0;
  let pickerPayload = null;
  let pickerBusy = false;
  let pickerRevision = 0;
  let lastSaved = null;
  let saveInFlight = null;
  let lastSaveFailed = false;
  let autosaveTimer = 0;
  let maxSaveTimer = 0;
  let localDraftTimer = 0;
  let conflictNote = null;
  let recoveryDraft = null;
  let conflictLoadFailed = false;
  let missingNote = false;
  let deletedDraftNoteId = '';
  let editorCleanup = null;
  let disposed = false;
  let createInFlight = null;
  const isVisible = () => root.isConnected && !root.closest('[hidden]');

  const storeSettings = key => {
    saveLocalSettings({ [key]: settings[key] }).catch(error => toast(error.message, 'error'));
  };
  const draftRoute = id => `/api/notebook/drafts/${encodeURIComponent(id)}`;
  const getEditorFields = () => ({
    title: root.querySelector('[data-notebook-title]')?.value ?? editorTitle,
    body: encodeNotebookContent(syncEditorBlocks())
  });
  const sameContent = (left, right) => Boolean(left && right && left.title === right.title && left.body === right.body);
  const editorDirty = () => Boolean(activeNote && !sameContent(getEditorFields(), lastSaved));

  function syncEditorBlocks() {
    for (const textarea of root.querySelectorAll('[data-notebook-text-block]')) {
      const block = editorBlocks.find(item => item.id === textarea.dataset.notebookTextBlock);
      if (block) block.text = textarea.value;
    }
    for (const select of root.querySelectorAll('[data-notebook-presentation]')) {
      const block = editorBlocks.find(item => item.id === select.dataset.notebookPresentation);
      if (block) block.presentation = select.value;
    }
    for (const input of root.querySelectorAll('[data-notebook-opacity]')) {
      const block = editorBlocks.find(item => item.id === input.dataset.notebookOpacity);
      if (block) block.opacity = Number(input.value);
    }
    return { format: 'mmc-notebook-v2', blocks: editorBlocks };
  }

  function updateSaveState(label, kind = '') {
    options.onStatus?.(label, kind);
    const status = root.querySelector('[data-notebook-save-state]');
    if (!status) return;
    status.textContent = label;
    status.dataset.state = kind;
  }

  function persistLocalDraft(fields = getEditorFields()) {
    if (!activeNote || sameContent(fields, lastSaved)) return Promise.resolve();
    return api(draftRoute(activeNoteId), {
      method: 'PUT', body: JSON.stringify({ ...fields, baseRevision: activeNote.revision })
    }).catch(error => {
      updateSaveState('草稿写入失败', 'error');
      toast(error.message, 'error');
    });
  }

  function clearLocalDraft(id = activeNoteId) {
    return api(draftRoute(id), { method: 'DELETE' }).catch(error => toast(error.message, 'error'));
  }

  function discardTimers() {
    clearTimeout(autosaveTimer);
    clearTimeout(maxSaveTimer);
    clearTimeout(localDraftTimer);
    autosaveTimer = 0;
    maxSaveTimer = 0;
    localDraftTimer = 0;
  }

  function updateEditorHelp() {
    const helper = root.querySelector('[data-notebook-body-help]');
    const title = root.querySelector('[data-notebook-title]')?.value.trim();
    const body = notebookPlainText(syncEditorBlocks()).trim();
    if (helper) helper.textContent = title && !body
      ? '目前只有标题，正文可以在这里继续写，也可以只保留标题。'
      : '随手写字，按需插入表情包、图片、视频或音频。';
    const count = root.querySelector('[data-notebook-char-count]');
    if (count) count.textContent = `${notebookPlainText(syncEditorBlocks()).length} 字`;
  }

  function applyPageMediaLayers() {
    const container = root.querySelector('[data-notebook-page-media-layers]');
    if (container) container.innerHTML = notebookPageMediaLayers(editorBlocks);
    root.querySelectorAll('[data-notebook-opacity]').forEach(input => {
      const block = editorBlocks.find(item => item.id === input.dataset.notebookOpacity);
      const preview = input.closest('.notebook-media-content')?.querySelector('.notebook-media-preview img');
      if (preview && block?.presentation === 'inline') preview.style.opacity = String(Number(block.opacity) / 100);
    });
  }

  function updateSearchResults() {
    const title = root.querySelector('[data-notebook-title]')?.value ?? editorTitle;
    searchResults = [];
    if (searchQuery.trim()) {
      for (const match of findTextMatches(title, searchQuery)) searchResults.push({ ...match, type: 'title' });
      for (const block of editorBlocks) {
        if (block.type !== 'text') continue;
        for (const match of findTextMatches(block.text, searchQuery)) searchResults.push({ ...match, type: 'text', blockId: block.id });
      }
    }
    searchResultIndex = searchResults.length ? Math.min(searchResultIndex, searchResults.length - 1) : 0;
    updateSearchPresentation();
  }

  function updateSearchPresentation() {
    const current = searchResults[searchResultIndex] || null;
    const count = root.querySelector('[data-notebook-search-count]');
    if (count) count.textContent = searchResults.length ? `${searchResultIndex + 1} / ${searchResults.length}` : searchQuery.trim() ? '没有结果' : '搜索本篇笔记';
    root.querySelectorAll('[data-notebook-search-prev], [data-notebook-search-next]').forEach(button => { button.disabled = !searchResults.length; });
    if (editorMode === 'view') {
      const title = root.querySelector('[data-notebook-title-view]');
      if (title) title.innerHTML = highlightedText(editorTitle, searchQuery, current?.type === 'title' ? current : null) || '<span class="notebook-title-placeholder">无标题</span>';
      for (const block of editorBlocks) {
        if (block.type !== 'text') continue;
        const view = root.querySelector(`[data-notebook-text-view="${CSS.escape(block.id)}"]`);
        if (view) view.innerHTML = highlightedText(block.text, searchQuery, current?.type === 'text' && current.blockId === block.id ? current : null) || '<br>';
      }
    }
  }

  function goToSearchResult(direction = 1) {
    if (!searchResults.length) return;
    searchResultIndex = (searchResultIndex + direction + searchResults.length) % searchResults.length;
    const result = searchResults[searchResultIndex];
    updateSearchPresentation();
    if (editorMode === 'view') {
      const selector = result.type === 'title'
        ? '[data-notebook-title-view]'
        : `[data-notebook-text-view="${CSS.escape(result.blockId)}"]`;
      root.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const field = result.type === 'title'
      ? root.querySelector('[data-notebook-title]')
      : root.querySelector(`[data-notebook-text-block="${CSS.escape(result.blockId)}"]`);
    field?.focus();
    field?.setSelectionRange(result.start, result.end);
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function getViewerCaretOffset(element, event) {
    let node = null;
    let offset = 0;
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (range) { node = range.startContainer; offset = range.startOffset; }
    else {
      const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
      if (position) { node = position.offsetNode; offset = position.offset; }
    }
    if (!node || !element.contains(node)) return 0;
    const before = document.createRange();
    before.selectNodeContents(element);
    before.setEnd(node, offset);
    return before.toString().length;
  }

  function enterEditMode(event) {
    if (editorMode !== 'view' || event.target.closest('button, input, select, textarea, video, audio, dialog, a, [data-notebook-search-controls]')) return;
    const titleView = event.target.closest('[data-notebook-title-view]');
    const textView = event.target.closest('[data-notebook-text-view]');
    if (!titleView && !textView) return;
    if (recoveryDraft) return toast('先处理草稿，再继续编写。', 'error');
    const blockId = textView?.dataset.notebookTextView || '';
    const caretOffset = textView ? getViewerCaretOffset(textView, event) : 0;
    const content = { title: editorTitle, body: encodeNotebookContent({ blocks: editorBlocks }) };
    editorMode = 'edit';
    renderEditor(null, content);
    if (titleView) {
      const title = root.querySelector('[data-notebook-title]');
      title?.focus();
      title?.setSelectionRange(title.value.length, title.value.length);
      return;
    }
    const target = root.querySelector(`[data-notebook-text-block="${CSS.escape(blockId)}"]`) || root.querySelector('[data-notebook-text-block]');
    if (!target) return;
    target.focus();
    target.setSelectionRange(caretOffset, caretOffset);
  }

  function setEditorMode(mode, focus = false) {
    if (!activeNote || disposed || editorMode === mode) return;
    if (recoveryDraft) { toast('先处理草稿，再继续编写。', 'error'); return; }
    const fields = getEditorFields();
    if (editorMode === 'edit') { persistLocalDraft(fields); flushSave().catch(console.error); }
    editorMode = mode;
    renderEditor(null, fields);
    if (focus && mode === 'edit') root.querySelector('[data-notebook-title]')?.focus();
    else root.querySelector('[data-notebook-toggle-mode]')?.focus({ preventScroll: true });
  }

  function createNote() {
    if (createInFlight) return createInFlight;
    const groupId = activeGroup !== 'all' && activeGroup !== 'none' ? activeGroup : null;
    root.querySelectorAll('[data-note-create]').forEach(button => { button.disabled = true; });
    createInFlight = (async () => {
      try {
        const note = await api('/api/notebook/notes', { method: 'POST', body: JSON.stringify({ groupId }) });
        if (disposed) return note;
        note.group_name = payload?.groups.find(group => group.id === groupId)?.name || '';
        selectedIds.clear();
        payload.notes.unshift(note);
        const group = payload.groups.find(group => group.id === groupId);
        if (group) group.note_count = Number(group.note_count || 0) + 1;
        options.onListChange?.(payload);
        renderList();
        options.onCreated?.(note);
        return note;
      } finally {
        createInFlight = null;
        root.querySelectorAll('[data-note-create]').forEach(button => { button.disabled = false; });
      }
    })();
    return createInFlight;
  }

  function getCachedNote(noteId) {
    return payload?.notes?.find(note => note.id === noteId);
  }

  async function reloadList() {
    payload = await api('/api/notebook');
    if (disposed) return;
    options.onListChange?.(payload);
    selectedIds = new Set([...selectedIds].filter(id => payload.notes.some(note => note.id === id)));
    renderList();
  }

  function listDialogMarkup() {
    return `<dialog class="notebook-dialog" data-notebook-group-dialog><form class="notebook-dialog-close"><button class="notebook-icon-button" type="button" data-notebook-close aria-label="关闭分组编辑"><i class="fas fa-xmark" aria-hidden="true"></i></button></form><form class="notebook-dialog-form" data-notebook-group-form><input type="hidden" name="id"><h2 data-notebook-group-dialog-title>新建分组</h2><label class="notebook-field"><span>分组名称</span><input name="name" maxlength="60" required></label><div class="notebook-dialog-actions"><button class="footer-btn" type="submit">保存分组</button><button class="copy-btn" type="button" data-notebook-close>取消</button></div></form></dialog>
      <dialog class="notebook-dialog" data-notebook-edit-dialog><form class="notebook-dialog-close"><button class="notebook-icon-button" type="button" data-notebook-close aria-label="关闭笔记信息编辑"><i class="fas fa-xmark" aria-hidden="true"></i></button></form><form class="notebook-dialog-form" data-notebook-edit-form><input type="hidden" name="id"><input type="hidden" name="revision"><h2>编辑笔记信息</h2><label class="notebook-field"><span>标题</span><input name="title" maxlength="200"></label><label class="notebook-field"><span>分组</span><select name="groupId"></select></label><label class="notebook-check-field"><input type="checkbox" name="isPinned"><span>置顶</span></label><div class="notebook-dialog-actions"><button class="footer-btn" type="submit">保存信息</button><button class="copy-btn" type="button" data-notebook-close>取消</button></div></form></dialog>
      <dialog class="notebook-dialog" data-notebook-bulk-group-dialog><form class="notebook-dialog-close"><button class="notebook-icon-button" type="button" data-notebook-close aria-label="关闭分组设置"><i class="fas fa-xmark" aria-hidden="true"></i></button></form><form class="notebook-dialog-form" data-notebook-bulk-group-form><h2>整理所选笔记</h2><p data-notebook-bulk-count></p><label class="notebook-field"><span>设置分组</span><select name="groupId"><option value="">未分组</option>${payload.groups.map(group => `<option value="${attr(group.id)}">${html(group.name)}</option>`).join('')}<option value="__new__">新建分组并加入</option></select></label><label class="notebook-field notebook-new-group-field" hidden><span>新分组名称</span><input name="groupName" maxlength="60"></label><div class="notebook-dialog-actions"><button class="footer-btn" type="submit">应用分组</button><button class="copy-btn" type="button" data-notebook-close>取消</button></div></form></dialog>`;
  }

  function renderList() {
    const allNotes = payload.notes || [];
    const group = payload.groups.find(item => item.id === activeGroup);
    const groupName = activeGroup === 'all' ? '' : activeGroup === 'none' ? '未分组' : group?.name || '';
    const filtered = allNotes.filter(note => {
      if (activeGroup === 'none' && note.group_id) return false;
      if (activeGroup !== 'all' && activeGroup !== 'none' && note.group_id !== activeGroup) return false;
      return `${note.title || ''} ${note.excerpt || ''}`.toLocaleLowerCase('zh-CN').includes(search.toLocaleLowerCase('zh-CN'));
    });
    const notes = sortNotes(filtered, settings.sort);
    const everySelectedPinned = selectedIds.size > 0 && [...selectedIds].every(id => Number(allNotes.find(note => note.id === id)?.is_pinned));
    root.innerHTML = `<section class="notebook" aria-labelledby="notebook-title">
      <header class="notebook-topbar"><div><span class="notebook-kicker">随记 · 随想 · 随心</span><h1 id="notebook-title">我的笔记<span class="notebook-title-dot" aria-hidden="true">。</span></h1><p>灵感随手记，心事慢慢理。</p></div><div class="notebook-topbar-aside"><div class="notebook-overview"><span><strong>${allNotes.length}</strong> 篇笔记</span><span><strong>${payload.groups.length}</strong> 个分组</span></div><button class="footer-btn" type="button" data-note-create><i class="fas fa-plus" aria-hidden="true"></i> 新建笔记</button></div></header>
      <div class="notebook-layout"><aside class="notebook-sidebar" aria-label="笔记分组"><div class="notebook-sidebar-heading"><h2>分组</h2><button class="notebook-icon-button" type="button" data-group-create aria-label="新建分组" title="新建分组"><i class="fas fa-plus" aria-hidden="true"></i></button></div><nav class="notebook-group-nav"><button class="notebook-group-link ${activeGroup === 'all' ? 'is-active' : ''}" type="button" data-group-select="all"><span><i class="fas fa-inbox" aria-hidden="true"></i> 全部笔记</span><small>${allNotes.length}</small></button><button class="notebook-group-link ${activeGroup === 'none' ? 'is-active' : ''}" type="button" data-group-select="none"><span><i class="fas fa-folder-open" aria-hidden="true"></i> 未分组</span><small>${allNotes.filter(note => !note.group_id).length}</small></button>${payload.groups.map(item => `<button class="notebook-group-link ${activeGroup === item.id ? 'is-active' : ''}" type="button" data-group-select="${attr(item.id)}"><span><i class="fas fa-folder" aria-hidden="true"></i> ${html(item.name)}</span><small>${Number(item.note_count)}</small></button>`).join('')}</nav>${group ? `<div class="notebook-group-actions"><button class="copy-btn" type="button" data-group-rename="${attr(group.id)}"><i class="fas fa-pen" aria-hidden="true"></i> 重命名</button><button class="copy-btn is-danger" type="button" data-group-delete="${attr(group.id)}"><i class="fas fa-trash" aria-hidden="true"></i> 删除分组</button></div>` : ''}<div class="notebook-sidebar-note"><i class="fas fa-book-open" aria-hidden="true"></i><p>分门别类，思绪归位。<br>勾选多篇，同页翻阅。</p></div></aside>
        <div class="notebook-main"><div class="notebook-list-head"><div><h2>${html(groupName || '全部笔记')}</h2><span>${notes.length} 篇</span></div><label class="notebook-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><span class="sr-only">搜索笔记标题或摘要</span><input type="search" data-notebook-search value="${attr(search)}" placeholder="搜索标题或摘要"><button class="notebook-icon-button" type="button" data-notebook-clear-search aria-label="清空搜索" title="清空搜索" ${search ? '' : 'hidden'}><i class="fas fa-xmark" aria-hidden="true"></i></button></label></div>
          <div class="notebook-controls"><label class="notebook-select-all"><input type="checkbox" data-notebook-select-all ${notes.length && notes.every(note => selectedIds.has(note.id)) ? 'checked' : ''} ${notes.length ? '' : 'disabled'}><span>全选结果</span></label><label class="notebook-sort"><span>排序</span><select data-notebook-sort>${SORTS.map(([value, label]) => `<option value="${value}" ${settings.sort === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><div class="notebook-view-toggle" role="group" aria-label="笔记布局"><button type="button" data-notebook-view="list" aria-pressed="${settings.view === 'list'}" aria-label="列表布局" title="列表布局"><i class="fas fa-list" aria-hidden="true"></i></button><button type="button" data-notebook-view="grid" aria-pressed="${settings.view === 'grid'}" aria-label="宫格布局" title="宫格布局"><i class="fas fa-grip" aria-hidden="true"></i></button></div><span class="notebook-layout-label">${settings.view === 'list' ? '列表' : '宫格'}</span><span class="notebook-pin-order"><i class="fas fa-thumbtack" aria-hidden="true"></i> 置顶笔记优先显示</span></div>
          ${selectedIds.size ? `<div class="notebook-bulkbar"><strong>已选 ${selectedIds.size} 篇</strong><button class="footer-btn" type="button" data-bulk-open><i class="fas fa-folder-open" aria-hidden="true"></i> 一起打开</button><button class="copy-btn" type="button" data-bulk-group>分组</button><button class="copy-btn" type="button" data-bulk-pin="${everySelectedPinned ? '0' : '1'}">${everySelectedPinned ? '取消置顶' : '置顶'}</button><button class="danger-btn" type="button" data-bulk-delete>删除</button><button class="copy-btn" type="button" data-bulk-clear>取消选择</button></div>` : ''}
          ${notes.length ? `<div class="notebook-cards ${settings.view === 'list' ? 'is-list' : 'is-grid'}">${notes.map(note => noteCard(note, selectedIds)).join('')}</div>` : emptyState(groupName, search)}
        </div>
      </div>
      ${listDialogMarkup()}
    </section>`;
    bindListEvents();
  }

  function bindListEvents() {
    const groupDialog = root.querySelector('[data-notebook-group-dialog]');
    const editDialog = root.querySelector('[data-notebook-edit-dialog]');
    const bulkGroupDialog = root.querySelector('[data-notebook-bulk-group-dialog]');
    root.querySelectorAll('[data-group-select]').forEach(button => button.addEventListener('click', () => { activeGroup = button.dataset.groupSelect; selectedIds.clear(); renderList(); }));
    root.querySelectorAll('[data-group-create]').forEach(button => button.addEventListener('click', () => openGroupDialog()));
    root.querySelector('[data-group-rename]')?.addEventListener('click', event => {
      const group = payload.groups.find(item => item.id === event.currentTarget.dataset.groupRename);
      if (group) openGroupDialog(group);
    });
    root.querySelector('[data-group-delete]')?.addEventListener('click', async event => {
      const group = payload.groups.find(item => item.id === event.currentTarget.dataset.groupDelete);
      if (!group || !await confirmNotebook(`删除分组「${group.name}」？其中的笔记会移到未分组。`)) return;
      try { await api(`/api/notebook/groups/${encodeURIComponent(group.id)}`, { method: 'DELETE' }); activeGroup = 'all'; selectedIds.clear(); await reloadList(); }
      catch (error) { toast(error.message, 'error'); }
    });
    root.querySelectorAll('[data-note-create]').forEach(button => button.addEventListener('click', () => {
      createNote().catch(error => toast(error.message, 'error'));
    }));
    const selectAll = root.querySelector('[data-notebook-select-all]');
    const visibleIds = [...root.querySelectorAll('[data-note-select]')].map(input => input.dataset.noteSelect);
    if (selectAll) {
      const count = visibleIds.filter(id => selectedIds.has(id)).length;
      selectAll.indeterminate = count > 0 && count < visibleIds.length;
      selectAll.addEventListener('change', () => {
        let capped = false;
        for (const id of visibleIds) {
          if (!selectAll.checked) selectedIds.delete(id);
          else if (selectedIds.has(id) || selectedIds.size < 200) selectedIds.add(id);
          else capped = true;
        }
        renderList();
        root.querySelector('[data-notebook-select-all]')?.focus();
        if (capped) toast('最多选择 200 篇，请分批整理。', 'error');
      });
    }
    root.querySelector('[data-notebook-clear-search]')?.addEventListener('click', () => {
      search = ''; renderList(); root.querySelector('[data-notebook-search]')?.focus();
    });
    root.querySelector('[data-bulk-open]')?.addEventListener('click', () => options.onOpenMany?.([...selectedIds]));
    root.querySelectorAll('[data-note-open]').forEach(button => button.addEventListener('click', () => openNote(button.dataset.noteOpen)));
    root.querySelectorAll('[data-note-select]').forEach(input => input.addEventListener('change', () => {
      if (input.checked && selectedIds.size >= 200) { input.checked = false; return toast('一次最多选择 200 篇笔记。', 'error'); }
      if (input.checked) selectedIds.add(input.dataset.noteSelect);
      else selectedIds.delete(input.dataset.noteSelect);
      renderList();
      root.querySelector(`[data-note-select="${CSS.escape(input.dataset.noteSelect)}"]`)?.focus();
    }));
    root.querySelectorAll('[data-note-edit]').forEach(button => button.addEventListener('click', () => {
      const note = getCachedNote(button.dataset.noteEdit);
      if (note) openEditDialog(note);
    }));
    root.querySelectorAll('[data-note-pin]').forEach(button => button.addEventListener('click', async () => {
      const note = getCachedNote(button.dataset.notePin);
      if (!note) return;
      try {
        await api(`/api/notebook/notes/${encodeURIComponent(note.id)}`, { method: 'PATCH', body: JSON.stringify({ title: note.title || '', groupId: note.group_id, isPinned: !Number(note.is_pinned), revision: note.revision }) });
        await reloadList();
      } catch (error) { toast(error.message, 'error'); }
    }));
    root.querySelectorAll('[data-note-delete]').forEach(button => button.addEventListener('click', async () => {
      const note = getCachedNote(button.dataset.noteDelete);
      if (!note || !await confirmNotebook(`删除「${String(note.title || '').trim() || '无标题'}」？`)) return;
      try {
        await api(`/api/notebook/notes/${encodeURIComponent(note.id)}`, { method: 'DELETE' });
        options.onDeleted?.([note.id]);
        selectedIds.delete(note.id);
        await reloadList();
      }
      catch (error) { toast(error.message, 'error'); }
    }));
    root.querySelectorAll('[data-bulk-group]').forEach(button => button.addEventListener('click', () => {
      root.querySelector('[data-notebook-bulk-count]').textContent = `将调整 ${selectedIds.size} 篇笔记的分组。`;
      bulkGroupDialog.showModal();
    }));
    root.querySelector('[data-notebook-bulk-group-form] select')?.addEventListener('change', event => {
      root.querySelector('.notebook-new-group-field').hidden = event.target.value !== '__new__';
    });
    root.querySelector('[data-bulk-pin]')?.addEventListener('click', async event => {
      try {
        await api('/api/notebook/bulk', { method: 'POST', body: JSON.stringify({ action: 'pin', ids: [...selectedIds], isPinned: event.currentTarget.dataset.bulkPin === '1' }) });
        selectedIds.clear(); await reloadList();
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-bulk-delete]')?.addEventListener('click', async () => {
      if (!await confirmNotebook(`删除已选的 ${selectedIds.size} 篇笔记？此操作无法撤销。`)) return;
      const ids = [...selectedIds];
      try {
        await api('/api/notebook/bulk', { method: 'POST', body: JSON.stringify({ action: 'delete', ids }) });
        options.onDeleted?.(ids);
        selectedIds.clear();
        await reloadList();
      }
      catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-bulk-clear]')?.addEventListener('click', () => { selectedIds.clear(); renderList(); });
    root.querySelector('[data-notebook-sort]')?.addEventListener('change', event => { settings.sort = event.target.value; storeSettings('sort'); renderList(); });
    root.querySelectorAll('[data-notebook-view]').forEach(button => button.addEventListener('click', () => {
      settings.view = button.dataset.notebookView;
      storeSettings('view');
      renderList();
    }));
    root.querySelector('[data-notebook-search]')?.addEventListener('input', event => {
      search = event.target.value;
      const cursor = event.target.selectionStart;
      renderList();
      const input = root.querySelector('[data-notebook-search]');
      input.focus();
      if (cursor !== null && input.type !== 'search') input.setSelectionRange(cursor, cursor);
    });
    root.querySelectorAll('[data-notebook-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
    root.querySelector('[data-notebook-group-form]')?.addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation();
      const values = new FormData(event.currentTarget);
      const id = String(values.get('id') || '');
      try {
        if (id) await api(`/api/notebook/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name: values.get('name') }) });
        else {
          const group = await api('/api/notebook/groups', { method: 'POST', body: JSON.stringify({ name: values.get('name') }) });
          activeGroup = group.id;
        }
        groupDialog.close(); await reloadList();
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-notebook-edit-form]')?.addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation();
      const values = new FormData(event.currentTarget);
      const note = getCachedNote(String(values.get('id')));
      if (!note) return;
      try {
        await api(`/api/notebook/notes/${encodeURIComponent(note.id)}`, { method: 'PATCH', body: JSON.stringify({
          title: values.get('title'), groupId: values.get('groupId'), isPinned: values.get('isPinned') === 'on', revision: Number(values.get('revision'))
        }) });
        editDialog.close(); await reloadList();
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-notebook-bulk-group-form]')?.addEventListener('submit', async event => {
      event.preventDefault(); event.stopPropagation();
      const values = new FormData(event.currentTarget);
      const groupId = String(values.get('groupId') || '');
      if (groupId === '__new__' && !String(values.get('groupName') || '').trim()) return toast('请输入新分组名称。', 'error');
      try {
        await api('/api/notebook/bulk', { method: 'POST', body: JSON.stringify({
          action: 'group', ids: [...selectedIds], groupId: groupId === '__new__' ? null : groupId || null,
          createGroupName: groupId === '__new__' ? values.get('groupName') : null
        }) });
        selectedIds.clear(); bulkGroupDialog.close(); await reloadList();
      } catch (error) { toast(error.message, 'error'); }
    });

    function openGroupDialog(group = null) {
      const form = root.querySelector('[data-notebook-group-form]');
      form.elements.id.value = group?.id || '';
      form.elements.name.value = group?.name || '';
      root.querySelector('[data-notebook-group-dialog-title]').textContent = group ? '重命名分组' : '新建分组';
      groupDialog.showModal();
      form.elements.name.focus();
    }

    function openEditDialog(note) {
      const form = root.querySelector('[data-notebook-edit-form]');
      form.elements.id.value = note.id;
      form.elements.revision.value = note.revision;
      form.elements.title.value = note.title || '';
      form.elements.groupId.innerHTML = groupOptions(payload.groups, note.group_id || '');
      form.elements.isPinned.checked = Boolean(Number(note.is_pinned));
      editDialog.showModal();
      form.elements.title.focus();
    }
  }

  async function openNote(noteId) {
    if (options.onOpen) return options.onOpen(noteId);
    try {
      activeNote = options.initialNote?.id === noteId ? { ...options.initialNote } : await api(`/api/notebook/notes/${encodeURIComponent(noteId)}`);
      if (disposed) return;
      activeNoteId = noteId;
      editorBlocks = decodeNotebookContent(activeNote.body || '').blocks;
      activeNote.body = encodeNotebookContent({ blocks: editorBlocks });
      lastSaved = { title: activeNote.title || '', body: activeNote.body };
      editorMode = options.initialMode === 'edit' ? 'edit' : 'view';
      searchQuery = '';
      searchResults = [];
      searchResultIndex = 0;
      conflictNote = null;
      recoveryDraft = await readLocalDraft(activeNoteId);
      if (disposed) return;
      const useRecovery = recoveryDraft && (recoveryDraft.title !== lastSaved.title || recoveryDraft.body !== lastSaved.body);
      if (!useRecovery) recoveryDraft = null;
      renderEditor(useRecovery ? recoveryDraft : null);
      if (isVisible()) {
        root.closest('#notebookPage').scrollTop = 0;
        if (editorMode === 'edit') root.querySelector('[data-notebook-title]')?.focus();
      }
    } catch (error) {
      if (options.managed) throw error;
      toast(error.message, 'error');
    }
  }

  async function readLocalDraft(noteId) {
    const value = await api(draftRoute(noteId));
    return value && typeof value.title === 'string' && typeof value.body === 'string' ? value : null;
  }

  function renderEditor(draft = null, contentOverride = null) {
    if (disposed) return;
    const note = activeNote;
    const fields = contentOverride || draft || lastSaved;
    editorTitle = String(fields.title || '');
    options.onTitle?.(editorTitle);
    editorBlocks = decodeNotebookContent(fields.body || '').blocks;
    const isRecovery = Boolean(draft && draft !== lastSaved && !missingNote);
    const conflictBanner = conflictNote ? `<section class="notebook-conflict" role="alert"><strong>${conflictLoadFailed ? '本机草稿已保留，暂时无法读取磁盘版本。' : '这篇笔记在其他位置更新过。'}</strong><p>${conflictLoadFailed ? '检查磁盘后重试读取，避免覆盖磁盘上的新内容。' : '你当前的文字仍保留在本机草稿中，可以先看磁盘版本，再决定采用哪一份。'}</p><div>${conflictLoadFailed ? '<button type="button" class="copy-btn" data-conflict-refresh>重试读取</button>' : '<button type="button" class="copy-btn" data-conflict-server>重新载入磁盘版本</button><button type="button" class="footer-btn" data-conflict-local>保留并保存本机版本</button>'}</div></section>` : '';
    const missingBanner = missingNote ? '<section class="notebook-missing" role="alert"><strong>这篇笔记已在其他位置删除。</strong><p>当前文字已留在本机草稿中。可以把内容恢复为一篇新笔记，或另存副本。</p><div><button type="button" class="footer-btn" data-missing-recover>恢复为新笔记</button><button type="button" class="copy-btn" data-missing-download>另存本机草稿</button></div></section>' : '';
    const blocks = editorBlocks.map((block, index) => notebookContentBlock(block, index, editorBlocks.length, settings.fontSize, { mode: editorMode, query: searchQuery, activeMatch: searchResults[searchResultIndex] })).join('');
    const titleMarkup = editorMode === 'view'
      ? `<div class="notebook-title-view" data-notebook-title-view>${highlightedText(fields.title || '', searchQuery, searchResults[searchResultIndex]?.type === 'title' ? searchResults[searchResultIndex] : null) || '<span class="notebook-title-placeholder">无标题</span>'}</div>`
      : `<label class="notebook-title-field"><span class="sr-only">笔记标题，可留空</span><input data-notebook-title maxlength="200" placeholder="无标题" value="${attr(fields.title)}" autocomplete="off"></label>`;
    const editToolbar = editorMode === 'edit' ? `<div class="notebook-block-toolbar"><button class="copy-btn" type="button" data-notebook-add-text><i class="fas fa-paragraph" aria-hidden="true"></i> 添加文字</button><button class="copy-btn" type="button" data-notebook-open-media><i class="fas fa-photo-film" aria-hidden="true"></i> 添加本机媒体</button><span>视频、音频与图片都会独占一行</span></div><div class="notebook-body-help" data-notebook-body-help>随手写字，按需插入表情包、图片、视频或音频。</div>` : '';
    root.innerHTML = `<section class="notebook notebook-editor" data-mode="${editorMode}" aria-label="笔记编写页面">
      <div class="notebook-editor-bar"><div class="notebook-editor-nav"><button class="copy-btn" type="button" data-notebook-back><i class="fas fa-arrow-left" aria-hidden="true"></i> 笔记列表</button><span class="notebook-mode-label" data-notebook-mode><i class="fas ${editorMode === 'view' ? 'fa-book-open' : 'fa-pen-nib'}" aria-hidden="true"></i> ${editorMode === 'view' ? '阅读模式' : '编写模式'}</span></div><div class="notebook-editor-actions"><button class="copy-btn notebook-mode-button" type="button" data-notebook-toggle-mode aria-pressed="${editorMode === 'edit'}" ${recoveryDraft ? 'disabled' : ''} title="${editorMode === 'view' ? '进入编写，修改本篇' : '切回阅读，自动保存'}"><i class="fas ${editorMode === 'view' ? 'fa-pen-nib' : 'fa-book-open'}" aria-hidden="true"></i> ${editorMode === 'view' ? '开始编写' : '切回阅读'}</button><span class="notebook-save-status" data-notebook-save-state data-state="saved">已保存</span><button class="copy-btn" type="button" data-notebook-copy-all><i class="fas fa-copy" aria-hidden="true"></i> 复制全文</button>${editorMode === 'edit' ? '<button class="footer-btn" type="button" data-notebook-save title="保存本篇（Ctrl+S）"><i class="fas fa-floppy-disk" aria-hidden="true"></i> 立即保存</button>' : ''}</div></div>
      ${isRecovery ? `<section class="notebook-recovery" role="status"><span><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> 发现一份尚未保存到正文的草稿</span><div><button type="button" class="footer-btn" data-recovery-restore>恢复草稿</button><button type="button" class="copy-btn" data-recovery-discard>保留磁盘版本</button></div></section>` : ''}
      ${conflictBanner}
      ${missingBanner}
      <div class="notebook-find" data-notebook-search-controls><label class="notebook-find-input"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><span class="sr-only">搜索本篇笔记</span><input type="search" data-notebook-find placeholder="查找本篇全文" value="${attr(searchQuery)}"></label><div class="notebook-find-actions"><span data-notebook-search-count>搜索本篇笔记</span><button class="notebook-icon-button" type="button" data-notebook-search-prev aria-label="上一个搜索结果" title="上一个结果" disabled><i class="fas fa-chevron-up" aria-hidden="true"></i></button><button class="notebook-icon-button" type="button" data-notebook-search-next aria-label="下一个搜索结果" title="下一个结果" disabled><i class="fas fa-chevron-down" aria-hidden="true"></i></button></div></div>
      ${titleMarkup}
      <div class="notebook-writing-tools"><label class="notebook-font-size"><span>字号</span><input type="range" min="14" max="28" step="1" value="${settings.fontSize}" data-notebook-font-size><output data-notebook-font-output>${settings.fontSize}px</output></label><span class="notebook-writing-mode"><i class="fas fa-align-left" aria-hidden="true"></i> 文字与本机媒体</span><span class="notebook-writing-length" data-notebook-char-count>${notebookPlainText({ blocks: editorBlocks }).length} 字</span></div>
      ${editToolbar}
      <div class="notebook-block-list" data-notebook-block-list>${blocks}</div>
      <div class="notebook-page-media-layers" data-notebook-page-media-layers>${notebookPageMediaLayers(editorBlocks)}</div>
      <dialog class="notebook-media-picker" data-notebook-media-picker aria-labelledby="notebook-media-picker-title-${attr(activeNoteId)}"><div class="notebook-picker-head"><div><span class="notebook-kicker">本机资源</span><h2 id="notebook-media-picker-title-${attr(activeNoteId)}">添加到笔记</h2></div><button type="button" class="notebook-icon-button" data-picker-close aria-label="关闭资源选择"><i class="fas fa-xmark" aria-hidden="true"></i></button></div><div class="notebook-picker-tabs" role="tablist" aria-label="资源来源"><button type="button" role="tab" data-picker-source="stickers" aria-selected="true">表情包</button><button type="button" role="tab" data-picker-source="media" aria-selected="false">本机媒体</button></div><div class="notebook-picker-controls"><label class="notebook-picker-search"><i class="fas fa-magnifying-glass" aria-hidden="true"></i><span class="sr-only">搜索本机资源</span><input type="search" data-picker-search placeholder="搜索资源或作品"></label><label class="notebook-picker-kind"><span class="sr-only">媒体类型</span><select data-picker-kind><option value="all">全部类型</option><option value="image">图片</option><option value="video">视频</option><option value="audio">音频</option></select></label></div><div class="notebook-picker-status" data-picker-status role="status" aria-live="polite"></div><div class="notebook-picker-results" data-picker-results></div><div class="notebook-picker-footer"><button type="button" class="footer-btn" data-picker-import>导入本机文件</button><button type="button" class="copy-btn" data-picker-more hidden>加载更多</button><span>导入后留在本机，原文件移动后仍可用。</span></div></dialog>
    </section>`;
    updateEditorHelp();
    updateSearchResults();
    bindEditorEvents();
    if (draft) updateSaveState('本机草稿待恢复', 'recovery');
    else if (missingNote) updateSaveState('笔记已删除，本机草稿仍保留', 'error');
    else if (conflictNote) updateSaveState('存在版本冲突', 'error');
    else if (saveInFlight) updateSaveState('正在保存…', 'saving');
    else if (editorDirty()) updateSaveState('等待保存…', 'pending');
    else updateSaveState('已保存', 'saved');
  }

  function scheduleLocalBackup() {
    clearTimeout(localDraftTimer);
    localDraftTimer = setTimeout(() => {
      persistLocalDraft();
      localDraftTimer = 0;
    }, 250);
  }

  function scheduleAutosave() {
    if (disposed || conflictNote || missingNote) return;
    updateSaveState('等待保存…', 'pending');
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { flushSave().catch(console.error); }, 900);
    if (!maxSaveTimer) maxSaveTimer = setTimeout(() => { flushSave().catch(console.error); }, 4500);
  }

  async function flushSave() {
    clearTimeout(autosaveTimer);
    clearTimeout(maxSaveTimer);
    autosaveTimer = 0;
    maxSaveTimer = 0;
    if (disposed || !activeNote || conflictNote || missingNote || recoveryDraft) return;
    if (saveInFlight) {
      await saveInFlight;
      if (editorDirty() && !lastSaveFailed && !conflictNote && !missingNote && !recoveryDraft) return flushSave();
      return;
    }
    const currentFields = getEditorFields();
    const snapshot = { title: currentFields.title.trim(), body: currentFields.body };
    if (sameContent(snapshot, lastSaved)) {
      updateSaveState('已保存', 'saved');
      clearLocalDraft();
      return;
    }
    updateSaveState('正在保存…', 'saving');
    lastSaveFailed = false;
    const request = api(`/api/notebook/notes/${encodeURIComponent(activeNoteId)}`, {
      method: 'PUT',
      body: JSON.stringify({ ...snapshot, revision: activeNote.revision })
    }).then(result => {
      activeNote.revision = result.revision;
      activeNote.updated_at = result.updated_at;
      activeNote.title = snapshot.title;
      activeNote.body = snapshot.body;
      lastSaved = snapshot;
      options.onSaved?.({ ...activeNote, ...snapshot });
      if (root.querySelector('[data-notebook-title]')?.value === currentFields.title) {
        root.querySelector('[data-notebook-title]').value = snapshot.title;
      }
      if (sameContent(getEditorFields(), snapshot)) {
        clearLocalDraft();
        if (deletedDraftNoteId) {
          clearLocalDraft(deletedDraftNoteId);
          deletedDraftNoteId = '';
        }
        updateSaveState('已保存', 'saved');
      } else {
        persistLocalDraft();
        updateSaveState('有新内容待保存', 'pending');
        scheduleAutosave();
      }
    }).catch(async error => {
      lastSaveFailed = true;
      persistLocalDraft();
      if (disposed) return;
      if (error.status === 409) {
        try { conflictNote = await api(`/api/notebook/notes/${encodeURIComponent(activeNoteId)}`); conflictLoadFailed = false; }
        catch { conflictNote = { ...activeNote, id: activeNoteId }; conflictLoadFailed = true; }
        recoveryDraft = { ...getEditorFields(), baseRevision: activeNote.revision, savedAt: Date.now() };
        renderEditor(recoveryDraft);
        updateSaveState('存在版本冲突', 'error');
        return;
      }
      if (error.status === 404) {
        missingNote = true;
        deletedDraftNoteId = activeNoteId;
        recoveryDraft = { ...getEditorFields(), baseRevision: activeNote.revision, savedAt: Date.now() };
        renderEditor(recoveryDraft);
        updateSaveState('笔记已删除，本机草稿仍保留', 'error');
        return;
      }
      updateSaveState('正文写入失败，请重试保存', 'error');
      toast('正文尚未写入。检查磁盘空间后，可点「立即保存」重试。', 'error');
    }).finally(() => {
      if (saveInFlight === request) saveInFlight = null;
      if (disposed) return;
    });
    saveInFlight = request;
    await request;
  }

  async function handleBack() {
    if (options.onBack) { persistLocalDraft(); flushSave().catch(console.error); options.onBack(); return; }
  }

  async function loadPickerAssets(reset = false) {
    const dialog = root.querySelector('[data-notebook-media-picker]');
    if (!dialog || pickerBusy) return;
    if (reset) { pickerOffset = 0; pickerPayload = null; }
    const revision = ++pickerRevision;
    const requestQuery = pickerQuery;
    const requestKind = pickerKind;
    const requestMediaKind = pickerMediaKind;
    pickerBusy = true;
    const status = dialog.querySelector('[data-picker-status]');
    status.textContent = pickerPayload ? '正在读取更多资源…' : '正在查找资源…';
    const endpoint = pickerKind === 'stickers' ? '/api/notebook/stickers' : '/api/notebook/media';
    const params = new URLSearchParams({ q: pickerQuery, limit: '24', offset: String(pickerOffset) });
    if (pickerKind === 'media') params.set('kind', pickerMediaKind);
    try {
      const response = await api(`${endpoint}?${params}`);
      if (revision !== pickerRevision || requestQuery !== pickerQuery || requestKind !== pickerKind || requestMediaKind !== pickerMediaKind) return;
      pickerPayload = {
        assets: reset ? response.assets : [...(pickerPayload?.assets || []), ...response.assets],
        hasMore: response.hasMore,
        nextOffset: response.offset + response.assets.length
      };
      pickerOffset = pickerPayload.nextOffset;
      renderPickerAssets();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (revision === pickerRevision) pickerBusy = false;
      if (requestQuery !== pickerQuery || requestKind !== pickerKind || requestMediaKind !== pickerMediaKind) loadPickerAssets(true);
    }
  }

  function renderPickerAssets() {
    const dialog = root.querySelector('[data-notebook-media-picker]');
    if (!dialog || !pickerPayload) return;
    const results = dialog.querySelector('[data-picker-results]');
    const status = dialog.querySelector('[data-picker-status]');
    results.innerHTML = pickerPayload.assets.length ? pickerPayload.assets.map((asset, index) => {
      const kind = asset.media_kind;
      const image = kind === 'image';
      const preview = image
        ? `<img src="${attr(asset.url)}" alt="" loading="lazy">`
        : `<span class="notebook-picker-media-icon"><i class="fas ${kind === 'video' ? 'fa-film' : 'fa-music'}" aria-hidden="true"></i></span>`;
      return `<button type="button" class="notebook-picker-asset" data-picker-asset="${index}"><span class="notebook-picker-asset-preview">${preview}</span><span class="notebook-picker-asset-copy"><strong>${html(asset.original_name || '未命名资源')}</strong><small>${html(asset.folder_name || '本机文件')} · ${image ? (asset.sticker ? '表情包' : '图片') : kind === 'video' ? '视频' : '音频'}</small></span><i class="fas fa-plus" aria-hidden="true"></i></button>`;
    }).join('') : '<p class="notebook-picker-empty">没有找到可用的本机资源。</p>';
    status.textContent = `${pickerPayload.assets.length} 个资源${pickerPayload.hasMore ? '，还可以继续加载' : ''}`;
    const more = dialog.querySelector('[data-picker-more]');
    more.hidden = !pickerPayload.hasMore;
    results.querySelectorAll('[data-picker-asset]').forEach(button => button.addEventListener('click', () => {
      const asset = pickerPayload.assets[Number(button.dataset.pickerAsset)];
      if (!asset) return;
      editorBlocks.push(createMediaBlock(asset));
      dialog.close();
      renderEditor(null, { title: root.querySelector('[data-notebook-title]')?.value || '', body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup();
      scheduleAutosave();
      root.querySelector(`[data-notebook-block="${CSS.escape(editorBlocks.at(-1).id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
  }

  function bindEditorEvents() {
    editorCleanup?.();
    const cleanup = () => {
      document.removeEventListener('keydown', handleEditorKeydown, true);
      root.removeEventListener('click', enterEditMode);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      if (editorCleanup === cleanup) editorCleanup = null;
    };
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden' && editorDirty()) {
        persistLocalDraft(); flushSave().catch(() => {});
      }
    }
    function handlePageHide() {
      if (editorDirty()) { persistLocalDraft(); flushSave().catch(() => {}); }
      cleanup();
    }
    function handleEditorKeydown(event) {
      if (!isVisible()) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        flushSave().catch(error => toast(error.message, 'error'));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        const find = root.querySelector('[data-notebook-find]');
        find?.focus();
        find?.select();
      }
      if (event.target?.matches?.('[data-notebook-find]') && event.key === 'Enter') {
        event.preventDefault();
        goToSearchResult(event.shiftKey ? -1 : 1);
      }
    }
    editorCleanup = cleanup;
    const copyContent = async (readText, message) => {
      try {
        const text = await readText();
        if (!text) { toast('内容为空，暂无可复制文字。', 'error'); return; }
        await window.alleyDesktop.notebookCopy(text);
        toast(message);
      } catch { toast('复制未成，请选中文字后重试。', 'error'); }
    };
    const blockCopyText = async block => {
      if (block.type === 'text') return block.text;
      const url = await window.alleyDesktop.notebookMediaFileUrl(block.assetId);
      return [block.name || '本机资源', url].filter(Boolean).join('\n');
    };
    root.querySelector('[data-notebook-copy-all]')?.addEventListener('click', () => {
      const fields = getEditorFields();
      copyContent(async () => {
        const blocks = await Promise.all(decodeNotebookContent(fields.body).blocks.map(blockCopyText));
        return [fields.title, ...blocks].filter(Boolean).join('\n\n');
      }, '全文已复制，随处可粘贴。');
    });
    root.querySelectorAll('[data-block-copy]').forEach(button => button.addEventListener('click', () => {
      const block = syncEditorBlocks().blocks.find(item => item.id === button.dataset.blockCopy);
      if (block) copyContent(() => blockCopyText(block), block.type === 'text' ? '本段已复制，随处可粘贴。' : '本机链接已复制。');
    }));
    const title = root.querySelector('[data-notebook-title]');
    const textareas = [...root.querySelectorAll('[data-notebook-text-block]')];
    root.addEventListener('click', enterEditMode);
    document.addEventListener('keydown', handleEditorKeydown, true);
    root.querySelector('[data-notebook-back]')?.addEventListener('click', () => handleBack().catch(error => toast(error.message, 'error')));
    root.querySelector('[data-notebook-toggle-mode]')?.addEventListener('click', () => setEditorMode(editorMode === 'view' ? 'edit' : 'view'));
    root.querySelector('[data-notebook-save]')?.addEventListener('click', () => flushSave().catch(error => toast(error.message, 'error')));
    title?.addEventListener('input', () => {
      editorTitle = title.value;
      options.onTitle?.(editorTitle);
      updateEditorHelp();
      updateSearchResults();
      scheduleLocalBackup();
      scheduleAutosave();
    });
    textareas.forEach(textarea => textarea.addEventListener('input', () => {
      const lines = textarea.value.split('\n').length;
      textarea.rows = Math.max(2, Math.min(40, lines + 1));
      updateEditorHelp();
      updateSearchResults();
      scheduleLocalBackup();
      scheduleAutosave();
    }));
    root.querySelector('[data-notebook-find]')?.addEventListener('input', event => {
      searchQuery = event.target.value;
      searchResultIndex = 0;
      updateSearchResults();
    });
    root.querySelector('[data-notebook-search-prev]')?.addEventListener('click', () => goToSearchResult(-1));
    root.querySelector('[data-notebook-search-next]')?.addEventListener('click', () => goToSearchResult(1));
    root.querySelector('[data-notebook-font-size]')?.addEventListener('input', event => {
      settings.fontSize = Number(event.target.value);
      storeSettings('fontSize');
      textareas.forEach(textarea => { textarea.style.fontSize = `${settings.fontSize}px`; });
      root.querySelectorAll('[data-notebook-text-view]').forEach(node => { node.style.fontSize = `${settings.fontSize}px`; });
      root.querySelector('[data-notebook-font-output]').value = `${settings.fontSize}px`;
    });
    root.querySelector('[data-notebook-add-text]')?.addEventListener('click', () => {
      editorBlocks.push(createTextBlock());
      const titleValue = title?.value || '';
      renderEditor(null, { title: titleValue, body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup(); scheduleAutosave();
      root.querySelector(`[data-notebook-text-block="${CSS.escape(editorBlocks.at(-1).id)}"]`)?.focus();
    });
    root.querySelector('[data-notebook-open-media]')?.addEventListener('click', () => {
      const dialog = root.querySelector('[data-notebook-media-picker]');
      pickerKind = 'stickers'; pickerMediaKind = 'all'; pickerQuery = '';
      dialog.querySelector('[data-picker-search]').value = '';
      dialog.querySelector('[data-picker-kind]').value = 'all';
      dialog.querySelector('[data-picker-kind]').disabled = true;
      dialog.querySelectorAll('[data-picker-source]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.pickerSource === pickerKind)));
      dialog.querySelector('[data-picker-results]').innerHTML = '';
      dialog.showModal();
      loadPickerAssets(true);
    });
    root.querySelectorAll('[data-block-up], [data-block-down]').forEach(button => button.addEventListener('click', () => {
      const index = editorBlocks.findIndex(block => block.id === button.dataset.blockUp || block.id === button.dataset.blockDown);
      const nextIndex = index + (button.matches('[data-block-up]') ? -1 : 1);
      if (index < 0 || nextIndex < 0 || nextIndex >= editorBlocks.length) return;
      [editorBlocks[index], editorBlocks[nextIndex]] = [editorBlocks[nextIndex], editorBlocks[index]];
      renderEditor(null, { title: title?.value || '', body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup(); scheduleAutosave();
    }));
    root.querySelectorAll('[data-block-delete]').forEach(button => button.addEventListener('click', () => {
      editorBlocks = editorBlocks.filter(block => block.id !== button.dataset.blockDelete);
      if (!editorBlocks.length) editorBlocks = [createTextBlock()];
      renderEditor(null, { title: title?.value || '', body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup(); scheduleAutosave();
    }));
    root.querySelectorAll('[data-block-add-text]').forEach(button => button.addEventListener('click', () => {
      const index = editorBlocks.findIndex(block => block.id === button.dataset.blockAddText);
      const block = createTextBlock();
      editorBlocks.splice(index + 1, 0, block);
      renderEditor(null, { title: title?.value || '', body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup(); scheduleAutosave();
      root.querySelector(`[data-notebook-text-block="${CSS.escape(block.id)}"]`)?.focus();
    }));
    root.querySelectorAll('[data-notebook-presentation]').forEach(select => select.addEventListener('change', () => {
      const block = editorBlocks.find(item => item.id === select.dataset.notebookPresentation);
      if (!block) return;
      block.presentation = select.value;
      renderEditor(null, { title: title?.value || '', body: encodeNotebookContent({ blocks: editorBlocks }) });
      scheduleLocalBackup(); scheduleAutosave();
    }));
    root.querySelectorAll('[data-notebook-opacity]').forEach(input => input.addEventListener('input', () => {
      const block = editorBlocks.find(item => item.id === input.dataset.notebookOpacity);
      if (!block) return;
      block.opacity = Number(input.value);
      input.parentElement.querySelector('output').value = `${block.opacity}%`;
      applyPageMediaLayers();
      scheduleLocalBackup(); scheduleAutosave();
    }));
    root.querySelector('[data-picker-close]')?.addEventListener('click', () => root.querySelector('[data-notebook-media-picker]').close());
    root.querySelectorAll('[data-picker-source]').forEach(button => button.addEventListener('click', () => {
      pickerKind = button.dataset.pickerSource;
      pickerMediaKind = pickerKind === 'stickers' ? 'all' : pickerMediaKind;
      pickerOffset = 0; pickerPayload = null;
      root.querySelectorAll('[data-picker-source]').forEach(tab => tab.setAttribute('aria-selected', String(tab === button)));
      root.querySelector('[data-picker-kind]').disabled = pickerKind === 'stickers';
      loadPickerAssets(true);
    }));
    let pickerSearchTimer = 0;
    root.querySelector('[data-picker-search]')?.addEventListener('input', event => {
      clearTimeout(pickerSearchTimer);
      pickerQuery = event.target.value;
      pickerSearchTimer = setTimeout(() => loadPickerAssets(true), 260);
    });
    root.querySelector('[data-picker-kind]')?.addEventListener('change', event => {
      pickerMediaKind = event.target.value;
      loadPickerAssets(true);
    });
    root.querySelector('[data-picker-import]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await window.alleyDesktop.notebookImport(pickerKind);
        if (result.imported.length) {
          pickerQuery = '';
          pickerMediaKind = 'all';
          const dialog = root.querySelector('[data-notebook-media-picker]');
          dialog.querySelector('[data-picker-search]').value = '';
          dialog.querySelector('[data-picker-kind]').value = 'all';
          await loadPickerAssets(true);
        }
        if (result.rejected.length) {
          dialog.querySelector('[data-picker-status]').textContent = `有 ${result.rejected.length} 个文件未能导入，请检查格式和文件权限。`;
        }
      } catch (error) { dialog.querySelector('[data-picker-status]').textContent = error.message; }
      finally { button.disabled = false; }
    });
    root.querySelector('[data-picker-more]')?.addEventListener('click', () => loadPickerAssets());
    root.querySelector('[data-recovery-restore]')?.addEventListener('click', () => {
      const draft = recoveryDraft;
      if (!draft) return;
      const body = encodeNotebookContent(decodeNotebookContent(draft.body));
      recoveryDraft = null;
      renderEditor(null, { title: draft.title, body });
      scheduleLocalBackup(); scheduleAutosave();
      root.querySelector('[data-notebook-title]')?.focus();
    });
    root.querySelector('[data-recovery-discard]')?.addEventListener('click', () => {
      recoveryDraft = null; clearLocalDraft();
      options.onTitle?.(lastSaved.title);
      renderEditor(null, lastSaved);
    });
    root.querySelector('[data-conflict-server]')?.addEventListener('click', () => {
      if (!conflictNote || conflictLoadFailed) return;
      discardTimers(); activeNote = conflictNote; activeNoteId = conflictNote.id;
      editorBlocks = decodeNotebookContent(conflictNote.body || '').blocks;
      conflictNote.body = encodeNotebookContent({ blocks: editorBlocks });
      lastSaved = { title: conflictNote.title || '', body: conflictNote.body };
      conflictNote = null; recoveryDraft = null;
      clearLocalDraft();
      conflictLoadFailed = false;
      options.onTitle?.(lastSaved.title);
      renderEditor(null, lastSaved);
    });
    root.querySelector('[data-conflict-refresh]')?.addEventListener('click', async () => {
      try { conflictNote = await api(`/api/notebook/notes/${encodeURIComponent(activeNoteId)}`); conflictLoadFailed = false; renderEditor(recoveryDraft, getEditorFields()); }
      catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-conflict-local]')?.addEventListener('click', () => {
      if (!conflictNote || conflictLoadFailed) return;
      const localFields = getEditorFields();
      activeNote = conflictNote;
      editorBlocks = decodeNotebookContent(conflictNote.body || '').blocks;
      conflictNote.body = encodeNotebookContent({ blocks: editorBlocks });
      lastSaved = { title: conflictNote.title || '', body: conflictNote.body };
      conflictNote = null;
      recoveryDraft = null;
      conflictLoadFailed = false;
      renderEditor(null, localFields);
      persistLocalDraft();
      updateSaveState('正在保存本机版本…', 'saving');
      scheduleAutosave();
      flushSave().catch(error => toast(error.message, 'error'));
    });
    root.querySelector('[data-missing-recover]')?.addEventListener('click', async () => {
      const fields = getEditorFields();
      try {
        const note = await api('/api/notebook/notes', { method: 'POST', body: JSON.stringify({ groupId: null }) });
        activeNote = note;
        activeNoteId = note.id;
        options.onIdentity?.(note);
        lastSaved = { title: '', body: encodeNotebookContent({ blocks: [createTextBlock()] }) };
        editorBlocks = decodeNotebookContent(fields.body).blocks;
        missingNote = false;
        recoveryDraft = null;
        renderEditor(null, fields);
        scheduleLocalBackup(); scheduleAutosave();
      } catch (error) { toast(error.message, 'error'); }
    });
    root.querySelector('[data-missing-download]')?.addEventListener('click', async () => {
      const fields = getEditorFields();
      const text = [fields.title, notebookPlainText(decodeNotebookContent(fields.body))].filter(Boolean).join('\n\n');
      try {
        if (await window.alleyDesktop.notebookExportDraft(fields.title, text)) toast('草稿已另存。');
      } catch { toast('无法写入草稿文件，请检查目标文件夹。', 'error'); }
    });
    window.addEventListener('pagehide', handlePageHide, { once: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  const controller = {
    createNote,
    setMode: setEditorMode,
    backup() { persistLocalDraft(); },
    save: flushSave,
    pending() { return Boolean(activeNote && (editorDirty() || recoveryDraft || conflictNote || missingNote)); },
    async prepareClose() {
      await persistLocalDraft();
      if (recoveryDraft || conflictNote || missingNote) return false;
      await flushSave();
      return !this.pending();
    },
    dispose() {
      persistLocalDraft();
      disposed = true;
      discardTimers();
      editorCleanup?.();
    },
    updateNote(note) {
      if (disposed || !payload) return;
      const cached = getCachedNote(note.id);
      const text = notebookPlainText(decodeNotebookContent(note.body || ''));
      const summary = { ...note, excerpt: text.slice(0, 300), body_length: note.body?.length || 0 };
      if (cached) Object.assign(cached, summary);
      else payload.notes.unshift(summary);
      if (root.hidden) renderList();
      else {
        const card = root.querySelector(`[data-notebook-card="${CSS.escape(note.id)}"]`);
        if (card) {
          card.querySelector('.notebook-card-title').textContent = summary.title || '无标题';
          card.querySelector('.notebook-card-excerpt').textContent = excerpt(summary);
          const time = card.querySelector('time');
          time.dateTime = summary.updated_at; time.textContent = dateLabel(summary.updated_at);
        }
      }
    },
    async applyMetadata(note) {
      if (!activeNote || controller.pending()) return;
      if (note.revision === activeNote.revision && note.title === activeNote.title) return;
      const previous = lastSaved;
      const fresh = await api(`/api/notebook/notes/${encodeURIComponent(note.id)}`);
      if (disposed || controller.pending() || lastSaved !== previous) return;
      activeNote = fresh;
      lastSaved = { title: fresh.title || '', body: encodeNotebookContent(decodeNotebookContent(fresh.body || '')) };
      options.onTitle?.(lastSaved.title);
      renderEditor(null, lastSaved);
    },
    markMissing() {
      if (!activeNote || missingNote) return;
      persistLocalDraft();
      missingNote = true;
      deletedDraftNoteId = activeNoteId;
      renderEditor(null, getEditorFields());
    },
    reload: reloadList
  };
  if (options.initialNote) {
    await openNote(options.initialNote.id);
  } else {
    try {
      payload = await api('/api/notebook');
      Object.assign(settings, readSettings());
      if (disposed) return controller;
      options.onListChange?.(payload);
      renderList();
    } catch (error) {
      root.innerHTML = `<div class="notebook-error" role="alert"><p>${html(error.message)}</p><button type="button" class="copy-btn" data-notebook-reload>重新加载</button></div>`;
      root.querySelector('[data-notebook-reload]')?.addEventListener('click', () => reloadList().catch(error => toast(error.message, 'error')));
    }
  }
  return controller;
}
