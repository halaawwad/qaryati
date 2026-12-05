import { createContentPages } from './content-pages.js';
import { createPopulationPages } from './population-pages.js';
import { createReviewPages } from './review-pages.js';
import { createGeoPages } from './geo-pages.js';
import { createAdminPages } from './admin-pages.js';
import { createNamesPages } from './names-pages.js';
import { createMyRecordsPages } from './my-records-pages.js';
import { createScope, parseRoute } from './lifecycle.js';
import { createPages } from './pages.js';
import { createAuthPages } from './auth-pages.js';
import { createManagementPages } from './management-pages.js';
import { errorBox } from './render.js';
import { isCancelled } from './errors.js';

export function createRouter({ host, request, session, onNavigate }) {
  let scope;
  async function navigate() {
    scope?.dispose();
    const active = scope = createScope();
    // Route-local DOM also isolates callbacks whose underlying request ignores abort.
    const root = host.ownerDocument.createElement('div');
    host.replaceChildren(root);
    const options = { root, scope: active, request, session, reload: navigate };
    const pages = { ...createPages(options), ...createAuthPages(options), ...createManagementPages(options), ...createContentPages(options), ...createPopulationPages(options), ...createReviewPages(options), ...createGeoPages(options), ...createAdminPages(options), ...createNamesPages(options), ...createMyRecordsPages(options) };
    pages['change-requests'] = pages.changeRequests;
    pages['my-records'] = pages.myRecords;
    const route = parseRoute(location.hash);
    onNavigate(); window.scrollTo(0, 0); host.focus({ preventScroll: true });
    try {
      if (route.page === 'notFound') {
        root.innerHTML = '<section class="section"><div class="wrap"><h2>الصفحة غير موجودة</h2><a class="btn" href="#/">الرئيسية</a></div></section>';
      } else await pages[route.page](route.slug ?? route.params);
    } catch (e) { if (active.active() && !isCancelled(e)) root.innerHTML = errorBox(e); }
  }
  window.addEventListener('hashchange', navigate);
  return { navigate, dispose() { scope?.dispose(); window.removeEventListener('hashchange', navigate); } };
}
