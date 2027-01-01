const ELEMENT_ACTIONS = new Set(['click', 'double_click', 'right_click', 'drag', 'type', 'select_option', 'hover'])
const MAX_FILL_FIELDS = 50
const POINT_ACTIONS = new Set(['click', 'double_click', 'right_click', 'drag'])

/** The point an input names (x and y, or to_x and to_y), or null; a selector wins over a point. */
export function browserPoint(input = {}, prefix = '') {
  if (String(input?.[`${prefix}selector`] || '').trim()) return null
  const [x, y] = [input?.[`${prefix}x`], input?.[`${prefix}y`]]
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

// The inputs each action's handler needs, checked before approval so a missing input neither
// reaches the page nor reads as a policy block. A field given as an empty string counts as
// missing, except type's text, where "" deliberately clears the field, and select_option's value
// or label, where "" names an option.
const REQUIRED_BROWSER_INPUTS = {
  navigate: ['url'], wait_for: ['selector'], upload_file: ['path'], open_file: ['path'],
  execute_js: ['code'], switch_tab: ['tab'], press: ['key'],
}

function hasInput(input, key) {
  const value = input[key]
  return value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== '')
}

// An input mistake found while preparing a browser action: the call did not run and can be retried
// with the named argument fixed. The code keeps it apart from a failed safety analysis.
export function browserInputError(message) {
  return Object.assign(new Error(message), { code: 'browser_invalid_input' })
}

// navigate opens web addresses only. A file:// address or one without its scheme (localhost:3000
// reads as the scheme "localhost:") is the model's to fix, so it says what to send instead.
function navigateUrlError(rawUrl) {
  const value = String(rawUrl ?? '').trim()
  if (!value || value === 'about:blank') return ''
  let protocol = ''
  try { protocol = new URL(value).protocol } catch { /* no scheme or not an address */ }
  if (protocol === 'http:' || protocol === 'https:') return ''
  if (protocol === 'file:') {
    return 'url must be an http or https address, not a file:// path. Open a project file with open_file and its path; files outside the project do not open in the browser'
  }
  return 'url must be a full http or https address, like https://example.com or http://localhost:3000'
}

const CLIPBOARD_KEYS = new Set(['c', 'v', 'x'])
const CONTROL_MODIFIERS = new Set(['control', 'controlormeta', 'meta', 'ctrl', 'cmd', 'command'])

// Copy, cut and paste reach the host clipboard in a visible browser (Control+V pastes it): Control/Meta with C, V or X (KeyV too, any other modifiers), and the Insert/Delete forms.
function isClipboardShortcut(key) {
  const parts = String(key ?? '').split('+').map((part) => part.trim().toLowerCase()).filter(Boolean)
  if (parts.length < 2) return false
  const last = parts.at(-1).replace(/^key(?=[a-z]$)/, '')
  const modifiers = new Set(parts.slice(0, -1))
  if (CLIPBOARD_KEYS.has(last) && [...modifiers].some((modifier) => CONTROL_MODIFIERS.has(modifier))) return true
  if (last === 'insert') return modifiers.has('shift') || [...modifiers].some((modifier) => CONTROL_MODIFIERS.has(modifier))
  return last === 'delete' && modifiers.has('shift')
}

export const selectorRequired = (action) => `selector is required for the ${action} action; use inspect or find_elements to obtain it (query does not select the action target)`

export function browserActionInputError(input = {}) {
  const action = String(input.action || '').trim().toLowerCase()
  if (POINT_ACTIONS.has(action) && !hasInput(input, 'selector') && !browserPoint(input)) {
    return `selector, or x and y, is required for the ${action} action; use inspect or find_elements to obtain a selector (query does not select the action target)`
  }
  if (action === 'drag' && !hasInput(input, 'to_selector') && !browserPoint(input, 'to_')) {
    return 'to_selector, or to_x and to_y, is required for the drag action: where to let go'
  }
  // type is checked against its tab later: in a PDF it types at the cursor, without a selector.
  if (ELEMENT_ACTIONS.has(action) && !POINT_ACTIONS.has(action) && action !== 'type' && !hasInput(input, 'selector')) {
    return selectorRequired(action)
  }
  if (action === 'type' && (input.text === undefined || input.text === null)) {
    return 'text is required for the type action; it replaces the field contents, and an explicit empty string clears the field'
  }
  // An explicit "" is a real choice here: <option value=""> is selectable, as the handler allows.
  const given = key => input[key] !== undefined && input[key] !== null
  if (action === 'select_option' && !given('value') && !given('label')) {
    return 'value or label is required for the select_option action; list_options shows both'
  }
  // The recorded key fits the action evidence (32 characters), so a longer combination never reaches the page.
  if (action === 'press' && typeof input.key === 'string' && input.key.trim().length > 32) {
    return 'key is too long for the press action; give one key or combination of at most 32 characters, like "ControlOrMeta+Shift+K"'
  }
  if (action === 'press' && isClipboardShortcut(input.key)) {
    return 'press does not send copy, cut or paste shortcuts: in the browser panel they read or replace the user\'s clipboard. Use type to enter text'
  }
  if (action === 'navigate') {
    const urlError = navigateUrlError(input.url)
    if (urlError) return urlError
  }
  if (action === 'find_elements' && !['query', 'text', 'selector'].some(key => hasInput(input, key))) {
    return 'query is required for the find_elements action'
  }
  if (action === 'list_options' && !hasInput(input, 'selector') && !hasInput(input, 'element_index')) {
    return 'selector or element_index is required for the list_options action'
  }
  if (action === 'fill_form') {
    const { fields } = input
    if (!Array.isArray(fields) || !fields.length) return 'fields is required for the fill_form action: a list of fields, each with a selector, or x and y in a PDF, and its text'
    if (fields.length > MAX_FILL_FIELDS) return `fill_form takes at most ${MAX_FILL_FIELDS} fields at once`
    const wrong = fields.findIndex(field => !hasInput(field || {}, 'selector') && !browserPoint(field || {}))
    if (wrong >= 0) return `field ${wrong + 1} needs a selector, or x and y in a PDF`
  }
  const missing = (REQUIRED_BROWSER_INPUTS[action] || []).filter(key => !hasInput(input, key))
  return missing.length ? `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required for the ${action} action` : ''
}

function quotedSelector(selector) {
  const shown = [...String(selector || '').replace(/\s+/g, ' ').trim()]
  return JSON.stringify(shown.length > 200 ? `${shown.slice(0, 199).join('')}…` : shown.join(''))
}

// A selector that matches nothing in its requested state is a fact, not a policy failure; the
// library's wait message and call log (with terminal colour codes) never reach it.
export function browserElementLookupError(error, selector, timeoutMs) {
  if (error?.name !== 'TimeoutError' && error?.code !== 'browser_element_not_found') return error
  return Object.assign(new Error(`No element matched selector ${quotedSelector(selector)} within ${Math.round(timeoutMs / 1000)} s; nothing was done. `
    + 'Inspect the page or use find_elements to get a current selector.'), { code: 'browser_element_not_found' })
}

/** The lookup error, saying so when the selector does match but what it matches is hidden. */
export async function explainElementLookup(error, scope, selector, timeoutMs) {
  const missing = browserElementLookupError(error, selector, timeoutMs)
  if (missing.code !== 'browser_element_not_found') return missing
  const seen = []
  let size = ''
  try {
    for (const element of await scope.$$(selector)) {
      try {
        const state = await element.evaluate((node) => {
          const box = node.getBoundingClientRect()
          return { visible: box.width > 0 && box.height > 0 && node.checkVisibility({ visibilityProperty: true }), width: innerWidth, height: innerHeight }
        })
        seen.push(state.visible === true)
        size = `${state.width}x${state.height}`
      } finally { await element.dispose() }
    }
  } catch {
    return missing // The page went away meanwhile: the plain answer is all there is.
  }
  // A visible first match appeared after the wait, so nothing here explains the miss.
  if (!seen.length || seen[0]) return missing
  missing.message = `Selector ${quotedSelector(selector)} matches ${seen.length === 1 ? 'an element that is' : `${seen.length} elements, and the first is`} hidden at the current page size, ${size}; nothing was done. `
    + (seen.includes(true) ? 'Use a selector for the visible one.' : 'Open whatever contains it, use the control this size shows instead, or change the size with set_viewport.')
  missing.elementHidden = true
  return missing
}

// A role hint only guards against a generic parent's snapshot starting with a named child.
// The reported role AND accessible name come from Playwright's computed ARIA snapshot.
function elementRoleHints(node) {
  const explicit = (node.getAttribute('role') || '').trim().split(/\s+/).filter(Boolean)
  if (explicit.length) return explicit.filter(role => !['none', 'presentation', 'generic'].includes(role))
  const tag = node.tagName.toLowerCase()
  if (tag === 'a') return node.getAttribute('href') !== null ? ['link'] : []
  if (tag === 'select') return [node.multiple || Number(node.size) > 1 ? 'listbox' : 'combobox']
  if (tag === 'input') {
    const type = (node.getAttribute('type') || 'text').toLowerCase()
    if (['button', 'submit', 'reset', 'image'].includes(type)) return ['button']
    return ({ checkbox: ['checkbox'], radio: ['radio'], range: ['slider'], number: ['spinbutton'],
      search: ['searchbox', 'combobox'], text: ['textbox', 'combobox'], email: ['textbox', 'combobox'],
      tel: ['textbox', 'combobox'], url: ['textbox', 'combobox'], date: ['textbox'], time: ['textbox'],
      'datetime-local': ['textbox'], month: ['textbox'], week: ['textbox'], color: ['textbox'] })[type] || []
  }
  return ({ button: ['button'], textarea: ['textbox'], summary: ['button'], option: ['option'], img: ['img'] })[tag] || []
}

function snapshotElement(snapshot, roles) {
  if (typeof snapshot !== 'string' || snapshot.length > 16_384) return null
  let line = snapshot.split('\n', 1)[0]
  if (!line.startsWith('- ')) return null
  line = line.slice(2)
  // Playwright quotes YAML keys containing punctuation with single quotes; names use JSON.
  if (line.startsWith("'")) {
    const key = /^'((?:[^']|'')*)'(?:\s*:|\s*$)/.exec(line)
    if (!key) return null
    line = key[1].replaceAll("''", "'")
  }
  const key = /^([a-z][a-z0-9-]*)\s+("(?:[^"\\]|\\.)*")(?=\s|:|$)/.exec(line)
  if (!key || !roles.includes(key[1])) return null
  try {
    const name = JSON.parse(key[2]).replace(/\s+/g, ' ').trim()
    const characters = [...name]
    return name ? { role: key[1], name: characters.length > 80 ? `${characters.slice(0, 79).join('')}…` : name } : null
  } catch { return null }
}

// Runs in the page: which form a field belongs to, or null when acting on it is not filling one in.
// Attributes are read directly, since a field named "action" or "id" hides the form's own property.
function formOfField(node, action) {
  let field = node
  if (action === 'click' && !node.closest('a, button')) field = node.closest('label')?.control || node
  const tag = field.tagName.toLowerCase()
  const type = tag === 'input' ? (field.getAttribute('type') || 'text').toLowerCase() : ''
  // A click fills in a box or an option; in a text field it only places the cursor.
  const fills = tag === 'input' ? !['button', 'submit', 'reset', 'image', 'file', 'hidden'].includes(type)
    : ['textarea', 'select'].includes(tag) || (action === 'type' && field.isContentEditable === true)
  if (!fills) return null
  // A password, a one-time code or a payment card is asked for on its own every time.
  const purpose = (field.getAttribute('autocomplete') || '').toLowerCase()
  if (type === 'password' || /password|one-time-code|(?:^|\s)cc-/.test(purpose)) return null
  // A rich text box has no form property of its own.
  const form = field.form || field.closest('form')
  const place = location.origin + location.pathname
  if (!form) return JSON.stringify([place])
  return JSON.stringify([place, [...document.forms].indexOf(form), form.getAttribute('id') || '',
    new URL(form.getAttribute('action') || '', document.baseURI).href])
}

const FORM_FILL_ACTIONS = new Set(['type', 'select_option', 'click'])

/** The form an action fills in, as an opaque key, or '' when it is not a plain form field. */
export async function describeBrowserFormField(element, action) {
  if (!element || !FORM_FILL_ACTIONS.has(action)) return ''
  const form = await element.evaluate(formOfField, action).catch(() => null)
  return typeof form === 'string' ? form : ''
}

export async function describeBrowserApprovalElement(page, element, selector, timeoutMs) {
  const roles = await element.evaluate(elementRoleHints)
  if (!roles.length || typeof page.locator !== 'function') return null
  const locator = page.locator(selector).first()
  if (typeof locator.ariaSnapshot !== 'function') return null
  const assertSameElement = async () => {
    const current = await locator.elementHandle({ timeout: timeoutMs })
    try {
      if (!current || !await element.evaluate((node, candidate) => node === candidate, current)) {
        throw new Error('Browser element changed while preparing approval. Request a new approval.')
      }
    } finally { await current?.dispose().catch(() => {}) }
  }
  await assertSameElement()
  let snapshot = null
  try { snapshot = await locator.ariaSnapshot({ timeout: timeoutMs }) } catch { /* Selector fallback when AX data is unavailable. */ }
  await assertSameElement()
  return snapshotElement(snapshot, roles)
}
