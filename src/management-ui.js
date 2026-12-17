import { mountReleasePanel } from './release-management-ui.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const roleName = role => ({root:'工坊主理人',admin:'管理员',player:'普通用户'}[role] || '普通用户');
const time = value => value ? new Date(value * 1000).toLocaleString('zh-CN') : '暂无记录';
let page, generation = 0;

export function closeManagement() {
  generation++;
  page?.remove();
  page = null;
}

export async function openManagement(desktop, confirm, back) {
  closeManagement();
  const current = generation;
  page = document.createElement('section');
  page.className = 'management-page';
  page.innerHTML = `<header class="management-heading"><div><span class="management-eyebrow">CS2 BOT WORKSHOP · COMMUNITY</span><h1>工坊后台</h1><p>玩家资料一眼明，账号管理一步成。</p></div><button data-back>返回工坊</button></header><section class="management-controls" aria-label="玩家管理工具"><form class="management-search"><label><span>查找账号</span><input name="search" maxlength="60" placeholder="输入账号名称"></label><button type="submit">查找</button><button type="button" data-clear-search>清空</button></form><label class="management-filter">用户身份<select data-role-filter><option value="all">全部身份</option><option value="player">普通用户</option><option value="admin">管理员</option></select></label><label class="management-filter">账号状态<select data-status-filter><option value="all">全部状态</option><option value="active">正常使用</option><option value="muted">禁言中</option><option value="disabled">已停用</option></select></label><div class="management-toolbar"><button data-refresh>刷新列表</button><button data-view="accounts" aria-pressed="true">玩家账号</button><button data-view="ips" aria-pressed="false" hidden>注册来源</button><button data-audit hidden>操作记录</button></div></section><p class="management-feedback" role="status" aria-live="polite" aria-atomic="true">正在核验后台权限…</p><div class="management-layout"><section class="management-list-panel" aria-label="玩家列表"><div class="management-list-heading"><h2>玩家名单</h2><span data-list-count></span></div><section class="management-users"></section><button data-more hidden>继续载入</button></section><section class="management-detail" aria-label="玩家详情"><div class="management-empty"><strong>从左侧选择一位玩家</strong><p>查看账号状态，再按需进行管理。</p></div></section></div>`;
  document.querySelector('#settingsPage').parentElement.append(page);
  const host = page, find = selector => host.querySelector(selector);
  let users = [], groups = [], after = '', query = '', roleFilter = 'all', statusFilter = 'all';
  let actor, selected = '', selectedIp = '', view = 'accounts', busy = false, requestId = 0;
  const feedback = text => { if (current === generation) find('.management-feedback').textContent = text; };
  const valid = () => current === generation;
  find('[data-back]').onclick = back;

  const releaseButton = document.createElement('button');
  releaseButton.type = 'button';
  releaseButton.textContent = '版本发布';
  releaseButton.dataset.releaseEntry = '';
  releaseButton.hidden = true;
  releaseButton.setAttribute('aria-expanded', 'false');
  find('[data-audit]').after(releaseButton);
  const releases = document.createElement('section');
  releases.className = 'management-release-panel';
  releases.hidden = true;
  releases.id = 'managementReleasePanel';
  releaseButton.setAttribute('aria-controls', releases.id);
  find('.management-feedback').before(releases);
  const toggleRelease = open => {
    releases.hidden = !open;
    releaseButton.setAttribute('aria-expanded', String(open));
    if (open) mountReleasePanel(releases, desktop, confirm, () => valid() && !releases.hidden && actor?.role === 'root');
    else releases.replaceChildren();
  };
  releaseButton.onclick = () => { if (actor?.role === 'root') toggleRelease(releases.hidden); };

  function details(user) {
    selected = user.username;
    const root = actor.role === 'root';
    const ordinary = user.role === 'player';
    const protectedUser = user.role === 'root';
    const muted = user.mutedUntil > Date.now() / 1000;
    find('.management-detail').innerHTML = `<header class="management-profile-head"><div><span class="management-badge">${roleName(user.role)}</span><h2>${escape(user.profile.displayName || user.username)}</h2><p class="management-account">${escape(user.username)}</p></div><button type="button" data-copy-account>复制账号</button></header><div class="management-status-grid"><div><span>账号状态</span><strong class="${user.disabled ? 'is-danger' : 'is-good'}">${user.disabled ? '已停用' : '正常'}</strong></div><div><span>发言状态</span><strong class="${muted ? 'is-warning' : 'is-good'}">${muted ? '禁言中' : '可正常发言'}</strong></div><div><span>留言与回复</span><strong>${user.commentsCount}</strong></div><div><span>有效登录</span><strong>${user.activeSessions}</strong></div></div><section class="management-info-section"><h3>账号动态</h3><dl>${[['注册时间',time(user.createdAt)],['最近登录',time(user.lastLoginAt)],['最近活动',time(user.lastSeenAt)],['禁言到期',muted ? time(user.mutedUntil) : '当前未禁言'],['禁言原因',user.muteReason || '未填写'],['下次发言时间',user.role === 'root' ? '不限频次' : time(user.nextCommentAt)],['资料更新时间',time(user.profileUpdatedAt)]].map(([key,value]) => `<div><dt>${key}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl></section><details class="management-profile-data"><summary>查看公开页面与样式资料</summary><pre>${escape(JSON.stringify(user.profile,null,2))}</pre></details>${protectedUser ? '<p class="management-protected-note">主理人账号已受保护。</p>' : `<form class="management-editor">${(ordinary || root) ? `<fieldset><legend>发言管理</legend><p>禁言后暂停留言，解除后恢复发言。</p><div class="management-action-row"><label>禁言时长<div class="management-duration"><input name="duration" type="number" min="1" max="43200" value="10"><select name="unit" aria-label="时长单位"><option value="1">分钟</option><option value="60">小时</option><option value="1440">天</option></select></div></label><div class="management-presets" aria-label="常用禁言时长"><button type="button" data-duration="10" data-unit="1">10 分钟</button><button type="button" data-duration="1" data-unit="60">1 小时</button><button type="button" data-duration="1" data-unit="1440">1 天</button></div></div><label>禁言原因<input name="reason" maxlength="200" placeholder="说明处理原因，便于后续查看"></label><div class="management-action-row"><button type="button" data-action="mute">确认禁言</button><button type="button" data-action="unmute">解除禁言</button></div></fieldset>` : ''}${root ? `<fieldset><legend>身份与资料</legend><div class="management-form-grid"><label>用户身份<select name="role"><option value="player" ${ordinary ? 'selected' : ''}>普通用户</option><option value="admin" ${!ordinary ? 'selected' : ''}>管理员</option></select></label><label>展示名称<input name="displayName" maxlength="60" value="${escape(user.profile.displayName || '')}"></label></div><label>个人简介<textarea name="bio" maxlength="500">${escape(user.profile.bio || '')}</textarea></label><div class="management-action-row"><button type="button" data-action="role">保存身份</button><button type="button" data-action="profile">保存公开资料</button><button type="button" data-action="status">${user.disabled ? '恢复账户' : '停用账户'}</button><button type="button" data-action="sessions">撤销所有登录</button></div></fieldset>` : ''}${ordinary ? '<details class="management-danger"><summary>删除普通账号</summary><p>删除后该账号与资料不可恢复，原发言标记为已删除，其他用户回复仍会保留。</p><label>输入完整账号确认<input name="confirmUsername" autocomplete="off" placeholder="输入待删除账号"></label><button type="button" data-action="delete">确认删除账号</button></details>' : ''}</form>`}`;

    if (root) {
      const ipRow = document.createElement('div');
      ipRow.innerHTML = `<dt>注册 IP</dt><dd>${escape(user.signupIp || '该账号没有可用的注册 IP 记录')}</dd>`;
      find('.management-detail dl').append(ipRow);
    }
    const form = find('.management-editor');
    form?.addEventListener('submit', event => event.preventDefault());
    find('[data-copy-account]').onclick = async () => {
      try { await desktop.copyText(user.username); feedback(`账号 ${user.username} 已复制。`); }
      catch (cause) { feedback(cause?.message || '复制失败，请手动选择账号。'); }
    };
    for (const preset of host.querySelectorAll('[data-duration]')) preset.onclick = () => {
      form.elements.duration.value = preset.dataset.duration;
      form.elements.unit.value = preset.dataset.unit;
    };
    for (const button of host.querySelectorAll('[data-action]')) button.onclick = async () => {
      if (busy) return;
      const data = new FormData(form);
      const action = button.dataset.action;
      const payload = {action, username:user.username};
      if (action === 'mute') {
        payload.minutes = Number(data.get('duration')) * Number(data.get('unit'));
        payload.reason = data.get('reason');
        if (!Number.isInteger(payload.minutes) || payload.minutes < 1 || payload.minutes > 43200) return feedback('请填写 1 分钟至 30 天的禁言时长。');
      }
      if (action === 'unmute') { payload.action = 'mute'; payload.minutes = 0; }
      if (action === 'role') payload.role = data.get('role');
      if (action === 'status') payload.disabled = !user.disabled;
      if (action === 'profile') { payload.displayName = data.get('displayName'); payload.bio = data.get('bio'); }
      if (action === 'delete') {
        payload.confirmUsername = data.get('confirmUsername');
        if (payload.confirmUsername !== user.username) return feedback('请输入待删除用户的完整账号。');
      }
      busy = true;
      for (const control of form.querySelectorAll('button')) control.disabled = true;
      try {
        if (['delete','role','status','sessions'].includes(action) && !await confirm(button.textContent, `操作对象：${user.username}。${action === 'delete' ? '删除后无法恢复，请确认。' : '确认应用本次更改？'}`, [{label:'取消',value:false},{label:'确认操作',value:true,danger:action === 'delete'}])) return;
        if (!valid()) return;
        await desktop.management(payload);
        if (!valid()) return;
        await list();
        feedback('更改已保存，列表已刷新。');
      } catch (cause) { feedback(cause.message || '操作失败，请刷新后再试。'); }
      finally { busy = false; if (valid()) for (const control of host.querySelectorAll('[data-action]')) control.disabled = false; }
    };
  }

  function ipDetails(group) {
    selectedIp = group.ip;
    selected = '';
    find('.management-detail').innerHTML = `<span class="management-badge">注册来源</span><h2>${escape(group.ip)}</h2><p>共 ${group.accountCount} 个账号，注册时间 ${time(group.firstRegisteredAt)} 至 ${time(group.lastRegisteredAt)}。</p><dl><div><dt>IP 地址</dt><dd>${escape(group.ip)}</dd></div><div><dt>账号数量</dt><dd>${group.accountCount}</dd></div></dl><h3>关联账号</h3><ul class="management-ip-accounts">${group.accounts.map(account => `<li><strong>${escape(account.username)}</strong><span>${time(account.createdAt)}</span></li>`).join('')}</ul>`;
  }

  async function list(more = false) {
    const id = ++requestId;
    feedback('正在读取用户状态…');
    try {
      const result = await desktop.management({action:view === 'ips' ? 'signup-ips' : 'list',q:query,role:roleFilter,status:statusFilter,after:more ? after : ''});
      if (!valid() || id !== requestId) return;
      actor = result.actor;
      after = result.nextAfter;
      find('[data-audit]').hidden = actor.role !== 'root';
      find('[data-more]').hidden = !after;
      find('[data-view="ips"]').hidden = actor.role !== 'root';
      find('[data-role-filter]').hidden = actor.role !== 'root';
      find('[data-role-filter]').closest('.management-filter').hidden = actor.role !== 'root' || view === 'ips';
      find('[data-status-filter]').closest('.management-filter').hidden = view === 'ips';
      find('.management-search label span').textContent = view === 'ips' ? '查找 IP 或账号' : '查找账号';
      find('.management-search input').placeholder = view === 'ips' ? '输入 IP 或账号名称' : '输入账号名称';
      releaseButton.hidden = actor.role !== 'root';
      if (releaseButton.hidden && !releases.hidden) toggleRelease(false);
      for (const button of host.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
      if (view === 'ips') {
        groups = more ? [...groups, ...result.groups] : result.groups;
        find('[data-list-count]').textContent = `已载入 ${groups.length} / ${result.total} 组`;
        find('.management-users').innerHTML = `<p class="management-ip-notice">${result.untrackedAccounts ? `${result.untrackedAccounts} 个历史账号没有注册 IP 记录。` : '所有可统计的普通账号均有注册 IP 记录。'} 仅显示已记录的注册来源。</p>${groups.map(group => `<button class="management-user" data-ip="${escape(group.ip)}"><span><strong>${escape(group.ip)}</strong><small>${group.accountCount} 个账号 · ${group.accounts.map(account => escape(account.username)).join('、')}</small></span></button>`).join('') || '<p>没有找到符合条件的注册来源。</p>'}`;
        for (const button of host.querySelectorAll('[data-ip]')) button.onclick = () => ipDetails(groups.find(group => group.ip === button.dataset.ip));
        const chosen = groups.find(group => group.ip === selectedIp);
        if (chosen) ipDetails(chosen);
        else { selectedIp = ''; find('.management-detail').innerHTML = '<div class="management-empty"><strong>选择一组注册来源</strong><p>查看关联账号与注册时间。</p></div>'; }
        feedback(`工坊主理人 · 共 ${result.total} 组已记录来源，已载入 ${groups.length} 组`);
      } else {
        users = more ? [...users, ...result.users] : result.users;
        find('[data-list-count]').textContent = `已载入 ${users.length} / ${result.total} 位`;
        find('.management-users').innerHTML = users.map(user => `<button class="management-user" data-user="${escape(user.username)}" aria-current="${user.username === selected ? 'true' : 'false'}"><span><strong>${escape(user.profile.displayName || user.username)}</strong><small>${escape(user.username)}</small></span><span class="management-user-status"><span>${roleName(user.role)}</span>${user.disabled ? '<span class="status-danger">已停用</span>' : user.mutedUntil > result.serverNow ? '<span class="status-warning">禁言中</span>' : '<span class="status-good">正常</span>'}</span></button>`).join('') || '<p class="management-empty-list">没有找到符合条件的玩家。</p>';
        for (const button of host.querySelectorAll('[data-user]')) button.onclick = () => {
          for (const item of host.querySelectorAll('[data-user]')) item.setAttribute('aria-current', String(item === button));
          details(users.find(user => user.username === button.dataset.user));
        };
        const chosen = users.find(user => user.username === selected);
        if (chosen) details(chosen);
        else { selected = ''; find('.management-detail').innerHTML = '<div class="management-empty"><strong>从左侧选择一位玩家</strong><p>查看账号状态，再按需进行管理。</p></div>'; }
        feedback(`${roleName(actor.role)} ${actor.username} · 当前筛选 ${result.total} 位${actor.role === 'admin' ? '普通' : ''}用户`);
      }
    } catch (cause) {
      if (valid() && id === requestId) {
        actor = null;
        releaseButton.hidden = true;
        toggleRelease(false);
        users = [];
        find('.management-users').replaceChildren();
        find('.management-detail').textContent = '暂时无法读取，请刷新重试。';
        feedback(cause.message);
      }
    }
  }

  find('.management-search').onsubmit = event => {
    event.preventDefault();
    query = new FormData(event.currentTarget).get('search').trim();
    after = '';
    selected = '';
    list();
  };
  find('[data-clear-search]').onclick = () => {
    find('.management-search [name="search"]').value = '';
    query = '';
    after = '';
    selected = '';
    list();
  };
  find('[data-role-filter]').onchange = event => { roleFilter = event.target.value; after = ''; selected = ''; list(); };
  find('[data-status-filter]').onchange = event => { statusFilter = event.target.value; after = ''; selected = ''; list(); };
  for (const button of host.querySelectorAll('[data-view]')) button.onclick = () => {
    if (button.hidden) return;
    view = button.dataset.view;
    after = '';
    selected = '';
    selectedIp = '';
    list();
  };
  find('[data-refresh]').onclick = () => list();
  find('[data-more]').onclick = () => list(true);
  find('[data-audit]').onclick = async () => {
    try {
      const result = await desktop.management({action:'audit'});
      if (!valid()) return;
      find('.management-detail').innerHTML = '<h2>最近操作</h2>' + result.entries.map(entry => `<article class="management-log"><strong>${escape(entry.actor)} → ${escape(entry.target)}</strong><p>${escape(({role:'身份调整',mute:'禁言调整',status:'账户状态',profile:'资料编辑',sessions:'撤销登录',delete:'删除账号'})[entry.action] || entry.action)} · ${escape(entry.detail)}</p><small>${time(entry.createdAt)}</small></article>`).join('');
    } catch (cause) { feedback(cause.message); }
  };
  await list();
}
