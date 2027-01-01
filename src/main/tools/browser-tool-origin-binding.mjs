import { browserElementLookupError, describeBrowserApprovalElement, explainElementLookup } from './browser-element-approval.mjs'
export { describeBrowserApprovalElement } from './browser-element-approval.mjs'

// Chromium's error document (after a blocked or failed load) holds no site content. The session
// reports it as about:blank, so the in-page checks treat it the same way and the session stays usable.
// A model-tool approval is authoritative. Internal browser callers without a receipt retain their
// own lifecycle; approved calls capture a document so later selector waits cannot retarget a page.
const pageIds = new WeakMap()
let pageCounter = 0

// The tab and document the user was shown: an id for the page object and the document's time origin.
// The time origin changes on a real navigation but not on a hash, query or history.replaceState change,
// so a scroll-spy or a ?t= update while the prompt was open does not make the approval stale.
const IDENTITY_PROBE_MS = 1000
const DOCUMENT_CHECK_MS = 5000

export async function browserDocumentIdentity(page) {
  if (!page) return null
  if (!pageIds.has(page)) pageIds.set(page, ++pageCounter)
  const documentUrl = String(page.url?.() || '')
  let documentTimeOrigin = null
  try {
    // A page busy with script must not hold the approval prompt: after a second it is compared by address.
    const value = await Promise.race([
      page.evaluate(() => performance.timeOrigin),
      new Promise((resolve) => setTimeout(() => resolve(null), IDENTITY_PROBE_MS).unref?.()),
    ])
    if (Number.isFinite(value)) documentTimeOrigin = value
  } catch { /* a page that cannot run script is compared by address */ }
  return { pageId: pageIds.get(page), documentUrl, documentTimeOrigin }
}

function sameDocument(approved, current) {
  if (approved.documentTimeOrigin !== null && approved.documentTimeOrigin !== undefined && current.documentTimeOrigin !== null) {
    return approved.documentTimeOrigin === current.documentTimeOrigin
  }
  try {
    const a = new URL(approved.documentUrl)
    const b = new URL(current.documentUrl)
    return a.origin === b.origin && a.pathname === b.pathname
  } catch {
    return approved.documentUrl === current.documentUrl
  }
}

// `required`: an approval that names no tab cannot be applied to an open page (script and uploads).
export async function assertBrowserDocumentIdentity(page, identity, { required = false } = {}) {
  if (!identity) {
    if (required && page) throw new Error('The approval does not name the browser tab it covers. Request a new approval.')
    return
  }
  const current = await browserDocumentIdentity(page)
  if (!current || current.pageId !== identity.pageId) {
    throw new Error('The approved browser tab is no longer the active tab. Request a new approval.')
  }
  if (!sameDocument(identity, current)) {
    throw new Error('The approved browser page changed after approval. Request a new approval.')
  }
}

// A busy page must not hold the action open: the check is refused instead of waited for.
function withinDocumentCheckLimit(pending) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      pending.then(handle => handle?.dispose?.(), () => {}).catch(() => {})
      reject(new Error('The approved browser page did not answer in time. Request a new approval.'))
    }, DOCUMENT_CHECK_MS)
    timer.unref?.()
  })
  return Promise.race([pending, limit]).finally(() => clearTimeout(timer))
}

export async function withApprovedBrowserDocument(page, approval, action, operation) {
  if (!approval) return await operation(null)
  if (approval.action !== action || !approval.targetOrigin) {
    throw new Error('Browser action changed after approval. Request a new approval.')
  }
  // The same origin is not the same tab or page: a tab switch or a navigation while the approval
  // was open retargets the action.
  await assertBrowserDocumentIdentity(page, approval.documentIdentity, { required: action === 'execute_js' })
  const handle = await withinDocumentCheckLimit(page.evaluateHandle(({ targetOrigin }) => {
    const origin = location.href === 'about:blank' || location.protocol === 'chrome-error:' ? 'about:blank' : location.origin
    if (origin !== targetOrigin) throw new Error('Browser origin changed after approval. Request a new approval.')
    return document.documentElement
  }, { targetOrigin: approval.targetOrigin }))
  try {
    const root = handle.asElement()
    if (!root) throw new Error('The approved browser document is no longer available. Request a new approval.')
    return await operation(root)
  } finally {
    await handle.dispose().catch(() => {})
  }
}

/**
 * Waits until an element can be seen. An option of a closed list never counts as visible, so it is there once
 * its list is.
 */
export async function waitUntilShown(scope, selector, timeout) {
  const shown = scope.waitForSelector(selector, { state: 'visible', timeout })
  const option = scope.waitForSelector(selector, { state: 'attached', timeout }).then(async (element) => {
    if (await element?.evaluate((node) => !!node.closest?.('option, optgroup')
      && !!node.closest('select')?.checkVisibility({ visibilityProperty: true }))) return element
    await element?.dispose()
    throw new Error('Not an option of a visible list.')
  })
  option.catch(() => {})
  return await Promise.any([shown, option]).catch(() => shown)
}

export async function withApprovedBrowserElement(page, approval, action, selector, timeoutMs, operation) {
  return await withApprovedBrowserDocument(page, approval, action, async (root) => {
    if (!root) return await operation(null)
    // ElementHandle waits are scoped to this document. Unlike Page waits, they cannot resume in a
    // replacement document after navigation; subsequent clicks/fills also use this exact handle.
    const element = await (action === 'wait_for' ? waitUntilShown(root, selector, timeoutMs) : root.waitForSelector(selector, {
      state: action === 'read_text' ? 'attached' : 'visible', timeout: timeoutMs,
    })).catch(async (error) => { throw await explainElementLookup(error, root, selector, timeoutMs) })
    if (!element) throw browserElementLookupError({ code: 'browser_element_not_found' }, selector, timeoutMs)
    try {
      await element.evaluate((node, targetOrigin) => {
        const origin = location.href === 'about:blank' || location.protocol === 'chrome-error:' ? 'about:blank' : location.origin
        if (node.ownerDocument !== document || origin !== targetOrigin) {
          throw new Error('Browser document or origin changed after approval. Request a new approval.')
        }
      }, approval.targetOrigin)
      if (approval.element) {
        const current = await describeBrowserApprovalElement(page, element, selector, timeoutMs)
        if (!current || current.role !== approval.element.role || current.name !== approval.element.name) {
          throw new Error('Browser element role or name changed after approval. Request a new approval.')
        }
      }
      return await operation(element)
    } finally {
      await element.dispose().catch(() => {})
    }
  })
}

export async function assertApprovedBrowserDocument(root) {
  if (!root) return
  await root.evaluate((node) => {
    if (node.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
  })
}
