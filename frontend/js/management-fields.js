import { esc, safeUrl } from './render.js';
import { ApiError } from './errors.js';
import { L } from './presentation.js';
import { tr } from './i18n.js';

export const SOURCE_TYPES = ['CENSUS','BOOK','ARTICLE','GOVERNMENT','WEBSITE','ORAL','OTHER'];
export const sourceFields = [
  ['title','العنوان','required'], ['sourceType','نوع المصدر','enum',SOURCE_TYPES],
  ['author','المؤلف'], ['publisher','الناشر'], ['year','سنة النشر','year'],
  ['url','الرابط','url'], ['citationText','نص الاستشهاد','long']
];
export const villageFields = [
  ['nameAr','الاسم العربي','required'], ['slug','الرابط المختصر','slug'], ['nameEn','الاسم الإنجليزي'],
  ['pcbsCode','رمز PCBS'], ['governorateId','المحافظة','required'], ['localAuthorityId','الهيئة المحلية','uuid'],
  ['latitude','خط العرض','number'], ['longitude','خط الطول','number'], ['elevationM','الارتفاع بالمتر','integer'],
  ['areaDunums','المساحة بالدونم','positive'], ['nameOrigin','أصل الاسم','long'],
  ['nameOriginSourceId','مصدر أصل الاسم (اختياري)','uuid'],
  ['locationDescription','وصف الموقع','long'], ['historicalOverview','نبذة تاريخية','long']
];
export const nameFields = [
  ['name','الاسم','required'], ['language','اللغة','enum',['ar','en']],
  ['nameType','نوع الاسم','enum',['FORMER','HISTORICAL','ALT_SPELLING','TRANSLITERATION']],
  ['periodFrom','من سنة','integer'], ['periodTo','إلى سنة','integer'], ['sourceId','المصدر (اختياري)','uuid']
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function initialVillage(record) {
  return { ...record, governorateId: record.governorate?.id, localAuthorityId: record.localAuthority?.id ?? null,
    nameOriginSourceId: record.nameOriginSource?.id ?? null };
}
export function payloadFor(fields, values, original = null) {
  const output = {}, details = [];
  const fail = (field, message) => details.push({field:'body.' + field,message});
  const parsed = {};
  for (const [key, , type, options] of fields) {
    const raw = String(values[key] ?? '').trim(); let value = raw || null;
    if (['required','slug','enum'].includes(type) && !raw) fail(key,'هذا الحقل مطلوب.');
    if (raw && type === 'enum' && !options.includes(raw)) fail(key,'اختاري قيمة من القائمة.');
    if (raw && type === 'slug' && (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw) || raw.length > 100)) fail(key,'حروف إنجليزية صغيرة وأرقام وشرطات مفردة، حتى 100 حرف.');
    if (raw && (type === 'uuid' || key === 'governorateId') && !uuid.test(raw)) fail(key,'معرّف غير صالح.');
    if (raw && type === 'url' && !safeUrl(raw)) fail(key,'رابط HTTP أو HTTPS دون بيانات دخول.');
    if (raw && ['year','number','integer','positive'].includes(type)) {
      value = Number(raw);
      if (!Number.isFinite(value) || (['integer','year'].includes(type) && !Number.isSafeInteger(value))) fail(key,'أدخلي رقماً صالحاً.');
      if (type === 'year' && (value < 1 || value > new Date().getUTCFullYear() + 1)) fail(key,'سنة النشر خارج النطاق.');
      if (type === 'positive' && value <= 0) fail(key,'القيمة يجب أن تكون موجبة.');
    }
    const max = {nameAr:200,nameEn:200,name:200,pcbsCode:20,nameOrigin:5000,locationDescription:10000,historicalOverview:10000}[key];
    if (max && raw.length > max) fail(key,tr(`الحد الأقصى ${max} حرف.`, `Maximum ${max} characters.`));
    parsed[key] = value;
    if (original ? String(values[key] ?? '') !== String(original[key] ?? '') && value !== (original[key] ?? null) : value !== null) output[key] = value;
  }
  if ('latitude' in parsed) {
    if ((parsed.latitude === null) !== (parsed.longitude === null)) fail('latitude','أدخلي الإحداثيين معاً أو امسحيهما معاً.');
    if (parsed.latitude != null && Math.abs(parsed.latitude) > 90) fail('latitude','خط العرض بين -90 و90.');
    if (parsed.longitude != null && Math.abs(parsed.longitude) > 180) fail('longitude','خط الطول بين -180 و180.');
    if ('latitude' in output || 'longitude' in output) { output.latitude=parsed.latitude; output.longitude=parsed.longitude; }
  }
  if (parsed.periodFrom != null && parsed.periodTo != null && parsed.periodFrom > parsed.periodTo) fail('periodFrom','بداية الفترة لا تتجاوز نهايتها.');
  if (details.length) throw new ApiError(400,'VALIDATION_ERROR',details);
  if (original && !Object.keys(output).length) throw new ApiError(400,'VALIDATION_ERROR',[{field:'body',message:'لم تتغير أي قيمة.'}]);
  return output;
}
export function fieldMarkup([key,label,type,options], value) {
  const id = 'field-' + key;
  const required = ['required','slug','enum'].includes(type) ? 'required' : '';
  const input = type === 'enum' ? `<select class="input" id="${id}" name="${key}">${options.map(option=>`<option value="${option}" ${option===value?'selected':''}>${esc(L(option))}</option>`).join('')}</select>`
    : type === 'long' ? `<textarea class="input" id="${id}" name="${key}" rows="4">${esc(value ?? '')}</textarea>`
    : `<input class="input" id="${id}" name="${key}" ${required} value="${esc(value ?? '')}" ${['year','number','integer','positive'].includes(type)?'inputmode="decimal"':''}>`;
  return `<div class="field"><label for="${id}">${label}</label>${input}</div>`;
}
