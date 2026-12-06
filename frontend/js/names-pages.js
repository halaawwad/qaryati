import { esc, errorBox } from './render.js';
import { statusBadge, L } from './presentation.js';
import { canContribute, canDelete, canEdit, canModerate, editorEditNote } from './permissions.js';
import { bindForm } from './forms.js';
import { recoveryGate, actionError } from './management-actions.js';
import { sourceSelectorMarkup, bindSourceSelector } from './source-selector.js';
import { sourceReference } from './public-data.js';
import { nameFields, fieldMarkup, payloadFor } from './management-fields.js';
import { ApiError, isCancelled } from './errors.js';
import { createPageKit } from './page-kit.js';
import { tr, t as translate } from './i18n.js';

// Alternate names arrive inside the village detail (with version and status since the
// backend change); edits use PATCH /villages/:id/names/:nameId with `version`.
const writable = name => Number.isSafeInteger(name?.version) && name.version > 0 && name.version <= 2147483646;
export const canEditName = (user, name) => writable(name) && canEdit(user, name, 'names');
export const canReviewName = (user, name, action) => writable(name) && canModerate(user, name, action);
export const initialName = name => ({ ...name, sourceId: name?.source?.id ?? null });
export function namePayload(values, name) {
  const body = payloadFor(nameFields, values, initialName(name));
  if (body.name?.length > 200) throw new ApiError(400, 'VALIDATION_ERROR', [{ field: 'body.name', message: tr('الحد الأقصى 200 حرف.', 'Maximum 200 characters.') }]);
  return { ...body, version: name.version };
}
export const nameHref = (slug, id) => `#/village/${encodeURIComponent(slug)}/name/${encodeURIComponent(id)}`;

export function createNamesPages({ root, scope, request, session, reload, confirm = message => globalThis.confirm(translate(message)) }) {
  const { node, api, current, layout } = createPageKit({ root, scope, request, session });
  const title = tr('الاسم البديل', 'Alternative name');

  async function villageName({ slug, nameId }) {
    layout(title, `<p role="status">${tr('جارٍ التحميل…', 'Loading…')}</p>`);
    let village;
    try { village = (await api('/villages/' + encodeURIComponent(slug))).data; }
    catch (error) {
      if (!current() || isCancelled(error)) return;
      layout(title, errorBox(error) + `<button type="button" class="btn" id="pageRetry">${tr('إعادة المحاولة', 'Retry')}</button>`);
      node('pageRetry').onclick = () => { if (current()) villageName({ slug, nameId }); }; return;
    }
    if (!current()) return;
    const name = (village.names || []).find(n => n.id === nameId);
    const back = `#/village/${encodeURIComponent(village.slug)}/names`;
    if (!name) return layout(title, `<p>${tr('الاسم غير موجود أو حُذف.', 'The name does not exist or was deleted.')}</p><a href="${esc(back)}">${tr('العودة إلى الأسماء', 'Back to names')}</a>`);
    const user = session.user(), editable = canEditName(user, name);
    const actions = ['verify','reject'].filter(a => canReviewName(user, name, a));
    if (canDelete(user)) actions.push('delete');
    const labels = { verify: tr('توثيق', 'Verify'), reject: tr('رفض', 'Reject'), delete: tr('حذف', 'Delete') };
    layout(`${title}: ${name.name}`, `<p><a href="${esc(back)}">${tr('العودة إلى أسماء', 'Back to names of')} <span data-user-content>${esc(village.nameAr)}</span></a></p>
      ${statusBadge(name.verificationStatus)}
      <dl class="facts management-details"><div><dt>${tr('الاسم', 'Name')}</dt><dd>${esc(name.name)}</dd></div><div><dt>${tr('اللغة', 'Language')}</dt><dd>${esc(L(name.language))}</dd></div>
        <div><dt>${tr('نوع الاسم', 'Name type')}</dt><dd>${esc(L(name.nameType))}</dd></div>
        <div><dt>${tr('الفترة', 'Period')}</dt><dd>${esc(name.periodFrom ?? '—')}–${esc(name.periodTo ?? '—')}</dd></div></dl>
      ${sourceReference(name.source)}
      <div class="item__actions">${actions.map(a => `<button type="button" class="btn ${a === 'verify' ? 'btn--ok' : 'btn--bad'}" data-mutation data-name-action="${a}">${labels[a]}</button>`).join('')}</div>
      <div id="actionMsg" role="status"></div><div id="recovery"></div>
      ${editable ? `<h2>${tr('تعديل الاسم', 'Edit name')}</h2><p class="muted">${tr('أي تعديل يعيد الاسم إلى «قيد المراجعة». تُرسل الحقول المتغيرة فقط.', 'Any edit returns the name to pending review. Only changed fields are sent.')}</p>
        <form class="form" id="nameEditForm">${nameFields.map(f => f[0] === 'sourceId' ? sourceSelectorMarkup('sourceId', tr(f[1], 'Source (optional)'), name.source) : fieldMarkup(f, initialName(name)[f[0]] ?? null)).join('')}
        <button type="submit" class="btn" data-mutation>${tr('حفظ التعديل', 'Save changes')}</button><div id="formMsg" role="status"></div></form>`
        : canContribute(user) ? `<p class="muted">${esc(editorEditNote(user, name) || tr('الأسماء التي تمت مراجعتها يعدّلها المراجعون فقط.', 'Reviewed names can only be edited by reviewers.'))}</p>` : ''}`);
    const gate = recoveryGate({ root, scope, session, reload, confirm });
    if (editable) {
      bindSourceSelector({ root, scope, request: api, name: 'sourceId', selected: name.source });
      bindForm(node('nameEditForm'), node('formMsg'), scope, values => namePayload(values, name), async values => {
        if (!canEditName(session.user(), name)) throw new ApiError(403);
        if (await gate(() => api(`/villages/${encodeURIComponent(village.id)}/names/${encodeURIComponent(name.id)}`, { method: 'PATCH', body: namePayload(values, name) })) && current()) reload();
      });
    }
    root.querySelectorAll('[data-name-action]').forEach(button => button.addEventListener('click', async () => {
      const action = button.dataset.nameAction;
      if (!current() || (action === 'delete' ? !canDelete(session.user()) : !canReviewName(session.user(), name, action))) return;
      if (action === 'delete' && !confirm(tr('حذف هذا الاسم البديل؟', 'Delete this alternative name?'))) return;
      const path = `/villages/${encodeURIComponent(village.id)}/names/${encodeURIComponent(name.id)}` + (action === 'delete' ? '' : '/' + action);
      try {
        const applied = await gate(() => api(path, { method: action === 'delete' ? 'DELETE' : 'POST', ...(action === 'delete' ? {} : { body: { version: name.version } }) }));
        if (applied && current()) { if (action === 'delete') location.hash = back; else reload(); }
      } catch (error) { if (current()) actionError(node('actionMsg'), error, scope); }
    }, { signal: scope.signal }));
  }
  return { villageName };
}
