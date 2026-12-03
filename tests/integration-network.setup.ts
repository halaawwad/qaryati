// Provider behavior is exercised through the existing geo.transport mock.
// Defense in depth for native fetch; this does not intercept other HTTP clients.
globalThis.fetch = async () => { throw new Error('Real fetch is forbidden in integration tests; use the provider mock'); };
