import { resolveAndClassifyHostAddresses } from '../utils/ssrf-guard.mjs'

// The addresses the browser guard approved, per host. The guard and the egress proxy read the
// same answer, so a page connects to the address that was checked, never to a second lookup
// that could say something else (DR-09). The guard looks a host up again once its answer is
// older than PIN_FRESH_MS; the proxy keeps using an answer for PIN_KEEP_MS, long past any gap
// between a check and the connection it allows.
const PIN_FRESH_MS = 30_000
const PIN_KEEP_MS = 10 * 60_000
const PIN_LIMIT = 1000
const pins = new Map()

function hostKey(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase()
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

export async function resolvePinnedHost(hostname) {
  const key = hostKey(hostname)
  const hit = pins.get(key)
  if (hit && Date.now() - hit.at < PIN_FRESH_MS) return hit.result
  const result = await resolveAndClassifyHostAddresses(hostname)
  pins.delete(key)
  if (pins.size >= PIN_LIMIT) pins.delete(pins.keys().next().value)
  pins.set(key, { result, at: Date.now() })
  return result
}

/** The guard's answer for a host, or null when the guard has not looked it up lately. */
export function pinnedHost(hostname) {
  const hit = pins.get(hostKey(hostname))
  return hit && Date.now() - hit.at < PIN_KEEP_MS ? hit.result : null
}

export function clearBrowserAddressPins() {
  pins.clear()
}
