import { isCancelled } from './errors.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
export const num = n => n == null ? '—' : Number(n).toLocaleString('ar-PS');
export function safeUrl(value) {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
export function errorBox(e) {
  if (isCancelled(e)) return '';
  return `<div class="error" role="alert">${esc(e.message)}${e.requestId ? `<br>رقم الطلب: <bdi>${esc(e.requestId)}</bdi>` : ''}</div>`;
}
export function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message; t.classList.add('is-on');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('is-on'), 3200);
}
