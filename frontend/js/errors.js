export class ApiError extends Error {
  constructor(status = 0, code = status ? 'HTTP_ERROR' : 'NETWORK_ERROR', details = [], requestId, retryAfter) {
    super(messageFor(status, code));
    Object.assign(this, { status, code, details, requestId, retryAfter });
  }
}
function messageFor(status, code) {
  const messages = {
    CHANGE_REQUEST_REQUIRED: 'لا يمكن للمحرّر تعديل سجل تمت مراجعته مباشرة، ولم يُحفظ التعديل. يمكن تقديم طلب تغيير حالياً لسجلات السكان الموثّقة فقط؛ لغير ذلك تواصلي مع مراجِع.',
    CANNOT_MODIFY_SELF: 'لا يمكنك تغيير دورك أو تعطيل حسابك.',
    LAST_ADMIN: 'يجب أن يبقى مدير نشط واحد على الأقل.',
    USER_NOT_FOUND: 'المستخدم غير موجود.',
    INVALID_CREDENTIALS: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    EMAIL_TAKEN: 'البريد الإلكتروني مسجّل مسبقاً.',
    NETWORK_ERROR: 'تعذّر الاتصال بالخادم. تحققي من الاتصال قبل المحاولة مجدداً.',
    TIMEOUT: 'انتهت مهلة الطلب. قد تكون العملية نُفذت؛ تحققي قبل إعادة الإرسال.',
    SESSION_CHANGED: 'تغيّرت الجلسة. أعيدي فتح الصفحة.',
    REAUTH_REQUIRED: 'يلزم تسجيل الدخول مجدداً لاستعادة الجلسة بأمان.',
    REFRESH_UNCERTAIN: 'تعذّر تأكيد تجديد الجلسة. سجّلي الدخول مجدداً؛ لن نعيد استخدام بيانات التجديد.',
    STORAGE_UNAVAILABLE: 'تخزين الجلسة غير متاح. اسمحي بالتخزين لتسجيل الدخول.',
    REGISTERED_LOGIN_FAILED: 'تم إنشاء الحساب، لكن تعذّر الدخول. انتقلي إلى تسجيل الدخول.',
  };
  return messages[code] || ({400:'راجعي الحقول المدخلة.',401:'يلزم تسجيل الدخول.',403:'لا تملكين صلاحية تنفيذ هذا الإجراء.',404:'السجل غير موجود.',409:'تعارض مع البيانات الحالية. حدّثي الصفحة وراجعي القيم.',413:'حجم الطلب أكبر من المسموح.',429:'طلبات كثيرة. انتظري قبل المحاولة مجدداً.'}[status]) || 'تعذّر إكمال الطلب. حاولي لاحقاً.';
}
export const isCancelled = e => e?.name === 'AbortError';
export const cancelled = () => new DOMException('Request cancelled', 'AbortError');
