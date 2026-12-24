const activeScopes = new Map()

export function retainToolResultScope({ threadId = '', turnId = '' } = {}) {
  const thread = String(threadId || '').trim()
  const turn = String(turnId || '').trim()
  if (!thread || !turn) return () => {}
  const key = JSON.stringify([thread, turn])
  activeScopes.set(key, (activeScopes.get(key) || 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const remaining = (activeScopes.get(key) || 1) - 1
    if (remaining) activeScopes.set(key, remaining)
    else activeScopes.delete(key)
  }
}

export function hasActiveToolResultScopes() { return activeScopes.size > 0 }

export function isToolResultScopeActive(record) {
  return activeScopes.has(JSON.stringify([String(record?.threadId || '').trim(), String(record?.turnId || '').trim()]))
}
