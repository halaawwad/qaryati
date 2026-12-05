import { tr } from './i18n.js';
export const canReview = user => ['REVIEWER', 'ADMIN'].includes(user?.role);
export const canContribute = user => ['EDITOR', 'REVIEWER', 'ADMIN'].includes(user?.role);
export const canDelete = user => user?.role === 'ADMIN';
export const canEdit = (user, record, kind) => {
  if (kind === 'sources' && record?.verificationStatus === 'REJECTED') return false;
  if (canReview(user)) return true;
  // isOwn comes from the server for the signed-in caller; anything but true fails closed.
  return user?.role === 'EDITOR' && record?.verificationStatus === 'PENDING' && record.isOwn === true;
};
// These are presentation hints from a revalidated identity, never ownership or server authorization.

export const canModerate = (user, record, action) => canReview(user) &&
  Number.isSafeInteger(record?.version) && record.version > 0 &&
  (action === 'verify' ? ['PENDING', 'REJECTED'] : ['PENDING', 'VERIFIED']).includes(record.verificationStatus);
export const canManageVillage = (user, record) => canDelete(user) ||
  (Number.isSafeInteger(record?.version) && record.version > 0 && canEdit(user, record, 'villages'));
// Why an editor sees no edit action; reviewers and admins follow their own per-module rules.
export const editorEditNote = (user, record) => {
  if (user?.role !== 'EDITOR' || !record) return '';
  if (record.verificationStatus !== 'PENDING') return tr('السجلات التي تمت مراجعتها لا يعدّلها المحرّر مباشرة.', 'Reviewed records cannot be edited directly by editors.');
  if (record.isOwn === false) return tr('أنشأ هذا السجلَّ مستخدمٌ آخر؛ يمكنك تعديل سجلاتك قيد المراجعة فقط.', 'Another user created this record; you can edit only your own pending records.');
  if (record.isOwn !== true) return tr('تعذّر تأكيد ملكيتك لهذا السجل. أعيدي تحميل الصفحة أو سجّلي الدخول مجدداً.', 'Your ownership of this record could not be confirmed. Reload the page or sign in again.');
  return '';
};
