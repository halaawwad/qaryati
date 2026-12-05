import { esc, toast } from './render.js';
import { L } from './presentation.js';
export function renderNav(session) {
  const r = location.hash || '#/';
  const user = session.user();
  const link = (href, text) => `<a href="${href}" class="${r === href || (href !== '#/' && r.startsWith(href)) ? 'is-active' : ''}">${text}</a>`;
  document.getElementById('nav').innerHTML = [link('#/', 'الرئيسية'), link('#/villages', 'القرى'), link('#/sources', 'المصادر'), link('#/about', 'عن المنصة'), ...(['REVIEWER','ADMIN'].includes(user?.role) ? [link('#/review', 'المراجعة')] : []), ...(user?.role === 'ADMIN' ? [link('#/admin/users', 'المستخدمون')] : []), ...(['EDITOR','REVIEWER','ADMIN'].includes(user?.role) ? [link('#/my-records', 'سجلاتي'), link('#/change-requests', 'طلبات التغيير')] : []),
    session.current()?.accessToken
      ? `<span class="nav__user">${user ? `${esc(user.fullName)} · ${esc(L(user.role))}` : 'الجلسة تحتاج التحقق'}</span><button type="button" id="logout">خروج</button>${user ? '' : link('#/login', 'دخول')}`
      : `${link('#/login', 'دخول')}<a class="btn btn--sm" href="#/register">انضم كمحرّر</a>`].join('');
  document.getElementById('logout')?.addEventListener('click', async () => {
    const previous = session.current()?.id;
    try {
      const isCurrent = await session.logout();
      if (!isCurrent()) return;
      toast('تم تسجيل الخروج'); location.hash = '#/';
    } catch (e) { if (session.current()?.id === previous) toast(e.message); }
  });
}
