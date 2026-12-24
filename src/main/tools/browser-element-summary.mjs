// One line per element for the inspect and find_elements results.
export function firstCssSelector(element = {}) {
  const selector = (Array.isArray(element.selectors) ? element.selectors : [])
    .find((candidate) => candidate?.selector)
  return selector ? String(selector.selector || '').trim() : ''
}

export function formatElementSummary(element = {}) {
  const parts = [`${Number(element.index) + 1}. <${element.tag || 'element'}>`]
  if (element.role) parts.push(`role=${element.role}`)
  if (element.tag === 'input' && element.type && !['text', element.role].includes(element.type)) parts.push(`type=${element.type}`)
  if (element.name) parts.push(`name="${element.name}"`)
  if (element.group) parts.push(`group="${element.group}"`)
  if (['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'].includes(element.role)) parts.push(element.checked ? 'checked' : 'not checked')
  if (element.required) parts.push('required')
  if (element.placeholder) parts.push(`placeholder="${element.placeholder}"`)
  if (element.valueRedacted) parts.push('value=[redacted]')
  // A box without a value of its own says "on", ticked or not.
  else if (element.value && !(element.value === 'on' && ['checkbox', 'radio'].includes(element.role))) parts.push(`value="${element.value}"`)
  if (element.disabled) parts.push('disabled')
  if (element.hidden) parts.push('hidden')
  if (element.inShadowRoot) parts.push('in-shadow-root')
  const selector = firstCssSelector(element)
  if (selector) parts.push(`selector=${selector}`)
  if (Array.isArray(element.suggestedActions) && element.suggestedActions.length > 0) {
    parts.push(`actions=${element.suggestedActions.join(',')}`)
  }
  const lines = [parts.join(' ')]
  if (element.text && element.text !== element.name) lines.push(`   text: ${element.text}`)
  const selectorHints = (Array.isArray(element.selectors) ? element.selectors : [])
    .map((candidate) => candidate.selector || (candidate.role || candidate.name ? `role=${candidate.role || '*'} name=${candidate.name || '*'}` : ''))
    .filter(Boolean)
    .slice(0, 4)
  if (selectorHints.length > 0) lines.push(`   candidates: ${selectorHints.join(' | ')}`)
  return lines.join('\n')
}
