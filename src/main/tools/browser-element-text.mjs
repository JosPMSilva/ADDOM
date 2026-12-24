import { buildDomInspectionSnapshot, normalizeBrowserElementSummary } from './browser-tool-inspect.mjs'
import { formatElementSummary } from './browser-element-summary.mjs'

/** A field's text is its value, which innerText never holds. The page reader decides what stays hidden, such as passwords. */
async function readFieldText(element, selector) {
  const root = await element.evaluateHandle((node) => node.ownerDocument.documentElement)
  try {
    const snapshot = await root.evaluate(buildDomInspectionSnapshot, { selector, includeHidden: true, limit: 1 })
    const field = snapshot.elements?.[0]
    if (!field) return null
    if (field.tag === 'textarea' && field.value && !field.valueRedacted) return await element.inputValue()
    const line = formatElementSummary(normalizeBrowserElementSummary(field, 0)).split(' selector=')[0].replace(/^1\. /, '')
    return field.value || field.valueRedacted ? line : `${line} (empty field)`
  } finally {
    await root.dispose().catch(() => {})
  }
}

// innerText leaves out script, style and hidden text; textContent remains for non-HTML nodes such as SVG.
export async function readElementText(element, selector) {
  if (await element.evaluate((node) => /^(input|select|textarea)$/i.test(node.tagName))) {
    const text = await readFieldText(element, selector)
    if (text !== null) return text
  }
  try {
    return await element.innerText()
  } catch (error) {
    if (/not an HTMLElement/i.test(String(error?.message || ''))) return await element.textContent()
    throw error
  }
}
