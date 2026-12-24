import {
  classifyHttpUrlTarget,
  parseAndValidateHttpUrl,
  isEquivalentRedirectOrigin,
} from '../utils/ssrf-guard.mjs'
import { resolvePinnedHost } from './browser-address-pins.mjs'
import { classifyBrowserFileUrl } from './browser-file-server.mjs'
import { isBlockedSite } from '../../common/browser/browser-settings.mjs'
import { browserUserSettings } from './browser-user-settings.mjs'

const navigationOperations = new WeakMap()

/** True when the user blocked this address's site; neither they nor the agent can open it. */
export function isUserBlockedSite(url = '') {
  try { return isBlockedSite(url, browserUserSettings().blockedSites) } catch { return false }
}

function normalizeOrigin(value = '') {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (raw === 'about:blank') return 'about:blank'
  try {
    return new URL(raw).origin.toLowerCase()
  } catch {
    return raw.toLowerCase()
  }
}

/** `userBlocks: false` leaves out the user's blocked sites, for answers that are cached. */
export async function classifyUrl(rawUrl = '', { userBlocks = true } = {}) {
  const value = String(rawUrl || '').trim()
  if (!value) {
    return {
      url: '',
      targetClass: 'none',
      targetHost: '',
      targetOrigin: '',
      resolvedAddresses: [],
      reason: 'no_url',
    }
  }

  if (value === 'about:blank') {
    return {
      url: 'about:blank',
      targetClass: 'none',
      targetHost: '',
      targetOrigin: 'about:blank',
      resolvedAddresses: [],
      reason: 'about_blank',
    }
  }

  // Files ADDOM serves to the browser are their own class: a live address opens a granted folder,
  // an ended or unknown one is never a target.
  const file = classifyBrowserFileUrl(value)
  if (file) {
    return {
      url: value,
      targetClass: file.live ? 'project_file' : 'blocked',
      targetHost: '',
      targetOrigin: file.origin,
      fileToken: file.live ? file.token : '',
      resolvedAddresses: [],
      reason: file.live ? 'project_file' : 'ended_file_address',
    }
  }

  const parsed = parseAndValidateHttpUrl(value)
  // A site the user blocked is refused before anything asks for approval.
  if (userBlocks && isUserBlockedSite(parsed.toString())) {
    return {
      url: parsed.toString(),
      targetClass: 'blocked',
      targetHost: parsed.hostname,
      targetOrigin: parsed.origin,
      resolvedAddresses: [],
      reason: 'blocked_site',
    }
  }
  // The egress proxy connects to exactly the addresses this lookup approves.
  const classified = await classifyHttpUrlTarget(parsed.toString(), { resolve: resolvePinnedHost })
  return {
    url: parsed.toString(),
    targetClass: String(classified.targetClass || '').trim() || 'blocked',
    targetHost: String(classified.targetHost || parsed.hostname || '').trim(),
    targetOrigin: parsed.origin,
    resolvedAddresses: Array.isArray(classified.resolvedAddresses) ? classified.resolvedAddresses : [],
    reason: String(classified.reason || '').trim(),
  }
}

export async function refreshSessionTarget(session) {
  const currentUrl = String(session?.page?.url?.() || '').trim()
  // Chromium replaces a failed navigation with its internal error document.
  // It is not a network target; leave the next explicit URL to normal validation.
  const classified = await classifyUrl(currentUrl.startsWith('chrome-error://') ? 'about:blank' : currentUrl || 'about:blank')
  session.currentPageUrl = classified.url
  session.targetClass = classified.targetClass
  session.targetOrigin = classified.targetOrigin
  session.targetHost = classified.targetHost
  session.resolvedAddresses = classified.resolvedAddresses
  session.targetReason = classified.reason
  return session
}

export function buildBrowserNavigationPolicy(context = {}) {
  return {
    targetClass: String(context?.targetClass || '').trim().toLowerCase() || 'none',
    targetOrigin: String(context?.targetOrigin || '').trim(),
    normalizedTargetOrigin: normalizeOrigin(context?.targetOrigin),
    enforceOrigin: String(context?.targetClass || '').trim().toLowerCase() === 'private_network',
    fileToken: String(context?.fileToken || ''),
  }
}

export async function evaluateBrowserNavigationRequestPolicy(policy = {}, requestUrl = '') {
  const normalizedPolicy = policy && typeof policy === 'object' ? policy : {}
  const approvedTargetClass = String(normalizedPolicy.targetClass || '').trim().toLowerCase() || 'none'
  if (approvedTargetClass === 'none') {
    return { allowed: true, reason: 'no_policy', classified: null }
  }

  let classified = null
  try {
    classified = await classifyUrl(requestUrl)
  } catch (error) {
    return {
      allowed: false,
      reason: 'invalid_navigation_target',
      classified: null,
      message: `Blocked browser navigation request to ${String(requestUrl || '').trim() || '(unknown url)'} because the target could not be revalidated: ${String(error?.message || error || 'unknown target validation error')}`,
    }
  }

  const requestTargetClass = String(classified?.targetClass || '').trim().toLowerCase() || 'blocked'
  if (requestTargetClass === 'blocked') {
    return {
      allowed: false,
      reason: 'blocked_navigation_target',
      classified,
      message: `Blocked browser navigation request to ${classified.url} because it resolves to a blocked target.`,
    }
  }

  // A file page's links stay among the files of the same grant; anything else needs its own approval.
  if (approvedTargetClass === 'project_file') {
    if (requestTargetClass !== 'project_file' || classified.fileToken !== normalizedPolicy.fileToken) {
      return {
        allowed: false, reason: 'project_file_navigation_left', classified,
        message: `Blocked browser navigation request to ${classified.url} because it leaves the opened files.`,
      }
    }
    return { allowed: true, reason: 'project_file_navigation_allowed', classified }
  }

  if (approvedTargetClass === 'public_network') {
    if (requestTargetClass !== 'public_network') {
      return {
        allowed: false,
        reason: 'navigation_target_class_changed',
        classified,
        message: `Blocked browser navigation request to ${classified.url} because it changed target class from public_network to ${requestTargetClass}.`,
      }
    }
    if (normalizedPolicy.enforceOrigin && normalizedPolicy.normalizedTargetOrigin !== normalizeOrigin(classified.targetOrigin)
      && !isEquivalentRedirectOrigin(normalizedPolicy.normalizedTargetOrigin, classified.targetOrigin)) {
      return {
        allowed: false, reason: 'public_navigation_origin_changed', classified,
        message: `Blocked browser navigation request to ${classified.url} because it drifted from the approved origin ${normalizedPolicy.normalizedTargetOrigin}.`,
      }
    }
    return { allowed: true, reason: 'public_navigation_allowed', classified }
  }

  if (approvedTargetClass === 'private_network') {
    if (requestTargetClass !== 'private_network') {
      return {
        allowed: false,
        reason: 'navigation_target_class_changed',
        classified,
        message: `Blocked browser navigation request to ${classified.url} because it changed target class from private_network to ${requestTargetClass}.`,
      }
    }
    if (normalizedPolicy.enforceOrigin) {
      const approvedOrigin = String(normalizedPolicy.normalizedTargetOrigin || '').trim()
      const requestOrigin = normalizeOrigin(classified?.targetOrigin)
      if (approvedOrigin && requestOrigin && approvedOrigin !== requestOrigin) {
        return {
          allowed: false,
          reason: 'private_navigation_origin_changed',
          classified,
          message: `Blocked browser navigation request to ${classified.url} because private-network navigation drifted from the approved origin ${approvedOrigin} to ${requestOrigin}.`,
        }
      }
    }
    return { allowed: true, reason: 'private_navigation_allowed', classified }
  }

  return { allowed: true, reason: 'default_allow', classified }
}

function isGuardedMainFrameNavigationRequest(session, request) {
  if (!request?.isNavigationRequest?.()) return false
  if (String(request?.resourceType?.() || '').trim().toLowerCase() !== 'document') return false
  let frame = null
  try {
    frame = request?.frame?.()
  } catch {
    // A new tab's first load starts before its frame exists; it is a top-level page load.
    return true
  }
  const mainFrame = session?.page?.mainFrame?.()
  return !mainFrame || frame === mainFrame || frame?.parentFrame?.() === null
}

/**
 * Runs in every frame of every page before the page's own scripts. A page opened from files
 * loses WebRTC: a peer connection reaches STUN and TURN servers outside any request check or
 * content policy, so it could carry what the page read. File pages are told apart by their
 * address (this machine, a grant token as the first folder); a blank child frame is judged by
 * the page it sits in. A frame that cannot see its top page (a sandboxed or data: frame, or
 * another site's) is judged by the origins it sits in: `grantOrigins` are the file grants'
 * origins, and a frame whose ancestors cannot be read at all loses WebRTC too.
 * Serialized as it is, so it uses nothing from outside itself.
 */
export function fileGrantPageGuard(grantOrigins = []) {
  const isFilePage = (where) => where.hostname === '127.0.0.1' && /^\/[A-Za-z0-9_-]{24}(\/|$)/.test(where.pathname)
  let filePage = false
  let topSeen = false
  try { filePage = isFilePage(location) } catch { /* no address yet */ }
  try { filePage = filePage || isFilePage(top.location); topSeen = true } catch { /* the top page is another site's, or this frame is opaque */ }
  if (!filePage && !topSeen && window !== top) {
    let ancestors = null
    try { ancestors = Array.from(location.ancestorOrigins) } catch { /* not readable here */ }
    filePage = ancestors ? ancestors.some((origin) => grantOrigins.includes(origin)) : true
  }
  if (!filePage) return
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'RTCSctpTransport', 'RTCDtlsTransport']) {
    try { delete window[name] } catch { /* not present here */ }
    try { Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false }) } catch { /* already gone */ }
  }
}

/**
 * A page opened from files was opened without approval, so it may not carry what it read out by
 * moving itself, a link click or a popup to another site: from such a page only the same grant
 * loads. A typed address, history or an approved navigate sets a policy of its own instead.
 */
export function filePageMayLoad(fromUrl = '', url = '') {
  const current = classifyBrowserFileUrl(String(fromUrl || ''))
  if (!current?.live) return true
  return classifyBrowserFileUrl(url)?.token === current.token
}

const targetClassCache = new Map()
const TARGET_CLASS_TTL_MS = 30_000

async function cachedTargetClass(rawUrl = '') {
  let key = ''
  try {
    const parsed = new URL(String(rawUrl))
    parsed.protocol = parsed.protocol === 'ws:' ? 'http:' : parsed.protocol === 'wss:' ? 'https:' : parsed.protocol
    key = parsed.protocol + '//' + parsed.host
  } catch {
    return 'blocked'
  }
  const hit = targetClassCache.get(key)
  if (hit && Date.now() - hit.at < TARGET_CLASS_TTL_MS) return hit.targetClass
  let targetClass = 'blocked'
  try {
    targetClass = String((await classifyUrl(key + '/', { userBlocks: false }))?.targetClass || '') || 'blocked'
  } catch {
    targetClass = 'blocked'
  }
  if (targetClassCache.size > 500) targetClassCache.clear()
  targetClassCache.set(key, { targetClass, at: Date.now() })
  return targetClass
}

/**
 * A public site must not pull the user's machine or network into a page it controls: a script, a
 * redirect, a frame, an image or a WebSocket from a public page into a private or blocked address
 * is refused. A typed address, a local page or a private page keep their own rules.
 */
export async function publicPageReachesPrivate(fromUrl = '', url = '') {
  const from = String(fromUrl || '').trim()
  if (!/^https?:/i.test(from)) return false
  if (await cachedTargetClass(from) !== 'public_network') return false
  const targetClass = await cachedTargetClass(url)
  return targetClass === 'private_network' || targetClass === 'blocked'
}

function recordSubresourceBlock(session, url, blockedSite = false) {
  if (session && blockedSite) {
    session.lastSubresourceBlock = {
      url: String(url || '').trim(),
      reason: 'blocked_site',
      message: 'The user blocked this site in Browser settings.',
    }
  } else if (session) {
    // Kept apart from a navigation refusal: a blocked tracking pixel must not be reported as the
    // reason the page itself did not load, and must not hide a real navigation block.
    session.lastSubresourceBlock = {
      url: String(url || '').trim(),
      reason: 'public_page_private_request',
      message: 'Blocked a request from a public page to a private or local address.',
    }
  }
  return false
}

export async function allowSubresourceRequest(session, url = '', fromUrl = '') {
  if (!/^(https?|wss?):/i.test(String(url || ''))) return true
  // Frames, fetches and sockets to a blocked site are refused like the page itself.
  if (isUserBlockedSite(String(url).replace(/^ws(s?):/i, 'http$1:'))) return recordSubresourceBlock(session, url, true)
  if (await publicPageReachesPrivate(fromUrl, url)) return recordSubresourceBlock(session, url)
  // A page that is not public skips the lookup above; the egress proxy only reaches a private
  // address the guard looked up, so look its target up here.
  await cachedTargetClass(url)
  return true
}

async function routeBrowserWebSocket(session, socket, page) {
  let allowed = false
  try {
    const url = socket.url()
    if (page) allowed = await allowSubresourceRequest(session, url, await pagePolicyUrl(page))
    else if (isUserBlockedSite(String(url).replace(/^ws(s?):/i, 'http$1:'))) allowed = recordSubresourceBlock(session, url, true)
    else {
      // No page to ask: treat the source as public, so only a public target passes.
      const targetClass = await cachedTargetClass(url)
      allowed = (targetClass !== 'private_network' && targetClass !== 'blocked') || recordSubresourceBlock(session, url)
    }
  } catch {
    allowed = false
  }
  if (allowed) socket.connectToServer()
  else await socket.close({ code: 1008, reason: 'Blocked by ADDOM' }).catch(() => {})
}

/**
 * The HTTP route never sees a WebSocket handshake, so sockets get the same public-to-private
 * check. Each page's own route knows its document; the context route catches a socket opened
 * before that route is in place.
 */
export async function installBrowserWebSocketGuard(session, context) {
  await context.routeWebSocket(() => true, socket => routeBrowserWebSocket(session, socket, null))
  const guardPage = page => page.routeWebSocket(() => true, socket => routeBrowserWebSocket(session, socket, page))
    .catch(() => {})
  context.on('page', guardPage)
  await Promise.all(context.pages().map(guardPage))
}

const APPROVED_ORIGIN_TTL_MS = 10 * 60_000

function approvedOriginIsLive(approvedOrigins, origin) {
  const expires = approvedOrigins?.get?.(origin)
  if (!expires) return false
  if (expires > Date.now()) return true
  approvedOrigins.delete(origin)
  return false
}

/** A popup speaks for itself only once it has committed a real page; a blank document can still be written into by its opener. */
export function popupHasOwnPage(url = '') {
  return /^(https?|file):/i.test(String(url || ''))
}

/**
 * The addresses a request comes from. A popup has no address until it loads, and its openers can
 * keep writing into it afterwards, so every opener up the chain speaks for it; a page of its own is
 * judged as well. Blank openers are the ones above them. Every one of them must allow the request.
 */
export function requestInitiatorUrls(ownUrl = '', openerUrls = []) {
  const own = String(ownUrl || '')
  const openers = [...new Set([].concat(openerUrls || []).map(url => String(url || '')).filter(Boolean))]
  if (!openers.length) return [own]
  const real = openers.filter(popupHasOwnPage)
  const judged = real.length ? real : [openers[0]]
  return popupHasOwnPage(own) && !judged.includes(own) ? [...judged, own] : judged
}

/**
 * Every address up a popup's opener chain: the one each opener had when it opened the popup and the
 * one it has now, since an opener can navigate after opening it. `openers` maps a page id to
 * `{ urls, openerId, currentUrl() }`; `urls` holds the chain as it stood when the popup opened, so
 * a closed opener in the middle does not cut the pages above it off.
 */
export function openerChainUrls(openers, id) {
  const urls = []
  const seen = new Set()
  let entry = openers?.get?.(id)
  while (entry && !seen.has(entry)) {
    seen.add(entry)
    urls.push(...[].concat(entry.urls || []))
    try { urls.push(entry.currentUrl?.() || '') } catch { /* the opener is gone */ }
    entry = openers.get(entry.openerId)
  }
  return urls.filter(Boolean)
}

function originOf(url) {
  try { return new URL(String(url || '')).origin } catch { return '' }
}

async function pageInitiatedDecision(policy, url, fromUrl, approvedOrigins = null) {
  // A sign-in flow ends by sending the public provider's page back to the local address the user or
  // the agent already opened (an OAuth redirect to localhost); only such an origin may be returned to.
  const returnsToApproved = approvedOriginIsLive(approvedOrigins, originOf(url))
  if (!returnsToApproved && await publicPageReachesPrivate(fromUrl, url)) {
    return {
      allowed: false, reason: 'public_to_private_navigation',
      message: `Blocked a public page from loading ${String(url || '').trim()}, a private or local address. Type the address to open it.`,
    }
  }
  if (!filePageMayLoad(fromUrl, url)) {
    return {
      allowed: false, reason: 'project_file_navigation_left',
      message: `Blocked a page opened from files from loading ${String(url || '').trim()}. Type the address, or open the page in your browser.`,
    }
  }
  return await evaluateBrowserNavigationRequestPolicy(policy, url)
}

/**
 * The check every top-level page load passes, from the agent, the user, a new tab or a redirect.
 * A refusal is remembered on the session so the action that caused it can report why.
 */
export async function allowMainFrameNavigation(session, url = '', fromUrl = session?.page?.url?.() || '') {
  if (isUserBlockedSite(url)) {
    if (session) {
      session.lastNavigationBlock = {
        url: String(url || '').trim(),
        reason: 'blocked_site',
        message: 'The user blocked this site in Browser settings.',
      }
      try { session.onNavigationBlock?.(session.lastNavigationBlock) } catch { /* the panel is optional */ }
    }
    return false
  }
  // Human links/history may run outside an agent approval, but unsafe targets stay blocked.
  const policy = session?.navigationPolicy || { targetClass: 'user_preview' }
  // An explicit policy belongs to the page its operation navigates. A page opened from files that is
  // not that page keeps its confinement, whatever another tab is doing at the moment.
  const policyIsForThisPage = !session?.navigationPolicy
    ? false
    : !fromUrl || !classifyBrowserFileUrl(String(fromUrl))?.live || fromUrl === session.navigationPolicyFromUrl
  const decision = policyIsForThisPage
    ? await evaluateBrowserNavigationRequestPolicy(policy, url)
    : await pageInitiatedDecision(policy, url, fromUrl, session?.approvedPrivateOrigins)
  if (decision.allowed) {
    // A policy with no target skips the lookup; the egress proxy needs one for a private address.
    if (/^https?:/i.test(String(url || ''))) await cachedTargetClass(url)
    // An explicit open of a private or local address is the approval a later return to it relies on.
    // Only the address the operation was asked to open counts, never one a redirect led to.
    if (session && policyIsForThisPage && policy.targetUrl && /^https?:/i.test(String(url || ''))
      && originOf(policy.targetUrl) === originOf(url)) {
      const targetClass = await cachedTargetClass(url)
      if (targetClass === 'private_network') {
        if (!(session.approvedPrivateOrigins instanceof Map)) session.approvedPrivateOrigins = new Map()
        session.approvedPrivateOrigins.set(originOf(url), Date.now() + APPROVED_ORIGIN_TTL_MS)
      }
    }
    return true
  }
  if (session) {
    session.lastNavigationBlock = {
      url: String(url || '').trim(),
      reason: String(decision.reason || 'navigation_blocked'),
      message: String(decision.message || 'Blocked browser navigation request.'),
    }
    try { session.onNavigationBlock?.(session.lastNavigationBlock) } catch { /* the panel is optional */ }
  }
  return false
}

export async function handleBrowserRoute(session, route) {
  try {
    await routeBrowserRequest(session, route)
  } catch {
    // A failed check must never reach the main process; the request fails closed.
    await route?.abort?.()?.catch?.(() => {})
  }
}

/**
 * The address of the page a load comes from: a background tab can move itself, so the tab in use
 * says nothing about it. A popup still on its blank first page answers for its opener. A request
 * with no frame yet (a new tab's first load) has no page to ask; pages opened from files never
 * open popups (their sandbox leaves popups out), so no such load comes from one.
 */
export async function requestingPageUrl(request) {
  let page = null
  try {
    page = request?.frame?.()?.page?.() || null
  } catch {
    return ''
  }
  return pagePolicyUrl(page)
}

async function pagePolicyUrl(page) {
  const url = String(page?.url?.() || '')
  if (url && url !== 'about:blank') return url
  const opener = await Promise.resolve(page?.opener?.()).catch(() => null)
  return String(opener?.url?.() || url)
}

async function routeBrowserRequest(session, route) {
  const request = route?.request?.()
  if (!request) {
    await route.continue()
    return
  }
  if (!isGuardedMainFrameNavigationRequest(session, request)) {
    if (await allowSubresourceRequest(session, request.url(), await requestingPageUrl(request))) {
      await route.continue()
    } else {
      await route.abort('blockedbyclient').catch(() => route.abort().catch(() => {}))
    }
    return
  }

  if (await allowMainFrameNavigation(session, request.url(), await requestingPageUrl(request))) {
    await route.continue()
    return
  }
  try {
    await route.abort('blockedbyclient')
  } catch {
    await route.abort().catch(() => {})
  }
}

export async function withSessionNavigationPolicy(session, policy, operation) {
  const prior = navigationOperations.get(session) || Promise.resolve()
  const pending = prior.catch(() => {}).then(async () => {
    const previousPolicy = session.navigationPolicy || null
    const previousBlock = session.lastNavigationBlock || null
    const previousFromUrl = session.navigationPolicyFromUrl
    session.navigationPolicyFromUrl = String(session.page?.url?.() || '')
    session.navigationPolicy = policy && typeof policy === 'object' ? { ...policy } : null
    session.lastNavigationBlock = null
    try {
      return await operation()
    } finally {
      session.navigationPolicy = previousPolicy
      session.navigationPolicyFromUrl = previousFromUrl
      session.lastNavigationBlock = previousBlock
    }
  })
  navigationOperations.set(session, pending)
  try {
    return await pending
  } finally {
    if (navigationOperations.get(session) === pending) navigationOperations.delete(session)
  }
}
