import { tr } from './i18n.js';
import { esc, num } from './render.js';
import { statusBadge } from './presentation.js';
import { sourceReference } from './public-data.js';

const kind = row => row.isEstimate ? tr('تقدير', 'Estimate') : tr('قيمة غير تقديرية بحسب السجل', 'Not an estimate, per the record');
const percent = value => value == null ? 'غير متاح' : `${esc(value)}%`;
export function renderPopulation(rows) {
  return `<div class="table-scroll"><table><caption>جميع القيم، بما فيها القيم غير المفضّلة</caption><thead><tr><th>السنة</th><th>السكان</th><th>النوع</th><th>التفضيل</th><th>المراجعة</th><th>المصدر</th><th>التفاصيل</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.referenceYear)}</td><td>${num(r.population)}</td><td>${kind(r)}</td><td>${r.isPreferred ? 'مفضّل (لا يعني موثّقاً)' : 'غير مفضّل'}</td><td>${statusBadge(r.verificationStatus)}</td><td>${sourceReference(r.sourceId)}</td><td>${r.id ? `<a href="#/population/${encodeURIComponent(r.id)}">عرض السجل</a>` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}

export function renderGrowth(data) {
  const rows = data.records;
  if (!rows.length) return '<p class="empty">لا توجد قيم مفضّلة لحساب النمو.</p>';
  const first = rows[0].referenceYear, last = rows.at(-1).referenceYear;
  const max = Math.max(1, ...rows.map(r => r.population));
  const x = year => first === last ? 320 : 604 - (year - first) / (last - first) * 568;
  const y = population => 184 - population / max * 148;
  const summary = data.summary;
  return `<p class="muted">النمو من القيم المفضّلة؛ التفضيل لا يعني التوثيق. واجهة النمو لا تعرض حالة مراجعة السجلات. راجع جدول السجلات أدناه.</p>
    <svg class="chart" viewBox="0 0 640 220" role="img" aria-label="السكان حسب السنة؛ القيم والمصادر في الجدول التالي">
      <polyline points="${rows.map(r => `${x(r.referenceYear)},${y(r.population)}`).join(' ')}" fill="none" stroke="#3d4a22" stroke-width="2.5"/>
      ${rows.map(r => `<circle cx="${x(r.referenceYear)}" cy="${y(r.population)}" r="4" fill="${r.isEstimate ? '#b4532a' : '#3d4a22'}"><title>${esc(r.referenceYear)}: ${num(r.population)} · ${kind(r)}</title></circle>`).join('')}
      <text x="604" y="210" text-anchor="end">${esc(first)}</text><text x="36" y="210">${esc(last)}</text>
    </svg>
    ${summary ? `<p>${tr(`من ${esc(summary.fromYear)} إلى ${esc(summary.toYear)}: ${num(summary.change)} نسمة`, `From ${esc(summary.fromYear)} to ${esc(summary.toYear)}: ${num(summary.change)} people`)} · ${percent(summary.percentChange)}</p>` : '<p>لا توجد سنوات كافية لحساب النمو.</p>'}
    <div class="table-scroll"><table><caption>القيم المفضّلة المستخدمة في النمو</caption><thead><tr><th>السنة</th><th>السكان</th><th>النوع</th><th>المصدر</th><th>السنة السابقة</th><th>التغير</th><th>النسبة</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.referenceYear)}</td><td>${num(r.population)}</td><td>${kind(r)}</td><td>${sourceReference(r.sourceId)}</td><td>${esc(r.previousYear ?? '—')}</td><td>${num(r.change)}</td><td>${percent(r.percentChange)}</td></tr>`).join('')}</tbody></table></div>`;
}
