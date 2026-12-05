import { esc, num } from './render.js';
import { contentHref } from './content-pages.js';
import { isEnglish } from './i18n.js';

const tr = (ar, en) => isEnglish() ? en : ar;

// Coverage is record presence only. It says nothing about factual accuracy, and
// verification counts are shown separately; no percentage is invented.
export const COVERAGE_SECTIONS = [
  ['population','السكان',null,'Population'], ['historicalEvents','الأحداث التاريخية','events','Historical events'], ['landmarks','المعالم','landmarks','Landmarks'],
  ['heritage','التراث','heritage','Heritage'], ['economy','الاقتصاد والزراعة','economy','Economy & agriculture'], ['facilities','المرافق','facilities','Facilities']
];
const FIELDS = { nameAr:['الاسم العربي','Arabic name'], nameEn:['الاسم الإنجليزي','English name'], coordinates:['الإحداثيات','Coordinates'], locationDescription:['وصف الموقع','Location description'], historicalOverview:['النبذة التاريخية','Historical overview'], elevationM:['الارتفاع','Elevation'], areaDunums:['المساحة','Area'] };
const AVAIL = { PRESENT:['متوفر','Present'], PARTIAL:['جزئي','Partial'], MISSING:['غير متوفر','Missing'] };

export function renderCoverage(data, { slug, canAdd = false, canEditVillage = false } = {}) {
  if (!data?.sections || !data?.fields) return `<p class="error">${tr('بيانات الاكتمال غير متاحة.','Coverage data is unavailable.')}</p>`;
  const fields = Object.entries(FIELDS).map(([key, label]) => {
    const value = data.fields[key];
    return `<li class="coverage__field coverage--${esc(value)}"><span>${esc(tr(...label))}</span> <span class="badge">${esc(AVAIL[value] ? tr(...AVAIL[value]) : value ?? '—')}</span></li>`;
  }).join('');
  const missingFields = Object.keys(FIELDS).some(key => data.fields[key] !== 'PRESENT');
  const rows = COVERAGE_SECTIONS.map(([key, labelAr, kind, labelEn]) => {
    const label = tr(labelAr, labelEn);
    const s = data.sections[key];
    if (!s) return '';
    const add = canAdd && slug ? kind ? contentHref(slug, kind, 'new') : `#/village/${encodeURIComponent(slug)}/population/new` : null;
    return `<tr><th scope="row">${esc(label)}</th><td>${s.total ? num(s.total) : `<strong>${tr('لا توجد سجلات','No records')}</strong>`}</td>
      <td>${num(s.verification.verified)} ${tr('موثّق','verified')} · ${num(s.verification.pending)} ${tr('قيد المراجعة','pending')} · ${num(s.verification.rejected)} ${tr('مرفوض','rejected')}</td>
      <td>${num(s.sources.active)} ${tr('بمصدر','with source')}${s.sources.unassigned ? ` · ${num(s.sources.unassigned)} ${tr('دون مصدر','without source')}` : ''}${s.sources.unavailable ? ` · ${num(s.sources.unavailable)} ${tr('مصدر غير متاح','unavailable source')}` : ''}</td>
      <td>${s.years?.applicable ? (s.years.earliest == null ? '—' : `${esc(s.years.earliest)}–${esc(s.years.latest)}`) : tr('لا ينطبق','Not applicable')}</td>
      <td>${add ? `<a href="${esc(add)}">${s.total ? tr('إضافة','Add') : tr('إضافة أول سجل','Add first record')}</a>` : ''}</td></tr>`;
  }).join('');
  const p = data.sections.population;
  return `<p class="muted">${tr('الاكتمال يقيس وجود السجلات فقط، ولا يعني صحتها أو توثيقها. حالة المراجعة معروضة منفصلة.','Completeness measures only whether records exist; it does not mean they are accurate or verified. Review status is shown separately.')}</p>
    <ul class="coverage__fields">${fields}</ul>
    ${missingFields && canEditVillage && slug ? `<p><a href="#/village/${encodeURIComponent(slug)}/edit">${tr('استكمال بيانات القرية','Complete village data')}</a></p>` : ''}
    <div class="table-scroll"><table><caption>${tr('السجلات حسب القسم','Records by section')}</caption><thead><tr><th>${tr('القسم','Section')}</th><th>${tr('السجلات','Records')}</th><th>${tr('المراجعة','Review')}</th><th>${tr('المصادر','Sources')}</th><th>${tr('السنوات','Years')}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    ${p ? `<p class="muted">${tr('السكان','Population')}: ${num(p.distinctYears)} ${tr('سنة مختلفة','distinct years')} · ${num(p.preferred)} ${tr('قيمة مفضّلة','preferred')} · ${num(p.alternatives)} ${tr('قيمة بديلة','alternatives')} · ${num(p.estimates)} ${tr('تقدير','estimates')} · ${num(p.needsReview)} ${tr('تحتاج مراجعة','need review')}.</p>` : ''}`;
}
