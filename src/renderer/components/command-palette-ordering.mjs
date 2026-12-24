export const MAX_RECENT_COMMANDS = 8
const RECENT_COMMANDS_STORAGE_KEY = 'addom.commandPalette.recent'

export function readRecentCommands() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(RECENT_COMMANDS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed)
      ? parsed.map((id) => String(id || '').trim()).filter(Boolean).slice(0, MAX_RECENT_COMMANDS)
      : []
  } catch {
    return []
  }
}

export function writeRecentCommands(ids) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(
      RECENT_COMMANDS_STORAGE_KEY,
      JSON.stringify((Array.isArray(ids) ? ids : []).slice(0, MAX_RECENT_COMMANDS)),
    )
  } catch {
    // Ignore localStorage failures.
  }
}

export function isWorkspaceActive(workspaceViewMode, projectFolder) {
  return workspaceViewMode === 'workspace' && !!projectFolder
}

export function commandResult(enabled, reason = '') {
  return { visible: true, enabled: !!enabled, reason: enabled ? '' : reason }
}

export function normalizeCommandPaletteKey(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function scoreCommand(command, query, recentIndexMap = new Map()) {
  const q = String(query || '').trim().toLowerCase()
  const title = String(command?.title || '').toLowerCase()
  const aliases = Array.isArray(command?.aliases) ? command.aliases.map((v) => String(v).toLowerCase()) : []
  const recentIndex = recentIndexMap.get(command?.id)
  const recencyBoost = recentIndex === undefined ? 0 : (MAX_RECENT_COMMANDS - recentIndex) * 5

  // Keep destructive actions below everyday actions until the user searches for them.
  if (!q) return command?.destructive ? 0 : (recentIndex === undefined ? 1000 : 2000 + recencyBoost)

  if (title === q) return 5000 + recencyBoost
  if (title.startsWith(q)) return 4000 + recencyBoost
  if (title.includes(q)) return 3000 + recencyBoost

  for (const alias of aliases) {
    if (alias === q) return 2500 + recencyBoost
    if (alias.startsWith(q)) return 2000 + recencyBoost
    if (alias.includes(q)) return 1500 + recencyBoost
  }

  return -1
}

/** Score first, then runnable commands ahead of unavailable ones, then recency and title. */
export function compareCommandPaletteItems(a, b) {
  if (b._score !== a._score) return b._score - a._score
  if (Boolean(a.enabled) !== Boolean(b.enabled)) return a.enabled ? -1 : 1
  if (a._recent !== b._recent) return a._recent ? -1 : 1
  if (a._recent && b._recent && a._recentIndex !== b._recentIndex) return a._recentIndex - b._recentIndex
  return String(a.title || '').localeCompare(String(b.title || ''))
}

export function findFirstEnabledIndex(items = []) {
  const index = (Array.isArray(items) ? items : []).findIndex((item) => item?.enabled)
  return index >= 0 ? index : 0
}
