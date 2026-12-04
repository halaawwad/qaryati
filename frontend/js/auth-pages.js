import { PHOTOS, img } from './presentation.js';
import { toast } from './render.js';
import { bindForm } from './forms.js';
import { ApiError } from './errors.js';
export function createAuthPages({ root: $app, scope, request, session }) {
  const document = { getElementById: id => $app.querySelector('#' + id) };
function authLayout(title, sub, formHtml, photo) {
  return `<section class="auth">${img(photo, 1200, 'auth__img')}<div class="auth__body">
    <div><p class="kicker">قريتي</p><h2>${title}</h2><p class="muted">${sub}</p></div>${formHtml}</div></section>`;
}

function pageLogin() {
  $app.innerHTML = authLayout('تسجيل الدخول', 'للمحرّرين والمراجِعين. القراءة متاحة للجميع بدون حساب.', `
    <form class="form" id="f">
      <div class="field"><label for="e">البريد الإلكتروني</label><input class="input" id="e" name="email" type="email" required autocomplete="email" dir="ltr"></div>
      <div class="field"><label for="p">كلمة المرور</label><input class="input" id="p" name="password" type="password" required autocomplete="current-password" dir="ltr"></div>
      <button class="btn" type="submit">دخول</button><div id="msg"></div>
      <p class="muted">ما عندك حساب؟ <a href="#/register">سجّلي كمحرّرة</a></p>
    </form>`, PHOTOS.picking);
  bindForm(document.getElementById('f'), document.getElementById('msg'), scope, 'login', async values => {
    const user = await session.login(values, { signal: scope.signal });
    scope.check(); toast('أهلاً ' + (user.fullName || '')); location.hash = '#/villages';
  });
}
function pageRegister() {
  $app.innerHTML = authLayout('انضمي كمحرّرة', 'أضيفي معلومة عن قريتك مع مصدرها، ويراجعها فريق المراجعة قبل اعتمادها.', `
    <form class="form" id="f">
      <div class="field"><label for="n">الاسم الكامل</label><input class="input" id="n" name="fullName" required autocomplete="name"></div>
      <div class="field"><label for="e">البريد الإلكتروني</label><input class="input" id="e" name="email" type="email" required autocomplete="email" dir="ltr"></div>
      <div class="field"><label for="p">كلمة المرور (8 أحرف على الأقل، حتى 72 بايت UTF-8)</label><input class="input" id="p" name="password" type="password" minlength="8" required autocomplete="new-password" dir="ltr"></div>
      <button class="btn" type="submit">إنشاء الحساب</button><div id="msg"></div>
    </form>`, PHOTOS.plough);
  let registered = false;
  bindForm(document.getElementById('f'), document.getElementById('msg'), scope, 'register', async values => {
    if (registered) throw new ApiError(0, 'REGISTERED_LOGIN_FAILED');
    const previousSession = session.current()?.id;
    await request('/auth/register', { method: 'POST', body: values, signal: scope.signal });
    registered = true;
    scope.check();
    if (session.current()?.id !== previousSession) throw new ApiError(401, 'SESSION_CHANGED');
    try { await session.login({ email: values.email, password: values.password }, { signal: scope.signal }); }
    catch { throw new ApiError(0, 'REGISTERED_LOGIN_FAILED'); }
    scope.check(); toast('تم إنشاء حسابك كمحرّرة'); location.hash = '#/villages';
  });
}
return { login:pageLogin, register:pageRegister };
}
