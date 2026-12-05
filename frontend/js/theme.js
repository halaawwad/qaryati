// Explicit choice wins; without one the system preference applies and is followed live.
const KEY = 'qaryati.theme';
export function storedTheme(storage) {
  try { const value = storage?.getItem(KEY); return value === 'dark' || value === 'light' ? value : null; } catch { return null; }
}
export function resolveTheme(storage, media) {
  return storedTheme(storage) ?? (media?.matches ? 'dark' : 'light');
}
export function applyTheme(doc, theme) {
  doc.documentElement.dataset.theme = theme;
  doc.documentElement.style.colorScheme = theme;
  return theme;
}
export function setTheme(storage, doc, theme) {
  if (theme !== 'dark' && theme !== 'light') throw new Error('Unsupported theme');
  try { storage?.setItem(KEY, theme); } catch { /* Storage may be blocked; the choice still applies for this page. */ }
  return applyTheme(doc, theme);
}
export function installTheme({ doc = document, storage, media, button, label = theme => theme }) {
  let theme = applyTheme(doc, resolveTheme(storage, media));
  const paint = () => { if (!button) return; button.setAttribute('aria-pressed', String(theme === 'dark')); button.textContent = label(theme); };
  paint();
  button?.addEventListener('click', () => { theme = setTheme(storage, doc, theme === 'dark' ? 'light' : 'dark'); paint(); });
  media?.addEventListener?.('change', () => { if (!storedTheme(storage)) { theme = applyTheme(doc, media.matches ? 'dark' : 'light'); paint(); } });
  return { current: () => theme, repaint: paint };
}
