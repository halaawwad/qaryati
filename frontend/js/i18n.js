// Arabic is the source and default language. English replaces exact UI strings only;
// stored records (names, descriptions, notes, titles) are never machine-translated.
const KEY = 'qaryati.lang';
let lang = 'ar';
export const getLang = () => lang;
export const isEnglish = () => lang === 'en';
// Inline bilingual UI text, for sentences with interpolated values.
export const tr = (ar, en) => lang === 'en' ? en : ar;
export function storedLang(storage) {
  try { return storage?.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; }
}
export function applyLang(doc, next) {
  lang = next === 'en' ? 'en' : 'ar';
  doc.documentElement.lang = lang;
  doc.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  return lang;
}
export function setLang(storage, doc, next) {
  try { storage?.setItem(KEY, next === 'en' ? 'en' : 'ar'); } catch { /* Applies for this page even if storage is blocked. */ }
  return applyLang(doc, next);
}
export const locale = () => lang === 'en' ? 'en-GB' : 'ar-PS';

export const LABELS_EN = {
  true: 'Yes', false: 'No',
  CENSUS: 'Census', BOOK: 'Book', ARTICLE: 'Article', GOVERNMENT: 'Government source', WEBSITE: 'Website', ORAL: 'Oral account',
  ar: 'Arabic', en: 'English', VERIFIED: 'Verified', PENDING: 'Pending review', REJECTED: 'Rejected', APPROVED: 'Approved',
  ADMIN: 'Admin', REVIEWER: 'Reviewer', EDITOR: 'Editor',
  MUNICIPALITY: 'Municipality', VILLAGE_COUNCIL: 'Village council', PROJECT_COMMITTEE: 'Project committee',
  FORMER: 'Former name', HISTORICAL: 'Historical name', ALT_SPELLING: 'Alternative spelling', TRANSLITERATION: 'Transliteration',
  HERITAGE_SITE: 'Heritage site', ARCHAEOLOGICAL: 'Archaeological', TRADITIONAL_BUILDING: 'Traditional building', SPRING: 'Spring',
  RELIGIOUS: 'Religious', VIEWPOINT: 'Viewpoint', OTHER: 'Other', CRAFT: 'Craft', FOOD: 'Food', AGRI_PRACTICE: 'Agricultural practice',
  CUSTOM: 'Custom', CROP: 'Crop', LIVESTOCK: 'Livestock', INDUSTRY: 'Industry', TRADE: 'Trade',
  SCHOOL: 'School', CLINIC: 'Clinic', LIBRARY: 'Library', COMMUNITY_CENTER: 'Community centre', PARK: 'Park', SPORTS: 'Sports',
};

const EN = {
  'الرئيسية': 'Home', 'القرى': 'Villages', 'المصادر': 'Sources', 'عن المنصة': 'About', 'دخول': 'Sign in', 'خروج': 'Sign out',
  'انضم كمحرّر': 'Join as editor', 'المراجعة': 'Review', 'المستخدمون': 'Users', 'طلبات التغيير': 'Change requests', 'سجلاتي': 'My records',
  'الجلسة تحتاج التحقق': 'Session needs verification', 'قريتي': 'Qaryati', 'السكان حسب السنة؛ القيم والمصادر في الجدول التالي': 'Population by year; values and sources are in the following table', 'بستان زيتون وسنسلة حجرية تحت سماء زرقاء': 'An olive grove and a stone terrace wall under a blue sky', 'مزارعون يقطفون الزيتون عن الشجرة': 'Farmers picking olives from the tree', 'فرز حبات الزيتون بعد القطاف': 'Sorting olives after the harvest', 'صفوف أشجار الزيتون في بستان مشمس': 'Rows of olive trees in a sunny grove', 'فلاح يحرث الأرض بثورين': 'A farmer ploughing with two oxen', 'قرية تحت سماء زرقاء': 'A village under a blue sky', 'شجرة بين الصخور': 'A tree among rocks', 'زيتون وأوراق على شبكة القطاف': 'Olives and leaves on a harvest net', '— صور توضيحية عامة': '— generic illustrative photos', 'المصدر:': 'Source:', 'أي شخص يقرأ. المحرّر يضيف معلومة مع مصدرها فتدخل': 'Anyone can read. An editor adds information with its source and it enters', '. المراجِع يوثّقها أو يرفضها. وكل تعديل محفوظ في سجل التدقيق: من غيّر، ومتى، وماذا كان قبله.': '. A reviewer verifies or rejects it. Every change is kept in the audit log: who changed it, when, and what it was before.', 'المسافة غير متاحة': 'Distance unavailable', 'العلاقات المسجّلة': 'Recorded relations',
  'ذاكرة الأرض والناس': 'Memory of the land and its people', 'ابحث': 'Search', 'كل القرى': 'All villages', 'قرى من فلسطين': 'Villages of Palestine',
  'من الشمال إلى الجنوب': 'From north to south', 'المحافظات': 'Governorates', 'التقسيم الإداري': 'Administrative division',
  'الأرض والناس': 'Land and people', 'موسم الزيتون، ذاكرة كل قرية': 'Olive season, every village’s memory', 'صور توضيحية عامة': 'Generic illustrative photos',
  'محافظة': 'Governorates', 'قرية موثّقة': 'Verified villages', 'قرية مسجّلة · جميع حالات المراجعة': 'Registered villages · all review states',
  'مصدر مسجّل · جميع حالات المراجعة': 'Registered sources · all review states', 'دليل القرى': 'Village directory', 'إضافة قرية': 'Add village',
  'كل المحافظات': 'All governorates', 'الاسم (أ ← ي)': 'Name (A → Z)', 'الاسم (ي ← أ)': 'Name (Z → A)', 'الأعلى ارتفاعاً': 'Highest elevation', 'الأحدث إضافة': 'Newest',
  'صورة توضيحية عامة، وليست توثيقاً للقرية': 'Generic illustrative photo, not a photo of this village',
  'عرض قرى هذه الصفحة على الخريطة': 'Show this page’s villages on the map', 'الخريطة': 'Map',
  'عن القرية': 'About the village', 'السكان عبر السنين': 'Population over the years', 'الأرض وما عليها': 'Land and what is on it',
  'الأسماء البديلة': 'Alternative names', 'بطاقة القرية': 'Village card', 'بالأرقام': 'In numbers', 'قرى قريبة': 'Nearby villages',
  'مراجعة القرية': 'Village review', 'اكتمال البيانات': 'Data completeness', 'المحافظة': 'Governorate', 'الهيئة المحلية': 'Local authority',
  'رمز PCBS': 'PCBS code', 'الارتفاع': 'Elevation', 'المساحة': 'Area', 'الإحداثيات': 'Coordinates', 'على الخريطة': 'On the map',
  'المعالم': 'Landmarks', 'المرافق': 'Facilities', 'الأنواع': 'Types', 'التراث': 'Heritage', 'الاقتصاد والزراعة': 'Economy & agriculture',
  'أحداث تاريخية': 'Historical events', 'الأحداث التاريخية': 'Historical events', 'السكان': 'Population',
  'إدارة القرية': 'Manage village', 'إدارة الأسماء': 'Manage names', 'مراجعة الموقع الجغرافي': 'Geographic review',
  'جميع سجلات السكان': 'All population records', 'إضافة سجل سكان': 'Add population record', 'العلاقات المسجّلة': 'Recorded relations',
  'توثيق': 'Verify', 'رفض': 'Reject', 'حذف': 'Delete', 'حفظ': 'Save', 'تعديل السجل': 'Edit record', 'حفظ التعديل': 'Save changes',
  'السابق': 'Previous', 'التالي': 'Next', 'إعادة المحاولة': 'Retry', 'تطبيق': 'Apply', 'عرض': 'Show', 'تطبيق المرشحات': 'Apply filters',
  'جارٍ التحميل…': 'Loading…', 'جارٍ تحميل القرية…': 'Loading village…', 'جارٍ الإرسال…': 'Sending…', 'يرجى الانتظار': 'Please wait',
  'لا توجد سجلات.': 'No records.', 'لا توجد سجلات لهذا القسم.': 'No records in this section.', 'لا توجد أسماء بديلة مسجّلة.': 'No alternative names recorded.',
  'لا توجد علاقات قرب مسجّلة.': 'No nearby relations recorded.', 'لا توجد إحداثيات بعد.': 'No coordinates yet.', 'ما في قرى بهذا البحث.': 'No villages match this search.',
  'الصفحة غير موجودة': 'Page not found', 'القرية غير موجودة': 'Village not found', 'رجوع للقرى': 'Back to villages',
  'موثّق': 'Verified', 'قيد المراجعة': 'Pending review', 'مرفوض': 'Rejected', 'تمت الموافقة': 'Approved', 'سحبه مقدّم الطلب': 'Withdrawn by requester',
  'المصدر غير متاح': 'Source unavailable', 'عرض المصدر': 'View source', 'دون مصدر': 'No source', 'اختيار مصدر': 'Choose a source',
  'استعراض المصادر': 'Browse sources', 'تحديث هذه الصفحة': 'Refresh this page', 'إضافة مصدر': 'Add source', 'نوع المصدر': 'Source type',
  'حالة المراجعة': 'Review status', 'جميع الأنواع': 'All types', 'جميع الحالات': 'All statuses', 'العنوان': 'Title', 'المؤلف': 'Author',
  'الناشر': 'Publisher', 'سنة النشر': 'Publication year', 'الرابط': 'URL', 'نص الاستشهاد': 'Citation', 'السنة': 'Year', 'الاستشهاد': 'Citation',
  'معرّف المصدر': 'Source ID', 'تعديل المصدر': 'Edit source', 'زيارة المصدر الخارجي': 'Visit external source', 'الرابط الخارجي غير متاح.': 'No external link.',
  'العودة إلى الدليل': 'Back to directory', 'دليل المصادر': 'Source directory', 'الاسم العربي': 'Arabic name', 'الاسم الإنجليزي': 'English name',
  'الرابط المختصر': 'Slug', 'خط العرض': 'Latitude', 'خط الطول': 'Longitude', 'الارتفاع بالمتر': 'Elevation (m)', 'المساحة بالدونم': 'Area (dunums)',
  'أصل الاسم': 'Name origin', 'وصف الموقع': 'Location description', 'نبذة تاريخية': 'Historical overview', 'الاسم': 'Name', 'اللغة': 'Language',
  'نوع الاسم': 'Name type', 'من سنة': 'From year', 'إلى سنة': 'To year', 'المصدر (اختياري)': 'Source (optional)', 'إضافة الاسم': 'Add name', 'إضافة اسم': 'Add a name',
  'الوصف': 'Description', 'التصنيف': 'Category', 'نوع المعلم': 'Landmark type', 'نوع المرفق': 'Facility type', 'نشاط رئيسي': 'Major activity',
  'السنة المرجعية': 'Reference year', 'تاريخ تقريبي': 'Approximate date', 'نعم': 'Yes', 'لا': 'No', 'غير متاح': 'Not available',
  'المصدر (مطلوب عند الإضافة أو الاستبدال)': 'Source (required when adding or replacing)', 'المصدر (مطلوب)': 'Source (required)',
  'عدد السكان': 'Population', 'التاريخ المرجعي': 'Reference date', 'النوع': 'Type', 'ملاحظات': 'Notes', 'قيمة تقديرية': 'Estimate',
  'تقدير': 'Estimate', 'التفضيل': 'Preference', 'التفاصيل': 'Details', 'عرض السجل': 'View record', 'تعديل السجل ': 'Edit record',
  'تغيير الدور': 'Change role', 'تعطيل الحساب': 'Deactivate account', 'تفعيل الحساب': 'Activate account', 'إدارة المستخدمين': 'User management',
  'الدور': 'Role', 'الحالة': 'Status', 'البريد': 'Email', 'أُنشئ': 'Created', 'آخر تحديث': 'Last updated', 'نشط': 'Active', 'معطّل': 'Inactive',
  'كل الأدوار': 'All roles', 'الكل': 'All', 'بحث بالاسم أو البريد': 'Search by name or email', 'العودة إلى المستخدمين': 'Back to users', 'أنتِ': 'You',
  'مساحة المراجعة': 'Review workspace', 'القسم': 'Section', 'كل الأقسام': 'All sections', 'القرية (اسم أو رابط مختصر)': 'Village (name or slug)',
  'صفحة القرية': 'Village page', 'طابور طلبات التغيير': 'Change request queue', 'طلبات التغيير الخاصة بي': 'My change requests',
  'طلب تغيير': 'Change request', 'طلب تغيير لسجل سكان': 'Population record change request', 'العودة إلى طلبات التغيير': 'Back to change requests',
  'الموافقة وتطبيق التعديل': 'Approve and apply', 'رفض الطلب': 'Reject request', 'سحب الطلب': 'Withdraw request', 'إرسال طلب التغيير': 'Submit change request',
  'مقدّم الطلب': 'Requested by', 'السبب': 'Reason', 'تعليق المراجِع': 'Reviewer comment', 'الحقل': 'Field', 'القيمة الحالية': 'Current value', 'القيمة المقترحة': 'Proposed value',
  'القيم الحالية مقابل المقترحة': 'Current versus proposed values', 'الطلب': 'Request', 'الحقول المقترحة': 'Proposed fields', 'عرض الطلب': 'View request',
  'مستخدم آخر': 'Another user', 'اقتراح تعديل (طلب تغيير)': 'Propose a change (change request)', 'جعلها القيمة المفضّلة لهذه السنة': 'Make preferred for this year',
  'طلب المرشحين من الخادم': 'Request candidates from server', 'تطبيق المرشح المختار': 'Apply selected candidate', 'المرشحون': 'Candidates',
  'الإحداثيات الحالية': 'Current coordinates', 'آخر إثراء جغرافي': 'Last geographic enrichment', 'العودة إلى القرية': 'Back to village',
  'تكبير': 'Zoom in', 'تصغير': 'Zoom out', 'إعادة ضبط العرض': 'Reset view', 'القسم ': 'Section', 'السجلات': 'Records', 'المراجعة ': 'Review',
  'السنوات': 'Years', 'لا ينطبق': 'Not applicable', 'إضافة': 'Add', 'إضافة أول سجل': 'Add first record', 'متوفر': 'Present', 'جزئي': 'Partial', 'غير متوفر': 'Missing',
  'استكمال بيانات القرية': 'Complete village data', 'السجلات حسب القسم': 'Records by section', 'لا توجد سجلات': 'No records',
  'تسجيل الدخول': 'Sign in', 'إنشاء حساب': 'Create account', 'البريد الإلكتروني': 'Email', 'كلمة المرور': 'Password', 'الاسم الكامل': 'Full name',
  'كيف تعمل قريتي؟': 'How does Qaryati work?', 'الأدوار': 'Roles', 'زائر': 'Visitor', 'محرّر': 'Editor', 'مراجِع': 'Reviewer', 'مدير': 'Admin',
  'يقرأ كل شيء': 'Reads everything', 'يضيف ويعدّل ما أضافه قبل المراجعة': 'Adds and edits own entries before review',
  'يوثّق ويرفض ويوافق على طلبات التعديل': 'Verifies, rejects and approves change requests', 'يحذف ويدير المستخدمين': 'Deletes and manages users',
  'عن المنصة ': 'About', 'المعلومة ومصدرها وحالة مراجعتها': 'Information, its source and its review status',
  'معرفة موثّقة ومراجَعة عن القرى الفلسطينية: كل معلومة لها مصدر، وكل تعديل محفوظ.': 'Sourced, reviewed knowledge about Palestinian villages: every fact has a source and every change is recorded.',
  'البيانات من PCBS وARIJ وUNESCO وOpenStreetMap.': 'Data from PCBS, ARIJ, UNESCO and OpenStreetMap.',
  'هذه الصفحة للمراجعين والمديرين.': 'This page is for reviewers and admins.', 'هذه الصفحة للمديرين فقط.': 'This page is for admins only.',
  'الإضافة متاحة للمساهمين بعد تسجيل الدخول.': 'Adding is available to contributors after signing in.', 'يلزم تسجيل الدخول.': 'Sign-in required.',
  'هذا الإجراء غير متاح لحسابك.': 'This action is not available for your account.', 'إدارة المحتوى': 'Content management',
  'تعذّر تحميل السجل': 'Could not load the record', 'إعادة تحميل السجل': 'Reload record', 'العودة إلى القائمة': 'Back to list',
  'التحقق في القائمة': 'Check the list', 'إعادة تحميل البيانات (تجاهل التعديلات)': 'Reload data (discard edits)', 'إعادة تحميل البيانات': 'Reload data',
  'راجعي الحقول المدخلة.': 'Please check the fields.', 'هذا الحقل مطلوب.': 'This field is required.', 'اختاري قيمة من القائمة.': 'Choose a value from the list.',
  'أدخلي رقماً صالحاً.': 'Enter a valid number.', 'معرّف غير صالح.': 'Invalid identifier.', 'لم تتغير أي قيمة.': 'No value changed.',
  'يلزم تسجيل الدخول مجدداً لاستعادة الجلسة بأمان.': 'Please sign in again to restore your session safely.',
  'لا تملكين صلاحية تنفيذ هذا الإجراء.': 'You do not have permission for this action.', 'السجل غير موجود.': 'Record not found.',
  'تعارض مع البيانات الحالية. حدّثي الصفحة وراجعي القيم.': 'Conflict with current data. Refresh and review the values.',
  'طلبات كثيرة. انتظري قبل المحاولة مجدداً.': 'Too many requests. Wait before retrying.', 'تعذّر إكمال الطلب. حاولي لاحقاً.': 'The request could not be completed. Try again later.',
  'تعذّر الاتصال بالخادم. تحققي من الاتصال قبل المحاولة مجدداً.': 'Could not reach the server. Check your connection before retrying.',
  'انتهت مهلة الطلب. قد تكون العملية نُفذت؛ تحققي قبل إعادة الإرسال.': 'The request timed out. It may have been applied; check before resubmitting.',
  'تغيّرت الجلسة. أعيدي فتح الصفحة.': 'The session changed. Reopen the page.', 'تم تسجيل الخروج': 'Signed out',
  'اختاري المحافظة': 'Choose a governorate', 'دون هيئة محلية': 'No local authority', 'اختاري مرشحاً واحداً.': 'Choose one candidate.',
  'التأكيد اليدوي مطلوب.': 'Manual confirmation is required.', 'اكتبي سبب الرفض.': 'Write a rejection reason.', 'الدور لم يتغير.': 'The role did not change.',
  'الوضع الداكن': 'Dark mode', 'الوضع الفاتح': 'Light mode',
  'للمحرّرين والمراجِعين. القراءة متاحة للجميع بدون حساب.': 'For editors and reviewers. Reading needs no account.', 'ما عندك حساب؟': 'No account?',
  'سجّلي كمحرّرة': 'Register as an editor', 'انضمي كمحرّرة': 'Join as an editor', 'إنشاء الحساب': 'Create account',
  'أضيفي معلومة عن قريتك مع مصدرها، ويراجعها فريق المراجعة قبل اعتمادها.': 'Add information about your village with its source; reviewers check it before it is accepted.',
  'كلمة المرور (8 أحرف على الأقل، حتى 72 بايت UTF-8)': 'Password (at least 8 characters, up to 72 UTF-8 bytes)', 'تم إنشاء حسابك كمحرّرة': 'Your editor account was created',
  'الواجهة متصلة بـ': 'Connected to', 'الصور من': 'Photos from', 'البحث عن قرية': 'Search for a village', 'ترتيب القرى': 'Sort villages',
  'ابحث عن قرية': 'Search for a village', 'ابحثي عن قرية: بيتا، بتير، جيوس…': 'Search a village: Beita, Battir, Jayyous…',
  'بحث بالاسم العربي أو الإنجليزي أو الاسم البديل': 'Search by Arabic, English or alternative name', 'أقسام القرية': 'Village sections',
  'صفحات السجلات': 'Record pages', 'السنة السابقة': 'Previous year', 'التغير': 'Change', 'النسبة': 'Percent', 'المراجعة': 'Review',
  'جميع القيم، بما فيها القيم غير المفضّلة': 'All values, including non-preferred ones', 'القيم المفضّلة المستخدمة في النمو': 'Preferred values used for growth',
  'مفضّل (لا يعني موثّقاً)': 'Preferred (does not mean verified)', 'غير مفضّل': 'Not preferred', 'قيمة غير تقديرية بحسب السجل': 'Not an estimate, per the record',
  'اللغة: English': 'Language: Arabic', 'English': 'العربية',
  // Final completion: messages, validation, recovery, empty states, admin, geo, population.
  'الإجماليات أدناه تخص نتائج هذا البحث فقط.': 'The totals below cover this search only.', 'مستخدم': 'User',
  'لا يمكنك تغيير دورك أو تعطيل حسابك. يجب أن يبقى مدير نشط واحد على الأقل؛ الخادم يرفض إزالة آخر مدير.': 'You cannot change your own role or deactivate your own account. At least one active admin must remain; the server refuses to remove the last admin.',
  'أهلاً': 'Hello', 'المصدر': 'Source', 'سنة الحدث (تُقبل السنوات قبل الميلاد)': 'Event year (BCE years accepted)',
  'التاريخ والوقت بصيغة ISO مع المنطقة الزمنية': 'Date and time in ISO format with a time zone', 'اختاري مصدراً لهذا السجل.': 'Choose a source for this record.',
  'السنة خارج النطاق المسموح.': 'The year is outside the allowed range.',
  'أدخلي تاريخاً صالحاً مثل 2026-01-01T12:00:00Z؛ للسنوات قبل الميلاد استخدمي سنة الحدث.': 'Enter a valid date such as 2026-01-01T12:00:00Z; for BCE years use the event year.',
  'المصدر الحالي (تعذّر تحميل العنوان)': 'Current source (title could not be loaded)', 'التعديل غير متاح لهذا السجل من حسابك حالياً.': 'Editing this record is not available from your account right now.',
  'حذف هذا السجل؟ سيختفي من العرض العام.': 'Delete this record? It will disappear from public view.', 'النبذة التاريخية': 'Historical overview',
  'لا يمكن للمحرّر تعديل سجل تمت مراجعته مباشرة، ولم يُحفظ التعديل. يمكن تقديم طلب تغيير حالياً لسجلات السكان الموثّقة فقط؛ لغير ذلك تواصلي مع مراجِع.': 'Editors cannot directly edit a reviewed record, and the change was not saved. A change request is currently available for verified population records only; otherwise contact a reviewer.',
  'لا يمكنك تغيير دورك أو تعطيل حسابك.': 'You cannot change your own role or deactivate your own account.', 'يجب أن يبقى مدير نشط واحد على الأقل.': 'At least one active admin must remain.',
  'المستخدم غير موجود.': 'User not found.', 'البريد الإلكتروني أو كلمة المرور غير صحيحة.': 'The email or password is incorrect.', 'البريد الإلكتروني مسجّل مسبقاً.': 'This email is already registered.',
  'تعذّر تأكيد تجديد الجلسة. سجّلي الدخول مجدداً؛ لن نعيد استخدام بيانات التجديد.': 'The session renewal could not be confirmed. Sign in again; the renewal data will not be reused.',
  'تخزين الجلسة غير متاح. اسمحي بالتخزين لتسجيل الدخول.': 'Session storage is unavailable. Allow storage to sign in.', 'تم إنشاء الحساب، لكن تعذّر الدخول. انتقلي إلى تسجيل الدخول.': 'The account was created, but signing in failed. Go to sign in.',
  'حجم الطلب أكبر من المسموح.': 'The request is larger than allowed.', 'أدخلي اسماً من 1 إلى 200 حرف.': 'Enter a name of 1 to 200 characters.', 'اختاري اللغة.': 'Choose the language.',
  'اختاري النوع.': 'Choose the type.', 'أدخلي بريداً إلكترونياً صالحاً.': 'Enter a valid email address.', 'أدخلي كلمة المرور.': 'Enter the password.', 'أدخلي الاسم الكامل.': 'Enter the full name.',
  'كلمة المرور: 8 أحرف على الأقل و72 بايت UTF-8 كحد أقصى.': 'Password: at least 8 characters and at most 72 UTF-8 bytes.', 'قيمة غير صالحة': 'Invalid value',
  'مطابق': 'Matches', 'غير مؤكد': 'Unconfirmed', 'الخدمة الجغرافية غير مفعّلة أو غير متاحة حالياً. لم يتغير شيء.': 'The geographic service is disabled or unavailable right now. Nothing changed.',
  'المرشح غير صالح أو انتهت صلاحيته. اطلبي المرشحين مجدداً قبل الاختيار.': 'The candidate is invalid or expired. Request candidates again before choosing.',
  'تغيّرت القرية أو استُخدم المرشح أو توجد إحداثيات تتطلب تأكيد الاستبدال. اطلبي المرشحين مجدداً.': 'The village changed, the candidate was used, or existing coordinates need overwrite confirmation. Request candidates again.',
  'يبحث الخادم بالاسم المخزّن للقرية ويعيد حتى خمسة مرشحين. كل مرشح يحتاج تحققاً يدوياً حتى لو كان الاسم مطابقاً. التطبيق يعيد حالة القرية إلى «قيد المراجعة».': 'The server searches by the village\'s stored name and returns up to five candidates. Each candidate needs manual checking even if the name matches. Applying returns the village to "pending review".',
  'جارٍ طلب المرشحين…': 'Requesting candidates…', 'لا يوجد مرشح موثوق لهذه القرية. لم تُخترع أي إحداثيات.': 'There is no reliable candidate for this village. No coordinates were invented.',
  'تغيّرت نسخة القرية منذ تحميل الصفحة. أعيدي تحميل الصفحة قبل الاختيار.': 'The village version changed since the page loaded. Reload the page before choosing.',
  'تحققت يدوياً من أن الموقع المختار يخص هذه القرية': 'I manually checked that the chosen location belongs to this village', 'مرشحو الموقع': 'Location candidates', 'الموقع الحالي:': 'Current location:',
  'مرشح': 'Candidate', 'القرية لها إحداثيات؛ أكدي الاستبدال صراحة.': 'The village has coordinates; confirm the overwrite explicitly.', 'انتهت صلاحية المرشح. اطلبي المرشحين مجدداً.': 'The candidate expired. Request candidates again.',
  'الصورة التوضيحية غير متاحة': 'Illustrative image unavailable',
  'قد يكون السجل أُنشئ بالفعل. تحققي من القائمة قبل بدء إضافة جديدة. لن نعيد الإرسال تلقائياً.': 'The record may already have been created. Check the list before starting a new one. Nothing is resent automatically.',
  'تعذّر تأكيد الحفظ. أعيدي تحميل السجل للتحقق من البيانات قبل أي إجراء آخر.': 'The save could not be confirmed. Reload the record to check the data before any other action.',
  'مغادرة القيم غير المحفوظة والتحقق من البيانات؟': 'Leave unsaved values and check the data?', 'التحقق في القائمة': 'Check in the list', 'إعادة تحميل البيانات (تجاهل التعديلات)': 'Reload data (discard changes)',
  'مصدر أصل الاسم (اختياري)': 'Name origin source (optional)', 'حروف إنجليزية صغيرة وأرقام وشرطات مفردة، حتى 100 حرف.': 'Lowercase English letters, digits and single hyphens, up to 100 characters.',
  'رابط HTTP أو HTTPS دون بيانات دخول.': 'An HTTP or HTTPS link without credentials.', 'سنة النشر خارج النطاق.': 'The publication year is out of range.', 'القيمة يجب أن تكون موجبة.': 'The value must be positive.',
  'أدخلي الإحداثيين معاً أو امسحيهما معاً.': 'Enter both coordinates or clear both.', 'خط العرض بين -90 و90.': 'Latitude between -90 and 90.', 'خط الطول بين -180 و180.': 'Longitude between -180 and 180.',
  'بداية الفترة لا تتجاوز نهايتها.': 'The period start cannot be after its end.',
  'قد يكون السجل أُنشئ بالفعل. تحققي من الدليل قبل بدء إضافة جديدة. لن نعيد الإرسال تلقائياً.': 'The record may already have been created. Check the directory before starting a new one. Nothing is resent automatically.',
  'التحقق في الدليل': 'Check in the directory', 'تعذّر تأكيد الحفظ. أعيدي تحميل السجل للتحقق من البيانات قبل أي إجراء آخر. لن نعيد الإرسال تلقائياً.': 'The save could not be confirmed. Reload the record to check the data before any other action. Nothing is resent automatically.',
  'السنة غير متاحة': 'Year unavailable', 'نوع المصدر': 'Source type', 'المؤلف': 'Author', 'الناشر': 'Publisher', 'السنة': 'Year', 'الاستشهاد': 'Citation', 'معرّف المصدر': 'Source ID',
  'سياسة الخادم لا تسمح بالتعديل المباشر للمصدر المرفوض.': 'Server policy does not allow directly editing a rejected source.', 'انتظري تحميل المراجع أو أعيدي المحاولة.': 'Wait for the reference lists to load, or retry.',
  'الهيئة الحالية غير متاحة في القائمة': 'The current authority is not in the list', 'إعادة تحميل الهيئات': 'Reload authorities', 'إعادة تحميل المحافظات': 'Reload governorates',
  'إدارة أسماء': 'Manage names of', 'العودة للقرية': 'Back to the village', 'افتحي الاسم لتعديله أو مراجعته بحسب صلاحياتك.': 'Open a name to edit or review it, according to your permissions.',
  'لا توجد أسماء.': 'No names.', 'حذف هذا الاسم البديل؟': 'Delete this alternative name?', 'الجلسة تحتاج التحقق': 'The session needs checking',
  'أسماء القرى الفلسطينية وتاريخها وسكانها ومعالمها وزرعها، مع المصادر المتاحة وحالة مراجعة كل سجل.': 'The names, history, population, landmarks and agriculture of Palestinian villages, with available sources and the review status of each record.',
  'لا توجد قرى مسجّلة.': 'No villages recorded.', 'لا توجد محافظات.': 'No governorates.', 'قرية': 'Village', 'خريطة قرى هذه الصفحة': 'Map of the villages on this page',
  'الموقع:': 'Location:', 'أصل الاسم:': 'Name origin:', 'جارٍ تحميل الخريطة…': 'Loading the map…', 'السجلات النشطة بجميع حالات المراجعة': 'Active records in every review status',
  'تعذّر تأكيد الحفظ. تحققي من البيانات قبل أي إجراء آخر.': 'The save could not be confirmed. Check the data before any other action.',
  'تم حفظ الإجراء. القائمة أدناه تعرض البيانات الحالية.': 'The action was saved. The list below shows the current data.', 'مكان غير متاح': 'Place unavailable',
  'ضمن 15 كم حسب الإحداثيات': 'Within 15 km by coordinates', 'لا توجد قرى ضمن 15 كم.': 'No villages within 15 km.', 'إدارة': 'Manage', 'اسم بديل': 'Alternative name', 'عربي': 'Arabic',
  'أضف الاسم (يُراجع قبل التوثيق)': 'Add the name (reviewed before verification)', 'سجّلي الدخول': 'Sign in', 'لإضافة اسم بديل.': 'to add an alternative name.',
  'تمت إضافة الاسم، بانتظار المراجعة': 'The name was added and awaits review',
  'حين تختلف المصادر، مثل رقمين مختلفين لسكان القرية في نفس السنة، لا يُمسح أحدهما: يبقى الاثنان، ويختار المراجِع الرقم المفضّل.': 'When sources disagree, such as two population figures for the same year, neither is deleted: both remain, and a reviewer chooses the preferred figure.',
  'الجهاز المركزي للإحصاء الفلسطيني (PCBS)، معهد الأبحاث التطبيقية (ARIJ)، اليونسكو، OpenStreetMap وGeoNames.': 'Palestinian Central Bureau of Statistics (PCBS), Applied Research Institute – Jerusalem (ARIJ), UNESCO, OpenStreetMap and GeoNames.',
  'تاريخ مرجعي بصيغة ISO مع المنطقة الزمنية (اختياري)': 'Reference date in ISO format with a time zone (optional)', 'اختاري مصدراً لسجل السكان.': 'Choose a source for the population record.',
  'لا يمكن إزالة مصدر سجل السكان.': 'The source of a population record cannot be removed.', 'عدد صحيح من 1 إلى 2147483647.': 'A whole number from 1 to 2147483647.',
  'السنة بين 1800 و2100.': 'Year between 1800 and 2100.', 'أدخلي تاريخاً مثل 2017-12-01T00:00:00Z.': 'Enter a date such as 2017-12-01T00:00:00Z.', 'الحد الأقصى 5000 حرف.': 'Maximum 5000 characters.',
  'يمكن تسجيل أكثر من قيمة للسنة نفسها من مصادر مختلفة؛ يختار المراجِع القيمة المفضّلة لاحقاً.': 'More than one value can be recorded for the same year from different sources; a reviewer chooses the preferred value later.',
  'سجل سكان': 'Population record', 'السجل المرفوض لا يُعدّل مباشرة.': 'A rejected record cannot be edited directly.',
  'لا يمكن التحقق من ملكيتك لهذا السجل من البيانات المتاحة، لذا التعديل المباشر غير معروض.': 'Your ownership of this record cannot be confirmed from the available data, so direct editing is not offered.',
  'التعديل غير متاح لهذا السجل.': 'Editing is not available for this record.', 'حذف سجل السكان هذا؟ سيختفي من العرض العام.': 'Delete this population record? It will disappear from public view.',
  'جعل هذه القيمة مفضّلة لهذه السنة؟': 'Make this value preferred for this year?', 'فارغ': 'Empty', 'غير تقديري': 'Not an estimate',
  'طلبات التغيير متاحة للمحرّرين والمراجعين بعد تسجيل الدخول.': 'Change requests are available to signed-in editors and reviewers.',
  'طلبات التغيير مدعومة حالياً لتعديل سجلات السكان الموثّقة فقط.': 'Change requests are currently supported only for editing verified population records.', 'مرفوض أو مسحوب': 'Rejected or withdrawn',
  'نسخة السجل عند الإرسال': 'Record version when submitted', 'تاريخ السحب': 'Withdrawn on', 'تاريخ المراجعة': 'Reviewed on', 'تعليق المراجعة (مطلوب للرفض، اختياري للموافقة)': 'Review comment (required to reject, optional to approve)',
  'الموافقة ستطبّق التعديل على سجل السكان. متابعة؟': 'Approving applies the change to the population record. Continue?', 'رفض طلب التغيير؟': 'Reject the change request?', 'سحب طلب التغيير؟ لا يمكن التراجع.': 'Withdraw the change request? This cannot be undone.',
  'لا توجد قيم مفضّلة لحساب النمو.': 'No preferred values to compute growth.', 'لا توجد سنوات كافية لحساب النمو.': 'Not enough years to compute growth.',
  'النمو من القيم المفضّلة؛ التفضيل لا يعني التوثيق. واجهة النمو لا تعرض حالة مراجعة السجلات. راجع جدول السجلات أدناه.': 'Growth uses preferred values; preferred does not mean verified. The growth view does not show record review status. See the records table below.',
  'بيانات الصفحات غير متاحة': 'Paging data unavailable', 'بيانات الصفحات غير متاحة.': 'Paging data unavailable.', 'تغيّرت الصفحات أثناء التحميل. أعد المحاولة.': 'The pages changed while loading. Try again.',
  'المصدر محذوف أو غير متاح': 'The source is deleted or unavailable', 'تعذّر تحميل عنوان المصدر؛ عرض التفاصيل': 'The source title could not be loaded; view details',
  'استعرضي صفحة من المصادر لاختيار عنوان؛ لا يجري تحميل الدليل كاملاً.': 'Browse a page of sources to choose a title; the whole directory is not loaded.', 'جارٍ تحميل المصادر…': 'Loading sources…',
  'لا توجد مصادر في هذه الصفحة. الاختيار الحالي محفوظ.': 'No sources on this page. The current selection is kept.', 'إعادة تحميل المصادر': 'Reload sources', 'قريتي': 'Qaryati',
  'صورة توضيحية عامة: بستان زيتون وسنسلة حجرية تحت سماء زرقاء': 'Generic illustrative photo: an olive grove and a stone terrace wall under a blue sky',
  'صورة توضيحية عامة: مزارعون يقطفون الزيتون عن الشجرة': 'Generic illustrative photo: farmers picking olives from the tree', 'صورة توضيحية عامة: فرز حبات الزيتون بعد القطاف': 'Generic illustrative photo: sorting olives after the harvest',
  'صورة توضيحية عامة: صفوف أشجار الزيتون في بستان مشمس': 'Generic illustrative photo: rows of olive trees in a sunny grove', 'صورة توضيحية عامة: فلاح يحرث الأرض بثورين': 'Generic illustrative photo: a farmer ploughing with two oxen',
  'صورة توضيحية عامة: قرية تحت سماء زرقاء': 'Generic illustrative photo: a village under a blue sky', 'صورة توضيحية عامة: شجرة بين الصخور': 'Generic illustrative photo: a tree among rocks',
  'صورة توضيحية عامة: زيتون وأوراق على شبكة القطاف': 'Generic illustrative photo: olives and leaves on a harvest net',
  // Signed-in helper sentences rendered as single text nodes (found in the Phase 11 authenticated browser pass).
  'طلبات التغيير مدعومة حالياً لتعديل سجلات السكان الموثّقة فقط. لا يمكن الموافقة على طلب قدّمتِه بنفسك.': 'Change requests are currently supported only for editing verified population records. You cannot approve a request you submitted.',
  'طلبات التغيير مدعومة حالياً لتعديل سجلات السكان الموثّقة فقط. تظهر هنا طلباتك فقط.': 'Change requests are currently supported only for editing verified population records. Only your requests are shown here.',
  'تُرسل الحقول المتغيرة فقط؛ الحقل الاختياري الفارغ يُمسح.': 'Only changed fields are sent; an emptied optional field is cleared.',
  'الحقول الاختيارية الفارغة تُحذف قيمها عند التعديل؛ الحقول غير المتغيرة لا تُرسل.': 'Emptied optional fields have their values removed on edit; unchanged fields are not sent.',
  'تُرسل الحقول المتغيرة فقط.': 'Only changed fields are sent.',
  'المصدر مطلوب عند الإضافة أو الاستبدال. استعرضي صفحة من المصادر لاختيار عنوان؛ لا يجري تحميل الدليل كاملاً.': 'A source is required when adding or replacing. Browse a page of sources to choose a title; the whole directory is not loaded.',
  'اختياري. استعرضي صفحة من المصادر لاختيار عنوان؛ لا يجري تحميل الدليل كاملاً.': 'Optional. Browse a page of sources to choose a title; the whole directory is not loaded.',
  'الحقول الفارغة الاختيارية تُمسح عند تغييرها؛ القيم غير المتغيرة تبقى محفوظة.': 'Emptied optional fields are cleared when changed; unchanged values are kept.',
  'تعطيل الحساب يمنع تجديد جلساته فوراً، لكن رمز الدخول الصادر قبل التعطيل أو قبل تغيير الدور يبقى صالحاً بصلاحياته السابقة حتى انتهاء مدّته (١٥ دقيقة افتراضياً). لا يمكن إزالة آخر مدير نشط.': 'Deactivation stops its sessions from being renewed at once, but an access token issued before the deactivation or role change keeps its previous permissions until it expires (15 minutes by default). The last active admin cannot be removed.',
};
const PATTERNS = [
  [/^صفحة (.+) من (.+) · (.+) سجل$/, 'Page $1 of $2 · $3 records'], [/^صفحة (.+) من (.+) · (.+) مصدر$/, 'Page $1 of $2 · $3 sources'],
  [/^صفحة (.+) من (.+)$/, 'Page $1 of $2'], [/^(.+) قرية$/, '$1 villages'], [/^إضافة سجل — (.+)$/, m => `Add record — ${EN[m[1]] ?? m[1]}`],
  [/^(القرى|المصادر) — (.+)$/, m => `${EN[m[1]]} — ${EN[m[2]] ?? m[2]}`], [/^رقم الطلب: (.+)$/, 'Request ID: $1'],
  [/^العودة إلى سجلات (.+)$/, 'Back to the records of $1'], [/^العودة إلى أسماء (.+)$/, 'Back to the names of $1'], [/^العودة إلى (.+)$/, m => `Back to ${EN[m[1]] ?? m[1]}`],
  [/^(.+) عنصر دون إحداثيات لا يظهر على الخريطة\.$/, '$1 items without coordinates are not shown on the map.'],
];
export function t(text) {
  if (lang !== 'en' || typeof text !== 'string') return text;
  const key = text.trim();
  if (!key) return text;
  if (EN[key]) return text.replace(key, EN[key]);
  for (const [pattern, out] of PATTERNS) { const m = pattern.exec(key); if (m) return text.replace(key, typeof out === 'function' ? out(m) : key.replace(pattern, out)); }
  return text;
}
export const hasTranslation = text => Boolean(EN[String(text).trim()]);

// Record content is excluded: these containers hold stored values, not interface text.
const USER = '.card__title,.card__en,.item__title,dd,td,.vhero h1,.vhero__en,[data-user-content],.map__list,.map__popup,.source-selector select,textarea,.geo-candidate';
export function translateTree(root) {
  if (lang !== 'en' || !root) return;
  const doc = root.ownerDocument ?? root;
  const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
  const changes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest(USER + ',script,style,code,bdi')) continue;
    const next = t(n.nodeValue);
    if (next !== n.nodeValue) changes.push([n, next]);
  }
  for (const [n, value] of changes) n.nodeValue = value;
  for (const el of root.querySelectorAll?.('[placeholder],[aria-label],[title],img[alt]') ?? []) {
    if (el.closest(USER)) continue;
    for (const attr of ['placeholder','aria-label','title','alt']) { const v = el.getAttribute(attr); if (v && t(v) !== v) el.setAttribute(attr, t(v)); }
  }
}
export function installTranslation(nodes, Observer = globalThis.MutationObserver) {
  const run = () => { if (lang === 'en') nodes.forEach(translateTree); };
  if (typeof Observer === 'function') { const observer = new Observer(run); nodes.forEach(n => observer.observe(n, { childList: true, subtree: true })); }
  run();
  return run;
}
