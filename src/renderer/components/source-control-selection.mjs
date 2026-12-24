// Files picked in the Git panel to move together: staged files are unstaged, changed and new files are staged.

export const EMPTY_SELECTION = Object.freeze({ side: '', keys: Object.freeze([]), anchor: '' })

export function entrySelectionKey(entry) {
  return String(entry?.key || entry?.projectRelativePath || entry?.previousProjectRelativePath || '')
}

const sideOf = (section) => (section === 'staged' ? 'staged' : 'unstaged')

/** The files that can be picked together, in the order the panel lists them. */
function sideEntries(side, grouped = {}) {
  return side === 'staged' ? grouped.staged || [] : [...(grouped.unstaged || []), ...(grouped.untracked || [])]
}

/** Ctrl+click adds or removes one file; Shift+click picks from the last one clicked to this one. */
export function selectEntry(selection, { section, groupedEntries = {}, entry, range = false }) {
  const key = entrySelectionKey(entry)
  if (!key || section === 'conflicted') return selection
  const side = sideOf(section)
  const same = selection.side === side
  const keys = same ? selection.keys : []
  if (range) {
    const order = sideEntries(side, groupedEntries).map(entrySelectionKey)
    const to = order.indexOf(key)
    const from = same && order.includes(selection.anchor) ? order.indexOf(selection.anchor) : to
    return { side, keys: order.slice(Math.min(from, to), Math.max(from, to) + 1), anchor: order[from] }
  }
  const next = keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key]
  return next.length ? { side, keys: next, anchor: key } : EMPTY_SELECTION
}

/** The picked files still listed: one that was staged, committed or filtered out is no longer picked. */
export function selectedEntries(selection, groupedEntries = {}) {
  if (!selection.keys.length) return []
  return sideEntries(selection.side, groupedEntries).filter((entry) => selection.keys.includes(entrySelectionKey(entry)))
}
