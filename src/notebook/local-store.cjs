const fs = require('node:fs');
const files = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { Readable } = require('node:stream');

const formats = {
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp',
  '.gif':'image/gif', '.avif':'image/avif', '.bmp':'image/bmp', '.ico':'image/x-icon',
  '.mp4':'video/mp4', '.m4v':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime',
  '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.wav':'audio/wav', '.ogg':'audio/ogg',
  '.opus':'audio/ogg', '.flac':'audio/flac', '.aac':'audio/aac',
};
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const now = () => new Date().toISOString();
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function createNotebookStore(directory) {
  let database;
  const mediaDirectory = path.join(directory, 'media');
  const open = () => {
    if (database) return database;
    fs.mkdirSync(mediaDirectory, { recursive: true });
    const { DatabaseSync } = require('node:sqlite');
    const connection = new DatabaseSync(path.join(directory, 'notebook.sqlite'));
    try {
      connection.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;
        CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, preview_text TEXT NOT NULL, group_id TEXT, is_pinned INTEGER NOT NULL, revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, original_name TEXT NOT NULL, folder_name TEXT NOT NULL, mime_type TEXT NOT NULL, media_kind TEXT NOT NULL, sticker INTEGER NOT NULL, extension TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS notes_group ON notes(group_id);
        CREATE INDEX IF NOT EXISTS assets_sticker ON assets(sticker, created_at);`);
      database = connection;
      return database;
    } catch (error) {
      connection.close();
      throw error;
    }
  };
  const statement = sql => open().prepare(sql);
  const get = (sql, ...args) => statement(sql).get(...args);
  const all = (sql, ...args) => statement(sql).all(...args);
  const run = (sql, ...args) => statement(sql).run(...args);
  const transaction = action => {
    const db = open();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const note = id => get('SELECT id,title,body,group_id,is_pinned,revision,created_at,updated_at FROM notes WHERE id=?', id)
    || fail(404, '找不到这篇笔记。');
  const group = id => get('SELECT * FROM groups WHERE id=?', id) || fail(404, '找不到这个笔记分组。');
  const groupId = id => id == null || id === '' ? null : group(String(id)).id;
  const title = value => {
    const name = String(value ?? '').trim();
    if (name.length > 200) fail(400, '笔记标题不能超过 200 个字符。');
    return name;
  };
  const pinned = value => {
    if (![true, false, 0, 1].includes(value)) fail(400, '置顶状态无效。');
    return Number(value);
  };
  const asset = id => get('SELECT * FROM assets WHERE id=?', id);
  const mediaPath = item => path.join(mediaDirectory, item.id + item.extension);

  function content(value, preserveDraft = false) {
    const input = String(value ?? '');
    if (input.length > 200000) fail(400, '笔记正文不能超过 200000 个字符。');
    let document;
    try { document = JSON.parse(input); }
    catch { return { body: input, excerpt: input.replace(/\s+/g, ' ').trim().slice(0, 240) }; }
    if (document?.format !== 'mmc-notebook-v2' || !Array.isArray(document.blocks) || !document.blocks.length || document.blocks.length > 400) {
      fail(400, '笔记内容结构无效。');
    }
    const textParts = [];
    const seen = new Set();
    const blocks = document.blocks.map(block => {
      if (!block || typeof block.id !== 'string' || !idPattern.test(block.id) || seen.has(block.id)) fail(400, '笔记区块编号无效。');
      seen.add(block.id);
      if (block.type === 'text') {
        const text = String(block.text ?? '');
        textParts.push(text);
        return { id: block.id, type: 'text', text };
      }
      if (block.type !== 'media' || typeof block.assetId !== 'string' || !idPattern.test(block.assetId)) fail(400, '笔记媒体编号无效。');
      const item = asset(block.assetId);
      if ((!item || item.media_kind !== block.mediaKind) && !preserveDraft) fail(400, '找不到这份本机媒体，请重新导入后保存。');
      const image = block.mediaKind === 'image';
      if (image && (!['inline','overlay','background'].includes(block.presentation) || !Number.isInteger(block.opacity) || block.opacity < 10 || block.opacity > 100)) {
        fail(400, '图片显示或透明度设置无效。');
      }
      return { id: block.id, type: 'media', assetId: block.assetId, mediaKind: block.mediaKind,
        presentation: image ? block.presentation : 'inline', opacity: image ? block.opacity : 100,
        name: item?.original_name || String(block.name ?? '').slice(0, 200), sticker: Boolean(item?.sticker ?? block.sticker) };
    });
    return { body: JSON.stringify({ format: document.format, blocks }), excerpt: textParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 240) };
  }

  function createGroup(value) {
    const name = String(value ?? '').trim();
    if (!name || name.length > 60) fail(400, '分组名称需要在 1 到 60 个字符之间。');
    const count = get('SELECT count(*) AS count FROM groups').count;
    if (count >= 100) fail(400, '本机最多创建 100 个笔记分组。');
    const id = randomUUID();
    const stamp = now();
    run('INSERT INTO groups VALUES (?,?,?,?,?)', id, name, count, stamp, stamp);
    return { ...group(id), note_count: 0 };
  }

  function editNote(method, id, value) {
    const previous = note(id);
    if (!Number.isSafeInteger(value.revision) || value.revision < 1) fail(400, '笔记版本无效，请重新打开后再保存。');
    if (previous.revision !== value.revision) fail(409, '笔记已在其他位置更新，请先处理版本冲突。');
    const name = title(value.title);
    const stamp = now();
    if (method === 'PATCH') {
      run('UPDATE notes SET title=?,group_id=?,is_pinned=?,revision=revision+1,updated_at=? WHERE id=?',
        name, groupId(value.groupId), pinned(value.isPinned), stamp, id);
    } else {
      const normalized = content(value.body);
      run('UPDATE notes SET title=?,body=?,preview_text=?,revision=revision+1,updated_at=? WHERE id=?',
        name, normalized.body, normalized.excerpt, stamp, id);
    }
    return note(id);
  }

  function bulk(value) {
    if (!Array.isArray(value.ids) || value.ids.length < 1 || value.ids.length > 200 || value.ids.some(id => typeof id !== 'string' || !idPattern.test(id))) {
      fail(400, '请选择 1 到 200 篇笔记。');
    }
    const ids = [...new Set(value.ids)];
    const where = ' WHERE id IN (' + ids.map(() => '?').join(',') + ')';
    if (value.action === 'delete') return { count: run('DELETE FROM notes' + where, ...ids).changes };
    if (value.action === 'pin') return { count: run('UPDATE notes SET is_pinned=?,revision=revision+1,updated_at=?' + where, pinned(value.isPinned), now(), ...ids).changes };
    if (value.action !== 'group') fail(400, '无效的批量操作。');
    const id = typeof value.createGroupName === 'string' && value.createGroupName.trim() ? createGroup(value.createGroupName).id : groupId(value.groupId);
    return { groupId: id, count: run('UPDATE notes SET group_id=?,revision=revision+1,updated_at=?' + where, id, now(), ...ids).changes };
  }

  function listMedia(stickers, params) {
    const query = String(params.get('q') || '').trim().slice(0,60);
    const kind = stickers ? 'image' : (params.get('kind') || 'all');
    if (!['all','image','video','audio'].includes(kind)) fail(400, '媒体类型无效。');
    const limit = Math.max(1, Math.min(40, parseInt(params.get('limit'),10) || 24));
    const offset = Math.max(0, Math.min(100000, parseInt(params.get('offset'),10) || 0));
    const results = all(`SELECT * FROM assets WHERE sticker=? AND (?='all' OR media_kind=?)
      AND (instr(lower(original_name),lower(?))>0 OR instr(lower(folder_name),lower(?))>0)
      ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`, Number(stickers), kind, kind, query, query, limit + 1, offset);
    return { assets: results.slice(0, limit).map(item => ({ ...item, url: '/notebook-media/' + item.id })), limit, offset, hasMore: results.length > limit };
  }

  function request(route, method = 'GET', value = {}) {
    const url = new URL(route, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid') fail(404, '找不到本机笔记操作。');
    const pathname = url.pathname;
    const item = /^\/api\/notebook\/(notes|groups|drafts)\/([a-zA-Z0-9_-]{1,100})$/.exec(pathname);
    if (method === 'GET') {
      if (pathname === '/api/notebook') return {
        groups: all('SELECT g.*,count(n.id) AS note_count FROM groups g LEFT JOIN notes n ON n.group_id=g.id GROUP BY g.id ORDER BY g.sort_order,g.created_at,g.id'),
        notes: all('SELECT n.id,n.title,n.preview_text AS excerpt,length(n.body) AS body_length,n.group_id,n.is_pinned,n.revision,n.created_at,n.updated_at,g.name AS group_name FROM notes n LEFT JOIN groups g ON g.id=n.group_id'),
        settings: JSON.parse(get('SELECT value FROM preferences WHERE id=1')?.value || '{}'),
      };
      if (pathname === '/api/notebook/media' || pathname === '/api/notebook/stickers') return listMedia(pathname.endsWith('/stickers'), url.searchParams);
      if (item?.[1] === 'notes') return note(item[2]);
      if (item?.[1] === 'drafts') return JSON.parse(get('SELECT value FROM drafts WHERE id=?', item[2])?.value || 'null');
    }
    return transaction(() => {
      if (method === 'POST' && pathname === '/api/notebook/bulk') return bulk(value);
      if (method === 'POST' && pathname === '/api/notebook/groups') return createGroup(value.name);
      if (method === 'POST' && pathname === '/api/notebook/notes') {
        if (get('SELECT count(*) AS count FROM notes').count >= 10000) fail(400, '本机最多保存 10000 篇笔记。');
        const id = randomUUID();
        const stamp = now();
        run('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?)', id, '', '', '', groupId(value.groupId), 0, 1, stamp, stamp);
        return note(id);
      }
      if (method === 'PUT' && pathname === '/api/notebook/settings') {
        value = { ...JSON.parse(get('SELECT value FROM preferences WHERE id=1')?.value || '{}'), ...value };
        const settings = { view: value.view === 'list' ? 'list' : 'grid',
          sort: ['updated','created-desc','created-asc','title'].includes(value.sort) ? value.sort : 'updated',
          fontSize: Math.max(14, Math.min(28, Number(value.fontSize) || 18)) };
        run('INSERT OR REPLACE INTO preferences VALUES (1,?)', JSON.stringify(settings));
        return settings;
      }
      if (item?.[1] === 'notes') {
        if (method === 'PUT' || method === 'PATCH') return editNote(method, item[2], value);
        if (method === 'DELETE') {
          note(item[2]);
          run('DELETE FROM notes WHERE id=?', item[2]);
          return { ok: true };
        }
      }
      if (item?.[1] === 'groups') {
        const id = group(item[2]).id;
        if (method === 'PATCH') {
          const name = String(value.name ?? '').trim();
          if (!name || name.length > 60) fail(400, '分组名称需要在 1 到 60 个字符之间。');
          run('UPDATE groups SET name=?,updated_at=? WHERE id=?', name, now(), id);
          return { id, name };
        }
        if (method === 'DELETE') {
          run('UPDATE notes SET group_id=NULL,revision=revision+1,updated_at=? WHERE group_id=?', now(), id);
          run('DELETE FROM groups WHERE id=?', id);
          return { ok: true };
        }
      }
      if (item?.[1] === 'drafts') {
        if (method === 'PUT') {
          const draft = { title: title(value.title), body: content(value.body,true).body, baseRevision: Number(value.baseRevision), savedAt: Date.now() };
          run('INSERT OR REPLACE INTO drafts VALUES (?,?)', item[2], JSON.stringify(draft));
          return { ok: true };
        }
        if (method === 'DELETE') { run('DELETE FROM drafts WHERE id=?', item[2]); return { ok: true }; }
      }
      fail(404, '找不到本机笔记操作。');
    });
  }

  async function importMedia(paths, sticker) {
    open();
    const imported = [];
    const rejected = [];
    for (const source of paths) {
      const name = path.basename(source).slice(0, 200);
      const extension = path.extname(source).toLowerCase();
      const mime = formats[extension];
      if (!mime || (sticker && !mime.startsWith('image/'))) { rejected.push(name); continue; }
      const id = randomUUID();
      const destination = mediaPath({ id, extension });
      try {
        const stat = await files.stat(source);
        if (!stat.isFile() || !stat.size) throw new Error('Empty file');
        await files.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
        run('INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)', id, name, path.basename(path.dirname(source)), mime, mime.split('/')[0], Number(sticker), extension, now());
        imported.push(id);
      } catch {
        await files.rm(destination, { force: true }).catch(() => {});
        rejected.push(name);
      }
    }
    return { imported, rejected };
  }

  async function serveMedia(id, request) {
    if (!idPattern.test(id) || !['GET','HEAD'].includes(request.method)) return new Response(null, { status: 404 });
    const item = asset(id);
    if (!item) return new Response(null, { status: 404 });
    const file = mediaPath(item);
    const stat = await files.stat(file).catch(() => null);
    if (!stat?.isFile() || !stat.size) return new Response(null, { status: 404 });
    const size = stat.size;
    const headers = { 'Content-Type': item.mime_type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox" };
    let start = 0;
    let end = size - 1;
    const range = request.headers.get('range');
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match?.[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else if (match?.[2]) start = Math.max(0, size - Number(match[2]));
      else start = size;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
        return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = String(end - start + 1);
    const body = request.method === 'HEAD' ? null : Readable.toWeb(fs.createReadStream(file, { start, end }));
    return new Response(body, { status: range ? 206 : 200, headers });
  }

  return { request, importMedia, serveMedia,
    fileUrl(id) { const item = typeof id === 'string' && idPattern.test(id) && asset(id); return item ? pathToFileURL(mediaPath(item)).href : ''; }
  };
}

module.exports = { createNotebookStore, formats };
