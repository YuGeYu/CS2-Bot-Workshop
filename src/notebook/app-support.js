const desktop = window.alleyDesktop;
let localSettings = {};

export async function api(route, options = {}) {
  const result = await desktop.notebookRequest(route, options.method || 'GET', options.body ? JSON.parse(options.body) : {});
  if (!result.ok) throw Object.assign(new Error(result.message), { status: result.status });
  if (route === '/api/notebook' || route === '/api/notebook/settings') {
    localSettings = route.endsWith('/settings') ? result.data : result.data.settings;
  }
  return result.data;
}

export const readLocalSettings = () => localSettings;
export const saveLocalSettings = value => api('/api/notebook/settings', { method: 'PUT', body: JSON.stringify(value) });

export function escape(value) {
  return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

export const attr = escape;
export function toast(message, tone = 'info') {
  document.querySelector('#notebookPage')?.dispatchEvent(new CustomEvent('notebook-toast', { detail: { message, tone } }));
}

export function confirmNotebook(message) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'notebook-confirm';
    dialog.setAttribute('aria-label', '确认笔记操作');
    dialog.innerHTML = '<form method="dialog"><h2>确认操作</h2><p></p><div><button type="submit" value="cancel" autofocus>返回</button><button type="submit" value="confirm">确认删除</button></div></form>';
    dialog.querySelector('p').textContent = message;
    dialog.addEventListener('close', () => { dialog.remove(); resolve(dialog.returnValue === 'confirm'); }, { once:true });
    document.querySelector('#notebookPage').append(dialog);
    dialog.showModal();
  });
}
