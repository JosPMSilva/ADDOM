import net from 'node:net'
import { isLoopbackNetworkHost } from './command-tools-intent-analysis.mjs'

const CHECK_EVERY_MS = 1_000
const GIVE_UP_AFTER_MS = 10 * 60_000
// A server that drops connections still accepts them, so only a load can tell that it is back.
export const DROPPED_LOAD_RETRIES = 5

/** The address on this computer that refused or dropped a page load, or null for any other failure. */
export function unreachableLocalServer(error = '') {
  const [, reason, address] = /net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE) at (\S+)/.exec(String(error)) || []
  if (!address || !URL.canParse(address)) return null
  const { hostname, port, protocol } = new URL(address)
  if (!isLoopbackNetworkHost(hostname)) return null
  return { host: hostname.replace(/^\[|\]$/g, ''), port: Number(port) || (protocol === 'https:' ? 443 : 80), dropped: reason !== 'CONNECTION_REFUSED' }
}

function answers({ host, port }) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const end = (value) => { socket.destroy(); resolve(value) }
    socket.setTimeout(CHECK_EVERY_MS, () => end(false))
    socket.once('connect', () => end(true))
    socket.once('error', () => end(false))
  })
}

/**
 * A dev server that restarts refuses or drops the page's own reload for a moment. Once the server answers again the
 * page is loaded again, as long as it still shows that failure. The check opens a connection and sends nothing.
 */
export async function reloadWhenServerReturns(server, { stillFailed, reload, checkEveryMs = CHECK_EVERY_MS, giveUpAfterMs = GIVE_UP_AFTER_MS }) {
  const until = Date.now() + giveUpAfterMs
  while (Date.now() < until) {
    await new Promise((resolve) => { setTimeout(resolve, checkEveryMs).unref?.() })
    if (!stillFailed()) return false
    if (await answers(server)) {
      if (!stillFailed()) return false
      await reload()
      return true
    }
  }
  return false
}
