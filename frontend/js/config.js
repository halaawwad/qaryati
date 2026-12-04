// Deployment configuration belongs in this reviewed file, never in localStorage.
export function apiBaseFor(location) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!local) throw new Error('API deployment is not configured for this origin');
  return validateApiBase('http://localhost:3000/api/v1', location);
}

export function validateApiBase(value, location) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const trusted = url.origin === location.origin || (local && url.origin === 'http://localhost:3000');
  if (!trusted || !['http:', 'https:'].includes(url.protocol) ||
      (url.protocol === 'http:' && !local) || url.username || url.password ||
      url.pathname !== '/api/v1' || url.search || url.hash) throw new Error('Invalid API configuration');
  return url.href;
}

export function apiUrl(base, path) {
  if (!path.startsWith('/') || path.startsWith('//') || /[\\#]/.test(path)) throw new Error('Invalid API path');
  const url = new URL(base + path);
  if (url.origin !== new URL(base).origin || !url.pathname.startsWith('/api/v1/')) throw new Error('Invalid API path');
  return url.href;
}
