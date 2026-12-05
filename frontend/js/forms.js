import { ApiError, isCancelled } from './errors.js';
import { errorBox } from './render.js';

export function submitOnce(task) {
  let pending = false;
  return async (...args) => { if (pending) return; pending = true; try { return await task(...args); } finally { pending = false; } };
}
export function validateForm(values, kind) {
  if (typeof kind === 'function') return kind(values);
  const details = [];
  const add = (field, message) => details.push({ field:`body.${field}`, message });
  if (kind === 'name') {
    if (!values.name?.trim() || values.name.trim().length > 200) add('name', 'أدخلي اسماً من 1 إلى 200 حرف.');
    if (!['ar','en'].includes(values.language)) add('language', 'اختاري اللغة.');
    if (!['FORMER','HISTORICAL','ALT_SPELLING','TRANSLITERATION'].includes(values.nameType)) add('nameType', 'اختاري النوع.');
  } else {
    if (!values.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) add('email', 'أدخلي بريداً إلكترونياً صالحاً.');
    if (!values.password) add('password', 'أدخلي كلمة المرور.');
    if (kind === 'register') {
      if (!values.fullName?.trim()) add('fullName', 'أدخلي الاسم الكامل.');
      if (values.password?.length < 8 || new TextEncoder().encode(values.password).length > 72) add('password', 'كلمة المرور: 8 أحرف على الأقل و72 بايت UTF-8 كحد أقصى.');
    }
  }
  if (details.length) throw new ApiError(400, 'VALIDATION_ERROR', details);
}
export function bindForm(form, message, scope, kind, action) {
  message.setAttribute('aria-live', 'polite');
  const handler = submitOnce(async () => {
    if (!scope.active()) return;
    const controls = [...form.elements];
    for (const el of controls) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
    form.querySelectorAll('[data-field-error]').forEach(el => el.remove());
    message.innerHTML = '';
    const values = Object.fromEntries(new FormData(form));
    for (const key of ['email','fullName','name']) if (typeof values[key] === 'string') values[key] = values[key].trim();
    const states = controls.map(el => el.disabled);
    const buttons = controls.filter(el => el.tagName === 'BUTTON' && el.type === 'submit');
    const labels = buttons.map(el => el.textContent);
    try {
      validateForm(values, kind);
      controls.forEach(el => { el.disabled = true; }); form.setAttribute('aria-busy', 'true');
      buttons.forEach(el => { el.textContent = 'جارٍ الإرسال…'; });
      await action(values);
    } catch (e) {
      if (!scope.active() || isCancelled(e)) return;
      message.innerHTML = errorBox(e);
      for (const [i, detail] of (e.details || []).entries()) {
        const field = String(detail.field || '').replace(/^body\./, '');
        const input = form.elements.namedItem(field);
        if (!input?.setAttribute) continue;
        const hint = form.ownerDocument.createElement('span');
        hint.id = `${form.id}-error-${i}`; hint.dataset.fieldError = ''; hint.className = 'error';
        hint.textContent = String(detail.message || 'قيمة غير صالحة');
        input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', hint.id); input.after(hint);
      }
      form.querySelector('[aria-invalid="true"]')?.focus();
    } finally {
      controls.forEach((el, i) => { el.disabled = states[i] || el.dataset?.mutationLocked === 'true'; });
      buttons.forEach((el, i) => { el.textContent = labels[i]; }); form.removeAttribute('aria-busy');
    }
  });
  form.addEventListener('submit', e => { e.preventDefault(); void handler(); }, { signal: scope.signal });
}
