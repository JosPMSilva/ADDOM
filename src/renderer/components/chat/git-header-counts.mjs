// The header's Git pill shows the working tree's added and removed line counts. They can run to six
// figures (an untracked node_modules, for example), so they are grouped by the UI locale.
export function formatGitLineCounts(status = {}, locale = 'en') {
  const added = Number(status?.added) || 0
  const removed = Number(status?.removed) || 0
  const format = new Intl.NumberFormat(locale || 'en')
  return { added, removed, addedText: format.format(added), removedText: format.format(removed) }
}
