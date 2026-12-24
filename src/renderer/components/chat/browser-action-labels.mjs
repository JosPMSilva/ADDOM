import { translateExecutionLabel } from './live-execution-stream-labels.mjs'

// A browser_action step is named by its action, and by its target when that has a name a reader knows:
// "Opened addom.app", "Clicked Sign in". The name comes from the result the browser tool writes, never
// from model prose. A page selector ("#hero", "[data-print]") is code, so it stays in the details. An action this
// table does not know keeps the generic "Used browser" label.
const FAMILIES = Object.freeze({
  open: { active: 'Opening', completed: 'Opened', failed: 'Failed to open', needsTarget: true },
  screenshot: { active: 'Taking screenshot', completed: 'Took screenshot', failed: 'Screenshot failed' },
  inspect: { active: 'Inspecting page', completed: 'Inspected page', failed: 'Page inspection failed' },
  read: { active: 'Reading page text', completed: 'Read page text', failed: 'Reading page text failed' },
  find: { active: 'Looking for', completed: 'Looked for', failed: 'Page search failed', plain: { active: 'Looking for elements on the page', completed: 'Looked for elements on the page' } },
  upload: { active: 'Attaching', completed: 'Attached', failed: 'Failed to attach', needsTarget: true },
  click: { active: 'Clicking', completed: 'Clicked', failed: 'Click failed', plain: { active: 'Clicking on the page', completed: 'Clicked on the page' } },
  type: { active: 'Typing in', completed: 'Typed in', failed: 'Typing failed', plain: { active: 'Typing in a field', completed: 'Typed in a field' } },
  fill: { active: 'Filling in the form', completed: 'Filled in the form', failed: 'Filling in the form failed' },
  select: { active: 'Choosing from', completed: 'Chose from', failed: 'Choice failed', plain: { active: 'Choosing an option', completed: 'Chose an option' } },
  interact: { active: 'Interacting with page', completed: 'Interacted with page', failed: 'Page interaction failed' },
  download: { active: 'Answering a download', completed: 'Answered a download', failed: 'Download failed' },
  script: { active: 'Running page script', completed: 'Ran page script', failed: 'Page script failed' },
  tabs: { active: 'Working with tabs', completed: 'Worked with tabs', failed: 'Tab action failed' },
  conditions: { active: 'Setting test conditions', completed: 'Set test conditions', failed: 'Setting test conditions failed' },
  viewport: { active: 'Setting page size', completed: 'Set page size', failed: 'Setting page size failed' },
})

const FAMILY_BY_ACTION = Object.freeze({
  navigate: 'open', open_file: 'open', new_tab: 'open',
  screenshot: 'screenshot',
  inspect: 'inspect', find_elements: 'find', list_options: 'inspect', accessibility_tree: 'inspect',
  get_page_info: 'inspect', read_text: 'read', console_messages: 'inspect', network_errors: 'inspect',
  click: 'click',
  type: 'type', fill_form: 'fill',
  double_click: 'click', right_click: 'click',
  drag: 'interact', answer_dialog: 'interact', answer_download: 'download',
  hover: 'interact', press: 'interact', select_option: 'select', scroll: 'interact', wait_for: 'interact', upload_file: 'upload',
  execute_js: 'script',
  list_tabs: 'tabs', switch_tab: 'tabs', close_tab: 'tabs',
  set_viewport: 'viewport', emulate: 'conditions',
})

const ACTIVE_STATES = new Set(['queued', 'active', 'running', 'pending'])
const FAILED_STATES = new Set(['failed', 'error'])
const SUCCESS_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const TARGET_LIMIT = 40
const NAME_LIMIT = 60

function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

function truncate(value, max = TARGET_LIMIT) {
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`
}

function basename(value) {
  const parts = clean(value).replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.at(-1) || ''
}

function parseUrl(text) {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

// The page's host, so a long URL reads as the site it opens; a file URL reads as its file name.
// Only the host or file name ever shows: credentials, paths and query tokens stay out, and an
// address that is neither web nor file (data:, javascript:, unparseable) shows no target at all.
function pageTarget(value) {
  const text = clean(value)
  if (!text) return ''
  const url = parseUrl(text) || parseUrl(`https://${text}`)
  if (!url) return ''
  if (url.protocol === 'file:') {
    let pathname = url.pathname
    try { pathname = decodeURIComponent(pathname) } catch { /* a malformed escape keeps the raw path */ }
    return truncate(basename(pathname))
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
  return truncate(url.host.replace(/^www\./i, ''))
}

const ELEMENT_LINE = /^(?:Target tab \d+\.\n)?(?:Clicked|Double-clicked|Right-clicked|Typed \d+ characters into|Selected option with .* in) [a-z][a-z0-9-]{0,39} ("(?:[^"\\]|\\.)*")/

/** The element's own name on the page, from the first line the browser tool wrote about the step. */
function elementName(result) {
  const quoted = ELEMENT_LINE.exec(String(result || ''))?.[1]
  if (!quoted) return ''
  try { return truncate(clean(JSON.parse(quoted)), NAME_LIMIT) } catch { return '' }
}

// What a search looked for, when it is words a reader knows and not a page selector.
function searchedText(args) {
  const text = clean(args.query) || clean(args.query_preview)
  return clean(args.mode).toLowerCase() === 'selector' || /[#[\]<>=]/.test(text) ? '' : truncate(text)
}

function readArgs(toolInput) {
  const input = toolInput && typeof toolInput === 'object' && !Array.isArray(toolInput) ? toolInput : null
  return input?.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : input
}

/** The selector a step was given, for its details. */
export function browserActionSelector(toolInput) {
  const args = readArgs(toolInput)
  return clean(args?.selector) || (clean(args?.mode).toLowerCase() === 'selector' ? clean(args?.query) : '')
}

/** How many fields a fill_form step filled in, when that is not all of them. */
export function partlyFilled(toolInput, result) {
  if (clean(readArgs(toolInput)?.action).toLowerCase() !== 'fill_form') return null
  const [, done, total] = /(?:^|\n)Filled in (\d+) of (\d+) fields/.exec(String(result || '')) || []
  return Number(done) < Number(total) ? { done, total } : null
}

/** Whether a fill_form step reports boxes that changed without being asked for. */
export function changedUnasked(toolInput, result) {
  return clean(readArgs(toolInput)?.action).toLowerCase() === 'fill_form'
    && /^(Also changed, though not asked for: |The form now has \d+ boxes instead of )/m.test(String(result || ''))
}

function readTarget(action, args, result) {
  switch (action) {
    case 'navigate': case 'new_tab': return pageTarget(args.url)
    case 'open_file': return truncate(basename(args.path))
    case 'upload_file': return truncate(basename(args.path), NAME_LIMIT)
    case 'find_elements': return searchedText(args)
    case 'set_viewport': {
      const preset = clean(args.preset)
      if (preset) return preset
      const width = Number(args.width), height = Number(args.height)
      return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? `${width}×${height}` : ''
    }
    // A click on a map or drawing has a point instead of an element.
    case 'click': case 'double_click': case 'right_click':
      return elementName(result) || (Number.isFinite(args.x) && Number.isFinite(args.y) ? `(${Math.round(args.x)}, ${Math.round(args.y)})` : '')
    case 'type': case 'select_option': return elementName(result)
    default: return ''
  }
}

/**
 * Label parts for one browser_action step, or null when the generic label should stay: an unknown
 * action, a step with no arguments, a stopped step, or an action that reads wrongly without the
 * target it needs ("Clicked" alone).
 */
export function resolveBrowserActionLabelParts({ toolInput = null, state = '', result = '' } = {}) {
  const args = readArgs(toolInput)
  const action = clean(args?.action).toLowerCase()
  const familyName = Object.hasOwn(FAMILY_BY_ACTION, action) && FAMILY_BY_ACTION[action]
  if (!familyName) return null
  const normalizedState = clean(state).toLowerCase()
  const stateKey = ACTIVE_STATES.has(normalizedState) ? 'active'
    : FAILED_STATES.has(normalizedState) ? 'failed'
      : SUCCESS_STATES.has(normalizedState) ? 'completed' : ''
  if (!stateKey) return null
  const partial = stateKey === 'completed' ? partlyFilled(toolInput, result) : null
  if (partial) {
    const label = translateExecutionLabel('toolLabels.browserActions.fill.partial', `Filled in ${partial.done} of ${partial.total} fields`, partial)
    return { label, verb: label, identity: '' }
  }
  const family = FAMILIES[familyName]
  const identity = readTarget(action, args, result)
  if (family.needsTarget && !identity) return null
  if (!identity && family.plain && stateKey !== 'failed') {
    const label = translateExecutionLabel(`toolLabels.browserActions.${familyName}.plain.${stateKey}`, family.plain[stateKey])
    return { label, verb: label, identity: '' }
  }
  const verb = translateExecutionLabel(`toolLabels.browserActions.${familyName}.${stateKey}`, family[stateKey])
  // A failure is a whole phrase ("Page inspection failed"), so its target follows a separator.
  const lead = stateKey === 'failed' && !family.needsTarget && identity ? `${verb} ·` : verb
  return { label: identity ? `${lead} ${identity}` : verb, verb: lead, identity }
}
