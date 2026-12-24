export async function resolveEditorQuitDecision({ getDirtyTabs, choose, save }) {
  const dirty = getDirtyTabs()
  if (!dirty.length) return true
  const choice = await choose(dirty)
  if (choice === 'save') {
    const results = await save()
    return results.every((result) => result?.ok === true) && getDirtyTabs().length === 0
  }
  if (choice !== 'discard') return false
  const current = getDirtyTabs()
  return current.length === dirty.length && current.every((tab) => dirty.some((original) =>
    original.modelUri === tab.modelUri && original.content === tab.content))
}
