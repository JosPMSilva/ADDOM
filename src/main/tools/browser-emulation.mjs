// Conditions an agent puts a page under to test it: a dark or light system theme, and no network.
// They end with the agent's turn, so nobody finds the browser offline without knowing why.

const COLOR_SCHEMES = new Set(['dark', 'light', 'auto'])

async function setOffline(session, offline) {
  // The browser's own switch stops every request; the page's tells navigator.onLine.
  if (session.native) session.native.setOffline(offline)
  for (const page of session.context.pages()) await tellOnline(session, page, offline)
  if (!session.offlineListener) {
    session.offlineListener = page => { if (session.emulation?.offline) void tellOnline(session, page, true) }
    session.context.on('page', session.offlineListener)
  }
}

async function tellOnline(session, page, offline) {
  let cdp
  try {
    cdp = session.emulationClients?.get(page) || await session.context.newCDPSession(page)
    ;(session.emulationClients ||= new Map()).set(page, cdp)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  } catch { /* the page closed meanwhile */ }
}

export async function emulateBrowserConditions(session, input = {}) {
  const scheme = input.color_scheme === undefined ? '' : String(input.color_scheme).trim().toLowerCase()
  if (scheme && !COLOR_SCHEMES.has(scheme)) throw new Error('color_scheme is dark, light or auto.')
  if (!scheme && typeof input.offline !== 'boolean') throw new Error('emulate needs color_scheme (dark, light or auto) or offline (true or false).')
  const done = []
  const page = session.page
  const state = session.emulation ||= { schemed: new Set(), offline: false }
  if (scheme) {
    await page.emulateMedia({ colorScheme: scheme === 'auto' ? null : scheme })
    if (scheme === 'auto') state.schemed.delete(page)
    else state.schemed.add(page)
    done.push(scheme === 'auto' ? 'The tab follows the system theme again.' : `The tab now sees a ${scheme} system theme. A page with its own theme switch may ignore it.`)
  }
  if (typeof input.offline === 'boolean') {
    state.offline = input.offline
    await setOffline(session, input.offline)
    done.push(input.offline ? 'Every tab is offline now, this computer\'s own servers included. Reload to see what works without a network.' : 'The browser is online again.')
  }
  const lasting = session.emulation.schemed.size > 0 || session.emulation.offline
  return `${done.join('\n')}${lasting ? '\nThis ends by itself when your turn ends.' : ''}`
}

/** Puts the pages back as the user had them. */
export async function endBrowserEmulation(session) {
  const state = session?.emulation
  if (!state) return
  session.emulation = null
  for (const page of state.schemed) await page.emulateMedia({ colorScheme: null }).catch(() => {})
  if (state.offline) await setOffline(session, false)
}
