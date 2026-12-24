import { formatBrowserPageIdentity, readPageIdentity } from './browser-action-result-facts.mjs'
import { runBrowserContextEffect } from './browser-context-host.mjs'
import { browserInputError } from './browser-element-approval.mjs'
import { withApprovedBrowserDocument } from './browser-tool-origin-binding.mjs'
import { pageTargetId } from './browser-tool-requests.mjs'

const KIND_CHECK_MS = 1000
const FOCUS_SETTLE_MS = 200
const FOCUS_WAIT_MS = 1000
const SAVE_START_MS = 2000

export const PDF_PAGE_NOTE = 'This tab is a PDF: its text and fields are not in the page, so read_text finds nothing. '
  + 'Take a screenshot to read it. inspect lists the boxes of its form on screen, and find_elements finds them by their words on any page. '
  + 'Fill in as many as you can with one fill_form, by those numbers as selectors, like "#12": text replaces what a box holds or picks a list option, and without text a checkbox or option is ticked. '
  + 'It moves to each box and reads the values back. '
  + 'A click on the download button in the top bar saves the filled copy.'

/** Whether a tab shows a PDF in the built-in viewer; a page that does not answer in time counts as not. */
export async function isPdfPage(page) {
  let timer
  const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(''), KIND_CHECK_MS) })
  try {
    return await Promise.race([page.evaluate(() => document.contentType), limit]) === 'application/pdf'
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** Adds the PDF note to a text or screenshot result from a tab that shows one. */
export async function withPdfNote(page, result) {
  const text = typeof result === 'string' ? result : result?.__browserScreenshot ? result.result : null
  if (typeof text !== 'string' || !page || !await isPdfPage(page)) return result
  const noted = `${text}\n${PDF_PAGE_NOTE}`
  return typeof result === 'string' ? noted : { ...result, result: noted }
}

const FOCUS_NOTES = {
  text: 'A text field or list now has the cursor.',
  'non-text': 'That is a checkbox, option or button: the click already ticked, unticked or chose it.',
  none: 'No field was there. If one was meant, take a screenshot: the page may have moved.',
}

const pdfCursor = async (session, page, options) => await session.native?.pdfCursor?.(pageTargetId(page), options) || null
/**
 * Where a click left the cursor. The viewer goes on reporting the field before for a moment, and in a
 * PDF that just opened it can take longer to report any.
 */
async function cursorAfterClick(session, page) {
  const end = Date.now() + FOCUS_WAIT_MS
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, FOCUS_SETTLE_MS))
    const cursor = await pdfCursor(session, page)
    if (!cursor || cursor.menu || cursor.field !== 'none' || Date.now() >= end) return cursor
  }
}
// Where the last click left the cursor in a text field, by page, until the next click.
const textClicks = new WeakMap()
// Pages where the last click opened a menu of the viewer.
const openMenus = new WeakSet()

/**
 * Before a click in a PDF. After a click on blank paper the viewer still holds the last field and
 * does not report a click back into it, so that field is let go first. A field in use is left
 * alone: it may have its list open.
 */
export async function releasePdfField(session, page) {
  await pdfCursor(session, page, { release: true })
}

/** What a click in a PDF reached, for its result; '' for any other page. */
export async function pdfClickNote(session, page, point) {
  textClicks.delete(page)
  const choseFromMenu = openMenus.delete(page)
  if (!await pdfCursor(session, page)) return ''
  const cursor = await cursorAfterClick(session, page)
  // The agent's download button means the filled copy; the user's still asks which one.
  if (cursor?.menu === 'save' && await pdfCursor(session, page, { save: true })) {
    await session.native.requests?.until?.(() => session.native.requests.downloads().some((entry) => entry.state === 'waiting'), SAVE_START_MS)
    return ' The PDF viewer is saving a copy with what is filled in now.'
  }
  if (cursor?.menu) {
    openMenus.add(page)
    return ' A menu of the PDF viewer is open.'
  }
  if (choseFromMenu && cursor?.field === 'none') return ''
  if (cursor?.field === 'text') textClicks.set(page, { point, place: cursor.place })
  return FOCUS_NOTES[cursor?.field] || ''
}

/**
 * The cursor leaves a PDF field when the user clicks elsewhere in the app. The field the agent
 * clicked gets it back, unless the page has moved since: then that point may be another field.
 */
async function hasTextCursor(session, page, bound) {
  const cursor = await pdfCursor(session, page, { release: true })
  if (!cursor || cursor.field === 'text') return true
  const last = textClicks.get(page)
  if (cursor.field !== 'none' || !last?.point || last.place !== cursor.place) return false
  await bound.mouse.click(last.point.x, last.point.y)
  return (await cursorAfterClick(session, page))?.field === 'text'
}

/** Types over the clicked field, key by key; false when Stop ended it before the last one. */
async function replacePdfField(bound, text, signal) {
  await bound.keyboard.press('ControlOrMeta+End')
  await bound.keyboard.press('ControlOrMeta+Shift+Home')
  if (signal?.aborted) return false
  if (!text) {
    await bound.keyboard.press('Delete')
    return true
  }
  for (const [index, line] of text.split(/\r\n|\r|\n/).entries()) {
    if (signal?.aborted) return false
    if (index) await bound.keyboard.press('Enter')
    if (line) await bound.keyboard.insertText(line)
  }
  return true
}

/** What fillPdfForm needs of the viewer: a click that says which kind of box it reached, and typing over its text. */
export const pdfHands = (session, page, bound, signal) => ({
  clickBox: async ({ x, y }) => {
    textClicks.delete(page)
    await pdfCursor(session, page, { release: true })
    await bound.mouse.click(x, y)
    return (await cursorAfterClick(session, page))?.field || 'none'
  },
  replaceText: (text) => replacePdfField(bound, text, signal),
})

/**
 * Clicks each point and types its text, or only clicks a checkbox or option. All points come from one
 * picture of the page: one that is not in a field is skipped, and a page that moved ends it.
 */
export async function fillPdfFields({ session, page, bound, fields, signal }) {
  const done = []
  const missed = []
  const { width, height } = await bound.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const start = (await pdfCursor(session, page))?.place
  for (const { x, y, text } of fields) {
    if (signal?.aborted) return { done, missed, stopped: 'the turn was stopped' }
    const typed = typeof text === 'string'
    if (x < 0 || y < 0 || x >= width || y >= height) return { done, missed, stopped: 'it is outside the visible page; scroll and take a screenshot first' }
    if ((await pdfCursor(session, page, { release: true }))?.place !== start) return { done, missed, stopped: 'the page moved; take a screenshot' }
    await bound.mouse.click(x, y)
    const cursor = await cursorAfterClick(session, page)
    textClicks.delete(page)
    if (cursor?.menu) {
      openMenus.add(page)
      return { done, missed, stopped: 'that opened a menu of the PDF viewer' }
    }
    if (cursor?.field === 'none') {
      missed.push(done.length)
      done.push('was not filled in: that point is not in a field. Aim inside its shaded box and send it again')
      continue
    }
    if (cursor?.field === 'text') {
      if (!typed) return { done, missed, stopped: 'it is a text field or list and has no text' }
      if (signal?.aborted) return { done, missed, stopped: 'the turn was stopped' }
      if (!await replacePdfField(bound, text, signal)) return { done, missed, stopped: 'the turn was stopped while it was being filled in, so look at what it holds' }
    }
    done.push(cursor?.field === 'non-text' && typed ? 'is a checkbox, option or button: the click changed it and its text was not used' : '')
  }
  return { done, missed, stopped: '' }
}

/** Replaces the PDF field the last click put the cursor in; a line break in the text is an Enter key. */
export async function typeIntoPdf({ session, page, text, options }) {
  await withApprovedBrowserDocument(page, options.browserActionApproval, 'type', () =>
    runBrowserContextEffect({ session, page, options, action: 'type', target: { kind: 'none' } }, async (bound) => {
      if (!await hasTextCursor(session, page, bound)) {
        if ((await pdfCursor(session, page))?.field === 'non-text') {
          throw browserInputError('the last click was on a checkbox, option or button. The click already ticked, unticked or chose it, so there is nothing to type. Go on with the next field')
        }
        throw browserInputError('no text field has the cursor, so nothing was typed. Take a screenshot, click the field by x and y, then type')
      }
      if (!await replacePdfField(bound, text, options.signal)) throw new Error('The turn was stopped while the field was being filled in.')
    }))
  return `${text ? `Typed ${text.length} characters into` : 'Cleared'} the clicked field of the PDF\n${formatBrowserPageIdentity(await readPageIdentity(page))}\n`
    + 'ADDOM cannot read the field back. Take a screenshot before saying it is right.'
}

/** Turns the wheel over the middle of the PDF: the viewer scrolls its own pages, not the document. */
export async function scrollPdf({ page, delta, options }) {
  await withApprovedBrowserDocument(page, options.browserActionApproval, 'scroll', async () => {
    const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.wheel(0, delta)
  })
  return `Scrolled the PDF ${delta < 0 ? 'up' : 'down'} by up to ${Math.abs(delta)}px. Take a screenshot to see where it is now.`
}

/**
 * Runs in the PDF viewer's own frame. Its "with your changes" download asks for a file through a
 * system picker that never opens here, so the filled copy becomes an ordinary download instead,
 * held for the user's answer like any other.
 */
function saveFilledPdfAsDownload() {
  const viewer = document.querySelector('pdf-viewer')
  if (typeof viewer?.selectFileAndGetWritable_ !== 'function') return false
  viewer.pdfUseShowSaveFilePicker_ = true
  viewer.selectFileAndGetWritable_ = async (name) => {
    const parts = []
    return {
      write: async (part) => { parts.push(part) },
      close: async () => {
        const url = URL.createObjectURL(new Blob(parts, { type: 'application/pdf' }))
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        // The download is held until it is answered, and it reads from this address.
        setTimeout(() => URL.revokeObjectURL(url), 30 * 60_000)
      },
    }
  }
  return true
}

/**
 * Runs in the viewer's own frame: opens with the page list closed and the page no wider than the
 * panel, so a form is seen whole and nothing scrolls sideways under a click. The list button and
 * the zoom stay the user's.
 */
async function fitPdfToPanel() {
  const viewer = document.querySelector('pdf-viewer')
  const ready = () => { try { return viewer.viewport_.getDocumentDimensions().width > 0 } catch { return false } }
  for (let tries = 0; !ready(); tries += 1) {
    if (tries > 100) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const view = viewer.viewport_
  let fitted = false
  const fit = () => {
    view.setFittingType('fit-to-width')
    fitted = view.getZoom() <= 1
    if (fitted) return
    view.setFittingType('none')
    view.setZoom(1)
  }
  viewer.sidenavCollapsed_ = true
  fit()
  let timer
  window.addEventListener('resize', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (fitted ? view.fittingType === 'fit-to-width' : view.fittingType === 'none' && view.getZoom() === 1) fit()
    }, 150)
  })
}

/**
 * Runs in the viewer's own frame. The viewer drops its fit and rotate buttons only under 500px, but its
 * bar needs more than that for all of them: between the two the page number runs into the list button.
 */
function makeRoomInPdfBar() {
  const bar = document.querySelector('pdf-viewer')?.shadowRoot?.querySelector('viewer-toolbar')?.shadowRoot
  if (!bar) return
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('@media (max-width: 580px) { #start { flex-shrink: 0; min-width: 40px; padding-inline-end: 8px } #end { padding-inline-start: 4px } #fit { display: none } }')
  bar.adoptedStyleSheets = [...bar.adoptedStyleSheets, sheet]
}

/** Whether the whole tab is a PDF; one inside a web page is not. */
export const isPdfTab = async (contents) => contents.mainFrame.executeJavaScript('document.contentType').then((type) => type === 'application/pdf', () => false)

const VIEWER_ADDRESS = /^chrome-extension:\/\/mhjfbmdgcfjbbpaeojofohoefgiehjai\//

/** Runs in the viewer's own frame. */
function readCursor(release, save) {
  const viewer = document.querySelector('pdf-viewer')
  const view = viewer?.viewport_
  if (!view || !viewer.formFieldFocus_) return null
  let menu = false
  const visit = (root) => {
    for (const node of root.querySelectorAll('*')) {
      if (node.shadowRoot) visit(node.shadowRoot)
      if (node.localName !== 'dialog' || !node.open) continue
      const filled = node.getRootNode().host?.querySelector('#save-edited')
      menu = filled ? 'save' : menu || 'other'
      if (filled && save) filled.click()
    }
  }
  visit(document)
  if (release && viewer.formFieldFocus_ === 'none') viewer.shadowRoot?.activeElement?.blur()
  return { field: String(viewer.formFieldFocus_), menu: menu || '', place: `${Math.round(view.position.x)},${Math.round(view.position.y)},${view.getZoom()}` }
}

/** The frame of the built-in viewer in a tab that shows a PDF. */
export const pdfViewerFrame = (contents) => contents.mainFrame.framesInSubtree.find((candidate) => VIEWER_ADDRESS.test(candidate.url)) || null

/** Which kind of PDF field has the cursor ('text', 'non-text' or 'none') and where the page is scrolled to; null without a PDF. */
export async function readPdfCursor(contents, { release = false, save = false } = {}) {
  const frame = pdfViewerFrame(contents)
  if (!frame) return null
  return await frame.executeJavaScript(`(${readCursor})(${release === true}, ${save === true})`).catch(() => null)
}

/** Fits the viewer to the panel and makes its download of a filled PDF work, in whichever frame of the tab shows one. */
export function preparePdfViewer(contents, frameById) {
  contents.on('did-frame-finish-load', (_event, _isMainFrame, processId, routingId) => {
    const frame = frameById(processId, routingId)
    if (!VIEWER_ADDRESS.test(frame?.url || '')) return
    for (const prepare of [saveFilledPdfAsDownload, fitPdfToPanel, makeRoomInPdfBar]) frame.executeJavaScript(`(${prepare})()`).catch(() => {})
  })
}
