import { PAGE_ASKED_FIRST, questionOnPage } from './browser-tool-requests.mjs'

const POLL_MS = 50
// After a wait that ran out, the driver tries once more, so its own words say what is wrong.
const LAST_TRY_MS = 500
const ASKED = 'the page asked a question while the element was not ready yet. Nothing reached the page. Answer the question, then try again.'
const never = () => new Promise(() => {})

/**
 * Runs one input that may have to wait for its element. The driver waits by trying, so a wait that a question
 * from the page interrupts would still act once the question is answered. Here such an input fails instead, and
 * says that nothing was sent. An input that already went out is left alone: the question may be its effect.
 * `run` gets `signal` for its waits, `ready` to wait by looking only, and `send` around the input itself.
 */
export async function sendWhenReady({ session, page, action, signal, timeoutMs }, run) {
  const requests = session?.native?.requests
  const before = questionOnPage(session, page)?.id
  const asks = () => {
    const question = questionOnPage(session, page)
    return Boolean(question) && question.id !== before
  }
  const over = new AbortController()
  const stop = new AbortController()
  let sent = false
  const waits = signal ? AbortSignal.any([signal, over.signal]) : over.signal
  let timeout = timeoutMs
  const input = {
    signal: waits,
    /** Waits until an input would reach the element. Only a page that can ask needs it. */
    async ready(target, state, detail) {
      if (!requests) return
      if (!await waitByLooking(page, { ...target, signal: waits, timeoutMs }, state, detail)) timeout = LAST_TRY_MS
    },
    send(dispatch) {
      waits.throwIfAborted()
      sent = true
      return dispatch({ timeout, signal })
    },
  }
  const asked = requests ? requests.until(asks, 0, stop.signal).then(() => {
    if (sent || stop.signal.aborted) return never()
    over.abort()
    return true
  }) : never()
  const running = run(input)
  const notSent = () => Object.assign(new Error(`${action} was not sent: ${ASKED}`), { code: PAGE_ASKED_FIRST })
  try {
    const result = await Promise.race([running.then((value) => ({ value })), asked])
    if (result === true) throw notSent()
    return result.value
  } catch (error) {
    throw over.signal.aborted && error?.code !== PAGE_ASKED_FIRST ? notSent() : error
  } finally {
    stop.abort()
    running.catch(() => {})
  }
}

/**
 * Waits until `state`, which runs in the page, returns 'ready' for an element, without touching it: on a timer,
 * because a covered page draws no frames. Without an approved element the selector counts, also when the page
 * draws the element again. Without `state` it is enough that the element exists. False when the time ran out.
 */
export async function waitByLooking(page, { element, selector, signal, timeoutMs }, state, detail) {
  const until = Date.now() + timeoutMs
  const left = () => Math.max(1, until - Date.now())
  try {
    for (;;) {
      const own = element ? null : await page.waitForSelector(selector, { state: 'attached', timeout: left(), signal })
      try {
        if (!state) return true
        const node = element || own
        const frame = await node.ownerFrame() || page
        const seen = await (await frame.waitForFunction(state, [node, detail, false], { timeout: left(), signal, polling: POLL_MS })).jsonValue()
        // The driver says so when an approved element is gone.
        if (seen === 'ready' || element) return true
      } finally { await own?.dispose().catch(() => {}) }
    }
  } catch (error) {
    if (signal?.aborted || error?.name !== 'TimeoutError') throw error
    return false
  }
}

/**
 * Runs in the page: whether a click ('click') or text ('text') would reach an element now, by the driver's rules.
 * `at` is the place in the element to click; its middle without one.
 */
export function elementState([node, { kind, at }, report]) {
  const field = kind === 'text' && node.tagName === 'LABEL' ? node.control || node : node
  const state = () => {
    if (!node.isConnected) return 'gone'
    const box = field.getBoundingClientRect()
    if (!box.width || !box.height || getComputedStyle(field).visibility !== 'visible') return 'hidden'
    const control = field.closest('button, [role=button], a, [role=link]') || field
    if (control.matches(':disabled') || control.getAttribute('aria-disabled') === 'true') return 'disabled'
    if (kind === 'text') return field.readOnly ? 'disabled' : 'ready'
    const [x, y] = at ? [box.x + field.clientLeft + at.x, box.y + field.clientTop + at.y] : [box.x + box.width / 2, box.y + box.height / 2]
    const hit = field.getRootNode().elementFromPoint?.(x, y)
    // Outside the visible page there is nothing to hit yet; the driver scrolls there first.
    const reached = !hit || control.contains(hit) || hit.closest('label')?.control === field
    return reached ? 'ready' : 'covered'
  }
  const now = state()
  return report || now === 'ready' || now === 'gone' ? now : null
}
