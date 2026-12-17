const surfaces = {
  panel: [
    '.auth-content', '.envelope-home-heading', '.management-list-panel', '.notebook-workspace-panel', '.notebook-sidebar', '.detail-card', '.comments-panel',
    '.settings-card', '.profile-heading', '.profile-editor', '.profile-custom',
    '.netdisk-input-card', '.netdisk-results-card', '.netdisk-notes', '.player-community',
    '.player-editor', '.management-detail', '.management-card', '.management-panel',
    '.management-release-panel', '.bili-hero', '.bili-manage', '.xcm-hero', '.xcm-manage',
    '.xc-card', '.bili-card', '#notebook-panel-list > .notebook', '.notebook-editor',
  ].join(','),
  card: [
    '.home-envelope', '.app-update-card', '.account-settings-card', '.map-rotation-pool', '.map-rotation-available', '.management-info-section', '.history-preview', '.feature-card', '.hero-feature-card', '.web-bookmark-card',
    '.player-card', '.history-card', '.demo-detail-card', '.account-card', '.community-links-card',
    '.bili-feature-grid article', '.xcm-feature-grid article', '.app-update-banner',
    '.privacy-tools-card', '.we-card', '.auth-resume-status', '.notebook-card',
  ].join(','),
  inset: [
    '.demo-step', '.netdisk-result-list > li', '.comment-item', '.comment-reply-context',
    '.management-log', '.management-user', '.management-account', '.management-status-grid > div',
    '.detail-inline-note', '.detail-progress-note', '.cs2-download-note', '.cs2-uninstall-section',
    '.map-rotation-command-note', '.map-rotation-next', '.we-section', '.notebook-group',
    '.head-stats', '.history-empty', '.empty-results', '.map-rotation-order', '.all-tabs-row', '.download-row', '.map-rotation-map-row', '.map-rotation-available-row',
    '.detail-meta-grid > div', '.player-notice', '.management-ip-notice', '.auth-offline-entry',
  ].join(','),
  dialog: [
    'dialog', '.all-tabs-dialog', '.account-popover', '.notebook-dialog', '.downloads-dialog', '.credentials-dialog', '.site-warning-dialog',
    '.community-prompt-dialog', '.cs2-modal', '.website-modal', '#webExtensionsDialog',
  ].join(','),
  bar: '.topbar,.address-toolbar,.store-toolbar,.auth-window-bar,.management-toolbar,.player-toolbar,.site-toolbar,.notebook-workspace-bar,.notebook-commandbar,.notebook-topbar,.notebook-editor-bar,.settings-footer',
  lens: '.address-location,.home-search-field,.detail-meta-grid,.map-rotation-pool-heading',
  control: [
    '.browser-tab', '.browser-tab-pinned', '.browser-tab-add', '.browser-tabs-overview-button',
    '.catalog-tab', '.auth-mode-switch', '.home-search-submit', '.home-search-option',
    '.scene-home-action', '.mode-switch-button',
  ].join(','),
};
const surfaceSelector = Object.values(surfaces).join(',');

// One batched selector per inserted subtree. No layout reads, pointer or scroll handlers.
function apply(el) {
  for (const [name,selector] of groups) {
    if (!el.matches(selector)) continue;
    if (el.dataset.liquidSurface !== name) el.dataset.liquidSurface = name;
    return;
  }
}
const groups = Object.entries(surfaces);
document.querySelectorAll(surfaceSelector).forEach(apply);
new MutationObserver(records => {
  const roots = new Set();
  for (const {addedNodes} of records) for (const el of addedNodes) {
    if (el.nodeType === 1 && el.isConnected && el.namespaceURI === 'http://www.w3.org/1999/xhtml') roots.add(el);
  }
  outer: for (const el of roots) {
    for (let p = el.parentElement; p; p = p.parentElement) if (roots.has(p)) continue outer;
    if (el.matches(surfaceSelector)) apply(el);
    if (el.childElementCount) el.querySelectorAll(surfaceSelector).forEach(apply);
  }
}).observe(document.body, { childList:true, subtree:true });
