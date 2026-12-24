import { pageTargetId, questionOnPage } from './browser-tool-requests.mjs'

/** Actions that can take a picture a moment after their input, in the same call. */
export const TIMED_CAPTURE_ACTIONS = ['click', 'double_click', 'right_click', 'drag', 'type', 'press', 'select_option', 'hover', 'scroll', 'fill_form']
export const TIMED_CAPTURE_MAX_MS = 10_000

const showsPdf = async (session) => Boolean(session?.page && await session.native?.pdfLayout?.(pageTargetId(session.page)))

/** A PDF off screen keeps a wrong size until it is drawn once, and clicks aimed before that miss their boxes. */
async function settlePdf(session, sleep) {
  if (session.recording?.page !== session.page) await session.page.screenshot({ type: 'jpeg', quality: 1 }).catch(() => {})
  let last = ''
  let still = 0
  for (let tries = 0; tries < 20 && still < 3; tries += 1) {
    const now = JSON.stringify(await session.native.pdfLayout(pageTargetId(session.page)))
    still = now === last ? still + 1 : 0
    last = now
    await sleep(80)
  }
}

// A PDF is only pictures to the page around it, so reading or filling its form always comes with one.
const PDF_PICTURE_MS = { inspect: 0, fill_form: 300 }

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The delay asked for, or null when the call takes no picture. */
export function timedCaptureDelay(input = {}) {
  const value = input?.capture_after_ms
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return null
  return Math.min(TIMED_CAPTURE_MAX_MS, Math.max(0, Math.round(Number(value))))
}

/**
 * Runs an action and, when asked, captures the visible page `capture_after_ms` after its input went
 * out. A separate screenshot call arrives seconds later, when a short animation is over. The action
 * has happened by then, so a picture that cannot be taken is said in its result and never fails it.
 */
export function withTimedCapture(handler, { screenshot, getExistingSession, sleep = wait, now = () => performance.now(), action = '' }) {
  async function actThenCapture(projectRoot, input, options, delay, pdfPicture) {
    let sentAt = null
    const result = await handler(projectRoot, input, { ...options, onInputSent: () => { sentAt ??= now() } })
    sentAt ??= now()
    try {
      const session = await getExistingSession(options)
      const page = session?.page
      await sleep(Math.max(0, delay - (now() - sentAt)))
      if (!page || page.isClosed?.() || session.page !== page) throw new Error('its tab closed.')
      if (questionOnPage(session, page)) throw new Error('the page waits for an answer first.')
      let takenAt = now()
      const approval = options.browserActionApproval
      // The approval covered the action and its picture on that site; elsewhere the capture is refused.
      const shot = await screenshot(projectRoot, {}, {
        ...options,
        pdfPicture,
        browserActionApproval: approval ? { action: 'screenshot', targetOrigin: approval.targetOrigin } : null,
        onCapture: () => { takenAt = now() },
      })
      const when = pdfPicture ? '' : `Picture taken ${Math.round(takenAt - sentAt)} ms after the input.\n`
      return { ...shot, result: `${result}\n${when}${shot.result}` }
    } catch (error) {
      return `${result}\nNo picture was taken: ${String(error?.message || error).split('\n')[0]} The action itself ran; do not repeat it only for the picture unless that is safe.`
    }
  }

  return async (projectRoot, input, options = {}) => {
    const asked = action === 'inspect' ? null : timedCaptureDelay(input)
    const session = asked !== null || action in PDF_PICTURE_MS ? await getExistingSession(options) : null
    const pdf = action in PDF_PICTURE_MS && await showsPdf(session)
    const delay = asked ?? (pdf ? PDF_PICTURE_MS[action] : null)
    if (delay === null) return await handler(projectRoot, input, options)
    const run = async () => {
      if (pdf) await settlePdf(session, sleep)
      return await actThenCapture(projectRoot, input, options, delay, pdf)
    }
    // A page off screen draws almost no frames, so its animation would still be at the start.
    return session?.native?.whileDrawing ? await session.native.whileDrawing(pageTargetId(session.page), run) : await run()
  }
}
