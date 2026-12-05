import { esc } from './render.js';
import { isEnglish, LABELS_EN } from './i18n.js';
export const IMG = (id, w = 1400) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=70`;
export const PHOTOS = {
  hero: { id: '1785440944109-4021897d9e13', alt: 'بستان زيتون وسنسلة حجرية تحت سماء زرقاء' },
  picking: { id: '1635097087993-1dbe24dbc2f9', alt: 'مزارعون يقطفون الزيتون عن الشجرة' },
  harvest: { id: '1753703986291-6f95a7f299ba', alt: 'فرز حبات الزيتون بعد القطاف' },
  rows: { id: '1762202754535-d455f57fd126', alt: 'صفوف أشجار الزيتون في بستان مشمس' },
  plough: { id: '1620901433789-1d2f85a93653', alt: 'فلاح يحرث الأرض بثورين' },
  village: { id: '1529080666093-e863229ff121', alt: 'قرية تحت سماء زرقاء' },
  rocks: { id: '1544475925-9199e8ed85ab', alt: 'شجرة بين الصخور' },
  net: { id: '1753703986174-95e74e094b0e', alt: 'زيتون وأوراق على شبكة القطاف' },
};
export const CARD_PHOTOS = ['rows', 'village', 'picking', 'rocks', 'harvest', 'plough', 'net', 'hero'];
export const photoFor = (key) => PHOTOS[CARD_PHOTOS[[...String(key)].reduce((a, c) => a + c.charCodeAt(0), 0) % CARD_PHOTOS.length]];

export const LABELS = {
  true: 'نعم', false: 'لا',
  CENSUS: 'تعداد', BOOK: 'كتاب', ARTICLE: 'مقال', GOVERNMENT: 'مصدر حكومي', WEBSITE: 'موقع إلكتروني', ORAL: 'رواية شفوية',
  ar: 'العربية', en: 'الإنجليزية',
  VERIFIED: 'موثّق', PENDING: 'قيد المراجعة', REJECTED: 'مرفوض',
  ADMIN: 'مدير', REVIEWER: 'مراجِع', EDITOR: 'محرّر',
  MUNICIPALITY: 'بلدية', VILLAGE_COUNCIL: 'مجلس قروي', PROJECT_COMMITTEE: 'لجنة مشاريع',
  FORMER: 'اسم سابق', HISTORICAL: 'اسم تاريخي', ALT_SPELLING: 'تهجئة أخرى', TRANSLITERATION: 'نقل حرفي',
  HERITAGE_SITE: 'موقع تراثي', ARCHAEOLOGICAL: 'أثري', TRADITIONAL_BUILDING: 'مبنى تقليدي', SPRING: 'عين ماء',
  RELIGIOUS: 'ديني', VIEWPOINT: 'إطلالة', OTHER: 'أخرى',
  CRAFT: 'حرفة', FOOD: 'طعام', AGRI_PRACTICE: 'ممارسة زراعية', CUSTOM: 'عادة',
  CROP: 'محصول', LIVESTOCK: 'ثروة حيوانية', INDUSTRY: 'صناعة', TRADE: 'تجارة',
  SCHOOL: 'مدرسة', CLINIC: 'عيادة', LIBRARY: 'مكتبة', COMMUNITY_CENTER: 'مركز مجتمعي', PARK: 'حديقة', SPORTS: 'رياضة',
};
export const L = (v) => (isEnglish() ? LABELS_EN[v] : null) ?? LABELS[v] ?? v ?? '—';
export const MODULES = [
  { key: 'landmarks', title: 'المعالم', name: (x) => (isEnglish() ? x.nameEn || x.nameAr : x.nameAr || x.nameEn), type: (x) => x.landmarkType },
  { key: 'heritage', title: 'التراث', name: (x) => x.name, type: (x) => x.category },
  { key: 'economy', title: 'الاقتصاد والزراعة', name: (x) => x.name, type: (x) => x.category, extra: (x) => (x.isMajor ? 'نشاط رئيسي' : '') + (x.asOfYear != null ? ` · ${x.asOfYear}` : '') },
  { key: 'facilities', title: 'المرافق', name: (x) => x.name, type: (x) => x.facilityType, extra: (x) => (x.asOfYear != null ? String(x.asOfYear) : '') },
  { key: 'events', title: 'أحداث تاريخية', name: (x) => x.title, type: (x) => x.category, extra: (x) => (x.eventYear != null ? `${x.isApproximate ? 'حوالي ' : ''}${x.eventYear}` : '') },
];


export const img = (p, w, cls = '') => `<img data-illustrative class="${esc(cls)}" src="${IMG(p.id, w)}" alt="صورة توضيحية عامة: ${esc(p.alt)}" loading="lazy">`;
export const statusBadge = s => `<span class="badge badge--${esc(s)}">${esc(L(s))}</span>`;
