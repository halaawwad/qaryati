export function installImageFallback(root, scope) {
  root.addEventListener('error', event => {
    const image = event.target;
    if (image.tagName !== 'IMG' || !image.hasAttribute('data-illustrative')) return;
    const fallback = image.ownerDocument.createElement('span');
    fallback.className = image.className + ' image-fallback';
    fallback.setAttribute('role', 'img');
    fallback.setAttribute('aria-label', 'الصورة التوضيحية غير متاحة');
    fallback.textContent = 'الصورة التوضيحية غير متاحة';
    image.replaceWith(fallback);
  }, { capture: true, signal: scope.signal });
}
