import { formatBrowserPageIdentity, readPageIdentity } from './browser-action-result-facts.mjs'
import { browserElementEvidence, runBrowserContextEffect } from './browser-context-host.mjs'
import { browserElementLookupError, browserInputError, browserPoint } from './browser-element-approval.mjs'
import { pageTargetId } from './browser-tool-requests.mjs'
import { pdfClickNote, releasePdfField } from './browser-tool-pdf.mjs'
import { throwBrowserActionFailure } from './browser-tool-failures.mjs'
import { withApprovedBrowserDocument, withApprovedBrowserElement } from './browser-tool-origin-binding.mjs'
import { elementState, sendWhenReady } from './browser-tool-ready.mjs'

const DRAG_STEPS = 12
const EFFECT_UNSEEN = 'ADDOM cannot see what this did. Read the page or take a screenshot before saying it had an effect.'

const shown = ({ x, y }) => `(${Math.round(x)}, ${Math.round(y)})`
const labelOf = (found) => (found?.role ? `${found.role}${found.name ? ` ${JSON.stringify(found.name)}` : ''}` : '')

/** Runs in the page: what a point of the visible page is on, in words. */
function elementAtPoint({ x, y }) {
  let node = document.elementFromPoint(x, y)
  while (node?.shadowRoot) {
    const inner = node.shadowRoot.elementFromPoint(x, y)
    if (!inner || inner === node) break
    node = inner
  }
  if (!node) return null
  // The control the point belongs to says more than the icon or span under it.
  const control = node.closest?.('button, a[href], input, select, textarea, summary, label, [role]') || node
  const tag = control.tagName.toLowerCase()
  const role = (control.getAttribute('role') || '').trim().split(/\s+/)[0] || ({ a: 'link', textarea: 'textbox', select: 'combobox' })[tag] || tag
  const isField = ['input', 'textarea', 'select'].includes(tag)
  const name = control.getAttribute('aria-label') || control.getAttribute('alt') || control.getAttribute('title')
    || (isField ? control.labels?.[0]?.innerText || control.getAttribute('placeholder') : control === node && control.children.length > 3 ? '' : control.innerText) || ''
  return { role: role.slice(0, 40), name: String(name).replace(/\s+/g, ' ').trim().slice(0, 80) }
}

/**
 * Runs in the page: null when a click on the middle of an element reaches it, or a place in it that a
 * click does reach. Another element often lies over the middle while the words stay in front.
 */
function reachablePlace(node) {
  const root = node.getRootNode()
  const box = node.getBoundingClientRect()
  const reaches = (x, y) => {
    const hit = root.elementFromPoint?.(x, y)
    // A button or link inside the element would take the click for itself.
    const control = hit && node.contains(hit) ? hit.closest('a[href], button, input, select, textarea') : null
    return Boolean(hit) && node.contains(hit) && (!control || control.contains(node))
  }
  if (reaches(box.x + box.width / 2, box.y + box.height / 2)) return null
  const range = document.createRange()
  range.selectNodeContents(node)
  const places = [...range.getClientRects()].slice(0, 40).map((rect) => [rect.x + rect.width / 2, rect.y + rect.height / 2])
  for (const down of [0.5, 0.25, 0.75, 0.1, 0.9]) for (const across of [0.5, 0.25, 0.75, 0.1, 0.9]) places.push([box.x + box.width * across, box.y + box.height * down])
  const place = places.find(([x, y]) => x > box.left && x < box.right && y > box.top && y < box.bottom && reaches(x, y))
  return place ? { x: place[0] - box.x - node.clientLeft, y: place[1] - box.y - node.clientTop } : null
}

/** Where to click an element, for the driver: its middle, unless something covers only that. */
export async function clickPlace(element, timeout) {
  try {
    await element.scrollIntoViewIfNeeded({ timeout })
    const place = await element.evaluate(reachablePlace)
    return Number.isFinite(place?.x) && Number.isFinite(place?.y) ? { position: place } : {}
  } catch {
    // The click itself reports what is wrong with the element.
    return {}
  }
}

/** Names what is at a point for the approval card; a page that does not answer in time gives null. */
export async function describeBrowserPoint(page, point) {
  let timer
  const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 1000) })
  try {
    return await Promise.race([page.evaluate(elementAtPoint, point), limit]) || null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function createPointerActions({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs }) {
  async function assertVisible(page, ...points) {
    const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const outside = points.find(({ x, y }) => x < 0 || y < 0 || x >= width || y >= height)
    if (outside) throw browserInputError(`${shown(outside)} is outside the visible page, which is ${width}x${height} CSS pixels. Scroll first, or give a point inside it`)
  }

  async function assertSamePoint(page, approval, point) {
    if (!approval?.point) return
    const found = await describeBrowserPoint(page, point)
    if (labelOf(found) !== labelOf(approval.point)) throw new Error('What is at that point changed after approval. Request a new approval.')
  }

  async function centerOf(element) {
    const box = await element.boundingBox()
    if (!box?.width || !box.height) throw new Error('The element has no visible area to use the mouse on.')
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  /** Runs `use(element | null, point | null)` on the approved element or, without a selector, the approved page. */
  async function onTarget({ session, input, options, action, point, signal }, use) {
    const { page } = session
    const approval = options.browserActionApproval
    const selector = String(input?.selector || '').trim()
    if (!point) {
      return await withApprovedBrowserElement(page, approval, action, selector, timeoutMs, async (element) => {
        const own = element ? null : await page.waitForSelector(selector, { state: 'visible', timeout: timeoutMs, signal })
        try { return await use(element || own) } finally { await own?.dispose().catch(() => {}) }
      })
    }
    return await withApprovedBrowserDocument(page, approval, action, async () => {
      await assertVisible(page, point)
      await assertSamePoint(page, approval, point)
      return await use(null)
    })
  }

  function pointerAction(action, verb, press) {
    return async (_projectRoot, input, options = {}) => {
      const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
      const { page } = session
      const approval = options.browserActionApproval
      const point = browserPoint(input)
      const target = point ? { kind: 'none' } : browserElementEvidence(input, approval)
      const what = point ? `${shown(point)}${labelOf(approval?.point) ? `, on ${labelOf(approval.point)}` : ''}`
        : labelOf(approval?.element) || `element: ${String(input.selector).trim().slice(0, 400)}`
      let dispatched = false
      try {
        if (point) await releasePdfField(session, page)
        return await sendWhenReady({ session, page, action, signal: options.signal, timeoutMs }, async (pointer) => {
          await onTarget({ session, input, options, action, point, signal: pointer.signal }, async (element) => {
            if (element && await element.evaluate((node) => node.tagName === 'OPTION')) throw new Error('Cannot click native <option> elements directly.')
            const place = element ? await clickPlace(element, timeoutMs) : {}
            if (element) await pointer.ready({ element }, elementState, { kind: 'click', at: place.position })
            await runBrowserContextEffect({ session, page, options, action, target }, (bound) => {
              if (bound.isClosed?.()) throw new Error('The tab closed before the click; nothing was clicked.')
              return pointer.send((limits) => {
                dispatched = true
                return press({ session, page: bound, element, point, place, limits })
              })
            })
          })
          const pdf = point ? await pdfClickNote(session, session.page, point) : ''
          const result = `${verb} ${pdf ? shown(point) : what}${pdf ? `. ${pdf}` : ''}`
          await refreshSessionTarget(session)
          return `${result}\n${formatBrowserPageIdentity(await readPageIdentity(session.page))}${action === 'click' ? '' : `\n${EFFECT_UNSEEN}`}`
        })
      } catch (error) {
        if (dispatched && page.isClosed?.()) return `${verb} ${what}. The page closed.`
        if (error?.code === 'browser_invalid_input') throw error
        await throwBrowserActionFailure(error, { action, input, page: failurePage(session, options, action) })
      }
    }
  }

  async function drag(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const { page } = session
    const approval = options.browserActionApproval
    const start = browserPoint(input)
    const toSelector = String(input?.to_selector || '').trim()
    let from = start
    let to = toSelector ? null : browserPoint(input, 'to_')
    try {
      return await sendWhenReady({ session, page, action: 'drag', signal: options.signal, timeoutMs }, async (pointer) => {
        await onTarget({ session, input, options, action: 'drag', point: start, signal: pointer.signal }, async (element) => {
          await element?.scrollIntoViewIfNeeded({ timeout: timeoutMs })
          const destination = toSelector
            ? await page.waitForSelector(toSelector, { state: 'visible', timeout: timeoutMs, signal: pointer.signal }).catch((error) => { throw browserElementLookupError(error, toSelector, timeoutMs) })
            : null
          try {
            // Scrolling to the destination would move a start given as a point off what was approved.
            if (destination && element) await destination.scrollIntoViewIfNeeded({ timeout: timeoutMs })
            if (element) from = await centerOf(element)
            if (destination) to = await centerOf(destination)
          } finally { await destination?.dispose().catch(() => {}) }
          await assertVisible(page, from, to)
          const run = async (bound) => {
            await bound.mouse.move(from.x, from.y)
            await bound.mouse.down()
            try {
              await bound.mouse.move(to.x, to.y, { steps: DRAG_STEPS })
            } finally {
              await bound.mouse.up()
            }
          }
          await runBrowserContextEffect({ session, page, options, action: 'drag', target: start ? { kind: 'none' } : browserElementEvidence(input, approval) },
            (bound) => pointer.send(() => (session.native?.whileDrawing ? session.native.whileDrawing(pageTargetId(page), () => run(bound)) : run(bound))))
        })
        await refreshSessionTarget(session)
        const what = labelOf(start ? approval?.point : approval?.element)
        return `Dragged ${what ? `${what} ` : ''}from ${shown(from)} to ${shown(to)}${toSelector ? `, on ${toSelector.slice(0, 200)}` : ''}\n`
          + `${formatBrowserPageIdentity(await readPageIdentity(session.page))}\n${EFFECT_UNSEEN}`
      })
    } catch (error) {
      if (error?.code === 'browser_invalid_input') throw error
      await throwBrowserActionFailure(error, { action: 'drag', input, page: failurePage(session, options, 'drag') })
    }
  }

  return {
    click_point: pointerAction('click', 'Clicked', ({ page, point }) => page.mouse.click(point.x, point.y)),
    double_click: pointerAction('double_click', 'Double-clicked', ({ page, element, point, place, limits }) => (
      element ? element.dblclick({ ...place, ...limits }) : page.mouse.dblclick(point.x, point.y))),
    // The page gets its contextmenu event, for its own menu; the browser's menu would open on the user's screen.
    right_click: pointerAction('right_click', 'Right-clicked', ({ session, page, element, point, place, limits }) => {
      const press = () => (element ? element.click({ ...place, button: 'right', ...limits }) : page.mouse.click(point.x, point.y, { button: 'right' }))
      return session.native?.withoutMenus ? session.native.withoutMenus(press) : press()
    }),
    drag,
  }
}
