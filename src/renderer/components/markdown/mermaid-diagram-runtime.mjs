import mermaid from 'mermaid'
import { buildMermaidConfig, cssCanLoad, MERMAID_MAX_TEXT_SIZE } from './mermaid-diagram-config.mjs'

let diagramSequence = 0

// A backstop after Mermaid's own sanitizer (see dompurifyConfig): a diagram is shapes and text, so
// media, embeds and form controls are dropped, and only links to a place inside the SVG are kept.
const DROPPED_ELEMENTS = [
  'img, image, picture, video, audio, source, track, iframe, frame, frameset, object, embed',
  'link, meta, base, form, input, button, select, option, optgroup, textarea, fieldset, dialog',
].join(', ')
const DROPPED_ATTRIBUTES = ['src', 'srcset', 'action', 'formaction', 'poster', 'background', 'ping', 'target', 'srcdoc']
const LINK_ATTRIBUTES = ['href', 'xlink:href']

function toStaticSvg(svg) {
  const template = document.createElement('template')
  template.innerHTML = svg
  for (const element of template.content.querySelectorAll(DROPPED_ELEMENTS)) element.remove()
  // Entities such as `#40;` become characters only in Mermaid's output, so it is checked again.
  for (const element of template.content.querySelectorAll('style')) {
    if (cssCanLoad(element.textContent)) element.remove()
  }
  for (const element of template.content.querySelectorAll('*')) {
    for (const name of DROPPED_ATTRIBUTES) element.removeAttribute(name)
    // `style`, and presentation attributes such as `fill` or `mask`, take CSS values.
    for (const { name, value } of [...element.attributes]) {
      if (cssCanLoad(value)) element.removeAttribute(name)
    }
    const isAnchor = element.localName === 'a'
    for (const name of LINK_ATTRIBUTES) {
      const value = element.getAttribute(name)
      if (value !== null && (isAnchor || !value.trim().startsWith('#'))) element.removeAttribute(name)
    }
  }
  return template.innerHTML
}

// The image shape (`A@{ img: "…" }`) loads its picture while Mermaid lays the diagram out, before
// any output can be filtered, so such a diagram is shown as code instead. Styles are checked
// again as Mermaid parsed them: it rewrites some on the way (a state `classDef` loses its first
// `;`), so the source text alone does not show what layout will apply.
const MAX_PARSED_VALUES = 200000

function parsedValuesCanLoadCss(...roots) {
  const seen = new Set()
  const pending = [...roots]
  let budget = MAX_PARSED_VALUES
  while (pending.length > 0) {
    if (budget-- <= 0) return true
    const value = pending.pop()
    if (typeof value === 'string') {
      if (cssCanLoad(value)) return true
      continue
    }
    if (!value || typeof value !== 'object' || seen.has(value)) continue
    seen.add(value)
    if (typeof Node !== 'undefined' && value instanceof Node) continue
    if (value instanceof Map) {
      for (const [key, entry] of value) pending.push(key, entry)
    } else if (value instanceof Set || Array.isArray(value)) {
      for (const entry of value) pending.push(entry)
    } else {
      for (const key of Object.keys(value)) pending.push(value[key])
    }
  }
  return false
}

async function diagramLoadsDuringLayout(text) {
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(text)
  const data = diagram?.db?.getData?.()
  if (Array.isArray(data?.nodes) && data.nodes.some((node) => node?.img)) return true
  return parsedValuesCanLoadCss(diagram?.db, data, diagram?.renderer?.getClasses?.(text, diagram))
}

// Mermaid keeps its configuration and the parsed diagram (title included) in shared state, and
// only its own render() waits for the previous one. The checks before it also parse, so a second
// diagram could set the title of the one being drawn. Diagrams therefore render one at a time.
let renderQueue = Promise.resolve()

// Returns the sanitized SVG, or null when the text is not a diagram Mermaid can draw (a reply
// still streaming, a typo, a layout ADDOM does not ship, too long, an image node, CSS that loads
// a file); the caller then shows the source.
export function renderMermaidDiagram(text, theme = {}) {
  const result = renderQueue.then(() => renderOneDiagram(text, theme))
  renderQueue = result.catch(() => null)
  return result
}

async function renderOneDiagram(text, theme) {
  // Mermaid draws its own error diagram for oversized text instead of failing.
  if (typeof text !== 'string' || text.length > MERMAID_MAX_TEXT_SIZE || cssCanLoad(text)) return null
  mermaid.initialize(buildMermaidConfig(theme))
  try {
    if (!(await mermaid.parse(text, { suppressErrors: true }))) return null
    if (await diagramLoadsDuringLayout(text)) return null
    diagramSequence += 1
    const { svg } = await mermaid.render(`addom-mermaid-${diagramSequence}`, text)
    return svg ? toStaticSvg(svg) : null
  } catch {
    return null
  }
}
