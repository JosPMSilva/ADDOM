import { buildSelectorCandidates } from './browser-tool-selectors.mjs'

const DEFAULT_ELEMENT_LIMIT = 100
const TEXT_SNIPPET_LIMIT = 180

function cleanString(value = '') {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function truncateText(value = '', limit = TEXT_SNIPPET_LIMIT) {
  const text = cleanString(value)
  if (!text || text.length <= limit) return text
  return `${text.slice(0, Math.max(0, limit - 3)).trim()}...`
}

function normalizeBoolean(value) {
  return value === true ? true : value === false ? false : undefined
}

function normalizeBoundingBox(value = null) {
  if (!value || typeof value !== 'object') return null
  const box = {
    x: Number(value.x),
    y: Number(value.y),
    width: Number(value.width),
    height: Number(value.height),
  }
  if (Object.values(box).some((entry) => !Number.isFinite(entry))) return null
  return Object.fromEntries(
    Object.entries(box).map(([key, entry]) => [key, Math.round(entry)]),
  )
}

function inferRole(element = {}) {
  const explicitRole = cleanString(element.role)
  if (explicitRole) return explicitRole
  const tag = cleanString(element.tag || element.tagName).toLowerCase()
  if (tag === 'a') return 'link'
  if (tag === 'button') return 'button'
  if (tag === 'select') return 'combobox'
  if (tag === 'textarea') return 'textbox'
  if (tag === 'input') {
    const type = cleanString(element.type || element.attributes?.type || 'text').toLowerCase()
    if (type === 'checkbox') return 'checkbox'
    if (type === 'radio') return 'radio'
    if (type === 'button' || type === 'submit') return 'button'
    return 'textbox'
  }
  return 'generic'
}

function inferSuggestedActions(summary = {}) {
  if (summary.disabled || summary.hidden) return []
  if (summary.tag === 'select') return ['list_options', 'select_option']
  if (summary.tag === 'textarea') return ['type']
  if (summary.tag === 'input') {
    if (summary.type === 'file') return ['upload_file']
    if (summary.role === 'checkbox' || summary.role === 'radio') return ['click']
    if (summary.role === 'button') return ['click']
    return ['type']
  }
  if (summary.clickable || summary.role === 'button' || summary.role === 'link') return ['click']
  return []
}

export function normalizeBrowserElementSummary(element = {}, index = 0) {
  const attributes = element.attributes && typeof element.attributes === 'object' ? element.attributes : {}
  const tag = cleanString(element.tag || element.tagName).toLowerCase()
  const name = cleanString(
    element.name
    || element.accessibleName
    || element.label
    || element.ariaLabel
    || attributes['aria-label']
    || '',
  )
  const summary = {
    index: Number.isFinite(Number(element.index)) ? Number(element.index) : index,
    tag,
    type: cleanString(element.type || attributes.type).toLowerCase(),
    role: inferRole(element),
    name,
    group: truncateText(element.group || ''),
    required: element.required === true,
    text: truncateText(element.text || element.textContent || element.innerText || ''),
    value: element.valueRedacted === true ? '' : truncateText(element.value || ''),
    valueRedacted: element.valueRedacted === true,
    placeholder: truncateText(element.placeholder || attributes.placeholder || ''),
    checked: normalizeBoolean(element.checked),
    disabled: element.disabled === true || attributes['aria-disabled'] === 'true',
    hidden: element.hidden === true || element.visible === false || element.isVisible === false,
    inShadowRoot: element.inShadowRoot === true,
    clickable: element.clickable === true,
    boundingBox: normalizeBoundingBox(element.boundingBox || element.box || element.rect),
  }
  summary.selectors = buildSelectorCandidates({
    ...element,
    tag: summary.tag,
    role: summary.role,
    name: summary.name,
  })
  summary.suggestedActions = inferSuggestedActions(summary)
  return summary
}

export function normalizeBrowserPageInspection(snapshot = {}, options = {}) {
  const limit = Math.min(
    DEFAULT_ELEMENT_LIMIT,
    Math.max(0, Number(options.limit) || DEFAULT_ELEMENT_LIMIT),
  )
  const elements = Array.isArray(snapshot.elements) ? snapshot.elements : []
  return {
    url: cleanString(snapshot.url),
    title: cleanString(snapshot.title),
    elementCount: elements.length,
    elements: elements.slice(0, limit).map((element, index) => normalizeBrowserElementSummary(element, index)),
  }
}

export function buildDomInspectionSnapshot(options = {}, boundOptions = null) {
  // ElementHandle.evaluate supplies the captured document root first. Refuse replacement documents
  // before collecting any DOM facts; ordinary Page.evaluate callers still supply options directly.
  if (boundOptions) {
    if (options.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
    options = boundOptions
  }
  const interactiveSelector = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    '[role]',
    '[aria-label]',
    '[aria-labelledby]',
    '[title]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',')
  // Typed secrets must never leave the page. Same rule in both snapshot builders (they run in the page,
  // so they cannot share a closure).
  const isSensitiveField = (element) => {
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) return false
    const type = String(element.getAttribute('type') || '').toLowerCase()
    if (type === 'password') return true
    const autocomplete = String(element.getAttribute('autocomplete') || '').toLowerCase()
    if (/(^|\s)(current-password|new-password|one-time-code|cc-[a-z-]+)(\s|$)/.test(autocomplete)) return true
    const hint = [element.getAttribute('name'), element.id, element.getAttribute('aria-label'), element.getAttribute('placeholder')].join(' ').toLowerCase()
    return /pass(word|wd|code|phrase)?(?![a-z])|pwd|otp|one[-_ ]?time|cvv|cvc|card[-_ ]?(number|no|num)|secret|token|api[-_ ]?key|\bpin\b|\bssn\b/.test(hint)
  }
  const limit = Math.min(500, Math.max(1, Number(options.limit) || 200))
  const ownSelector = String(options.selector || '').trim()
  const selector = ownSelector || interactiveSelector
  const includeHidden = options.includeHidden === true
  const clean = (value = '') => String(value ?? '').replace(/\s+/g, ' ').trim()
  try {
    document.createDocumentFragment().querySelector(selector)
  } catch (error) {
    if (error?.name === 'SyntaxError') return { url: window.location.href, title: document.title || '', elements: [], selectorError: selector }
  }
  const match = options.match && typeof options.match === 'object' ? options.match : null
  const needle = String(match?.needle || '').toLowerCase()
  const readAttributes = (element) => {
    const attributes = {}
    for (const name of [
      'id',
      'type',
      'role',
      'aria-label',
      'aria-labelledby',
      'aria-disabled',
      'aria-checked',
      'data-testid',
      'data-test',
      'data-cy',
      'placeholder',
      'title',
      'alt',
    ]) {
      const value = element.getAttribute(name)
      if (value) attributes[name] = value
    }
    return attributes
  }
  const isHidden = (element) => {
    const rect = element.getBoundingClientRect()
    const style = window.getComputedStyle(element)
    return (
      element.hidden === true
      || element.getAttribute('aria-hidden') === 'true'
      || style.display === 'none'
      || style.visibility === 'hidden'
      // A styled upload button is often a file field at zero opacity over the drawn one.
      || (Number(style.opacity) === 0 && element.type !== 'file')
      || rect.width <= 0
      || rect.height <= 0
    )
  }
  const roleFor = (element) => {
    const explicitRole = element.getAttribute('role')
    if (explicitRole) return explicitRole
    const tag = element.tagName.toLowerCase()
    if (tag === 'a') return 'link'
    if (tag === 'button') return 'button'
    if (tag === 'select') return 'combobox'
    if (tag === 'textarea') return 'textbox'
    if (tag === 'input') {
      const type = String(element.getAttribute('type') || 'text').toLowerCase()
      if (type === 'checkbox') return 'checkbox'
      if (type === 'radio') return 'radio'
      if (type === 'button' || type === 'submit') return 'button'
      return 'textbox'
    }
    return 'generic'
  }
  // The words of a field's <label>, without what the fields inside it say.
  const labelFor = (element) => [...(element.labels || [])].map((label) => {
    const words = label.cloneNode(true)
    for (const field of words.querySelectorAll('input, select, textarea, button, script, style')) field.remove()
    return words.textContent
  }).join(' ').replace(/\s+/g, ' ').trim()
  const nameFor = (element) => {
    const labelledBy = element.getAttribute('aria-labelledby')
    if (labelledBy) {
      const name = labelledBy
        .split(/\s+/)
        .map((id) => element.getRootNode().getElementById?.(id))
        // An icon button often names itself first here, and has no text of its own.
        .map((source) => source?.getAttribute('aria-label')?.trim() || source?.textContent || '')
        .join(' ')
        .trim()
      if (name) return name
    }
    return clean(
      element.getAttribute('aria-label')
      || labelFor(element)
      || element.getAttribute('title')
      || element.getAttribute('alt')
      || (isSensitiveField(element) ? '' : element.innerText)
      || (isSensitiveField(element) ? '' : element.textContent)
      || '',
    )
  }
  const nthOfTypeSelectorFor = (element) => {
    // A path inside an open shadow root continues from its host. The descendant combinator between
    // segments lets the action CSS engine, which pierces open shadow roots, follow it.
    const segments = []
    let parts = []
    let current = element
    let steps = 0
    // Eight steps are enough on most pages; a deeper one goes on until the path fits this element alone,
    // and one in a shadow root still names its host, which may have twins.
    const shared = () => current.getRootNode().querySelectorAll(parts.join(' > ')).length > 1
    while (current && current.nodeType === 1 && current !== document.documentElement) {
      if (steps >= 8 && parts.length && !shared()) {
        const { host } = current.getRootNode()
        if (!host) break
        segments.unshift(parts.join(' > '))
        parts = []
        current = host
      }
      const tag = current.tagName.toLowerCase()
      const alike = [...(current.parentNode?.children || [])].filter((sibling) => sibling.tagName.toLowerCase() === tag)
      // The number is left out where the tag alone says which one it is.
      parts.unshift(alike.length > 1 ? `${tag}:nth-of-type(${alike.indexOf(current) + 1})` : tag)
      steps += 1
      if (current.parentElement) {
        current = current.parentElement
        continue
      }
      segments.unshift(parts.join(' > '))
      parts = []
      current = current.parentNode?.host || null
    }
    if (parts.length) segments.unshift(parts.join(' > '))
    return segments.join(' ')
  }
  // A list often gives every row's button the same label or test id. Such a value picks the first of them.
  const sharedAttributesFor = (element) => ['id', 'data-testid', 'data-test', 'data-cy', 'aria-label'].filter((name) => {
    const value = element.getAttribute(name)
    return Boolean(value) && element.getRootNode().querySelectorAll(`[${name}="${CSS.escape(value)}"]`).length > 1
  })
  // Many pages draw buttons as plain boxes: a click handler, or a hand cursor that starts at this
  // element. What sits inside a link, a button or a listed box belongs to that one.
  const clickables = new Set()
  const isClickableBox = (element) => {
    if (element === document.body || element === document.documentElement || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false
    if (element.parentElement?.closest('a[href], button, label, select, [role="button"], [role="link"]')) return false
    const handler = element.hasAttribute('onclick') || typeof element.onclick === 'function'
    if (!handler) {
      if (window.getComputedStyle(element).cursor !== 'pointer') return false
      const parent = element.parentElement || element.getRootNode().host
      if (parent && window.getComputedStyle(parent).cursor === 'pointer') return false
      for (let above = element.parentElement; above; above = above.parentElement) if (clickables.has(above)) return false
    }
    return !isHidden(element)
  }
  const rowFor = (element) => clean(element.closest('tr, li')?.innerText).slice(0, 120)
  // Consent banners and embedded widgets often live in open shadow roots; walk them in document order.
  const queryDeep = (root, out = []) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.matches(selector)) out.push(element)
      else if (!ownSelector && isClickableBox(element)) {
        clickables.add(element)
        out.push(element)
      }
      if (element.shadowRoot) queryDeep(element.shadowRoot, out)
    }
    return out
  }
  const textFor = (element) => (isSensitiveField(element) ? '' : clean(element.innerText || element.textContent || ''))
  // find_elements filters here, before the limit, so a match late in a long page is still found.
  const matchesQuery = (element) => {
    if (!needle) return true
    const [label, placeholder, title] = ['aria-label', 'placeholder', 'title'].map((name) => element.getAttribute(name))
    const fields = {
      text: [textFor(element)],
      role: [roleFor(element)],
      label: [nameFor(element), label],
      name: [nameFor(element)],
      placeholder: [placeholder],
      title: [title],
    }
    if (clickables.has(element) && !nameFor(element)) fields.text.push(rowFor(element))
    const haystack = fields[match.mode] || [...fields.text, roleFor(element), nameFor(element), label, placeholder, title, isSensitiveField(element) ? '' : element.value]
    return haystack.some((value) => String(value || '').toLowerCase().includes(needle))
  }
  // A note is about one element the user chose, whatever it is.
  const chosen = options.element || null
  const elements = (chosen ? [chosen] : queryDeep(document))
    .filter((element) => (includeHidden || !isHidden(element)) && matchesQuery(element))
    .slice(0, limit)
    .map((element, index) => {
      const rect = element.getBoundingClientRect()
      return {
        index,
        tag: element.tagName.toLowerCase(),
        role: roleFor(element),
        name: nameFor(element),
        group: ['checkbox', 'radio'].includes(roleFor(element)) ? clean(element.closest('fieldset')?.querySelector('legend')?.textContent)
          // A nameless icon is known by the row it stands in.
          : (clickables.has(element) && !nameFor(element) ? rowFor(element) : ''),
        clickable: clickables.has(element),
        required: element.required === true || element.getAttribute('aria-required') === 'true',
        text: textFor(element),
        inShadowRoot: element.getRootNode() !== document,
        value: isSensitiveField(element) ? '' : element.value,
        valueRedacted: isSensitiveField(element) && Boolean(element.value),
        placeholder: element.getAttribute('placeholder') || '',
        checked: element.checked === true || element.getAttribute('aria-checked') === 'true',
        disabled: element.disabled === true || element.getAttribute('aria-disabled') === 'true',
        hidden: isHidden(element),
        attributes: readAttributes(element),
        sharedAttributes: sharedAttributesFor(element),
        ...(chosen ? {
          className: clean(element.getAttribute('class')),
          // An icon without a name is known by its button, anything else by its row.
          row: (!nameFor(element) && nameFor(element.closest('a, button, [role="button"]') || element)) || rowFor(element),
        } : {}),
        boundingBox: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        },
        nthOfTypeSelector: nthOfTypeSelectorFor(element),
        shadowHostSelector: element.getRootNode() instanceof ShadowRoot ? nthOfTypeSelectorFor(element.getRootNode().host) : '',
      }
    })
  return {
    url: window.location.href,
    title: document.title || '',
    elements,
  }
}

export function buildDomAccessibilitySnapshot(boundRoot = null) {
  if (boundRoot && boundRoot.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
  const interactiveSelector = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    '[role]',
    '[aria-label]',
    '[aria-labelledby]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',')
  // Typed secrets must never leave the page. Same rule in both snapshot builders (they run in the page,
  // so they cannot share a closure).
  const isSensitiveField = (element) => {
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) return false
    const type = String(element.getAttribute('type') || '').toLowerCase()
    if (type === 'password') return true
    const autocomplete = String(element.getAttribute('autocomplete') || '').toLowerCase()
    if (/(^|\s)(current-password|new-password|one-time-code|cc-[a-z-]+)(\s|$)/.test(autocomplete)) return true
    const hint = [element.getAttribute('name'), element.id, element.getAttribute('aria-label'), element.getAttribute('placeholder')].join(' ').toLowerCase()
    return /pass(word|wd|code|phrase)?(?![a-z])|pwd|otp|one[-_ ]?time|cvv|cvc|card[-_ ]?(number|no|num)|secret|token|api[-_ ]?key|\bpin\b|\bssn\b/.test(hint)
  }
  const roleFor = (element) => {
    const explicitRole = element.getAttribute('role')
    if (explicitRole) return explicitRole
    const tag = element.tagName.toLowerCase()
    if (tag === 'a') return 'link'
    if (tag === 'button') return 'button'
    if (tag === 'select') return 'combobox'
    if (tag === 'textarea') return 'textbox'
    if (tag === 'input') {
      const type = String(element.getAttribute('type') || 'text').toLowerCase()
      if (type === 'checkbox') return 'checkbox'
      if (type === 'radio') return 'radio'
      if (type === 'button' || type === 'submit') return 'button'
      return 'textbox'
    }
    return 'generic'
  }
  // The words of a field's <label>, without what the fields inside it say.
  const labelFor = (element) => [...(element.labels || [])].map((label) => {
    const words = label.cloneNode(true)
    for (const field of words.querySelectorAll('input, select, textarea, button, script, style')) field.remove()
    return words.textContent
  }).join(' ').replace(/\s+/g, ' ').trim()
  const nameFor = (element) => {
    const labelledBy = element.getAttribute('aria-labelledby')
    if (labelledBy) {
      const name = labelledBy
        .split(/\s+/)
        .map((id) => element.getRootNode().getElementById?.(id))
        // An icon button often names itself first here, and has no text of its own.
        .map((source) => source?.getAttribute('aria-label')?.trim() || source?.textContent || '')
        .join(' ')
        .trim()
      if (name) return name
    }
    return (
      element.getAttribute('aria-label')
      || labelFor(element)
      || element.getAttribute('title')
      || element.getAttribute('alt')
      || (isSensitiveField(element) ? '' : element.innerText)
      || (isSensitiveField(element) ? '' : element.textContent)
      || ''
    ).replace(/\s+/g, ' ').trim()
  }
  const queryDeep = (root, out = []) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.matches(interactiveSelector)) out.push(element)
      if (element.shadowRoot) queryDeep(element.shadowRoot, out)
    }
    return out
  }
  const children = queryDeep(document)
    .slice(0, 200)
    .map((element) => ({
      role: roleFor(element),
      name: nameFor(element),
      value: isSensitiveField(element) ? '' : element.value,
      valueRedacted: isSensitiveField(element) && Boolean(element.value),
      disabled: element.disabled === true || element.getAttribute('aria-disabled') === 'true',
      checked: element.checked === true || element.getAttribute('aria-checked') === 'true',
    }))
  return {
    role: 'document',
    name: document.title || '',
    children,
  }
}
