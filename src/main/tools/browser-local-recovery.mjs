import net from 'node:net'
import { isLoopbackNetworkHost } from './command-tools-intent-analysis.mjs'

const CHECK_EVERY_MS = 1_000
const GIVE_UP_AFTER_MS = 10 * 60_000

/** The address on this computer that refused a page load, or null for any other failure. */
export function refusedLocalServer(error = '') {
  const address = /net::ERR_CONNECTION_REFUSED at (\S+)/.exec(String(error))?.[1]
  if (!address || !URL.canParse(address)) return null
  const { hostname, port, protocol } = new URL(address)
  if (!isLoopbackNetworkHost(hostname)) return null
  return { host: hostname.replace(/^\[|\]$/g, ''), port: Number(port) || (protocol === 'https:' ? 443 : 80) }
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
 * A dev server that restarts refuses the page's own reload for a moment. Once the server answers again the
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
