// Which side panel tabs fit in a header. The rest go behind a "+N" button.

// The tab row's gap (gap-1) and the "+N" button with its gap: fixed in ChatCompanionAreaHeader.
export const TAB_GAP = 4
export const OVERFLOW_BUTTON_WIDTH = 32
// A tab is at most max-w-40; a long label (a plan title) may shrink to min-w-20.
export const TAB_MAX_WIDTH = 160
export const LONG_TAB_MIN_WIDTH = 80
// Longer than any panel name (Commands, Terminal, Changes…), so only free-text labels such as plan titles shrink.
export const LONG_TAB_LABEL = 16
// A tab grows by its close button (14 px, -4 px + 6 px margins) while hovered.
export const HOVER_CLOSE_WIDTH = 16

// The hidden tabs' menu shows each panel with the icon of its toggle in the chat header.
const VIEW_ICONS = {
  git: 'git-branch', agents: 'tabler:users-group', jobs: 'lucide:layout-grid', document: 'list-checks',
  preview: 'tabler:world', changes: 'plus-minus', notes: 'note', terminal: 'terminal-window',
}
export const companionViewIcon = (view) => VIEW_ICONS[view?.type] || 'dots-three'

/** A tab's smallest width, from its natural width: a long label may shrink, a panel name does not. */
export function smallestTabWidth(naturalWidth, label = '') {
  const width = Math.min(TAB_MAX_WIDTH, Math.max(0, Number(naturalWidth) || 0))
  return String(label || '').length > LONG_TAB_LABEL ? Math.min(width, LONG_TAB_MIN_WIDTH) : width
}

/** A position among the shown tabs, as the position in the whole list the reorder reducers take. */
export function listIndexOfShownSlot(shownListIndexes = [], slot = 0) {
  if (slot < shownListIndexes.length) return shownListIndexes[slot]
  return shownListIndexes.length ? shownListIndexes.at(-1) + 1 : 0
}

/**
 * `widths` are the tabs' widths in list order, each at the smallest size it may take.
 * Returns the list indexes to show, in list order. Every tab shows when all fit. Otherwise the
 * selected tab always shows, and the others fill in list order while room is left beside the button.
 */
export function visibleTabIndexes({ widths = [], available = 0, selectedIndex = -1 } = {}) {
  const all = widths.map((_, index) => index)
  const total = (list) => list.reduce((sum, index) => sum + widths[index], 0) + Math.max(0, list.length - 1) * TAB_GAP
  if (!widths.length || !(available > 0) || total(all) <= available) return all
  const selected = selectedIndex >= 0 && selectedIndex < widths.length ? selectedIndex : 0
  const shown = new Set([selected])
  let used = widths[selected] + OVERFLOW_BUTTON_WIDTH
  for (const index of all) {
    if (index === selected) continue
    if (used + TAB_GAP + widths[index] > available) break
    shown.add(index)
    used += TAB_GAP + widths[index]
  }
  return all.filter((index) => shown.has(index))
}

// Splits the tabs into the shown row and the ones behind "+N". shownKeys is null when all fit;
// a tab just selected from the menu shows at once, before the row is measured again.
export function splitShownTabs(views = [], shownKeys = null, currentKey = '') {
  if (shownKeys === null) return { shownViews: views, hiddenViews: [] }
  const shownSet = new Set(shownKeys.split('\n'))
  const shownViews = views.filter((view) => shownSet.has(view.key) || view.key === currentKey)
  return { shownViews, hiddenViews: views.filter((view) => !shownViews.includes(view)) }
}

// An open "+N" menu closes for good once nothing is hidden, so a later overflow never reopens it.
export const overflowMenuAfterFit = (menu, hiddenCount) => (hiddenCount > 0 ? menu : null)
