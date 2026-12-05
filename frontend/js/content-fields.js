import { payloadFor, fieldMarkup } from './management-fields.js';
import { ApiError } from './errors.js';
import { canEdit, canModerate } from './permissions.js';
import { tr } from './i18n.js';

const description = ['description','الوصف','long'];
const name = ['name','الاسم','required'];
const coords = [['latitude','خط العرض','number'],['longitude','خط الطول','number']];
const source = ['sourceId','المصدر','uuid'];
const year = ['asOfYear','السنة المرجعية','integer'];
export const CONTENT = {
  events: {title:'الأحداث التاريخية', fields:[['title','العنوان','required'],description,
    ['eventYear','سنة الحدث (تُقبل السنوات قبل الميلاد)','integer'],
    ['eventDate','التاريخ والوقت بصيغة ISO مع المنطقة الزمنية'],
    ['isApproximate','تاريخ تقريبي','enum',['false','true']],['category','التصنيف'],source]},
  landmarks: {title:'المعالم',requiredSource:true,fields:[['nameAr','الاسم العربي','required'],
    ['nameEn','الاسم الإنجليزي'],['landmarkType','نوع المعلم','enum',['HERITAGE_SITE','ARCHAEOLOGICAL','TRADITIONAL_BUILDING','SPRING','RELIGIOUS','VIEWPOINT','OTHER']],description,...coords,source]},
  heritage: {title:'التراث',fields:[name,['category','التصنيف','enum',['CRAFT','FOOD','AGRI_PRACTICE','CUSTOM','OTHER']],description,source]},
  economy: {title:'الاقتصاد والزراعة',requiredSource:true,fields:[name,
    ['category','التصنيف','enum',['CROP','LIVESTOCK','CRAFT','INDUSTRY','TRADE','OTHER']],description,
    ['isMajor','نشاط رئيسي','enum',['false','true']],year,source]},
  facilities: {title:'المرافق',requiredSource:true,fields:[name,
    ['facilityType','نوع المرفق','enum',['SCHOOL','CLINIC','LIBRARY','COMMUNITY_CENTER','PARK','SPORTS','OTHER']],description,...coords,year,source]}
};
// Mirrors z.iso.datetime({offset:true}) plus a calendar check; the server stays authoritative.
export function isoDateValid(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(String(value));
  if (!match) return false;
  const date = new Date(value), y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  const days = [31, y%4===0 && (y%100!==0 || y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
  return m>=1 && m<=12 && d>=1 && d<=days[m-1] && Number.isFinite(date.getTime()) && date.getUTCFullYear()>=1 && date.getUTCFullYear()<=9999;
}
export const writableVersion = record => Number.isSafeInteger(record?.version) && record.version > 0 && record.version <= 2147483646;
export const canEditContent = (user, record, kind) => writableVersion(record) && canEdit(user,record,kind);
export const canReviewContent = (user, record, action) => writableVersion(record) && canModerate(user,record,action);
export const contentFieldMarkup = (field,value) => fieldMarkup(field, typeof value === 'boolean' ? String(value) : value);
export function contentPayload(kind, values, original = null) {
  const config = CONTENT[kind], normalized = {...values};
  // Omitted adapter fields preserve existing values; actual forms supply all controls.
  for (const [key] of config.fields) if (!(key in normalized)) normalized[key] = original?.[key] ?? (['isMajor','isApproximate'].includes(key) ? 'false' : '');
  const prior = original && {...original};
  for (const key of ['isMajor','isApproximate']) {
    if (key in normalized) normalized[key] = String(normalized[key]);
    if (prior && key in prior) prior[key] = String(prior[key]);
  }
  const body = payloadFor(config.fields,normalized,prior);
  const fail = (key,message) => {throw new ApiError(400,'VALIDATION_ERROR',[{field:'body.'+key,message}]);};
  // Existing legacy null attribution may be retained; never allow clearing required attribution.
  if (config.requiredSource && ((!original && !body.sourceId) || ('sourceId' in body && !body.sourceId))) fail('sourceId','اختاري مصدراً لهذا السجل.');
  for (const [key,value] of Object.entries(body)) {
    const max = key === 'description' ? 5000 : key === 'category' && kind === 'events' ? 100 : ['name','nameAr','nameEn','title'].includes(key) ? 200 : null;
    if (max && value?.length > max) fail(key,tr(`الحد الأقصى ${max} حرف.`, `Maximum ${max} characters.`));
    if (['eventYear','asOfYear'].includes(key) && value != null && (value < -2147483648 || value > 2147483647)) fail(key,'السنة خارج النطاق المسموح.');
    if (['isMajor','isApproximate'].includes(key)) body[key] = value === 'true';
    if (key === 'eventDate' && value != null && !isoDateValid(value)) fail(key,'أدخلي تاريخاً صالحاً مثل 2026-01-01T12:00:00Z؛ للسنوات قبل الميلاد استخدمي سنة الحدث.');
  }
  if (original) body.version = original.version;
  return body;
}
