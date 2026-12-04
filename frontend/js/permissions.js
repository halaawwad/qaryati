export const canReview = user => ['REVIEWER', 'ADMIN'].includes(user?.role);
export const canContribute = user => ['EDITOR', 'REVIEWER', 'ADMIN'].includes(user?.role);
// These are presentation hints from a revalidated identity, never ownership or server authorization.
