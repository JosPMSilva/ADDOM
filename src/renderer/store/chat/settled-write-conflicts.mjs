// A conflict is rebuilt from the chat's history whenever the chat loads, so the ones already merged or
// dismissed are remembered here; otherwise their cards would come back.
const STORAGE_KEY = 'addom.chat.settledWriteConflicts'
const MAX_SETTLED = 200

export function readSettledWriteConflictIds() {
  try {
    const ids = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function rememberSettledWriteConflict(conflictId = '') {
  const id = String(conflictId || '').trim()
  if (!id) return
  const ids = [...readSettledWriteConflictIds().filter((entry) => entry !== id), id].slice(-MAX_SETTLED)
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids)) } catch { /* the card then only stays away until the chat loads again */ }
}

export function withoutSettledWriteConflicts(conflicts = []) {
  const settled = new Set(readSettledWriteConflictIds())
  return (Array.isArray(conflicts) ? conflicts : []).filter((conflict) => !settled.has(conflict?.id))
}
