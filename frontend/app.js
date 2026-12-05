import { apiBaseFor } from './js/config.js';
import { createTransport, createApi } from './js/api.js';
import { createSession } from './js/session.js';
import { createRouter } from './js/router.js';
import { renderNav } from './js/navigation.js';
import { toast, errorBox } from './js/render.js';
import { installTheme } from './js/theme.js';
import { applyLang, setLang, storedLang, installTranslation, t, isEnglish } from './js/i18n.js';

try {
  const base = apiBaseFor(location);
  const transport = createTransport(base);
  let storage;
  try { storage = localStorage; } catch { storage = { getItem: () => null, setItem: () => { throw new Error('Storage unavailable'); }, removeItem: () => {} }; }
  applyLang(document, storedLang(storage));
  const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
  const theme = installTheme({ storage, media, button: document.getElementById('themeToggle'), label: mode => t(mode === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن') });
  const retranslate = installTranslation([document.getElementById('app'), document.getElementById('nav'), document.querySelector('.footer')]);
  const session = createSession({ storage, locks: navigator.locks, transport, events: window });
  const request = createApi(transport, session);
  // Pages built with page-kit set their own title; public pages use the site title.
  const siteTitle = isEnglish() ? 'Qaryati | Memory of Palestinian villages' : document.title;
  const router = createRouter({ host: document.getElementById('app'), request, session, onNavigate: () => { document.title = siteTitle; renderNav(session); } });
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
  const langButton = document.getElementById('langToggle');
  const paintLang = () => { langButton.textContent = isEnglish() ? 'العربية' : 'English'; langButton.lang = isEnglish() ? 'ar' : 'en'; theme.repaint(); };
  paintLang();
  langButton.addEventListener('click', () => {
    // Arabic text is the source of truth: a language switch re-renders from it.
    const wasEnglish = isEnglish();
    setLang(storage, document, isEnglish() ? 'ar' : 'en'); paintLang();
    if (wasEnglish) location.reload(); else { renderNav(session); retranslate(); void router.navigate(); }
  });
  void router.navigate(); sync();
} catch (e) { document.getElementById('app').innerHTML = errorBox(e); }
