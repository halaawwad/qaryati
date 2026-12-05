import { esc } from './render.js';
import { ApiError } from './errors.js';
import { t as translate } from './i18n.js';

// Shared route-page plumbing: every response is discarded once the route or the
// signed-in identity changes, and writes never use the automatic auth replay.
export function createPageKit({ root, scope, request, session }) {
  const identityOf = () => session.current?.()?.id ?? session.user()?.id;
  const identity = identityOf();
  const current = () => scope.active() && identity === identityOf();
  const node = id => root.querySelector('#' + id);
  const api = async (path, options = {}) => {
    scope.check(); if (!current()) throw new ApiError(401, 'SESSION_CHANGED');
    const result = await request(path, { ...options, signal: scope.signal, ...(options.method && options.method !== 'GET' ? { retryAuth: false } : {}) });
    scope.check(); if (!current()) throw new ApiError(401, 'SESSION_CHANGED');
    return result;
  };
  const layout = (title, body) => { if (globalThis.document && typeof title === 'string') globalThis.document.title = `${translate(title)} · ${translate("قريتي")}`; root.innerHTML = `<section class="section"><div class="wrap"><div class="panel"><h1>${esc(title)}</h1>${body}</div></div></section>`; };
  return { current, node, api, layout, user: () => session.user() };
}
