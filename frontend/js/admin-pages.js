import { esc, num, errorBox } from './render.js';
import { L } from './presentation.js';
import { canDelete as isAdmin } from './permissions.js';
import { pagedPanel } from './public-data.js';
import { recoveryGate, actionError } from './management-actions.js';
import { isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr, t as translate } from './i18n.js';

// Admin-only user management backed by /users. There is no user version field,
// deletion, password reset or audit browsing in the API, so none is offered.
export const ROLES = ['EDITOR','REVIEWER','ADMIN'];
export function usersQuery(params) {
  const q = new URLSearchParams();
  if (ROLES.includes(params.get('role'))) q.set('role', params.get('role'));
  if (['true','false'].includes(params.get('isActive'))) q.set('isActive', params.get('isActive'));
  const text = String(params.get('q') ?? '').trim().slice(0, 100); if (text) q.set('q', text);
  if (['createdAt','email','fullName'].includes(params.get('sort'))) q.set('sort', params.get('sort'));
  if (['asc','desc'].includes(params.get('order'))) q.set('order', params.get('order'));
  return q;
}

export function createAdminPages({ root, scope, request, session, reload, confirm = message => globalThis.confirm(translate(message)) }) {
  const { node, api, current, layout } = createPageKit({ root, scope, request, session });
  const denied = () => layout('إدارة المستخدمين', '<p>هذه الصفحة للمديرين فقط.</p><a href="#/login">تسجيل الدخول</a>');

  async function users(params = new URLSearchParams()) {
    if (!isAdmin(session.user())) return denied();
    const q = usersQuery(params);
    layout('إدارة المستخدمين', `<form class="filters" id="userFilters">
        <label>بحث بالاسم أو البريد<input class="input" name="q" maxlength="100" value="${esc(q.get('q') ?? '')}"></label>
        <label>الدور<select class="input" name="role"><option value="">كل الأدوار</option>${ROLES.map(r => `<option value="${r}" ${q.get('role') === r ? 'selected' : ''}>${esc(L(r))}</option>`).join('')}</select></label>
        <label>الحالة<select class="input" name="isActive"><option value="">الكل</option><option value="true" ${q.get('isActive') === 'true' ? 'selected' : ''}>نشط</option><option value="false" ${q.get('isActive') === 'false' ? 'selected' : ''}>معطّل</option></select></label>
        <button type="submit" class="btn">تطبيق</button></form>
      <p class="muted">الإجماليات أدناه تخص نتائج هذا البحث فقط.</p><div id="userList"></div>`);
    const form = node('userFilters');
    form.addEventListener('submit', event => { event.preventDefault(); if (!current()) return;
      const next = new URLSearchParams(); for (const key of ['q','role','isActive']) { const v = form.elements.namedItem(key).value.trim(); if (v) next.set(key, v); }
      location.hash = '#/admin/users?' + next;
    }, { signal: scope.signal });
    await pagedPanel({ box: node('userList'), scope, request: api, path: '/users?' + q, page: Number(params.get('page')) || 1,
      render: rows => `<div class="table-scroll"><table class="users-table"><caption>المستخدمون</caption><thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>أُنشئ</th></tr></thead><tbody>${rows.map(u => `<tr>
        <td><a href="#/admin/user/${encodeURIComponent(u.id)}">${esc(u.fullName)}</a>${u.id === session.user()?.id ? ' <span class="badge">أنتِ</span>' : ''}</td><td><bdi>${esc(u.email)}</bdi></td>
        <td>${esc(L(u.role))}</td><td>${u.isActive ? 'نشط' : '<span class="badge badge--REJECTED">معطّل</span>'}</td><td>${esc(String(u.createdAt ?? '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>` }).load();
  }

  async function userDetail(id) {
    if (!isAdmin(session.user())) return denied();
    layout('مستخدم', '<p role="status">جارٍ التحميل…</p>');
    let user;
    try { user = (await api('/users/' + encodeURIComponent(id))).data; }
    catch (error) {
      if (!current() || isCancelled(error)) return;
      layout('مستخدم', errorBox(error) + '<button type="button" class="btn" id="userRetry">إعادة المحاولة</button>');
      node('userRetry').onclick = () => { if (current()) userDetail(id); }; return;
    }
    if (!current()) return;
    const self = user.id === session.user()?.id;
    layout(user.fullName, `<p><a href="#/admin/users">العودة إلى المستخدمين</a></p>
      <dl class="facts management-details"><div><dt>البريد</dt><dd><bdi>${esc(user.email)}</bdi></dd></div><div><dt>الدور</dt><dd>${esc(L(user.role))}</dd></div>
        <div><dt>الحالة</dt><dd>${user.isActive ? 'نشط' : 'معطّل'}</dd></div><div><dt>أُنشئ</dt><dd>${esc(user.createdAt)}</dd></div><div><dt>آخر تحديث</dt><dd>${esc(user.updatedAt)}</dd></div></dl>
      ${self ? '<p class="muted">لا يمكنك تغيير دورك أو تعطيل حسابك. يجب أن يبقى مدير نشط واحد على الأقل؛ الخادم يرفض إزالة آخر مدير.</p>' : `
      <form class="form" id="roleForm"><div class="field"><label for="field-role">الدور</label><select class="input" id="field-role" name="role">${ROLES.map(r => `<option value="${r}" ${r === user.role ? 'selected' : ''}>${esc(L(r))}</option>`).join('')}</select></div>
        <button type="submit" class="btn" data-mutation>تغيير الدور</button></form>
      <div class="item__actions"><button type="button" class="btn ${user.isActive ? 'btn--bad' : 'btn--ok'}" data-mutation data-user-status="${user.isActive ? 'false' : 'true'}">${user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}</button></div>
      <p class="muted">تعطيل الحساب يمنع تجديد جلساته فوراً، لكن رمز الدخول الصادر قبل التعطيل أو قبل تغيير الدور يبقى صالحاً بصلاحياته السابقة حتى انتهاء مدّته (١٥ دقيقة افتراضياً). لا يمكن إزالة آخر مدير نشط.</p>`}
      <div id="userMsg" role="status"></div><div id="recovery"></div>`);
    if (self) return;
    const gate = recoveryGate({ root, scope, session, reload, confirm });
    const run = async (path, body, question) => {
      if (!current() || !isAdmin(session.user()) || !confirm(question)) return;
      try { if (await gate(() => api(path, { method: 'PATCH', body })) && current()) reload(); }
      catch (error) { if (current()) actionError(node('userMsg'), error, scope); }
    };
    node('roleForm').addEventListener('submit', event => {
      event.preventDefault();
      const role = node('roleForm').elements.namedItem('role').value;
      if (!ROLES.includes(role)) return;
      if (role === user.role) { node('userMsg').innerHTML = '<div class="error" role="alert">الدور لم يتغير.</div>'; return; }
      void run(`/users/${encodeURIComponent(user.id)}/role`, { role }, tr(`تغيير دور ${user.fullName} من ${L(user.role)} إلى ${L(role)}؟`, `Change the role of ${user.fullName} from ${L(user.role)} to ${L(role)}?`));
    }, { signal: scope.signal });
    root.querySelectorAll('[data-user-status]').forEach(button => button.addEventListener('click', () => {
      const isActive = button.dataset.userStatus === 'true';
      void run(`/users/${encodeURIComponent(user.id)}/status`, { isActive }, isActive ? tr(`تفعيل حساب ${user.fullName}؟`, `Activate the account of ${user.fullName}?`) : tr(`تعطيل حساب ${user.fullName}؟ سيُسجَّل خروجه.`, `Deactivate the account of ${user.fullName}? They will be signed out.`));
    }, { signal: scope.signal }));
  }
  return { adminUsers: users, adminUser: userDetail };
}
