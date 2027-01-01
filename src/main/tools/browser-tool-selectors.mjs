const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test', 'data-cy']

function cleanString(value = '') {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function normalizeAttributes(value = {}) {
  if (!value || typeof value !== 'object') return {}
  const entries = Object.entries(value)
    .map(([key, entryValue]) => [cleanString(key).toLowerCase(), String(entryValue ?? '')])
    .filter(([key, entryValue]) => key && entryValue.trim())
  return Object.fromEntries(entries)
}

/** Quotes a value exactly as the page has it: a selector for a tidied-up value matches nothing. */
function cssString(value = '') {
  return `"${String(value ?? '').replace(/[\\"]/g, '\\$&').replace(/[\n\r\f\t]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`
}

function safeCssId(value = '') {
  const text = String(value ?? '')
  if (/^-?[_a-zA-Z][-_a-zA-Z0-9]*$/.test(text)) return `#${text}`
  return `[id=${cssString(text)}]`
}

function addCandidate(candidates, candidate = {}) {
  const key = [
    candidate.type,
    candidate.selector,
    candidate.attribute,
    candidate.role,
    candidate.name,
  ].map((part) => cleanString(part)).join('|')
  if (!key || candidates.some((entry) => entry.key === key)) return
  candidates.push({ ...candidate, key })
}

function hasStrongCssSelector(candidates = []) {
  return candidates.some((candidate) => (
    candidate.type === 'id'
    || candidate.type === 'testid'
    || candidate.type === 'aria-label'
  ))
}

export function buildSelectorCandidates(element = {}, options = {}) {
  const candidates = []
  const attributes = normalizeAttributes(element.attributes)
  // A value other elements carry too finds the first of them, not this one, so it is no selector.
  const shared = new Set(Array.isArray(element.sharedAttributes) ? element.sharedAttributes : [])
  const tag = cleanString(element.tag || element.tagName).toLowerCase()
  const id = String(element.id || attributes.id || '')
  const includeNthFallback = options.includeNthFallback !== false
  // An id or test id is unique only inside its shadow root; two copies of a widget repeat it.
  // Scope it through the host, and keep the position path as a fallback.
  const shadowHost = cleanString(element.shadowHostSelector)
  const scoped = (selector) => (shadowHost ? `${shadowHost} ${selector}` : selector)

  if (id.trim() && !shared.has('id')) {
    addCandidate(candidates, {
      type: 'id',
      selector: scoped(safeCssId(id)),
      reason: 'id',
    })
  }

  for (const attribute of TEST_ID_ATTRIBUTES) {
    const value = String(element[attribute] || attributes[attribute] || '')
    if (!value.trim() || shared.has(attribute)) continue
    addCandidate(candidates, {
      type: 'testid',
      attribute,
      selector: scoped(`[${attribute}=${cssString(value)}]`),
      reason: attribute,
    })
  }

  const ariaLabel = String(attributes['aria-label'] || element.ariaLabel || '')
  if (ariaLabel.trim() && !shared.has('aria-label')) {
    addCandidate(candidates, {
      type: 'aria-label',
      attribute: 'aria-label',
      selector: scoped(`[aria-label=${cssString(ariaLabel)}]`),
      reason: 'aria-label',
    })
  }

  const role = cleanString(element.role)
  const name = cleanString(element.name)
  if (role || name) {
    addCandidate(candidates, {
      type: 'role-name',
      role,
      name,
      reason: 'accessibility',
    })
  }

  const nthOfTypeSelector = cleanString(element.nthOfTypeSelector || element.cssPath)
  if (includeNthFallback && nthOfTypeSelector && (shadowHost || !hasStrongCssSelector(candidates))) {
    addCandidate(candidates, {
      type: 'nth-of-type',
      selector: nthOfTypeSelector,
      reason: tag ? `${tag} position` : 'element position',
    })
  }

  return candidates.map((candidate) => {
    const publicCandidate = { ...candidate }
    delete publicCandidate.key
    return publicCandidate
  })
}
