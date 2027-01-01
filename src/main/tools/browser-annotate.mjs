import { createHash } from 'node:crypto'
import { firstCssSelector } from './browser-element-summary.mjs'
import { browserFileOfUrl } from './browser-file-server.mjs'
import { buildDomInspectionSnapshot, normalizeBrowserElementSummary } from './browser-tool-inspect.mjs'

// The user points at an element of the shown page to write a note about it. Chromium's own element
// picker does the pointing: it draws outside the document and the click never reaches the page.

const WORLD_NAME = 'addom-annotate'
const MAX_WORDS = 80
const MAX_SELECTOR = 300
const HIGHLIGHT = {
  showInfo: true,
  showStyles: false,
  showAccessibilityInfo: false,
  contentColor: { r: 96, g: 142, b: 255, a: 0.16 },
  paddingColor: { r: 96, g: 142, b: 255, a: 0.16 },
  borderColor: { r: 96, g: 142, b: 255, a: 0.9 },
}
const OUTLINE = { ...HIGHLIGHT, showInfo: false }

/** Page text on one line, without the quotes that hold it in the note, and cut short. */
function words(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").trim()
  return text.length > MAX_WORDS ? `${text.slice(0, MAX_WORDS - 1)}…` : text
}

/** The address a note names: query values and fragments can hold tokens, so only a route after `#/` stays. */
export function noteAddress(rawUrl = '') {
  const file = browserFileOfUrl(rawUrl)
  if (file) return file.path
  try {
    const url = new URL(String(rawUrl || ''))
    if (!['http:', 'https:'].includes(url.protocol)) return `${url.protocol}…`
    const names = [...new Set(url.searchParams.keys())].map((name) => `${encodeURIComponent(name)}=…`)
    const route = url.hash.startsWith('#/') ? url.hash.split('?')[0] : ''
    return `${url.origin}${url.pathname}${names.length ? `?${names.join('&')}` : ''}${route}`.slice(0, 500)
  } catch {
    return ''
  }
}

/** What a note says about its element: `button "Delete" in "Eva, 3 orders", 64 × 28, <selector>`. */
export function describeNoteElement(raw = {}, { frameUrl = '' } = {}) {
  const element = normalizeBrowserElementSummary(raw, 0)
  const kind = words(raw.role && raw.role !== 'generic' ? raw.role : raw.tag) || 'element'
  const name = words(raw.name || raw.placeholder || (raw.valueRedacted ? '' : raw.text))
  const row = words(raw.row)
  const className = words(raw.className)
  const best = firstCssSelector(element)
  const position = String(raw.nthOfTypeSelector || '')
  // A cut selector would find another element or none; the position path is the shorter way out.
  const selector = [best, position].find((candidate) => candidate && candidate.length <= MAX_SELECTOR) || ''
  const size = `${Math.round(raw.boundingBox?.width || 0)} × ${Math.round(raw.boundingBox?.height || 0)}`
  const place = row && row !== name ? ` in "${row}"` : ''
  // An icon has no name of its own, so the user sees it by its button or row.
  const label = name ? `${kind} "${name}"` : `${kind}${place}`
  const line = [
    name ? `${label}${place}` : label,
    className ? `class "${className}"` : '',
    size,
    selector,
    frameUrl ? `in the frame ${noteAddress(frameUrl)}` : '',
  ].filter(Boolean).join(', ')
  return { label, line, row }
}

function boxOf(quad = []) {
  const xs = quad.filter((_value, index) => index % 2 === 0)
  const ys = quad.filter((_value, index) => index % 2 === 1)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

function framesOf(tree) {
  return [tree.frame, ...(tree.childFrames || []).flatMap(framesOf)]
}

/**
 * `getPage` gives the page the user sees, `{ targetId, contents }`, or null when it takes no notes.
 * `emit` tells the panel: `{ kind: 'picked', element }` or `{ kind: 'ended' }`.
 */
export function createPageAnnotator({ getPage = () => null, emit = () => {} } = {}) {
  let picking = null
  let outlined = null
  let holds = 0
  // Counts each start and stop, so a press still being read knows its choosing is over.
  let round = 0
  let paused = false

  const alive = (page) => Boolean(page) && !page.contents.isDestroyed()
  const send = async (page, method, params = {}) => page.contents.debugger.sendCommand(method, params)
  const setMode = (page, mode) => send(page, 'Overlay.setInspectMode', { mode, highlightConfig: HIGHLIGHT })

  async function enable(page) {
    await send(page, 'DOM.enable')
    await send(page, 'Overlay.enable')
  }

  async function quiet(page) {
    if (!alive(page)) return
    await setMode(page, 'none').catch(() => {})
    await send(page, 'Overlay.hideHighlight').catch(() => {})
  }

  function onMessage(_event, method, params, childSession) {
    const page = picking
    if (!page || childSession) return
    if (method === 'Overlay.inspectModeCanceled') void end()
    if (method === 'Overlay.inspectNodeRequested') void pick(page, params?.backendNodeId)
  }

  function release() {
    round += 1
    const page = picking
    picking = null
    if (page && !page.contents.isDestroyed()) page.contents.debugger.removeListener('message', onMessage)
    return page
  }

  /** Stops choosing elements; `tell` lets the panel know when it did not ask for it. */
  async function end({ tell = true } = {}) {
    const page = release()
    const last = outlined
    outlined = null
    if (page && tell) emit({ kind: 'ended' })
    await quiet(page)
    if (last && last !== page) await quiet(last)
  }

  /** The element in a world of its own, where the page's scripts neither see nor change the reading. */
  async function isolated(page, backendNodeId) {
    const { frameTree } = await send(page, 'Page.getFrameTree')
    let object = null
    let frame = null
    // The protocol does not say which frame a node is in, so each frame is asked.
    for (const candidate of framesOf(frameTree)) {
      const { executionContextId } = await send(page, 'Page.createIsolatedWorld', { frameId: candidate.id, worldName: WORLD_NAME })
      const found = (await send(page, 'DOM.resolveNode', { backendNodeId, executionContextId }).catch(() => null))?.object
      const own = found && await send(page, 'Runtime.callFunctionOn', {
        objectId: found.objectId, functionDeclaration: 'function () { return this.ownerDocument === document }', returnByValue: true,
      })
      if (own?.result?.value !== true) continue
      object = found
      frame = candidate
      break
    }
    if (!object) throw new Error('The element is gone.')
    // A press on an icon's line is about the icon.
    const { result } = await send(page, 'Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: 'function () { let e = this; while (e.ownerSVGElement) e = e.ownerSVGElement; return e.nodeType === 1 ? e : e.parentElement }',
    })
    return { ref: result.objectId, frame, inFrame: frame.id !== frameTree.frame.id }
  }

  async function boxFor(page, ref) {
    const { model } = await send(page, 'DOM.getBoxModel', { objectId: ref })
    return boxOf(model.border)
  }

  async function pick(page, backendNodeId) {
    release()
    const own = round
    await quiet(page)
    try {
      const { ref, frame, inFrame } = await isolated(page, backendNodeId)
      const { result, exceptionDetails } = await send(page, 'Runtime.callFunctionOn', {
        objectId: ref,
        functionDeclaration: `function () { return (${buildDomInspectionSnapshot.toString()})({ element: this, includeHidden: true }) }`,
        returnByValue: true,
      })
      if (exceptionDetails || !result?.value?.elements?.[0]) throw new Error('The element could not be read.')
      const { node } = await send(page, 'DOM.describeNode', { objectId: ref })
      const box = await boxFor(page, ref)
      const url = page.contents.getURL()
      const { label, line, row } = describeNoteElement(result.value.elements[0], { frameUrl: inFrame ? result.value.url : '' })
      // Says whether a second press is on what a note is about. The address and the position are not
      // enough: another order has the same button, and a list may show another row in the same place.
      const key = createHash('sha256').update(JSON.stringify([frame.loaderId, node.backendNodeId, url, label, row])).digest('hex').slice(0, 24)
      if (own !== round) return
      emit({ kind: 'picked', element: { ref, box, address: noteAddress(url), label, line, key } })
    } catch {
      // The page moved on under the press. The user can press again.
      if (own !== round) return
      if (!alive(page) || !(await start())) emit({ kind: 'ended' })
    }
  }

  /** Lets the user choose an element. False when the page takes no notes or the agent is using it. */
  async function start() {
    if (holds > 0) return false
    const page = getPage()
    if (!alive(page)) return false
    if (picking) await end({ tell: false })
    round += 1
    picking = page
    page.contents.debugger.on('message', onMessage)
    try {
      await enable(page)
      // The agent may have taken the page while the picker was being set up.
      if (picking !== page) return false
      await setMode(page, 'searchForNode')
      if (picking === page) return true
      await quiet(page)
      return false
    } catch {
      if (picking === page) release()
      return false
    }
  }

  /** Outlines a noted element while its chip is pointed at; choosing goes on once it is hidden. A page that moved on has none. */
  async function outline(ref = '') {
    const last = outlined
    outlined = null
    if (alive(last)) await send(last, 'Overlay.hideHighlight').catch(() => {})
    const page = getPage()
    if (!ref || holds > 0 || !alive(page)) return false
    outlined = page
    try {
      await enable(page)
      if (outlined !== page) return false
      await send(page, 'Overlay.highlightNode', { objectId: ref, highlightConfig: OUTLINE })
      return true
    } catch {
      return false
    }
  }

  /** Brings a noted element into view to change its note; null once the page moved on. */
  async function locate(ref = '') {
    const page = getPage()
    if (!ref || holds > 0 || !alive(page)) return null
    await end({ tell: false })
    try {
      await enable(page)
      const { result } = await send(page, 'Runtime.callFunctionOn', { objectId: ref, functionDeclaration: 'function () { return this.isConnected }', returnByValue: true })
      if (result?.value !== true) return null
      await send(page, 'DOM.scrollIntoViewIfNeeded', { objectId: ref })
      return await boxFor(page, ref)
    } catch {
      return null
    }
  }

  /**
   * The agent goes first: while its action runs nothing is outlined and no press is taken, so its
   * click reaches the page and its screenshot shows the page alone. Choosing goes on afterwards,
   * unless the agent keeps the page.
   */
  async function hold(run, { mayResume = () => true } = {}) {
    holds += 1
    try {
      if (picking) paused = true
      if (picking || outlined) await end({ tell: false })
      return await run()
    } finally {
      holds -= 1
      if (paused && holds === 0) {
        paused = false
        if (!mayResume() || !(await start())) emit({ kind: 'ended' })
      }
    }
  }

  async function stop() {
    paused = false
    await end({ tell: false })
  }

  return { start, stop, end, outline, locate, hold }
}
