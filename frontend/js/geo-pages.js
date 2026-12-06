import { esc, num, errorBox } from './render.js';
import { canReview } from './permissions.js';
import { recoveryGate } from './management-actions.js';
import { mountMap, hasCoordinates } from './map-view.js';
import { safeUrl } from './render.js';
import { isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr, t as translate } from './i18n.js';

// Manual, reviewer-only enrichment through the backend. The browser never calls the
// geographic provider, never geocodes automatically and never submits coordinates.
const MATCH = { exact: 'مطابق', unconfirmed: 'غير مؤكد' };
export function geoErrorMessage(error) {
  if (error?.status === 503) return 'الخدمة الجغرافية غير مفعّلة أو غير متاحة حالياً. لم يتغير شيء.';
  if (error?.status === 429) return tr('تم تجاوز حد الطلبات للخدمة الجغرافية. انتظري ثم اطلبي المرشحين مجدداً.', 'The geographic service rate limit was exceeded. Wait, then request candidates again.') + (error.retryAfter ? tr(` (بعد ${error.retryAfter} ثانية تقريباً)`, ` (after about ${error.retryAfter} seconds)`) : '');
  if (error?.status === 400) return 'المرشح غير صالح أو انتهت صلاحيته. اطلبي المرشحين مجدداً قبل الاختيار.';
  if (error?.status === 409) return 'تغيّرت القرية أو استُخدم المرشح أو توجد إحداثيات تتطلب تأكيد الاستبدال. اطلبي المرشحين مجدداً.';
  return null;
}
export function geoBody(candidate, lookup, { confirmed, overwrite }) {
  return { candidateRef: candidate.candidateRef, version: lookup.version, confirm: confirmed === true, overwriteExisting: overwrite === true };
}

export function createGeoPages({ root, scope, request, session, reload, confirm = message => globalThis.confirm(translate(message)) }) {
  const { node, api, current, layout } = createPageKit({ root, scope, request, session });
  const errorHtml = error => { const m = geoErrorMessage(error); return m ? `<div class="error" role="alert">${esc(m)}${error.requestId ? `<br>رقم الطلب: <bdi>${esc(error.requestId)}</bdi>` : ''}</div>` : errorBox(error); };

  async function villageGeo(slug) {
    if (!canReview(session.user())) return layout('مراجعة الموقع الجغرافي', '<p>هذه الصفحة للمراجعين والمديرين.</p><a href="#/login">تسجيل الدخول</a>');
    layout('مراجعة الموقع الجغرافي', '<p role="status">جارٍ التحميل…</p>');
    let village;
    try { village = (await api('/villages/' + encodeURIComponent(slug))).data; }
    catch (error) {
      if (!current() || isCancelled(error)) return;
      layout('مراجعة الموقع الجغرافي', errorBox(error) + '<button type="button" class="btn" id="geoRetry">إعادة المحاولة</button>');
      node('geoRetry').onclick = () => { if (current()) villageGeo(slug); }; return;
    }
    if (!current()) return;
    const existing = hasCoordinates(village);
    layout(tr('مراجعة الموقع الجغرافي — ', 'Geographic location review — ') + village.nameAr, `<p><a href="#/village/${encodeURIComponent(village.slug)}">العودة إلى القرية</a></p>
      <p class="muted">يبحث الخادم بالاسم المخزّن للقرية ويعيد حتى خمسة مرشحين. كل مرشح يحتاج تحققاً يدوياً حتى لو كان الاسم مطابقاً. التطبيق يعيد حالة القرية إلى «قيد المراجعة».</p>
      <dl class="facts"><div><dt>الإحداثيات الحالية</dt><dd>${existing ? `${esc(village.latitude)}, ${esc(village.longitude)}` : tr('غير مسجّلة', 'Not recorded')}</dd></div>
        <div><dt>آخر إثراء جغرافي</dt><dd>${esc(village.geoEnrichedAt ?? 'غير متاح')}</dd></div></dl>
      <button type="button" class="btn" id="geoLookup">طلب المرشحين من الخادم</button>
      <div id="geoResult" role="status" aria-live="polite"></div><div id="recovery"></div>`);
    const gate = recoveryGate({ root, scope, session, reload, confirm });
    node('geoLookup').addEventListener('click', async () => {
      const button = node('geoLookup'), box = node('geoResult');
      if (!current() || button.disabled) return;
      button.disabled = true; box.innerHTML = '<p>جارٍ طلب المرشحين…</p>';
      let lookup;
      try { lookup = (await api(`/villages/${encodeURIComponent(village.id)}/geo-candidates`)).data; }
      catch (error) { if (current() && !isCancelled(error)) box.innerHTML = errorHtml(error); return; }
      finally { if (current()) button.disabled = false; }
      if (!current()) return;
      const attribution = lookup.attribution ? `<p class="muted">${safeUrl(lookup.attribution.url) ? `<a href="${esc(safeUrl(lookup.attribution.url))}" target="_blank" rel="noopener noreferrer">${esc(lookup.attribution.text)}</a>` : esc(lookup.attribution.text)} · ${esc(lookup.attribution.licence ?? '')}</p>` : '';
      if (!lookup.candidates?.length) { box.innerHTML = `<p class="empty">لا يوجد مرشح موثوق لهذه القرية. لم تُخترع أي إحداثيات.</p>${attribution}`; return; }
      if (lookup.version !== village.version) { box.innerHTML = '<p class="error" role="alert">تغيّرت نسخة القرية منذ تحميل الصفحة. أعيدي تحميل الصفحة قبل الاختيار.</p>'; return; }
      box.innerHTML = `${lookup.status === 'ambiguous' || lookup.candidates.length > 1 ? '<p><strong>نتيجة غير حاسمة:</strong> عدة مرشحين. اختاري واحداً فقط بعد التحقق.</p>' : ''}
        <div id="geoMap"></div>
        <form class="form" id="geoForm"><fieldset><legend>المرشحون</legend>${lookup.candidates.map((c, i) => `<label class="geo-candidate"><input type="radio" name="candidate" value="${i}">
          <strong>${esc(c.displayName)}</strong><br><span class="muted">${esc(c.latitude)}, ${esc(c.longitude)} · الاسم: ${esc(MATCH[c.match?.name] ?? c.match?.name ?? '—')} · المحافظة: ${esc(MATCH[c.match?.governorate] ?? c.match?.governorate ?? '—')} · ${esc(c.provider)} ${esc(c.providerReference ?? '')} · ينتهي ${esc(c.expiresAt)}</span></label>`).join('')}</fieldset>
          <label><input type="checkbox" name="confirmed" value="yes"> تحققت يدوياً من أن الموقع المختار يخص هذه القرية</label>
          ${existing ? '<label><input type="checkbox" name="overwrite" value="yes"> أؤكد استبدال الإحداثيات الحالية</label>' : ''}
          <button type="submit" class="btn" data-mutation>تطبيق المرشح المختار</button><div id="geoMsg" role="status"></div></form>${attribution}`;
      mountMap({ container: node('geoMap'), scope, title: tr('مرشحو الموقع', 'Location candidates'), points: [
        ...(existing ? [{ latitude: village.latitude, longitude: village.longitude, label: tr('الموقع الحالي: ', 'Current location: ') + village.nameAr, kind: 'village' }] : []),
        ...lookup.candidates.map((c, i) => ({ latitude: c.latitude, longitude: c.longitude, label: `${tr('مرشح', 'Candidate')} ${num(i + 1)}: ${c.displayName}`, kind: 'candidate' }))] });
      const form = node('geoForm');
      form.addEventListener('submit', async event => {
        event.preventDefault(); if (!current()) return;
        const data = Object.fromEntries(new FormData(form));
        const candidate = lookup.candidates[Number(data.candidate)];
        const msg = node('geoMsg');
        if (!candidate) { msg.innerHTML = '<div class="error" role="alert">اختاري مرشحاً واحداً.</div>'; return; }
        if (data.confirmed !== 'yes') { msg.innerHTML = '<div class="error" role="alert">التأكيد اليدوي مطلوب.</div>'; return; }
        if (existing && data.overwrite !== 'yes') { msg.innerHTML = '<div class="error" role="alert">القرية لها إحداثيات؛ أكدي الاستبدال صراحة.</div>'; return; }
        if (Date.parse(candidate.expiresAt) <= Date.now()) { msg.innerHTML = '<div class="error" role="alert">انتهت صلاحية المرشح. اطلبي المرشحين مجدداً.</div>'; return; }
        if (!confirm(tr(`تطبيق الموقع «${candidate.displayName}» على ${village.nameAr}؟`, `Apply the location "${candidate.displayName}" to ${village.nameAr}?`))) return;
        try {
          if (await gate(() => api(`/villages/${encodeURIComponent(village.id)}/geo-enrichment`, { method: 'POST', body: geoBody(candidate, lookup, { confirmed: true, overwrite: existing }) })) && current())
            location.hash = '#/village/' + encodeURIComponent(village.slug);
        } catch (error) { if (current() && !isCancelled(error)) msg.innerHTML = errorHtml(error); }
      }, { signal: scope.signal });
    }, { signal: scope.signal });
  }
  return { villageGeo };
}
