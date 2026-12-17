export const NOTEBOOK_DOCUMENT_FORMAT = 'mmc-notebook-v2';
export const NOTEBOOK_MEDIA_KINDS = new Set(['image', 'video', 'audio']);
export const NOTEBOOK_IMAGE_PRESENTATIONS = new Set(['inline', 'overlay', 'background']);

export function createTextBlock(text = '') {
  return { id: createBlockId(), type: 'text', text: String(text) };
}

export function createMediaBlock(asset, { presentation = 'inline', opacity = 100 } = {}) {
  const mediaKind = String(asset?.media_kind || asset?.mediaKind || '');
  if (!NOTEBOOK_MEDIA_KINDS.has(mediaKind)) throw new Error('不支持这种资源类型。');
  return {
    id: createBlockId(),
    type: 'media',
    assetId: String(asset.asset_id || asset.assetId || asset.id || ''),
    mediaKind,
    presentation: mediaKind === 'image' && NOTEBOOK_IMAGE_PRESENTATIONS.has(presentation) ? presentation : 'inline',
    opacity: Math.max(10, Math.min(100, Number(opacity) || 80)),
    name: String(asset.original_name || asset.name || '').slice(0, 200),
    sticker: Boolean(asset.sticker)
  };
}

export function normalizeNotebookDocument(value) {
  if (!value || !Array.isArray(value.blocks)) throw new Error('笔记内容格式无效。');
  if (value.blocks.length > 400) throw new Error('一篇笔记最多包含 400 个文字或媒体区块。');
  const blocks = value.blocks.map(block => {
    if (!block || typeof block !== 'object') throw new Error('笔记区块格式无效。');
    const id = String(block.id || createBlockId());
    if (block.type === 'text') {
      const text = String(block.text ?? '');
      if (text.length > 200000) throw new Error('单个文字区块不能超过 200000 个字符。');
      return { id, type: 'text', text };
    }
    if (block.type === 'media') {
      const mediaKind = String(block.mediaKind || '');
      const assetId = String(block.assetId || '');
      if (!NOTEBOOK_MEDIA_KINDS.has(mediaKind) || !/^[A-Za-z0-9_-]{1,100}$/.test(assetId)) throw new Error('笔记中的媒体资源无效。');
      const presentation = mediaKind === 'image' && NOTEBOOK_IMAGE_PRESENTATIONS.has(block.presentation) ? block.presentation : 'inline';
      const opacity = Math.max(10, Math.min(100, Number(block.opacity) || 80));
      return {
        id,
        type: 'media',
        assetId,
        mediaKind,
        presentation,
        opacity,
        name: String(block.name || '').slice(0, 200),
        sticker: Boolean(block.sticker)
      };
    }
    throw new Error('笔记区块类型无效。');
  });
  if (!blocks.length) blocks.push(createTextBlock());
  return { format: NOTEBOOK_DOCUMENT_FORMAT, blocks };
}

export function decodeNotebookContent(content) {
  const raw = String(content ?? '');
  let document;
  try {
    document = JSON.parse(raw);
  } catch {}
  if (document?.format === NOTEBOOK_DOCUMENT_FORMAT) return normalizeNotebookDocument(document);
  return { format: NOTEBOOK_DOCUMENT_FORMAT, blocks: [createTextBlock(raw)] };
}

export function encodeNotebookContent(document) {
  return JSON.stringify(normalizeNotebookDocument(document));
}

export function notebookPlainText(document) {
  return normalizeNotebookDocument(document).blocks
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .filter(Boolean)
    .join('\n');
}

function createBlockId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `block-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
