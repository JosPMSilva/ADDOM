// Loaded into every integration test process by scripts/run-integration-tests.mjs.
// Tests must never reach a real provider: only loopback hosts pass. safe.example
// is the virtual host the SSRF fixtures resolve through their own DNS stub.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', 'safe.example'])
const originalFetch = globalThis.fetch

export function isAllowedTestHost(hostname = '') {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith('.localhost')
}

if (typeof originalFetch === 'function' && !globalThis[Symbol.for('addom.testNetworkGuard')]) {
  globalThis[Symbol.for('addom.testNetworkGuard')] = true
  globalThis.fetch = function guardedFetch(input, init) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && !isAllowedTestHost(url.hostname)) {
      return Promise.reject(new Error(`[test-network-guard] External request forbidden: ${url.hostname}`))
    }
    return originalFetch(input, init)
  }
}
