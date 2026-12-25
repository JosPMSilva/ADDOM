import { formatBrowserElementActionResult } from './browser-action-result-facts.mjs'
import { runBrowserContextEffect, browserElementEvidence } from './browser-context-host.mjs'
import { throwBrowserActionFailure } from './browser-tool-failures.mjs'
import { withApprovedBrowserDocument, withApprovedBrowserElement } from './browser-tool-origin-binding.mjs'
import { browserActionInputError, browserInputError } from './browser-element-approval.mjs'
import { sendWhenReady } from './browser-tool-ready.mjs'

// Real keyboard input, to an element (it is focused first) or to whatever has focus. A key can submit
// a form or follow a link, so the context host records navigation for it as it does for a click.
export function createPressAction({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs }) {
  return async function actionPress(_projectRoot, input, options = {}) {
    const key = String(input?.key || '').trim()
    // Checked again at the boundary: a clipboard shortcut never reaches the page, whatever approved it.
    const inputError = browserActionInputError({ action: 'press', key })
    if (inputError) throw browserInputError(inputError)
    const selector = String(input?.selector || '').trim()
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const approval = options.browserActionApproval
    const target = selector ? browserElementEvidence(input, approval) : { kind: 'key', key }
    // Only a key that went out can have closed the tab; a tab closed before that is a failure.
    let dispatched = false
    const send = (bound, run) => {
      if (page.isClosed?.()) throw new Error('The tab closed before the key was pressed; nothing was sent.')
      dispatched = true
      return run(bound)
    }
    try {
      if (selector) {
        await sendWhenReady({ session, page, action: 'press', signal: options.signal, timeoutMs }, async (keys) => {
          await withApprovedBrowserElement(page, approval, 'press', selector, timeoutMs, async (element) => {
            if (!element) await keys.ready({ selector })
            await runBrowserContextEffect({ session, page, options, action: 'press', target }, bound => keys.send((limits) => send(bound, b => element
              ? element.press(key, limits) : b.locator(selector).press(key, limits))))
          })
        })
      } else {
        await withApprovedBrowserDocument(page, approval, 'press', () =>
          runBrowserContextEffect({ session, page, options, action: 'press', target }, bound => send(bound, b => b.keyboard.press(key))))
      }
      await refreshSessionTarget(session)
      return await formatBrowserElementActionResult({ action: 'press', input: { ...input, key }, element: approval?.element, page: session.page })
    } catch (error) {
      // A key that closes its tab (a page handler calling window.close) did what it was asked to do.
      if (dispatched && page?.isClosed?.()) return await formatBrowserElementActionResult({ action: 'press', input: { ...input, key },
        element: approval?.element, closed: true })
      await throwBrowserActionFailure(error, {
        action: 'press',
        input: { ...input, key, ...(selector ? { selector } : {}) },
        page: failurePage(session, options, 'press'),
      })
    }
  }
}
