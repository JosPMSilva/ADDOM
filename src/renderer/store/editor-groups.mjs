// Two editor groups side by side at most: "main" (left) and "side" (right). A group lists tab ids
// in its own order; one open tab may show in both groups, sharing its buffer. `activeTab` is
// always the focused group's active tab, so everything that follows the current file (outline,
// commands, save) follows the focused group.
export const EDITOR_GROUP_MAIN = 'main'
export const EDITOR_GROUP_SIDE = 'side'

export function otherEditorGroup(group) {
  return group === EDITOR_GROUP_SIDE ? EDITOR_GROUP_MAIN : EDITOR_GROUP_SIDE
}

export function createInitialEditorGroups() {
  return {
    groupTabs: { main: [], side: [] },
    groupActive: { main: null, side: null },
    focusedGroup: EDITOR_GROUP_MAIN,
  }
}

/**
 * What the panel shows for each group: its tabs in its own order, the tab it shows, and whether it
 * has focus. The right group appears only while it holds a tab.
 */
export function buildEditorGroupViews({ tabs = [], groupTabs, groupActive, focusedGroup, getTabSnapshot } = {}) {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]))
  return [EDITOR_GROUP_MAIN, EDITOR_GROUP_SIDE]
    .map((key) => {
      const shownId = groupActive?.[key] ?? null
      const shownBase = shownId ? (byId.get(shownId) ?? null) : null
      return {
        key,
        tabs: (groupTabs?.[key] || []).map((id) => byId.get(id)).filter(Boolean),
        activeTabId: shownId,
        tab: shownBase ? (getTabSnapshot?.(shownBase.id) ?? shownBase) : null,
        focused: key === focusedGroup,
      }
    })
    .filter((group) => group.key === EDITOR_GROUP_MAIN || group.tabs.length > 0)
}

function sameList(a = [], b = []) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function unique(list = [], known) {
  const seen = new Set()
  return list.filter((id) => known.has(id) && !seen.has(id) && seen.add(id))
}

/**
 * Brings the groups back in line with the open tabs: closed tabs leave their groups, a new tab
 * joins the focused group, an `activeTab` set from outside focuses the group that holds it, and
 * an empty right group closes the split. Returns the changed fields, or null.
 */
export function normalizeEditorGroups(state = {}) {
  const ids = (Array.isArray(state.tabs) ? state.tabs : []).map((tab) => tab.id)
  const known = new Set(ids)
  const groupTabs = state.groupTabs || { main: [], side: [] }
  const groupActive = state.groupActive || { main: null, side: null }
  let focused = state.focusedGroup === EDITOR_GROUP_SIDE ? EDITOR_GROUP_SIDE : EDITOR_GROUP_MAIN
  const lists = {
    main: unique(groupTabs.main || [], known),
    side: unique(groupTabs.side || [], known),
  }
  for (const id of ids) {
    if (!lists.main.includes(id) && !lists.side.includes(id)) lists[focused].push(id)
  }
  const active = { main: groupActive.main ?? null, side: groupActive.side ?? null }
  const wanted = state.activeTab
  if (wanted && known.has(wanted)) {
    if (lists[focused].includes(wanted)) active[focused] = wanted
    else {
      const other = otherEditorGroup(focused)
      if (lists[other].includes(wanted)) {
        focused = other
        active[other] = wanted
      }
    }
  }
  for (const group of [EDITOR_GROUP_MAIN, EDITOR_GROUP_SIDE]) {
    if (!lists[group].includes(active[group])) active[group] = lists[group].at(-1) ?? null
  }
  if (lists.main.length === 0 && lists.side.length > 0) {
    lists.main = lists.side
    active.main = active.side
    lists.side = []
  }
  if (lists.side.length === 0) {
    active.side = null
    focused = EDITOR_GROUP_MAIN
  }
  const activeTab = active[focused]

  const changed = !sameList(lists.main, groupTabs.main || [])
    || !sameList(lists.side, groupTabs.side || [])
    || active.main !== groupActive.main
    || active.side !== groupActive.side
    || focused !== state.focusedGroup
    || activeTab !== state.activeTab
  if (!changed) return null
  return { groupTabs: lists, groupActive: active, focusedGroup: focused, activeTab }
}

/**
 * Takes a tab shown in both groups out of one of them; the file stays open in the other. The
 * group it left shows its own next tab: if it was the focused group's active tab, `activeTab`
 * is cleared so normalizing does not follow the tab into the other group and replace the file
 * shown there.
 */
export function detachTabFromGroup(state, tabId, group) {
  const groupTabs = state.groupTabs || { main: [], side: [] }
  const leaving = state.focusedGroup === group && state.activeTab === tabId
  return {
    groupTabs: { ...groupTabs, [group]: (groupTabs[group] || []).filter((id) => id !== tabId) },
    ...(leaving ? { activeTab: null } : {}),
  }
}

/** Shows a tab in a group (opening the split if needed), active there and focused. */
export function showTabInGroup(state, tabId, group) {
  const groupTabs = state.groupTabs || { main: [], side: [] }
  const list = groupTabs[group] || []
  return {
    groupTabs: { ...groupTabs, [group]: list.includes(tabId) ? list : [...list, tabId] },
    groupActive: { ...state.groupActive, [group]: tabId },
    focusedGroup: group,
    activeTab: tabId,
  }
}

/** Moves a tab from one group to the other; the source group closes if it empties. */
export function moveTabToGroup(state, tabId, from, to) {
  const shown = showTabInGroup(state, tabId, to)
  // A move within one group only shows the tab; filtering it out would drop it from that group.
  if (from === to) return shown
  return {
    ...shown,
    groupTabs: { ...shown.groupTabs, [from]: (shown.groupTabs[from] || []).filter((id) => id !== tabId) },
  }
}

/** Reorders a tab within its group. */
export function reorderTabInGroup(state, group, tabId, targetIndex) {
  const list = [...(state.groupTabs?.[group] || [])]
  const current = list.indexOf(tabId)
  if (current < 0) return null
  const index = Math.max(0, Math.min(list.length - 1, Math.round(Number(targetIndex))))
  if (index === current) return null
  list.splice(current, 1)
  list.splice(index, 0, tabId)
  return { groupTabs: { ...state.groupTabs, [group]: list } }
}

/** The key a group's editor registers its API under; the same tab may show in both groups. */
export function editorApiKey(group, tabId) {
  return group === EDITOR_GROUP_SIDE ? `side:${tabId}` : tabId
}
