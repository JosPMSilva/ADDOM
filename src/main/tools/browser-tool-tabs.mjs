// Tabs of one browser session. Notes for the agent's next browser result are model-facing,
// so always English.
export const MAX_BROWSER_TABS = 10
export const TAB_LIMIT_NOTICE = `The browser already has ${MAX_BROWSER_TABS} tabs, the most it keeps; close one first.`
// A new tab's number is saved before the tab exists; when it cannot be, no tab is opened.
export const TABS_NOT_SAVED = 'browser_tabs_not_saved'
export const TABS_NOT_SAVED_NOTICE = "Couldn't save the browser tabs, so no new tab was opened."
// The same failure while the browser starts: no action ran, whichever was asked for.
export const TABS_NOT_SAVED_START_NOTICE = "Couldn't save the browser tabs, so the browser did not start and nothing was done. Try the action again."

export function tabsNotSavedError(notice = TABS_NOT_SAVED_NOTICE) {
  return Object.assign(new Error(notice), { code: TABS_NOT_SAVED })
}

const tabIds = new WeakMap()
const openers = new WeakMap()
const titles = new WeakMap()
const watched = new WeakSet()
// Tabs brought back from the last run that have not loaded their page yet: { url | file, title }.
const pending = new WeakMap()
// The address of a tab's last main-frame navigation that failed. Chromium shows its own error page
// for it, whose address (chrome-error://chromewebdata/) is not one anyone can open again.
const failedAddresses = new WeakMap()
const ERROR_PAGE_PREFIX = 'chrome-error:'

/**
 * The address a tab is on, as the user and the agent know it: for Chromium's error page, the
 * address that failed to load, so the panel, the tab list and the saved tabs can load it again.
 */
export function pageAddress(page) {
  const url = String(page?.url?.() || '')
  return url.startsWith(ERROR_PAGE_PREFIX) ? failedAddresses.get(page) || url : url
}

/** Whether a tab shows Chromium's own error page, because its address failed to load. */
export function isErrorPage(page) {
  return String(page?.url?.() || '').startsWith(ERROR_PAGE_PREFIX)
}

function hooksOf(session) {
  return session?.tabHooks || {}
}

function isActive(session) {
  const hooks = hooksOf(session)
  return typeof hooks.isActive === 'function' ? hooks.isActive(session) : true
}

// A restore reports once, when every tab is back: a part of the list must never be saved.
function tabsChanged(session) {
  if (isActive(session) && !session.restoringTabs) hooksOf(session).onTabsChanged?.(session)
}

function pageChanged(session) {
  if (isActive(session)) hooksOf(session).onPageChanged?.(session)
}

// Counts every choice of the tab in use, a pick of the tab already in use included.
const tabChoices = new WeakMap()
function noteTabChoice(session) {
  tabChoices.set(session, (tabChoices.get(session) || 0) + 1)
}

export function sessionTabs(session) {
  return (session?.tabs || []).filter((page) => !page.isClosed?.())
}

export function tabIdOf(page) {
  return tabIds.get(page) || 0
}

export function canOpenSessionTab(session) {
  return sessionTabs(session).length < MAX_BROWSER_TABS
}

function watchPage(session, page) {
  if (watched.has(page)) return
  watched.add(page)
  const refresh = () => {
    void Promise.resolve(page.title?.()).then((title) => {
      const next = String(title || '')
      if (titles.get(page) === next) return
      titles.set(page, next)
      tabsChanged(session)
    }).catch(() => {})
  }
  // Every failed navigation reports its request before the error page commits: typed, the
  // agent's, a link, back or forward, or a reload.
  page.on?.('requestfailed', (request) => {
    if (!request?.isNavigationRequest?.()) return
    // A request can have no frame yet (a new tab's first navigation); then it is not this tab's page.
    let frame = null
    try { frame = request.frame?.() } catch { return }
    if (frame === page.mainFrame?.()) failedAddresses.set(page, String(request.url?.() || ''))
  })
  page.on?.('framenavigated', (frame) => {
    hooksOf(session).onFrameNavigated?.(session, frame)
    if (frame !== page.mainFrame?.()) return
    if (!String(page.url?.() || '').startsWith(ERROR_PAGE_PREFIX)) failedAddresses.delete(page)
    // Once a restored tab loads anything, it is an ordinary tab.
    if (pending.has(page) && String(page.url?.() || 'about:blank') !== 'about:blank') pending.delete(page)
    tabsChanged(session)
    refresh()
  })
  page.on?.('domcontentloaded', refresh)
  page.on?.('load', refresh)
  page.once?.('close', () => removeTab(session, page))
  refresh()
}

// Tab numbers are reserved in blocks, saved before one is handed out, so even a crash right after
// a new tab never gives its number out again. `session.reserveTabIds(upTo)` saves a reservation.
export const TAB_ID_BLOCK = 16

/** True when tab numbers up to `upTo` are saved (or the session saves none); false when the save failed. */
export function reserveTabIds(session, upTo = session?.nextTabId || 0) {
  if (typeof session?.reserveTabIds !== 'function' || (session.reservedTabId || 0) >= upTo) return true
  const reserved = Number(session.reserveTabIds(upTo + TAB_ID_BLOCK)) || 0
  if (reserved < upTo) return false
  session.reservedTabId = Math.max(session.reservedTabId || 0, reserved)
  return true
}

/**
 * Adds a page to the session's tabs once, right after the page that opened it (and that page's
 * earlier new tabs), or at the end. Refused past the tab limit; throws tabsNotSavedError() when
 * a new tab's number could not be saved, and the page is then not a tab.
 */
export function addSessionTab(session, page, { opener = null, id = 0 } = {}) {
  if (!session || !page || page.isClosed?.()) return false
  if (!session.tabs) session.tabs = []
  if (session.tabs.includes(page)) return true
  if (!canOpenSessionTab(session)) return false
  // A restored tab keeps the number it had, so the agent's tab numbers last across a restart.
  const restored = Number.isSafeInteger(id) && id > 0
  const wanted = restored ? id : (session.nextTabId || 0) + 1
  if (!restored && !reserveTabIds(session, wanted)) throw tabsNotSavedError()
  session.nextTabId = Math.max(session.nextTabId || 0, wanted)
  tabIds.set(page, wanted)
  let at = opener ? session.tabs.indexOf(opener) : -1
  if (at >= 0) {
    openers.set(page, opener)
    while (at + 1 < session.tabs.length && openers.get(session.tabs[at + 1]) === opener) at += 1
    session.tabs.splice(at + 1, 0, page)
  } else {
    session.tabs.push(page)
  }
  watchPage(session, page)
  tabsChanged(session)
  return true
}

/** Makes a tab the one the panel shows and the agent's actions use. */
export function activateSessionTab(session, page, notice = '') {
  if (!sessionTabs(session).includes(page)) return false
  noteTabChoice(session)
  if (notice) session.pageNotice = notice
  if (session.page === page) return true
  session.page = page
  pageChanged(session)
  return true
}

/**
 * Moves a tab to `toIndex` in the row (clamped). Its id, and the tab in use, stay as they were,
 * so the agent's tab numbers keep working and it needs no note.
 */
export function moveSessionTab(session, id, toIndex) {
  const page = findSessionTab(session, id)
  const from = session.tabs.indexOf(page)
  const to = Math.max(0, Math.min(Math.trunc(Number(toIndex) || 0), session.tabs.length - 1))
  if (from === to) return false
  session.tabs.splice(from, 1)
  session.tabs.splice(to, 0, page)
  tabsChanged(session)
  return true
}

/** Drops a closed page from the tabs now, whether or not its 'close' event has arrived yet. */
export function removeSessionTab(session, page) {
  removeTab(session, page)
}

function removeTab(session, page) {
  const index = session.tabs?.indexOf(page) ?? -1
  if (index < 0) return
  session.tabs.splice(index, 1)
  if (!isActive(session)) return
  if (session.page !== page) return tabsChanged(session)
  // The closed tab hands over to the page that opened it, else to its neighbour.
  const opener = openers.get(page)
  const live = sessionTabs(session)
  const next = opener && live.includes(opener)
    ? opener
    : live[Math.min(index, live.length - 1)]
  // With no tab left the session has no page, and the next action starts one.
  if (!next) return tabsChanged(session)
  session.pageNotice = `Tab ${tabIdOf(page)} closed; browser actions now use tab ${tabIdOf(next)}.`
  session.page = next
  pageChanged(session)
}

async function adoptNewPage(session, page) {
  // Pages opened by restore or temporary storage cleanup are never adopted as user tabs.
  if (!isActive(session) || session.restoringTabs || session.clearingData || session.tabs?.includes(page)) return
  const opener = await Promise.resolve(page.opener?.()).catch(() => null)
  if (!isActive(session) || session.restoringTabs || session.clearingData || page.isClosed?.() || session.tabs?.includes(page)) return
  let added = null
  try {
    added = addSessionTab(session, page, { opener })
  } catch (error) {
    if (error?.code !== TABS_NOT_SAVED) throw error
    session.pageNotice = TABS_NOT_SAVED_NOTICE
    hooksOf(session).onTabsNotSaved?.(session)
  }
  if (!added) {
    if (added === false) session.pageNotice = TAB_LIMIT_NOTICE
    await page.close?.().catch(() => {})
    return
  }
  // A new page starts at the context's size; it keeps the size the panel or agent chose.
  const choices = tabChoices.get(session)
  if (session.viewport) await page.setViewportSize?.(session.viewport).catch(() => {})
  // A tab chosen while the size was being set stays in use: the new tab doesn't take over afterwards.
  if (tabChoices.get(session) !== choices && session.page !== page) return
  activateSessionTab(session, page, opener ? `The page opened tab ${tabIdOf(page)}; browser actions now use it.` : '')
}

/**
 * Every new page in the session's browser becomes a tab and the one in use: a link that opens a
 * new tab, window.open, the agent's new_tab, or the user's new tab button. Requests from every
 * tab still pass the session's context route and policy.
 */
export function watchSessionTabs(session, context, hooks = {}) {
  session.tabHooks = hooks
  context?.on?.('page', (page) => { void adoptNewPage(session, page).catch(() => {}) })
}

/** addSessionTab for a page just opened: when its number cannot be saved, the page closes. */
export async function addNewPage(session, page) {
  try {
    return addSessionTab(session, page)
  } catch (error) {
    await page.close?.().catch(() => {})
    throw error
  }
}

/** Opens a blank tab and makes it the one in use. */
export async function openSessionTab(session) {
  if (!canOpenSessionTab(session)) throw new Error(TAB_LIMIT_NOTICE)
  const page = await session.context.newPage()
  if (!(await addNewPage(session, page))) {
    await page.close().catch(() => {})
    throw new Error(TAB_LIMIT_NOTICE)
  }
  if (session.viewport) await page.setViewportSize(session.viewport).catch(() => {})
  activateSessionTab(session, page)
  return page
}

// A tab with nothing in it: no address, no saved page, and not a popup its opener may be writing into.
function isEmptySessionTab(page) {
  const saved = pending.get(page)
  const address = saved ? saved.url || saved.file?.path || '' : pageAddress(page)
  return (!address || address === 'about:blank') && !openers.has(page) && !(saved ? saved.title : titles.get(page))
}

/** The agent's new tab: an empty tab already open is used instead of adding another. */
export async function reuseOrOpenSessionTab(session) {
  const tabs = sessionTabs(session)
  const empty = tabs.includes(session.page) && isEmptySessionTab(session.page)
    ? session.page
    : tabs.find(isEmptySessionTab)
  if (!empty) return await openSessionTab(session)
  activateSessionTab(session, empty)
  return empty
}

export function findSessionTab(session, id) {
  const wanted = Number(id)
  const page = sessionTabs(session).find((tab) => tabIdOf(tab) === wanted)
  if (!page) {
    const known = sessionTabs(session).map(tabIdOf).join(', ')
    throw Object.assign(new Error(`There is no tab ${String(id)}. Open tabs: ${known || 'none'}.`), { code: 'browser_invalid_input' })
  }
  return page
}

/** A restored tab's saved page while it has not loaded yet, else null. */
export function pendingTabOf(page) {
  return pending.get(page) || null
}

/** The session's tabs in order, for the panel and the agent. */
export function listSessionTabs(session) {
  return sessionTabs(session).map((page) => {
    const saved = pending.get(page)
    return {
      id: tabIdOf(page),
      title: saved ? saved.title : titles.get(page) || '',
      url: saved ? saved.url || saved.file?.path || 'about:blank' : pageAddress(page),
      active: page === session.page,
      ...(saved ? { loaded: false } : {}),
    }
  })
}

/**
 * Brings back a thread's saved tabs: the same numbers, order and tab in use, each on a blank page
 * that remembers its address until something loads it. `firstPage` is the page the session
 * started with; `newPage` opens the others.
 */
export async function restoreSessionTabs(session, saved, { firstPage, newPage }) {
  if (!firstPage) return false
  if (!saved?.tabs?.length) {
    // Nothing to bring back, but the thread's tab numbers carry on from where they stopped.
    const floor = Number(saved?.nextTabId) || 0
    if (floor > 0 && sessionTabs(session).length === 1 && session.tabs[0] === firstPage && floor >= (session.nextTabId || 0)) {
      tabIds.set(firstPage, floor + 1)
      session.nextTabId = floor + 1
      tabsChanged(session)
    }
    return false
  }
  session.tabs = []
  session.nextTabId = 0
  session.restoringTabs = true
  try {
    for (const [index, tab] of saved.tabs.slice(0, MAX_BROWSER_TABS).entries()) {
      const page = index === 0 ? firstPage : await newPage()
      if (!addSessionTab(session, page, { id: tab.id })) {
        await page.close?.().catch(() => {})
        continue
      }
      pending.set(page, { url: tab.url || '', file: tab.file || null, title: tab.title || '' })
    }
  } finally {
    session.restoringTabs = false
  }
  session.nextTabId = Math.max(session.nextTabId, Number(saved.nextTabId) || 0)
  const active = sessionTabs(session).find((page) => tabIdOf(page) === saved.activeId) || sessionTabs(session)[0]
  session.page = active
  tabsChanged(session)
  pageChanged(session)
  return true
}

/** What to save of a session's tabs; `describe(url)` gives a file tab's file, or decides a URL stays out. */
export function snapshotSessionTabs(session, describe = () => null) {
  const tabs = sessionTabs(session).map((page) => {
    const saved = pending.get(page)
    const id = tabIdOf(page)
    if (saved) return saved.file ? { id, title: saved.title, file: saved.file } : { id, title: saved.title, url: saved.url }
    const url = pageAddress(page)
    const title = titles.get(page) || ''
    const kept = describe(url)
    if (kept?.file) return { id, title, file: kept.file }
    return { id, title, url: kept?.drop ? '' : url }
  })
  return { nextTabId: session.nextTabId || 0, activeId: tabIdOf(session.page), tabs }
}

export function formatSessionTabs(session) {
  const tabs = listSessionTabs(session)
  if (tabs.length === 0) return 'The browser has no open tabs.'
  return [
    `Tabs (${tabs.length} of at most ${MAX_BROWSER_TABS}; * marks the one browser actions use):`,
    ...tabs.map((tab) => `${tab.active ? '*' : ' '} ${tab.id}. ${tab.title || '(untitled)'} - ${tab.url || 'about:blank'}${tab.loaded === false ? ' (restored, not loaded yet)' : ''}`),
  ].join('\n')
}

// Results that read a page say which tab and address they read, so with several tabs open
// the agent never takes one page's text for another's.
const PAGE_READ_ACTIONS = new Set(['read_text', 'accessibility_tree', 'inspect', 'find_elements', 'get_page_info', 'screenshot'])

/** An empty receipt for a page read; the action fills it with the tab it reads as it starts. */
export function pageSourceReceipt(action) {
  return PAGE_READ_ACTIONS.has(action) ? {} : null
}

/** Called as a read action takes its page: the tab and address it reads, fixed from then on. */
export function notePageSource(receipt, page) {
  if (!receipt || receipt.page || !page) return
  receipt.page = page
  receipt.id = tabIdOf(page)
  receipt.url = pageAddress(page) || 'about:blank'
}

/**
 * Labels a read with the tab it read, from the receipt taken when it started: the user may switch
 * tabs or a page may open another while the read runs, and the label must stay with the text.
 */
export function withSessionPageSource(receipt, result) {
  if (!receipt?.page) return result
  const tab = { id: receipt.id, url: receipt.url }
  const now = receipt.page.isClosed?.() ? '' : pageAddress(receipt.page)
  const moved = now && now !== tab.url ? ` (the tab moved to ${now} while it was read)` : ''
  const line = `Read from tab ${tab.id}: ${tab.url}${moved}`
  if (typeof result === 'string') return `${line}\n${result}`
  if (result?.__browserScreenshot && typeof result.result === 'string') return { ...result, result: `${line}\n${result.result}`, tab }
  return result
}

/** Adds a pending tab note to a text result once; other results are returned unchanged. */
export function withSessionPageNotice(session, result) {
  const notice = String(session?.pageNotice || '')
  if (!notice || typeof result !== 'string') return result
  session.pageNotice = ''
  return `${result}\n${notice}`
}
