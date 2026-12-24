import { sessionTabs } from './browser-tool-tabs.mjs'

/** Returns an http(s) origin string suitable for Chromium origin-storage cleanup, or ''. */
export function parseClearableOrigin(rawUrl = '') {
  const value = String(rawUrl || '').trim()
  if (!value) return ''
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.origin && parsed.origin !== 'null' ? parsed.origin : ''
  } catch {
    return ''
  }
}

/** Tracks an origin visited by any frame in the session so closed tabs' data is still cleared. */
export function recordSessionOrigin(session, rawUrl = '') {
  const origin = parseClearableOrigin(rawUrl)
  if (!origin || !session) return
  if (!(session.visitedOrigins instanceof Set)) session.visitedOrigins = new Set()
  session.visitedOrigins.add(origin)
}

function collectOpenPageOrigins(pages) {
  const origins = new Set()
  for (const page of pages) {
    const pageOrigin = parseClearableOrigin(page?.url?.())
    if (pageOrigin) origins.add(pageOrigin)
    const frames = typeof page?.frames === 'function' ? page.frames() : []
    for (const frame of frames) {
      if (frame?.isDetached?.()) continue
      const frameOrigin = parseClearableOrigin(frame?.url?.())
      if (frameOrigin) origins.add(frameOrigin)
    }
  }
  return origins
}

async function collectClearableOrigins(session, context, openPages) {
  const origins = collectOpenPageOrigins(openPages)
  if (session?.visitedOrigins instanceof Set) {
    for (const origin of session.visitedOrigins) {
      const normalized = parseClearableOrigin(origin)
      if (normalized) origins.add(normalized)
    }
  }
  if (typeof context.storageState === 'function') {
    const state = await context.storageState()
    for (const entry of state?.origins || []) {
      const normalized = parseClearableOrigin(entry?.origin)
      if (normalized) origins.add(normalized)
    }
  }
  if (typeof context.cookies === 'function') {
    const cookies = await context.cookies()
    for (const cookie of cookies || []) {
      const host = String(cookie?.domain || '').trim().replace(/^\.+/, '')
      if (!host || host.includes('/') || /\s/.test(host)) continue
      const scheme = cookie?.secure ? 'https' : 'http'
      const primary = parseClearableOrigin(`${scheme}://${host}`)
      if (primary) origins.add(primary)
      if (!cookie?.secure) {
        const secure = parseClearableOrigin(`https://${host}`)
        if (secure) origins.add(secure)
      }
    }
  }
  return Array.from(origins)
}

async function withCdpSession(context, page, task) {
  const cdp = await context.newCDPSession(page)
  try {
    return await task(cdp)
  } finally {
    await cdp.detach().catch(() => {})
  }
}

async function clearPageSessionStorage(page) {
  const frames = typeof page?.frames === 'function' ? page.frames() : []
  for (const frame of frames) {
    if (frame?.isDetached?.()) continue
    if (!parseClearableOrigin(frame?.url?.())) continue
    await frame.evaluate(() => {
      window.sessionStorage.clear()
    })
  }
}

/**
 * Deletes cookies, origin storage (localStorage, IndexedDB, Cache Storage, Service Workers),
 * HTTP cache, open-page sessionStorage, and open-page navigation history in a Playwright
 * (recording / non-native) browser session while keeping its pages, tab IDs, active tab,
 * and recording intact. Any incomplete cleanup rejects so the caller can report failure.
 */
export async function clearRecordingBrowserData(session) {
  const context = session?.context
  if (!context) return
  if (session.browser && typeof session.browser.isConnected === 'function' && !session.browser.isConnected()) {
    throw new Error('Browser session is disconnected.')
  }

  const openPages = sessionTabs(session)
  const fallbackPages = openPages.length > 0
    ? openPages
    : (typeof context.pages === 'function' ? context.pages().filter((page) => !page?.isClosed?.()) : [])

  session.clearingData = true
  let tempPage = null
  try {
    const origins = await collectClearableOrigins(session, context, fallbackPages)

    if (typeof context.setStorageState === 'function') {
      await context.setStorageState({ cookies: [], origins: [] })
    } else if (typeof context.clearCookies === 'function') {
      await context.clearCookies()
    }

    let cdpTarget = fallbackPages[0] || null
    if (!cdpTarget && typeof context.newPage === 'function') {
      tempPage = await context.newPage()
      cdpTarget = tempPage
    }

    if (cdpTarget && typeof context.newCDPSession === 'function') {
      await withCdpSession(context, cdpTarget, async (cdp) => {
        await cdp.send('Network.clearBrowserCache')
        await cdp.send('Storage.clearCookies')
        for (const origin of origins) {
          await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })
        }
        if (cdpTarget !== tempPage) {
          await cdp.send('Page.resetNavigationHistory')
        }
      })
    }

    for (const page of fallbackPages) {
      await clearPageSessionStorage(page)
      if (page === cdpTarget || typeof context.newCDPSession !== 'function') continue
      await withCdpSession(context, page, async (cdp) => {
        await cdp.send('Page.resetNavigationHistory')
      })
    }

    // Retain only currently open origins for future clears; closed tabs' origins are now wiped.
    session.visitedOrigins = collectOpenPageOrigins(fallbackPages)
  } finally {
    if (tempPage && !tempPage.isClosed?.()) {
      await tempPage.close().catch(() => {})
    }
    session.clearingData = false
  }
}
