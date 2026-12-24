// Right-click menu for an editor tab, and the closed-tab history behind "Reopen closed tab".
// A '-' entry is a separator.
export const EDITOR_TAB_MENU_SEPARATOR = '-'
export const CLOSED_TAB_HISTORY_LIMIT = 20

const CLOSE_ACTIONS = new Set(['close', 'close_others', 'close_right', 'close_saved', 'close_all'])

export function isEditorTabCloseAction(action = '') {
  return CLOSE_ACTIONS.has(String(action || ''))
}

export function buildEditorTabMenuItems(tabs = [], tabId = '', { canReopen = false, canOpenOtherGroup = true } = {}) {
  const list = Array.isArray(tabs) ? tabs : []
  const index = list.findIndex((tab) => tab?.id === tabId)
  if (index < 0) return []
  const tab = list[index]
  const hasPath = Boolean(String(tab?.filePath || '').trim())
  return [
    ...(canOpenOtherGroup ? [{ id: 'open_other_group' }, EDITOR_TAB_MENU_SEPARATOR] : []),
    { id: 'close' },
    { id: 'close_others', disabled: list.length < 2 },
    { id: 'close_right', disabled: index >= list.length - 1 },
    { id: 'close_saved', disabled: !list.some((entry) => !entry?.dirty) },
    { id: 'close_all' },
    EDITOR_TAB_MENU_SEPARATOR,
    { id: 'copy_path', disabled: !hasPath },
    { id: 'copy_relative_path', disabled: !hasPath },
    { id: 'reveal', disabled: !hasPath },
    EDITOR_TAB_MENU_SEPARATOR,
    { id: 'reopen_closed', disabled: !canReopen },
  ]
}

// Tabs a close action applies to, left to right.
export function editorTabIdsToClose(tabs = [], tabId = '', action = '') {
  const list = Array.isArray(tabs) ? tabs.filter((tab) => tab?.id) : []
  const index = list.findIndex((tab) => tab.id === tabId)
  if (index < 0 && action !== 'close_all' && action !== 'close_saved') return []
  switch (action) {
    case 'close': return [tabId]
    case 'close_others': return list.filter((tab) => tab.id !== tabId).map((tab) => tab.id)
    case 'close_right': return list.slice(index + 1).map((tab) => tab.id)
    case 'close_saved': return list.filter((tab) => !tab.dirty).map((tab) => tab.id)
    case 'close_all': return list.map((tab) => tab.id)
    default: return []
  }
}

// Read-only views (diffs, snapshots) are not files to reopen.
export function shouldRememberClosedTab(tab = null) {
  return Boolean(tab && !tab.readOnly && String(tab.filePath || '').trim())
}

export function pushClosedTabPath(history = [], filePath = '', limit = CLOSED_TAB_HISTORY_LIMIT) {
  const path = String(filePath || '').trim()
  const list = Array.isArray(history) ? history : []
  if (!path) return list
  return [...list.filter((entry) => entry !== path), path].slice(-Math.max(1, limit))
}

// Most recently closed path that is not open now, and the history without it.
export function takeClosedTabPath(history = [], openPaths = []) {
  const list = Array.isArray(history) ? [...history] : []
  const open = new Set((Array.isArray(openPaths) ? openPaths : []).map((value) => String(value || '')))
  while (list.length > 0) {
    const path = list.pop()
    if (!open.has(path)) return { path, history: list }
  }
  return { path: '', history: list }
}

export const EDITOR_TAB_MENU_ICONS = Object.freeze({
  open_other_group: 'square-split-horizontal',
  close: 'x',
  close_others: 'x-square',
  close_right: 'arrow-line-right',
  close_saved: 'check-square',
  close_all: 'stack',
  copy_path: 'copy',
  copy_relative_path: 'path',
  reveal: 'folder-open',
  reopen_closed: 'arrow-counter-clockwise',
})
