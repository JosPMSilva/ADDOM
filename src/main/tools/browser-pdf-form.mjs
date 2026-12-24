import fs from 'node:fs/promises'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { formatBrowserPageIdentity, readPageIdentity } from './browser-action-result-facts.mjs'
import { browserInputError, browserPoint } from './browser-element-approval.mjs'
import { withApprovedBrowserDocument } from './browser-tool-origin-binding.mjs'
import { pageTargetId } from './browser-tool-requests.mjs'

const READ_LIMIT_MS = 15_000
// How far outside a box a point may be and still mean it, in page pixels.
const NEAR_PX = 8
const LISTED = 150

const PDF_MARKS_NOTE = 'The red numbers are drawn on this picture only: each is the number of the box it sits in, or of the tick box right after it. Use them as selectors in fill_form. Do not take click points from this picture: its size is not the size of the page.'

const NO_BOXES = 'This PDF has no form boxes: it is a plain document or a scan, so nothing can be typed into it here. Tell the user; do not click around for fields.'
const LOCKED = 'This PDF has a form, but its owner locked it against filling in. Tell the user; do not try to unlock it.'
const TICKED = new Set(['checkbox', 'option'])
const BAR_PX = 56
// Sharp enough for small print, also in a tall and narrow panel, within the sizes models read.
const PICTURE_SIDE_PX = 2000
const PICTURE_AREA_PX = 2_200_000
// The viewer draws a page it moved to a moment later, and a click before that lands where the page was.
const MOVE_SETTLE_MS = 400

const saveHint = (layout) => (layout?.save ? `\nThe download button is at ${layout.save.x},${layout.save.y}.` : '')

/** What a PDF worker answers; null when it cannot, or takes too long. */
async function inWorker(file, workerData) {
  const worker = new Worker(new URL(file, import.meta.url), {
    workerData, transferList: [workerData.bytes.buffer], resourceLimits: { maxOldGenerationSizeMb: 256 },
  })
  const timer = setTimeout(() => { void worker.terminate() }, READ_LIMIT_MS)
  try {
    return await new Promise((resolve) => {
      worker.once('message', (message) => resolve(message))
      worker.once('error', () => resolve(null))
      worker.once('exit', () => resolve(null))
    })
  } finally { clearTimeout(timer) }
}

/**
 * The form of the PDF a tab shows, as it is filled in now: each box with its number, words, value and
 * page. null when the viewer or the file does not allow it; then only points and screenshots work.
 */
export async function readPdfForm(session, page, { empty = false } = {}) {
  const copy = await session.native?.pdfCopy?.(pageTargetId(page))
  if (!copy?.data) return null
  const bytes = new Uint8Array(Buffer.from(copy.data, 'base64'))
  const { fields, locked } = await inWorker('../attachments/pdf-fields-worker.mjs', { bytes, turns: copy.turns }) || {}
  return fields && (fields.length || empty) ? { fields: fields.map((field, index) => ({ ...field, number: index + 1 })), layout: copy.layout, locked } : null
}

/** Where a box is on screen with the page as it is scrolled now: left, top, right, bottom. */
function onScreen({ rect, size, page }, { pages, left, top }) {
  const place = pages[page - 1]
  if (!place) return null
  const [across, down] = [place.width / size[0], place.height / size[1]]
  return [left + place.x + rect[0] * across, top + place.y + rect[1] * down, left + place.x + rect[2] * across, top + place.y + rect[3] * down]
}

const middle = ([left, top, right, bottom]) => ({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) })
const visible = (box, { height }) => Boolean(box) && middle(box).y > BAR_PX && middle(box).y < height

function boxAt(form, { x, y }) {
  let best = null
  for (const field of form.fields) {
    const box = onScreen(field, form.layout)
    if (!box) continue
    const away = Math.max(box[0] - x, x - box[2], box[1] - y, y - box[3])
    // Inside a box the middle decides: rows of a form often touch.
    const rank = away <= 0 ? -1e6 + Math.abs(y - (box[1] + box[3]) / 2) : away
    if (away <= NEAR_PX && (!best || rank < best.rank)) best = { field, rank }
  }
  return best?.field || null
}

/** The box a field of a fill means: its number from inspect, like #12, or a point in it. */
export function pdfBoxOf(form, field) {
  const number = /^#(\d+)$/.exec(String(field.selector || '').trim())?.[1]
  if (number) return form.fields[Number(number) - 1] || null
  const point = browserPoint(field)
  return point ? boxAt(form, point) : null
}

export const pdfBoxName = (box) => `#${box.number}${box.label ? ` ${JSON.stringify(box.label)}` : ''}`

const SHOWN_CHARS = 200
const stateOf = (box) => {
  if (TICKED.has(box.kind)) return box.checked ? 'ticked' : 'not ticked'
  if (box.secret) return 'password'
  return ['text', 'list'].includes(box.kind) ? JSON.stringify(box.value.slice(0, SHOWN_CHARS)) + (box.value.length > SHOWN_CHARS ? `… (${box.value.length} characters)` : '') : ''
}
const sameState = (one, other) => one.checked === other.checked && one.value === other.value

function listBoxes(form, boxes) {
  return boxes.map((box) => {
    const place = onScreen(box, form.layout)
    const options = box.options?.length ? ` options: ${box.options.slice(0, 20).map(({ text, value }) => JSON.stringify(text || value)).join(', ')}` : ''
    return `${pdfBoxName(box)}${box.alias ? ` (the file calls it ${JSON.stringify(box.alias)})` : ''} ${box.kind} ${stateOf(box)}${box.room ? ` max ${box.room} characters` : ''}${box.readOnly ? ' read-only' : ''}${visible(place, form.layout) ? ` at ${middle(place).x},${middle(place).y}` : ` on page ${box.page}`}${options}`
  }).join('\n')
}

/** The result of inspect and find_elements in a PDF; '' when the file cannot be read. */
export async function describePdfForm(session, page, { query = '', limit } = {}) {
  const form = await readPdfForm(session, page, { empty: true })
  if (!form) return ''
  if (!form.fields.length) return NO_BOXES
  if (form.locked) return LOCKED
  const needle = query.toLowerCase()
  const shown = needle
    ? form.fields.filter((box) => `${box.label} ${box.alias || ''} ${box.value || ''}`.toLowerCase().includes(needle))
    : form.fields.filter((box) => visible(onScreen(box, form.layout), form.layout))
  const listed = shown.slice(0, Math.min(LISTED, limit || LISTED))
  const head = `The PDF form has ${form.fields.length} boxes. ${needle ? `${shown.length} match ${JSON.stringify(query)}` : `${shown.length} are on screen`}${listed.length < shown.length ? `; the first ${listed.length}` : ''}:`
  return `${head}\n${listBoxes(form, listed)}${listed.some((box) => !box.label) ? '\nThe PDF gives no words for some boxes. Find each one by its number in the picture; do not count rows, a box can continue the one above.' : ''}${saveHint(form.layout)}`
}

const optionOf = (box, text) => {
  const same = (value) => value.trim().toLowerCase() === text.trim().toLowerCase()
  return box.options.findIndex((option) => same(option.text) || same(option.value))
}

/** Why a box cannot take what a fill gives it; '' when it can. */
function refusal(box, field) {
  const typed = typeof field.text === 'string'
  if (box.readOnly) return 'is read-only'
  if (box.secret) return 'is a password: the user types it'
  if (['signature', 'button'].includes(box.kind)) return `is a ${box.kind}, which fill_form does not use`
  if (box.several) return 'is a list that takes several choices: click them'
  if (!typed && !TICKED.has(box.kind)) return `needs text${box.room === 1 ? ': it is a box for one character, not a tick box. The words around it say which: often the number of a choice' : ''}`
  if (typed && box.room && [...field.text].length > box.room) return `takes at most ${box.room} characters, and this text has ${[...field.text].length}. It may want a code, or go on in the next box`
  if (box.kind === 'list' && box.options.length && optionOf(box, field.text) < 0) return `has no option ${JSON.stringify(field.text)}: ${box.options.slice(0, 20).map(({ text }) => JSON.stringify(text)).join(', ')}`
  return ''
}

function matches(box, field) {
  if (TICKED.has(box.kind)) return box.checked
  if (box.kind === 'list' && box.options.length) return optionOf(box, box.value) === optionOf(box, field.text)
  return box.value.replace(/\r\n?/g, '\n') === field.text.replace(/\r\n?/g, '\n')
}

/** Moves the form so a box is on screen, and gives the point to click. */
async function reach(session, page, box) {
  const id = pageTargetId(page)
  const place = async (show) => {
    const layout = await session.native.pdfLayout(id, show)
    const at = layout && onScreen(box, layout)
    return visible(at, layout || {}) ? middle(at) : null
  }
  const now = await place(null)
  if (now) return now
  await place({ page: box.page, at: (box.rect[1] + box.rect[3]) / 2 / box.size[1] })
  await new Promise((resolve) => setTimeout(resolve, MOVE_SETTLE_MS))
  return await place(null)
}

/** What else changed while the form was filled in, such as a box linked to one of those. */
function unaskedChanges(form, after, plan) {
  if (!after) return []
  if (after.fields.length !== form.fields.length) return [`The form now has ${after.fields.length} boxes instead of ${form.fields.length}, so their numbers can have moved: inspect it again.`]
  const asked = new Set(plan.map(({ box }) => box?.number))
  // Choosing one option clears the others of its own group.
  const chosen = new Set(plan.filter(({ box }) => box?.kind === 'option').map(({ box }) => box.group))
  const changed = after.fields.filter((now, index) => !asked.has(now.number) && !sameState(now, form.fields[index])
    && !(now.kind === 'option' && !now.checked && chosen.has(now.group)))
  if (!changed.length) return []
  const more = changed.length > 20 ? `, and ${changed.length - 20} more` : ''
  return [`Also changed, though not asked for: ${changed.slice(0, 20).map((box) => `${pdfBoxName(box)}: ${stateOf(box)}`).join(', ')}${more}. Check that they are right.`]
}

/**
 * Fills a PDF form by its own boxes and reads each one back from the PDF. `clickBox` clicks a point and says
 * where the cursor went; `replaceText` replaces what the box under the cursor holds.
 */
export async function fillPdfForm({ session, page, bound, form, fields, signal, clickBox, replaceText }) {
  if (form.locked) throw browserInputError(LOCKED)
  const plan = fields.map((field) => {
    const box = pdfBoxOf(form, field)
    return { field, box, problem: box ? refusal(box, field) : 'is not a box of this form. inspect lists them' }
  })
  for (const step of plan) {
    const { box, field } = step
    if (step.problem || matches(box, field)) continue
    const point = signal?.aborted ? null : await reach(session, page, box)
    if (signal?.aborted) {
      step.problem = 'was not reached before the turn was stopped'
      continue
    }
    const reached = point ? await clickBox(point) : 'none'
    if (reached === 'none') step.problem = 'did not take the click'
    else if (signal?.aborted) step.problem = 'was only clicked before the turn was stopped'
    else if (box.kind === 'list' && box.options.length) {
      const steps = optionOf(box, field.text) - optionOf(box, box.value)
      // The arrows choose without opening the list. Enter would open it over the next boxes.
      for (let index = 0; index < Math.abs(steps) && !signal?.aborted; index += 1) await bound.keyboard.press(steps > 0 ? 'ArrowDown' : 'ArrowUp')
    } else if (!TICKED.has(box.kind)) await replaceText(field.text)
    step.cut = signal?.aborted === true
  }
  const after = await readPdfForm(session, page)
  let right = 0
  const lines = plan.map(({ field, box, problem, cut }) => {
    const name = box ? pdfBoxName(box) : String(field.selector || `(${field.x}, ${field.y})`)
    if (problem) return `${name} was not filled in: it ${problem}.`
    const now = after?.fields[box.number - 1]
    if (!now) return `${name} could not be read back.`
    if (!matches(now, field)) return `${name} is not as asked: it now reads ${stateOf(now)}${cut ? ', as the turn was stopped' : ''}.`
    right += 1
    return `${name}: ${stateOf(now)}`
  })
  lines.push(...unaskedChanges(form, after, plan))
  if (!right && plan.every(({ problem }) => problem)) throw browserInputError(`nothing was filled in. ${lines.join(' ')}`)
  const unseen = plan.filter(({ box, problem }) => box && !problem && after && !visible(onScreen(box, after.layout), after.layout)).map(({ box }) => `#${box.number}`)
  return `Filled in ${right} of ${fields.length} fields, read back from the PDF:\n${lines.join('\n')}\n${formatBrowserPageIdentity(await readPageIdentity(page))}\n`
    + `Reading back shows the value, not that it is the right box: check each one against the words next to it in the picture.${unseen.length ? ` Not in the picture: ${unseen.join(', ')}. Scroll there and take a screenshot.` : ''}`
    + saveHint(after?.layout)
}

/** Whether a tab shows a PDF in the built-in viewer, asked without touching the page. */
const hasViewer = async (session, page) => Boolean(await session.native?.pdfLayout?.(pageTargetId(page)))

/** The boxes for inspect and find_elements, or '' where the page itself is what counts. */
export const pdfBoxesResult = async (session, page, isPdf, request) => (
  await hasViewer(session, page) && await isPdf(page) ? await describePdfForm(session, page, request) : '')

/**
 * The part of a PDF that is on screen, drawn from the file as it is filled in now, with the number of each
 * empty box, so a box is chosen by what is printed next to it. Words read from the file can be missing or
 * wrong. The viewer's own picture has only the pixels of the screen, too few for a dense form. null when
 * the file cannot be read or drawn.
 */
export async function capturePdfForm({ session, options = {}, dir }) {
  const { page } = session
  const drawn = await withApprovedBrowserDocument(page, options.browserActionApproval, 'screenshot', async () => {
    const copy = await session.native.pdfCopy(pageTargetId(page))
    if (!copy?.data) return null
    const read = () => new Uint8Array(Buffer.from(copy.data, 'base64'))
    const { fields } = await inWorker('../attachments/pdf-fields-worker.mjs', { bytes: read(), turns: copy.turns }) || {}
    return await drawPdfView({ bytes: read(), layout: copy.layout, turns: copy.turns, fields: fields || [] })
  })
  if (!drawn) return null
  const filepath = path.join(dir, `pdf-${Date.now()}.jpg`)
  const picture = Buffer.from(drawn.picture)
  await fs.writeFile(filepath, picture)
  const identity = await readPageIdentity(page)
  return {
    __browserScreenshot: true,
    result: `Picture of the PDF as it is on screen now, filled in and drawn larger (${drawn.size.join('x')}). Saved to: ${filepath}\n`
      + `${drawn.marked ? `${PDF_MARKS_NOTE}\n` : ''}${formatBrowserPageIdentity(identity, 'Page in capture')}\n`
      + 'To show it to the user, call show_file with this path; do not copy it into the project.',
    page: identity,
    toolResultMedia: { type: 'image', data: picture.toString('base64'), mediaType: 'image/jpeg' },
    filepath,
  }
}

/** Draws what is in view below the viewer's bar. */
export async function drawPdfView({ bytes, layout, turns = 0, fields }) {
  const height = layout.height - BAR_PX
  const width = layout.width
  if (!(width > 0 && height > 0)) return null
  const pages = layout.pages.map((place, index) => ({ number: index + 1, x: layout.left + place.x, y: layout.top + place.y - BAR_PX, wide: place.width, tall: place.height }))
    .filter(({ x, y, wide, tall }) => x < width && x + wide > 0 && y < height && y + tall > 0)
  const marks = fields.map((box, index) => ({ box, number: index + 1, place: onScreen(box, layout) }))
    .filter(({ box, place }) => !box.value && visible(place, layout))
    .map(({ box, number, place: [left, top, right, bottom] }) => ({ number, place: [left, top - BAR_PX, right, bottom - BAR_PX], before: TICKED.has(box.kind) }))
  const scale = Math.min(3, PICTURE_SIDE_PX / Math.max(width, height), Math.sqrt(PICTURE_AREA_PX / (width * height)))
  const drawn = await inWorker('../attachments/pdf-picture-worker.mjs', { bytes, turns, pages, width, height, scale, marks })
  return drawn && { ...drawn, marked: marks.length > 0 }
}

/** Runs in the viewer's own frame: the PDF with what is filled in now, as base64. */
async function copyFilledPdf() {
  const viewer = document.querySelector('pdf-viewer')
  if (typeof viewer?.pluginController_?.save !== 'function') return ''
  const late = new Promise((resolve) => setTimeout(() => resolve(null), 5000))
  let data = null
  for (const kind of ['EDITED', 'ORIGINAL']) data ||= (await Promise.race([viewer.pluginController_.save(kind), late]))?.dataToSave
  if (!data || data.byteLength > 50_000_000) return ''
  return await new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => resolve('')
    reader.readAsDataURL(new Blob([data]))
  })
}

/** Runs in the viewer's own frame: where each page is on screen, after moving to a place when asked. */
function readLayout(show) {
  const viewer = document.querySelector('pdf-viewer')
  const view = viewer?.viewport_
  const main = viewer?.shadowRoot?.querySelector('embed')?.getBoundingClientRect()
  const count = viewer?.documentDimensions?.pageDimensions?.length || view?.pageDimensions_?.length
  if (!view || !main || !count) return null
  if (show) {
    const place = view.getPageScreenRect(show.page - 1)
    view.setPosition({ x: view.position.x, y: Math.max(0, view.position.y + place.y + show.at * place.height - main.height / 2) })
  }
  const pages = Array.from({ length: count }, (_, index) => {
    const { x, y, width, height } = view.getPageScreenRect(index)
    return { x, y, width, height }
  })
  const button = viewer.shadowRoot.querySelector('viewer-toolbar')?.shadowRoot?.querySelector('viewer-download-controls')?.shadowRoot?.querySelector('#save')?.getBoundingClientRect()
  const save = button?.width ? { x: Math.round(button.left + button.width / 2), y: Math.round(button.top + button.height / 2) } : null
  return { pages, save, left: main.left, top: main.top, width: main.width, height: window.innerHeight, turns: view.getClockwiseRotations?.() || 0 }
}

export async function pdfLayout(frame, show = null) {
  return await frame.executeJavaScript(`(${readLayout})(${JSON.stringify(show)})`).catch(() => null)
}

export async function pdfCopy(frame) {
  const layout = await pdfLayout(frame)
  const data = layout ? await frame.executeJavaScript(`(${copyFilledPdf})()`).catch(() => '') : ''
  return data ? { data, layout, turns: layout.turns } : null
}
