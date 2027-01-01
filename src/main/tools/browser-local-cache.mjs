import { isLoopbackNetworkHost } from './command-tools-intent-analysis.mjs'

const clients = new WeakMap()

/**
 * Opens `url` with the browser's cache off when it is served from this computer, and on again for any other site.
 * A plain file server says nothing about caching, so an edited page or stylesheet would keep showing its old copy.
 */
export async function setCacheForAddress(session, page, url) {
  const local = URL.canParse(url) && isLoopbackNetworkHost(new URL(url).hostname)
  if (!local && !clients.has(page)) return
  try {
    if (!clients.has(page)) clients.set(page, await session.context.newCDPSession(page))
    await clients.get(page).send('Network.enable')
    await clients.get(page).send('Network.setCacheDisabled', { cacheDisabled: local })
  } catch { /* the page closed meanwhile; opening the address says so */ }
}
