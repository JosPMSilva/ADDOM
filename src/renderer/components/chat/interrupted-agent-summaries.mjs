function ownsRun(run, scope) {
  return run?.projectId === scope.projectId && run.threadId === scope.threadId && run.turnId === scope.turnId
}

export function selectInterruptedAgentSummaries(state, scope) {
  if (!scope.projectId || !scope.threadId || !scope.turnId) return []
  const runIds = new Set(Object.values(state?.runsById || {}).filter(run => ownsRun(run, scope)).map(run => run.id))
  return Object.values(state?.nodesById || {}).filter(node => node.parentNodeId && runIds.has(node.runId))
}

export async function loadInterruptedAgentSummaries(api, scope) {
  if (!scope.projectId || !scope.threadId || !scope.turnId) return []
  const runs = []
  const seen = new Set()
  let cursor = null
  do {
    const page = await api.list({ projectId: scope.projectId, threadId: scope.threadId, cursor, limit: 100 })
    runs.push(...(page?.runs || []).filter(run => ownsRun(run, scope)))
    cursor = page?.hasMore ? page.nextCursor : null
    if (cursor != null && seen.has(cursor)) throw new Error('Agent run pagination did not advance')
    seen.add(cursor)
  } while (cursor != null)
  const snapshots = await Promise.all(runs.map(run => api.get({
    projectId: scope.projectId, threadId: scope.threadId, runId: run.id,
  })))
  return snapshots.flatMap(snapshot => ownsRun(snapshot?.run, scope)
    ? (snapshot.nodes || []).filter(node => node.runId === snapshot.run.id && node.parentNodeId) : [])
}

export function formatInterruptedAgentSummaries(nodes, { text, formatStatus = value => value }) {
  if (!nodes.length) return ''
  const shorten = (value, limit) => {
    const content = String(value || '').trim()
    return content.length > limit ? `${content.slice(0, limit - 1)}…` : content
  }
  const ordered = [...nodes].sort((left, right) => Number(right.status === 'completed') - Number(left.status === 'completed')
    || Number(left.createdAt || 0) - Number(right.createdAt || 0) || left.id.localeCompare(right.id))
  const chunks = []
  let length = String(text || '').length
  for (const node of ordered) {
    const heading = `${shorten(node.roleLabel || node.roleId, 100)} (${formatStatus(node.status)}) — ${shorten(node.providerId, 100)}/${shorten(node.modelId, 200)}`
    const summary = node.status === 'completed' ? shorten(node.resultSummary, 1800) : ''
    const chunk = [heading, shorten(node.taskSummary, 700), summary].filter(Boolean).join('\n')
    if (length + chunk.length > 12_000) { chunks.push('…'); break }
    chunks.push(chunk)
    length += chunk.length + 2
  }
  return [text, ...chunks].filter(Boolean).join('\n\n')
}
