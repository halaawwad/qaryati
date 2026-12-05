import { esc, num } from './render.js';
import { tr } from './i18n.js';

// Dependency-free slippy map over OpenStreetMap standard tiles (attribution required).
// Only backend coordinates are drawn; tile failures never affect the rest of the page.
export const TILE = 256, TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
export const ATTRIBUTION = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';
export const MIN_ZOOM = 3, MAX_ZOOM = 17;

export const hasCoordinates = p => p != null && p.latitude != null && p.longitude != null && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))
  && Math.abs(Number(p.latitude)) <= 85.05 && Math.abs(Number(p.longitude)) <= 180;
export function project(lat, lng, z) {
  const scale = TILE * 2 ** z, r = Number(lat) * Math.PI / 180;
  return { x: (Number(lng) + 180) / 360 * scale, y: (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * scale };
}
export function fitView(points, width, height, pad = 40) {
  if (!points.length) return null;
  if (points.length === 1) return { zoom: 13, lat: Number(points[0].latitude), lng: Number(points[0].longitude) };
  const lats = points.map(p => Number(p.latitude)), lngs = points.map(p => Number(p.longitude));
  const box = { n: Math.max(...lats), s: Math.min(...lats), e: Math.max(...lngs), w: Math.min(...lngs) };
  let zoom = MIN_ZOOM;
  for (let z = MAX_ZOOM - 2; z >= MIN_ZOOM; z--) {
    const a = project(box.n, box.w, z), b = project(box.s, box.e, z);
    if (Math.abs(b.x - a.x) <= width - pad * 2 && Math.abs(b.y - a.y) <= height - pad * 2) { zoom = z; break; }
  }
  return { zoom, lat: (box.n + box.s) / 2, lng: (box.e + box.w) / 2 };
}
export function mapMarkup(points, view, width, height) {
  const center = project(view.lat, view.lng, view.zoom), left = center.x - width / 2, top = center.y - height / 2, n = 2 ** view.zoom;
  const tiles = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++)
    for (let ty = Math.max(0, Math.floor(top / TILE)); ty <= Math.min(n - 1, Math.floor((top + height) / TILE)); ty++)
      tiles.push(`<img class="map__tile" alt="" draggable="false" loading="lazy" src="${TILE_URL(view.zoom, ((tx % n) + n) % n, ty)}" style="left:${Math.round(tx * TILE - left)}px;top:${Math.round(ty * TILE - top)}px">`);
  const markers = points.map((p, i) => {
    const at = project(p.latitude, p.longitude, view.zoom), x = Math.round(at.x - left), y = Math.round(at.y - top);
    if (x < -10 || y < -10 || x > width + 10 || y > height + 10) return '';
    return `<button type="button" class="map__marker map__marker--${esc(p.kind ?? 'place')}" style="left:${x}px;top:${y}px" data-map-point="${i}" aria-label="${esc(p.label)}" title="${esc(p.label)}"></button>`;
  }).join('');
  return `<div class="map__tiles" aria-hidden="true">${tiles.join('')}</div>${markers}`;
}

export function unproject(x, y, z) {
  const scale = TILE * 2 ** z, n = Math.PI - 2 * Math.PI * y / scale;
  return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lng: x / scale * 360 - 180 };
}
// Keeps any view inside the Web Mercator range; longitudes wrap, latitudes clamp.
export function clampView(view) {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(Number(view.zoom) || MIN_ZOOM)));
  const lat = Math.min(85.05, Math.max(-85.05, Number(view.lat) || 0));
  const lng = ((((Number(view.lng) || 0) + 180) % 360) + 360) % 360 - 180;
  return { zoom, lat, lng };
}
// Moving the content by (dx, dy) pixels moves the centre the opposite way.
export function panView(view, dx, dy) {
  const c = project(view.lat, view.lng, view.zoom), p = unproject(c.x - dx, c.y - dy, view.zoom);
  return clampView({ zoom: view.zoom, lat: p.lat, lng: p.lng });
}
const mounts = new WeakMap();
const prepare = points => points.filter(hasCoordinates).map(p => ({ ...p, latitude: Number(p.latitude), longitude: Number(p.longitude) }));
const sizeFor = container => { const width = Math.max(260, Math.min(1100, container.clientWidth || 640)); return { width, height: width < 480 ? 260 : 340 }; };

export function mountMap({ container, scope, points, title = tr('خريطة', 'Map'), note = '' }) {
  // One live mount per container: remounting (e.g. the directory's next page) ends the previous
  // mount's listeners and observer; the route scope ends all of them.
  mounts.get(container)?.abort();
  const mount = new AbortController(); mounts.set(container, mount);
  scope.signal?.addEventListener?.('abort', () => mount.abort(), { once: true });
  const live = () => scope.active() && !mount.signal.aborted;
  let located = prepare(points), missing = points.length - located.length;
  if (!located.length) {
    container.innerHTML = `<p class="empty">${tr('لا توجد إحداثيات مسجّلة لعرضها على الخريطة.', 'No recorded coordinates to show on the map.')}${missing ? ` (${tr(`${num(missing)} دون إحداثيات`, `${num(missing)} without coordinates`)})` : ''}</p>`;
    return { located, missing, view: null, setPoints() {} };
  }
  const notesHtml = noteText => `${noteText ? `<p class="muted">${esc(noteText)}</p>` : ''}${missing ? `<p class="muted">${tr(`${num(missing)} عنصر دون إحداثيات لا يظهر على الخريطة.`, `${num(missing)} items without coordinates are not shown on the map.`)}</p>` : ''}`;
  const listHtml = () => located.map((p, i) => `<li><button type="button" class="btn btn--ghost btn--sm" data-map-point="${i}">${esc(p.label)}</button>${p.href ? ` · <a href="${esc(p.href)}">${tr('التفاصيل', 'Details')}</a>` : ''}</li>`).join('');
  let { width, height } = sizeFor(container);
  let view = clampView(fitView(located, width, height)), moved = false;
  container.innerHTML = `<div class="map" dir="ltr" role="region" tabindex="0" aria-label="${esc(title)}" aria-describedby="mapHelp" style="height:${height}px">
      <div class="map__canvas" id="mapCanvas"></div>
      <div class="map__controls"><button type="button" class="btn btn--sm" data-map-zoom="1" aria-label="${tr('تكبير', 'Zoom in')}">+</button><button type="button" class="btn btn--sm" data-map-zoom="-1" aria-label="${tr('تصغير', 'Zoom out')}">−</button><button type="button" class="btn btn--sm" data-map-reset aria-label="${tr('إعادة ضبط العرض', 'Reset view')}">⟲</button></div>
      <div class="map__popup" id="mapPopup" role="status" aria-live="polite" hidden></div>
      <div class="map__attribution">${ATTRIBUTION}</div></div>
    <p class="muted map__help" id="mapHelp">${tr('اسحبي الخريطة للتنقل، واستخدمي الأسهم و + و − من لوحة المفاتيح عند تحديدها.', 'Drag the map to move; when it is focused, use the arrow keys and + / −.')}</p>
    <p class="muted map__failed" id="mapFailed" hidden>${tr('تعذّر تحميل صور الخريطة؛ النقاط متاحة في القائمة أدناه.', 'Map images could not be loaded; the points are listed below.')}</p>
    <div id="mapNotes">${notesHtml(note)}</div><ul class="map__list" id="mapList">${listHtml()}</ul>`;
  const canvas = container.querySelector?.('#mapCanvas'), popup = container.querySelector?.('#mapPopup'), frame = container.querySelector?.('.map');
  if (!canvas || !popup) return { located, missing, view, setPoints() {} };
  const shift = value => { if (canvas.style) canvas.style.transform = value; };
  const renderList = (noteText) => {
    const notes = container.querySelector?.('#mapNotes'), list = container.querySelector?.('#mapList');
    if (notes) notes.innerHTML = notesHtml(noteText);
    if (list) list.innerHTML = listHtml();
  };
  const draw = () => {
    if (!live()) return;
    shift('');
    canvas.innerHTML = mapMarkup(located, view, width, height);
    for (const img of canvas.querySelectorAll?.('img') ?? []) img.addEventListener('error', () => {
      img.remove(); const failed = container.querySelector?.('#mapFailed'); if (failed) failed.hidden = false;
    }, { once: true, signal: mount.signal });
  };
  const zoomBy = d => { view = clampView({ ...view, zoom: view.zoom + d }); moved = true; draw(); };
  const show = i => {
    const p = located[i]; if (!p || !live()) return;
    popup.hidden = false;
    popup.innerHTML = `<strong>${esc(p.label)}</strong>${p.detail ? `<br>${esc(p.detail)}` : ''}<br><span class="muted">${esc(p.latitude.toFixed(5))}, ${esc(p.longitude.toFixed(5))}</span>${p.href ? `<br><a href="${esc(p.href)}">${tr('عرض التفاصيل', 'View details')}</a>` : ''}`;
  };
  // Pointer dragging (mouse, pen and touch). The canvas follows the pointer with a transform;
  // the tiles are re-requested once, when the drag ends. A drag never counts as a marker click.
  let drag = null, suppressClick = false;
  canvas.addEventListener('pointerdown', event => {
    if (!live() || (event.button ?? 0) !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
    canvas.setPointerCapture?.(event.pointerId);
  }, { signal: mount.signal });
  canvas.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x; drag.dy = event.clientY - drag.y;
    if (Math.abs(drag.dx) + Math.abs(drag.dy) > 4) { shift(`translate(${drag.dx}px, ${drag.dy}px)`); frame?.classList?.add('map--dragging'); }
  }, { signal: mount.signal });
  const endDrag = event => {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const { dx, dy } = drag; drag = null; frame?.classList?.remove('map--dragging');
    if (Math.abs(dx) + Math.abs(dy) > 4 && live()) { suppressClick = true; view = panView(view, dx, dy); moved = true; draw(); }
    else shift('');
  };
  canvas.addEventListener('pointerup', endDrag, { signal: mount.signal });
  canvas.addEventListener('pointercancel', endDrag, { signal: mount.signal });
  frame?.addEventListener('keydown', event => {
    if (!live() || event.target !== frame) return;
    const step = 80, moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[event.key]) { event.preventDefault(); view = panView(view, ...moves[event.key]); moved = true; draw(); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(1); }
    else if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomBy(-1); }
  }, { signal: mount.signal });
  container.addEventListener('click', event => {
    if (suppressClick) { suppressClick = false; if (event.target?.closest?.('.map__canvas')) return; }
    const target = event.target?.closest?.('[data-map-point],[data-map-zoom],[data-map-reset]');
    if (!target || !live()) return;
    if ('mapPoint' in target.dataset) {
      const i = Number(target.dataset.mapPoint); show(i);
      if (!target.classList?.contains('map__marker') && located[i]) { view = clampView({ ...view, lat: located[i].latitude, lng: located[i].longitude, zoom: Math.max(view.zoom, 13) }); moved = true; draw(); }
    } else if ('mapZoom' in target.dataset) zoomBy(Number(target.dataset.mapZoom));
    else { view = clampView(fitView(located, width, height)); moved = false; popup.hidden = true; draw(); }
  }, { signal: mount.signal });
  // Responsive: redraw for the new width (debounced); disconnected with the route.
  if (typeof globalThis.ResizeObserver === 'function') {
    let timer = null;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!live()) return;
        const next = sizeFor(container);
        if (next.width === width) return;
        ({ width, height } = next); if (frame) frame.style.height = height + 'px';
        if (!moved) view = clampView(fitView(located, width, height));
        draw();
      }, 150);
    });
    observer.observe(container);
    mount.signal.addEventListener('abort', () => { clearTimeout(timer); observer.disconnect(); }, { once: true });
  }
  mount.signal.addEventListener('abort', () => { drag = null; }, { once: true });
  scope.cleanup(() => { canvas.innerHTML = ''; });
  draw();
  return {
    located, missing, get view() { return view; },
    // More points (e.g. a further page): keeps the user's view unless it was never moved.
    setPoints(next, noteText = '') {
      if (!live()) return;
      located = prepare(next); missing = next.length - located.length;
      this.located = located; this.missing = missing;
      if (!moved && located.length) view = clampView(fitView(located, width, height));
      popup.hidden = true; renderList(noteText); draw();
    },
  };
}
