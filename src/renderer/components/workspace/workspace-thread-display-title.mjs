export function getWorkspaceThreadDisplayTitle(thread, t) {
  const title = String(thread?.title || '').trim()
  if (thread?.titleSource === 'default' && title.toLowerCase() === 'new thread') {
    return t('core:threadDrawer.defaultTitle', { defaultValue: 'New thread' })
  }
  return title || t('core:threadDrawer.fallbackTitle', { defaultValue: 'Untitled thread' })
}

// Number only collisions, oldest first. Opening a thread reorders the rail but not its number.
export function resolveThreadTitleNumbers(threads, t) {
  const groups = new Map()
  for (const thread of threads) {
    const title = getWorkspaceThreadDisplayTitle(thread, t)
    if (!groups.has(title)) groups.set(title, [])
    groups.get(title).push(thread)
  }
  const numbers = new Map()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    group.forEach((thread, index) => numbers.set(thread.id, index + 1))
  }
  return numbers
}
