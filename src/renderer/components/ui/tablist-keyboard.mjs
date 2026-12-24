// Keyboard and wiring rules shared by the app's tab lists, after the WAI-ARIA APG Tabs pattern:
// only the active tab is a Tab stop; Left/Right move to the previous or next tab, wrapping;
// Home/End jump to the first or last tab. Each tab names the panel it controls and each panel
// is labelled by its tab.

/** Index of the tab to move to for a key, or -1 when the key does not move between tabs. */
export function resolveTabListIndex(key = '', currentIndex = 0, count = 0) {
  if (count <= 0) return -1
  const last = count - 1
  const index = Math.min(Math.max(0, currentIndex), last)
  switch (key) {
    case 'ArrowRight': return index === last ? 0 : index + 1
    case 'ArrowLeft': return index === 0 ? last : index - 1
    case 'Home': return 0
    case 'End': return last
    default: return -1
  }
}

/**
 * Matching element ids for a tab and its panel. `key` may hold any characters; each one an id
 * should not carry is spelled as its code, so different keys never share an id.
 */
export function tabPanelIds(prefix = 'tab', key = '') {
  const safe = `${prefix}-${String(key).replace(/[^A-Za-z0-9-]/g, (char) => `_${char.codePointAt(0).toString(16)}_`)}`
  return { tabId: `${safe}-tab`, panelId: `${safe}-panel` }
}
