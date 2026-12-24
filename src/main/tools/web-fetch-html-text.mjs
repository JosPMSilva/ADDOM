// parse5 loads with the first fetched page, not at startup (utils/lazy-require.mjs).
import { lazyRequire } from '../utils/lazy-require.mjs'
const loadParse5 = lazyRequire('parse5')

const OMIT = new Set(['script', 'style', 'nav', 'footer', 'template', 'noscript', 'svg', 'canvas'])
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr', 'ul'])
const clean = text => String(text || '').replace(/\s+/g, ' ').trim()

// HTML text, not a rendered visibility claim: scripts are never executed and
// stylesheet-driven visibility still needs a browser. Inline spans stay joined
// so a price split into whole/fraction nodes keeps its original value.
export function extractWebPageText(html, baseUrl) {
  const body = [], links = [], seenLinks = new Set()
  let title = '', metaDesc = '', linkChars = 0
  const stack = [{ node: loadParse5().parse(String(html || '')), head: false, anchor: null, title: false }]
  while (stack.length) {
    const frame = stack.pop(), { node } = frame
    const tag = node.tagName
    if (frame.exit) {
      if (BLOCK.has(tag)) body.push('\n')
      if (frame.endAnchor) {
        const text = clean(frame.anchor.parts.join('')).slice(0, 160)
        const lineSize = frame.anchor.href.length + text.length + 6
        if (!seenLinks.has(frame.anchor.href) && links.length < 50 && linkChars + lineSize <= 2500) {
          links.push({ href: frame.anchor.href, text })
          seenLinks.add(frame.anchor.href)
          linkChars += lineSize
        }
      }
      continue
    }
    if (node.nodeName === '#text') {
      if (frame.title) title += node.value
      else if (!frame.head) body.push(node.value)
      frame.anchor?.parts.push(node.value)
      continue
    }
    const attrs = Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value]))
    if (OMIT.has(tag) || Object.hasOwn(attrs, 'hidden') || attrs['aria-hidden']?.toLowerCase() === 'true'
      || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i.test(attrs.style || '')) continue
    if (tag === 'meta' && attrs.name?.toLowerCase() === 'description') metaDesc ||= attrs.content || ''
    const head = frame.head || tag === 'head'
    if (!head && BLOCK.has(tag)) body.push('\n')
    if (!head && /^h[1-6]$/.test(tag || '')) body.push('## ')
    let anchor = frame.anchor, endAnchor = false
    if (!head && tag === 'a' && attrs.href && !attrs.href.startsWith('#') && attrs.href.length <= 400) {
      try {
        const url = new URL(attrs.href, baseUrl)
        if (['http:', 'https:'].includes(url.protocol) && url.href.length <= 400) {
          anchor = { href: url.href, parts: [] }; endAnchor = true
        }
      } catch { /* An invalid link must not discard its visible label. */ }
    }
    stack.push({ ...frame, anchor, endAnchor, exit: true })
    const children = node.childNodes || []
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: children[index], head, anchor, title: frame.title || tag === 'title' })
    }
  }
  return { title: clean(title), metaDesc: clean(metaDesc), bodyLines: body.join('').split('\n').map(clean).filter(Boolean), links }
}
