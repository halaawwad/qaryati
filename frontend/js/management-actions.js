import { ApiError, isCancelled } from './errors.js';
import { errorBox } from './render.js';

// Shared by the form and all actions for one entity. A conflict or ambiguous
// write requires an explicit fresh read; it never silently resubmits a mutation.
export function mutationGate({ root, scope, session, onReconcile = () => {} }) {
  let pending = false, stale = false;
  const identityOf = () => session.current?.()?.id ?? session.user()?.id;
  const pageIdentity = identityOf();
  return async (task) => {
    if (!scope.active() || pending) return false;
    const controls = [...root.querySelectorAll('[data-mutation]')];
    if (identityOf() !== pageIdentity) {
      stale = true; controls.forEach(b=>{b.disabled=true; b.dataset.mutationLocked='true';});
      throw new ApiError(401,'SESSION_CHANGED');
    }
    if (stale) throw new ApiError(409,'VERSION_CONFLICT');
    const identity = identityOf();
    pending = true; controls.forEach(b=>{b.disabled=true;});
    try {
      await task(); scope.check();
      if (identity !== identityOf()) throw new ApiError(401,'SESSION_CHANGED');
      stale = true; return true;
    } catch (error) {
      if (!error.status || error.status >= 500 || error.status === 408 || error.status === 409 ||
          error.code === 'TIMEOUT' || error.code === 'SESSION_CHANGED' ||
          !scope.active() || identity !== identityOf()) stale = true;
      if (stale && scope.active() && identity === identityOf() && !isCancelled(error)) onReconcile(error);
      throw error;
    } finally { pending = false; controls.forEach(b=>{b.disabled=stale; b.dataset.mutationLocked=String(stale);}); }
  };
}
export function actionError(message, error, scope) {
  if (scope.active() && !isCancelled(error)) message.innerHTML = errorBox(error);
}
