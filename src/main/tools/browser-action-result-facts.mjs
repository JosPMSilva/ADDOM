const line = (value, limit) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export function normalizeBrowserPageIdentity(value) {
  if (typeof value?.url !== 'string' || !value.url.trim()) return null
  return { url: line(value.url, 2048), title: line(value.title, 240) }
}

export function formatBrowserPageIdentity(value, heading = 'Page now') {
  const page = normalizeBrowserPageIdentity(value)
  return page ? `${heading}: ${page.url} | ${page.title || '(untitled)'}` : `${heading}: page identity unavailable.`
}

export async function readPageIdentity(page) {
  try {
    // Read both fields in one document evaluation; separate URL/title reads can mix navigations.
    return normalizeBrowserPageIdentity(await page.evaluate(() => {
      const clip = (value, limit) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim()
        return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
      }
      return { url: clip(location.href, 2048), title: clip(document.title, 240) }
    }))
  } catch { return null }
}

export const PRESS_EFFECT_UNSEEN = 'ADDOM cannot see what else this key did. Read the page or take a screenshot before saying it had an effect.'

// The role and name only: the rest of the snapshot can hold what the user typed into the field.
async function readFocus(page) {
  try {
    const focused = page.locator(':focus')
    if (!await focused.count()) return 'Nothing on the page has focus now.'
    const [, role = '', name = ''] = (await focused.first().ariaSnapshot({ timeout: 1000 })).match(/^- '?([a-z][a-z0-9-]*)(?: "((?:[^"\\]|\\.)*)")?/) || []
    if (role === 'text') return 'Focus now: an element without a role.'
    return role ? `Focus now: ${role}${name ? ` ${JSON.stringify(line(name.replace(/\\(.)/g, '$1'), 80))}` : ' without a name'}` : ''
  } catch { return '' }
}

export async function formatBrowserElementActionResult({ action, input = {}, element, page, closed = false }) {
  const name = typeof element?.name === 'string' ? [...element.name.replace(/\s+/g, ' ').trim()] : []
  const target = name.length && typeof element.role === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(element.role)
    ? `${element.role} ${JSON.stringify(name.length > 80 ? `${name.slice(0, 79).join('')}…` : name.join(''))}` : ''
  const selector = line(input.selector, 400)
  let result
  if (action === 'click') result = target ? `Clicked ${target}` : `Clicked element: ${selector}`
  else if (action === 'press') result = `Pressed ${JSON.stringify(line(input.key, 32))}${target ? ` in ${target}` : selector ? ` in element: ${selector}` : ' on the focused element'}`
  else if (action === 'type') result = `Typed ${String(input.text ?? '').length} characters into${target ? ` ${target}` : `: ${selector}`}`
  else {
    const kind = input.value !== undefined ? 'value' : 'label'
    result = `Selected option with ${kind} ${JSON.stringify(line(input[kind], 200))} in${target ? ` ${target}` : `: ${selector}`}`
  }
  if (closed) return `${result}. The page closed.`
  const facts = `${result}\n${formatBrowserPageIdentity(await readPageIdentity(page))}`
  // A key's effect (zoom, a shortcut, a menu) does not show in the result, only where focus is, so the model must not
  // assume one: it checks the page first.
  if (action !== 'press') return facts
  const focus = await readFocus(page)
  return [facts, ...(focus ? [focus] : []), PRESS_EFFECT_UNSEEN].join('\n')
}
