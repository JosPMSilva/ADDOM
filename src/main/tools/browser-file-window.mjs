import { browserInputError } from './browser-element-approval.mjs'

// A page may open its file window a moment after the action that caused it.
const HOLD_MS = 1000
const FILE_FIELD = 'input[type="file"]'

// The file field each page asked to fill, until upload_file answers it.
const waiting = new WeakMap()

/**
 * Keeps file windows closed on `pages` while an agent's action runs, and just after it: the agent
 * cannot use a window on the user's screen. The field is kept for upload_file instead. At any
 * other time the user's own click opens the window as in any browser.
 */
export async function holdFileWindows(pages, run) {
  const held = pages.filter((page) => page?.on && !page.isClosed?.()).map((page) => {
    const keep = (chooser) => { waiting.set(page, { element: chooser.element(), told: false }) }
    page.on('filechooser', keep)
    return () => page.off('filechooser', keep)
  })
  try {
    return await run()
  } finally {
    setTimeout(() => { for (const release of held) release() }, HOLD_MS).unref?.()
  }
}

/** Tells once that a page asked for a file. */
export function takeFileWindowNote(page) {
  const asked = waiting.get(page)
  if (!asked || asked.told) return ''
  asked.told = true
  return 'The page asked for a file. No file window was opened; to attach a project file, use upload_file with path and no selector.'
}

async function describeFields(fields) {
  const names = await Promise.all(fields.slice(0, 6).map((field) => field.evaluate((node) => [
    node.id ? `#${node.id}` : (node.name ? `[name="${node.name}"]` : ''),
    node.title || node.getAttribute('aria-label') || node.labels?.[0]?.innerText || '',
  ].map((part) => part.trim().slice(0, 80)).filter(Boolean).join(' ')).catch(() => '')))
  return names.map((name) => name || '(no id or name)').join('; ')
}

/**
 * The one field an upload may go to without guessing: null when the page asked to fill one. A
 * selector that fits several fields never means the first; pages keep hidden ones for other files.
 */
export async function resolveUploadField(page, selector = '') {
  const fields = await page.$$(selector || FILE_FIELD)
  if (fields.length === 1 && (selector || !waiting.has(page))) return fields[0]
  if (selector && fields.length === 0) {
    throw browserInputError(`No file input matches selector "${selector}". Run inspect to find the file input.`)
  }
  if (waiting.has(page)) return null
  throw browserInputError(fields.length > 1
    ? `${fields.length} file fields fit: ${await describeFields(fields)}. Give upload_file the selector of one, or click its button first and leave the selector out.`
    : 'This page has no file field and is not asking for a file. First click the button that asks for it.')
}

/**
 * A page can keep hidden file fields beside the one it shows, and ignore a file put in those.
 * Says so when the file goes to a hidden field while another one is on screen.
 */
export async function hiddenFieldNote(page, element) {
  try {
    const visible = (node) => node.checkVisibility({ visibilityProperty: true })
    if (await element.evaluate(visible)) return ''
    const shown = []
    for (const field of await page.$$(FILE_FIELD)) if (await field.evaluate(visible)) shown.push(field)
    if (shown.length === 0) return ''
    return ` This field is hidden, and the page shows another: ${await describeFields(shown)}. If the page did not react, click that one, then use upload_file with path and no selector.`
  } catch {
    return ''
  }
}

/** The file field an upload goes to: the selector's, else the one the page asked to fill, else its only one. */
export async function findUploadField(page, selector) {
  const field = await resolveUploadField(page, selector)
  if (field) return field
  const { element } = waiting.get(page)
  waiting.delete(page)
  const frame = await element.ownerFrame().catch(() => null)
  if (!frame) throw new Error('The page moved on since it asked for the file. Click its button again.')
  // The approval names the page's own site; a frame of another site must not get the file under it.
  if (new URL(frame.url(), page.url()).origin !== new URL(page.url()).origin) {
    await element.dispose().catch(() => {})
    throw new Error('Another site inside this page asked for the file, so it was not attached. Ask the user to attach it.')
  }
  return element
}
