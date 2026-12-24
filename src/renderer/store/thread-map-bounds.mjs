// Per-thread maps grow by one entry for every thread opened in a session. These keep the threads
// touched most recently: the entry just written moves last, and the oldest leave once the map is
// over its limit. An entry that must stay (keep returns true) is never dropped.
export function boundThreadMap(map, touchedKey, limit, { keep = () => false } = {}) {
  const source = map && typeof map === 'object' ? map : {}
  const key = String(touchedKey || '')
  const next = {}
  for (const [entryKey, value] of Object.entries(source)) {
    if (entryKey !== key) next[entryKey] = value
  }
  if (key && Object.hasOwn(source, key)) next[key] = source[key]
  let excess = Object.keys(next).length - limit
  if (excess <= 0) return next
  for (const [entryKey, value] of Object.entries(next)) {
    if (excess <= 0) break
    if (entryKey === key || keep(entryKey, value)) continue
    delete next[entryKey]
    excess -= 1
  }
  return next
}
