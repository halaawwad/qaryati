import { apiBaseFor } from './js/config.js';
import { createTransport, createApi } from './js/api.js';
import { createSession } from './js/session.js';
import { createRouter } from './js/router.js';
import { renderNav } from './js/navigation.js';
import { toast, errorBox } from './js/render.js';

try {
  const base = apiBaseFor(location);
  const transport = createTransport(base);
  let storage;
  try { storage = localStorage; } catch { storage = { getItem: () => null, setItem: () => { throw new Error('Storage unavailable'); }, removeItem: () => {} }; }
  const session = createSession({ storage, locks: navigator.locks, transport, events: window });
  const request = createApi(transport, session);
  const router = createRouter({ host: document.getElementById('app'), request, session, onNavigate: () => renderNav(session) });
  let identity = null;
  let restoring = null;
  function sync() {
    renderNav(session);
    const next = session.user();
    if (next !== identity) {
      identity = next;
      // Successful auth forms own their navigation; do not abort them during session publication.
      if (!['#/login', '#/register'].includes(location.hash.split('?')[0])) void router.navigate();
    }
    const current = session.current();
    if (current?.accessToken && !next && current.phase === 'ready' && restoring !== current.id) {
      restoring = current.id;
      void session.restore(request).catch(e => toast(e.message));
    }
  }
  session.subscribe(sync);
  document.getElementById('apiBase').textContent = base;
  void router.navigate(); sync();
} catch (e) { document.getElementById('app').innerHTML = errorBox(e); }
