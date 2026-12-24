import { parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { getDocument, PermissionFlag, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'

const MAX_FIELDS = 3000
const MAX_LABEL = 70

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
const overlap = (from, to, start, end) => Math.min(to, end) - Math.max(from, start)

/** The words of one line between two edges; a wide item counts in proportion. */
function lineWords(line, from, to) {
  return line.filter((item) => item.right > from && item.left < to).map((item) => {
    const at = (edge) => Math.round(item.text.length * Math.min(1, Math.max(0, (edge - item.left) / Math.max(1, item.right - item.left))))
    return item.text.slice(at(from), at(to))
  }).join(' ')
}

// A drawn line of underscores or dots is a blank to fill in, and parts one label from the next.
const parts = (text) => text.split(/[_.\u2026]{3,}|_{2,}/).map((part) => clean(part.replace(/_/g, ' '))).filter((part) => /[\p{L}\p{N}]/u.test(part))
const shorten = (text, end) => (text.length <= MAX_LABEL ? text : end ? `\u2026${text.slice(-MAX_LABEL)}` : `${text.slice(0, MAX_LABEL)}\u2026`)

/** What the page prints next to a box: before it on its line, after it for a tick box, else at the end of the line above. */
function labelOf(box, items, boxes) {
  const [left, top, right, bottom] = box.rect
  const height = bottom - top
  const beside = items.filter((item) => overlap(item.top, item.bottom, top, bottom) > 0.4 * Math.min(item.bottom - item.top, height))
    .sort((a, b) => a.left - b.left)
  // Tight rows let the next line reach into a box. Its own line is the most level one, and near words count more than far ones.
  const ticked = box.kind === 'checkbox' || box.kind === 'option'
  const side = beside.filter((item) => (ticked ? item.right > right : item.left < left))
  const away = (item) => Math.abs(item.top + item.bottom - top - bottom) + 0.05 * Math.max(0, left - item.right, item.left - right)
  const own = (side.length ? side : beside).reduce((best, item) => (best && away(best) <= away(item) ? best : item), null)
  const line = beside.filter((item) => overlap(item.top, item.bottom, own.top, own.bottom) > 0.6 * Math.min(item.bottom - item.top, own.bottom - own.top))
  const before = parts(lineWords(line, -Infinity, left + 1)).at(-1) || ''
  if (ticked) {
    const next = Math.min(...boxes.filter((other) => other.rect[0] >= right && overlap(other.rect[1], other.rect[3], top, bottom) > 0).map((other) => other.rect[0]))
    const after = parts(lineWords(line, right - 1, next))[0] || ''
    return shorten(after || before, !after)
  }
  if (before) return shorten(before, true)
  const above = items.filter((item) => item.bottom <= top + height * 0.5 && item.bottom > top - height * 1.6)
  const lowest = Math.max(...above.map((item) => item.bottom))
  const lineAbove = above.filter((item) => lowest - item.bottom < height * 0.5).sort((a, b) => a.left - b.left)
  return shorten(parts(lineAbove.map((item) => item.text).join(' ')).at(-1) || '', true)
}

/** A rectangle of the PDF (origin at the bottom) as the page shows it: left, top, right, bottom. */
function shownRect({ transform: [a, b, c, d, e, f] }, [x1, y1, x2, y2]) {
  const [xa, xb] = [a * x1 + c * y1 + e, a * x2 + c * y2 + e]
  const [ya, yb] = [b * x1 + d * y1 + f, b * x2 + d * y2 + f]
  return [Math.min(xa, xb), Math.min(ya, yb), Math.max(xa, xb), Math.max(ya, yb)]
}

function kindOf(note) {
  if (note.fieldType === 'Tx') return 'text'
  if (note.fieldType === 'Ch') return 'list'
  if (note.fieldType === 'Sig') return 'signature'
  if (note.checkBox) return 'checkbox'
  return note.radioButton ? 'option' : 'button'
}

function fieldOf(note, viewport) {
  const kind = kindOf(note)
  const secret = note.password === true
  const value = Array.isArray(note.fieldValue) ? note.fieldValue.join(', ') : String(note.fieldValue ?? '')
  return {
    kind,
    rect: shownRect(viewport, note.rect),
    given: /^(undefined|null|text ?field|field)?[\s\d_]*$/i.test(clean(note.alternativeText)) ? '' : clean(note.alternativeText),
    readOnly: note.readOnly === true,
    secret,
    ...(kind === 'checkbox' ? { checked: value !== '' && value !== 'Off' } : {}),
    ...(kind === 'option' ? { checked: value !== '' && value === String(note.buttonValue), group: String(note.fieldName || '') } : {}),
    ...(kind === 'text' && note.maxLen > 0 ? { room: note.maxLen } : {}),
    ...(kind === 'text' || kind === 'list' ? { value: secret ? '' : value } : {}),
    ...(kind === 'list' ? { options: (note.options || []).slice(0, 200).map(({ exportValue, displayValue }) => ({ value: String(exportValue ?? ''), text: String(displayValue ?? '') })), several: note.multiSelect === true } : {}),
  }
}

/** Which way a line of text runs on a page: 0 is level and upright, 1 a quarter turn clockwise. */
const turnOf = ([a, b], viewport) => {
  const [turnA, turnB, turnC, turnD] = viewport.transform
  return Math.atan2(turnB * a + turnD * b, turnA * a + turnC * b) / (Math.PI / 2)
}

/** The page as its text is read, however the file or the viewer has turned it, so its boxes keep their numbers and names. */
function readingView(page, items) {
  const upright = page.getViewport({ scale: 1, rotation: page.rotate })
  const letters = [0, 0, 0, 0]
  for (const item of items) letters[(Math.round(turnOf(item.transform, upright)) + 4) % 4] += item.str.trim().length
  const quarter = letters.indexOf(Math.max(...letters))
  return quarter ? page.getViewport({ scale: 1, rotation: (page.rotate + 360 - 90 * quarter) % 360 }) : upright
}

const assets = (name) => `${fileURLToPath(new URL(`../../${name}`, import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')))}/`
const task = getDocument({
  data: workerData.bytes, enableXfa: false, verbosity: VerbosityLevel.ERRORS,
  standardFontDataUrl: assets('standard_fonts'), cMapUrl: assets('cmaps'), cMapPacked: true,
})
try {
  const doc = await task.promise
  const fields = []
  for (let number = 1; number <= Math.min(doc.numPages, 1000); number += 1) {
    const page = await doc.getPage(number)
    const notes = (await page.getAnnotations()).filter((note) => note.subtype === 'Widget' && !note.hidden && note.rect)
    if (!notes.length) continue
    const { items } = await page.getTextContent()
    const viewport = readingView(page, items)
    const shown = page.getViewport({ scale: 1, rotation: page.rotate + 90 * workerData.turns })
    const printed = items.filter((item) => item.str.trim()).map((item) => {
      const [a, b, c, d, x, y] = item.transform
      const [along, size] = [Math.hypot(a, b) || 1, Math.hypot(c, d)]
      const corner = (forward, up) => [x + a / along * forward + c / (size || 1) * up, y + b / along * forward + d / (size || 1) * up]
      const [left, top, right, bottom] = shownRect(viewport, [...corner(0, -size * 0.2), ...corner(item.width, size * 0.8)])
      return { text: item.str, left, top, right, bottom, level: Math.abs(turnOf(item.transform, viewport)) < 0.13 }
    }).filter((item) => item.level)
    const boxes = notes.map((note) => ({ ...fieldOf(note, viewport), shown: shownRect(shown, note.rect) })).filter(({ rect }) => rect[2] - rect[0] > 1 && rect[3] - rect[1] > 1)
    // Reading order: line by line, then across.
    boxes.sort((a, b) => {
      const same = overlap(a.rect[1], a.rect[3], b.rect[1], b.rect[3]) > 0.6 * Math.min(a.rect[3] - a.rect[1], b.rect[3] - b.rect[1])
      return same ? a.rect[0] - b.rect[0] : a.rect[1] - b.rect[1]
    })
    for (const { given, shown: rect, ...box } of boxes) {
      // Some files name a box after its neighbour, so what is printed comes first and the file's own name is kept beside it.
      const words = labelOf(box, printed, boxes)
      const fuller = given.toLowerCase().includes(words.toLowerCase())
      const known = fuller || words.toLowerCase().includes(given.toLowerCase())
      fields.push({ ...box, rect, page: number, size: [shown.width, shown.height], label: fuller ? shorten(given) : words, ...(words && !known ? { alias: shorten(given) } : {}) })
      if (fields.length > MAX_FIELDS) throw new RangeError()
    }
    page.cleanup()
  }
  // A file without limits gives null.
  const allowed = await doc.getPermissions()
  const locked = Boolean(allowed) && ![PermissionFlag.FILL_INTERACTIVE_FORMS, PermissionFlag.MODIFY_ANNOTATIONS].some((flag) => new Set(allowed).has(flag))
  parentPort.postMessage({ fields, locked })
} catch {
  parentPort.postMessage({ fields: null })
} finally {
  await task.destroy()
}
