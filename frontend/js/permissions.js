export const canReview = user => ['REVIEWER', 'ADMIN'].includes(user?.role);
export const canContribute = user => ['EDITOR', 'REVIEWER', 'ADMIN'].includes(user?.role);
export const canDelete = user => user?.role === 'ADMIN';
export const canEdit = (user, record, kind) => {
  if (kind === 'sources' && record?.verificationStatus === 'REJECTED') return false;
  if (canReview(user)) return true;
  return user?.role === 'EDITOR' && record?.verificationStatus === 'PENDING' &&
    typeof record.createdById === 'string' && record.createdById === user.id;
};
// These are presentation hints from a revalidated identity, never ownership or server authorization.

export const canModerate = (user, record, action) => canReview(user) &&
  Number.isSafeInteger(record?.version) && record.version > 0 &&
  (action === 'verify' ? ['PENDING', 'REJECTED'] : ['PENDING', 'VERIFIED']).includes(record.verificationStatus);
export const canManageVillage = (user, record) => canDelete(user) ||
  (Number.isSafeInteger(record?.version) && record.version > 0 && canEdit(user, record, 'villages'));
