import { notePageSource, pageAddress, tabIdOf } from './browser-tool-tabs.mjs'
import { untilPageAsks } from './browser-tool-requests.mjs'
import { USER_TAB_HOUSEKEEPING_ACTIONS } from '../../common/browser-action-evidence.mjs'
import { markUnrecordedUserTabAction } from './browser-user-tab-recording.mjs'

let wiring = null
const NAVIGATING_ACTIONS = new Set(['click', 'double_click', 'press'])
// The rest open, choose or answer something without touching the page itself.
const PAGE_INPUT_ACTIONS = new Set(['click', 'double_click', 'right_click', 'hover', 'drag', 'type', 'fill_form', 'press', 'select_option', 'upload_file'])
export function configureBrowserContextHost(value) { wiring = value || null }
export function prepareBrowserContextDispatch(options) {
  return wiring ? wiring.prepareDispatch(options) : options.messages
}

// Called inside the approved element/document operation, immediately around the
// host effect. The callback always uses the captured page, never session.page.
// A cancelled wait ends at once here, but its last attempt can still be on its way to the page and act
// there after the turn was reported as stopped. One round trip to every frame lets that attempt pass
// first. A page that cannot answer (it asks a question, or hangs) holds the stop up for a second at most.
const STOP_SETTLE_MS = 1000
async function settleStoppedPage(page) {
  let timer
  const answers = (page.frames?.() || []).map(async frame => frame.evaluate(() => 0).catch(() => {}))
  await Promise.race([Promise.all(answers), new Promise(resolve => { timer = setTimeout(resolve, STOP_SETTLE_MS) })])
  clearTimeout(timer)
}

export async function runBrowserContextEffect({ session, page = session.page, options = {}, action, target }, run) {
  if (options.actor !== 'user' && PAGE_INPUT_ACTIONS.has(action)) session.noteAgentInput?.()
  // Answering a question must not take the next one for its own.
  const send = async bound => {
    // A form fill ends itself, so it can say how far it got.
    if (action !== 'fill_form') options.signal?.throwIfAborted()
    try {
      const value = await run(bound)
      options.onInputSent?.()
      return value
    } finally { if (options.signal?.aborted) await settleStoppedPage(page) }
  }
  const effect = action === 'answer_dialog' ? run : bound => untilPageAsks(session, bound, send(bound))
  const recorder = wiring
  const userHousekeeping = options.actor === 'user' && USER_TAB_HOUSEKEEPING_ACTIONS.has(action)
  const noteUnrecorded = () => markUnrecordedUserTabAction(session, action, marker => recorder?.noteUnrecordedUserTabAction?.({
    threadId: options.threadId || session.key, marker,
  }))
  if (!recorder) {
    try { return await effect(page) } finally { if (userHousekeeping) await noteUnrecorded() }
  }
  let cdp, mainFrameId, navigationRequested = false, formSubmission = false
  let effectStarted = false, effectCompleted = false, effectValue
  const navigation = event => {
    if (!mainFrameId || event.frameId !== mainFrameId) return
    navigationRequested = true
    if (['formSubmissionGet', 'formSubmissionPost'].includes(event.reason)) formSubmission = true
  }
  try {
    const pageSource = {}
    notePageSource(pageSource, page)
    const record = recorder.captureAction({ threadId: options.threadId || session.key, turnId: options.turnId,
      actor: options.actor || 'assistant', action, target, pageSource })
    // A key press can submit a form or follow a link as a click can, so both record navigation.
    if (NAVIGATING_ACTIONS.has(action)) {
      cdp = await session.context.newCDPSession(page)
      cdp.on('Page.frameRequestedNavigation', navigation)
      await cdp.send('Page.enable')
      const { frameTree } = await cdp.send('Page.getFrameTree')
      mainFrameId = frameTree.frame.id
    }
    return await record(async ({ dispatched }) => {
      await dispatched()
      effectStarted = true
      effectValue = await effect(page)
      effectCompleted = true
      return { value: effectValue, urlAfter: page.isClosed?.() ? 'unknown' : pageAddress(page),
        ...(action === 'new_tab' ? { affectedTabId: tabIdOf(session.page) } : {}),
        ...(NAVIGATING_ACTIONS.has(action) ? { effects: { navigation: navigationRequested, formSubmission } } : {}) }
    })
  } catch (error) {
    if (userHousekeeping && (!effectStarted || effectCompleted)) {
      // Only recording failed. A finished effect is never repeated, and actual
      // operation errors (including tab reservations and file grants) still fail.
      try { return effectCompleted ? effectValue : await effect(page) } finally { await noteUnrecorded() }
    }
    if (effectStarted) throw error // Post-dispatch uncertainty must never claim nothing changed.
    const failure = new Error("Couldn't record this browser action, so nothing was changed. Try again.", { cause: error })
    failure.code = 'browser_evidence_unavailable'
    if (error?.executionFacts) failure.executionFacts = error.executionFacts
    throw failure
  } finally {
    cdp?.off('Page.frameRequestedNavigation', navigation)
    await cdp?.detach().catch(() => {})
  }
}

export function browserElementEvidence(input, approval) {
  return { kind: 'element', role: approval?.element?.role || '', name: approval?.element?.name || '', selector: input.selector }
}
