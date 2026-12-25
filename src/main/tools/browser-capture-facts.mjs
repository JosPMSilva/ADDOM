import { normalizeBrowserPageIdentity } from './browser-action-result-facts.mjs'

// Serialized into the captured document. Keep all dependencies inside the function.
// bounds: the captured element or region in viewport coordinates; text outside it is not in the image.
export function readCaptureViewportFacts(root, bounds) {
  // page.evaluate passes only the argument; an element handle passes itself first.
  if (!root?.ownerDocument) { bounds = root; root = document.documentElement }
  const doc = root.ownerDocument, view = doc.defaultView
  const width = view.innerWidth, height = view.innerHeight
  if (!(width > 0 && height > 0)) throw new Error('Viewport diagnostics unavailable')
  const clip = rect => ({ left: Math.max(0, rect.left), top: Math.max(0, rect.top),
    right: Math.min(width, rect.right), bottom: Math.min(height, rect.bottom) })
  const area = rect => Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top)
  const styles = new WeakMap()
  const styleFor = element => {
    if (!styles.has(element)) styles.set(element, view.getComputedStyle(element))
    return styles.get(element)
  }
  const visible = element => {
    let ancestor = element, depth = 0
    while (ancestor && ++depth <= 64) {
      const style = styleFor(ancestor)
      if (style.display === 'none' || Number(style.opacity) === 0) return false
      ancestor = ancestor.parentElement
    }
    if (ancestor) return false
    const style = styleFor(element)
    return style.display !== 'none' && !['hidden', 'collapse'].includes(style.visibility) && Number(style.opacity) !== 0
  }
  // Discover exposed candidates from viewport hit tests, independent of their DOM order.
  // Only the top hit and its ancestors count: a lower sibling in the hit stack is occluded.
  const candidates = new Map(), coveredSamples = new Set()
  let scanTruncated = false
  for (let row = 0; row < 5; row++) for (let column = 0; column < 5; column++) {
    const x = width * (column + 0.5) / 5, y = height * (row + 0.5) / 5
    let element = doc.elementsFromPoint?.(x, y)?.[0] || doc.elementFromPoint(x, y), depth = 0
    if (!element) scanTruncated = true
    while (element && ++depth <= 64) {
      const style = styleFor(element)
      const role = element.getAttribute('role') || (element.tagName === 'DIALOG' ? 'dialog' : '')
      if ((['fixed', 'sticky'].includes(style.position) || role === 'dialog' || element.getAttribute('aria-modal') === 'true') && visible(element)) {
        const bounds = clip(element.getBoundingClientRect()), share = area(bounds) / (width * height)
        if (share >= 0.15 && x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom) {
          if (!candidates.has(element)) candidates.set(element, { role, bounds, share, position: style.position, samples: new Set() })
          candidates.get(element).samples.add(row * 5 + column)
          coveredSamples.add(row * 5 + column)
        }
      }
      element = element.parentElement
    }
    if (element) scanTruncated = true
  }
  const overlays = [], rectangles = []
  for (const [element, candidate] of candidates) {
    if (overlays.length >= 5) { scanTruncated = true; break }
    const { role, bounds, share, position, samples } = candidate
    const labelledBy = (element.getAttribute('aria-labelledby') || '').split(/\s+/).slice(0, 4)
      .map(id => doc.getElementById(id)).map(source => source?.getAttribute('aria-label') || source?.textContent || '').join(' ')
    const label = (labelledBy.trim() || element.getAttribute('aria-label') || element.innerText || '')
      .replace(/\s+/g, ' ').trim().slice(0, 120)
    overlays.push({ role, label, position, bounds, viewportPercent: Math.round(share * 100),
      sampledViewportPercent: samples.size * 4 })
    rectangles.push(bounds)
  }
  // Rectangle union: overlapping dialogs/banners must not count the same pixels twice.
  const xs = [...new Set(rectangles.flatMap(rect => [rect.left, rect.right]))].sort((a, b) => a - b)
  let unionArea = 0
  for (let x = 1; x < xs.length; x++) {
    const intervals = rectangles.filter(rect => rect.left < xs[x] && rect.right > xs[x - 1])
      .map(rect => [rect.top, rect.bottom]).sort((a, b) => a[0] - b[0])
    let end = 0, length = 0
    for (const [start, bottom] of intervals) { length += Math.max(0, bottom - Math.max(start, end)); end = Math.max(end, bottom) }
    unionArea += (xs[x] - xs[x - 1]) * length
  }
  const walker = doc.createTreeWalker(doc.body, view.NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  let node, text = '', textNodes = 0, wordChecks = 0, textTruncated = false
  outer: while ((node = walker.nextNode()) && ++textNodes <= 2000) {
    const parent = node.parentElement
    if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'OPTION'].includes(parent.tagName) || !visible(parent)) continue
    const value = node.nodeValue || ''
    for (const match of value.matchAll(/\S+\s*/g)) {
      if (++wordChecks > 6000) { textTruncated = true; break outer }
      range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length)
      const rects = [...range.getClientRects()]
      if (!rects.some(rect => {
        // Whole word rectangles only; a parent intersecting the viewport does not make all its text visible.
        if (rect.left < 0 || rect.top < 0 || rect.right > width || rect.bottom > height || area(rect) === 0) return false
        if (bounds && (rect.left < bounds.left - 0.5 || rect.top < bounds.top - 0.5
          || rect.right > bounds.right + 0.5 || rect.bottom > bounds.bottom + 0.5)) return false
        const hit = doc.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)
        return hit && (parent.contains(hit) || hit.contains(parent))
      })) continue
      const word = match[0].replace(/\s+/g, ' ').trim()
      if (text.length + word.length + 1 > 1800) { textTruncated = true; break outer }
      text += `${text ? ' ' : ''}${word}`
    }
  }
  const clipLine = (value, limit) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim()
    return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
  }
  return { text, textTruncated: textTruncated || textNodes > 2000, overlays,
    ...(doc.location?.href ? { page: { url: clipLine(doc.location.href, 2048), title: clipLine(doc.title, 240) } } : {}),
    overlayCoveragePercent: Math.round(unionArea / (width * height) * 100),
    overlaySampleCoveragePercent: coveredSamples.size * 4, overlaySampleCount: 25,
    scanTruncated, viewport: { width, height } }
}

export async function readBoundCaptureFacts(page, root, bounds = null) {
  try {
    return root ? await root.evaluate(readCaptureViewportFacts, bounds) : await page.evaluate(readCaptureViewportFacts, bounds)
  } catch {
    // Capture may still succeed on documents whose diagnostics cannot be read.
    return null
  }
}

export function settleCaptureFacts(before, after) {
  if (!before || !after) return { stability: 'unavailable', text: '', overlays: [] }
  const firstPage = normalizeBrowserPageIdentity(before.page), lastPage = normalizeBrowserPageIdentity(after.page)
  const page = firstPage && JSON.stringify(firstPage) === JSON.stringify(lastPage) ? firstPage : null
  if (JSON.stringify(before) !== JSON.stringify(after)) return { stability: 'changed_during_capture', text: '', overlays: [], ...(page ? { page } : {}) }
  const facts = { ...before, stability: 'stable_around_capture' }
  delete facts.page
  return { ...facts, ...(page ? { page } : {}) }
}

export function describeCaptureFacts(facts) {
  if (facts.stability !== 'stable_around_capture') return `Overlay check incomplete: capture DOM diagnostics ${facts.stability === 'unavailable' ? 'unavailable' : 'changed during capture'}; inspect the image before claiming a detail is visible.`
  const overlays = facts.overlays.map(item => `${item.role || item.position}: ${JSON.stringify(item.label)} (${item.viewportPercent}%)`).join('; ')
  const warning = facts.overlaySampleCoveragePercent >= 50
    ? `Overlay candidates cover about ${facts.overlaySampleCoveragePercent}% of this capture (viewport samples); content behind them may be hidden or dimmed.\n` : ''
  const completeness = facts.scanTruncated ? 'Overlay check incomplete; additional overlays may be missing.\n' : ''
  const coverage = overlays ? `; combined clipped viewport area ${facts.overlayCoveragePercent}%` : ''
  return `${warning}${completeness}Visible in this capture (bounded DOM excerpt, not OCR): ${JSON.stringify(facts.text)}${facts.textTruncated ? ' [excerpt truncated]' : ''}\nLarge overlay candidates: ${overlays || (facts.scanTruncated ? 'unknown' : 'no large overlay found at sampled points')}${coverage}. DOM samples matched before and after capture; they do not prove that a detail is visible in the image. Only top-document text is covered; images, canvas and frames need visual inspection.`
}
