import { isSettledToolItem } from './live-execution-stream-clusters.mjs'

// Finished tools and folded thoughts between two model messages read as one row ("Read 5 files,
// Edited 2 files, Ran 1 command") that expands into the individual entries. Model messages, agent
// groups, a running or waiting tool and the thought being written stay visible and split the groups.
//
// While the turn is live, a run of steps never takes back a line it has given: rows above it would
// jump. It shows its first tool, one row that every later step folds into, running or not, and below
// it the newest thought. A finished thought keeps that last line until the next one takes it, and only
// then folds into the row above. A tool waiting on the user stays its own row. The settled layout
// takes over when the turn ends.
const cachedGroupByFirstItem = new WeakMap()

function cachedExecutionGroup(id, items, tools) {
  const anchor = items[0]
  if (anchor && typeof anchor === 'object') {
    const hit = cachedGroupByFirstItem.get(anchor)
    if (
      hit
      && hit.id === id
      && hit.items.length === items.length
      && hit.items.every((entry, index) => entry === items[index])
    ) {
      return hit
    }
  }
  const group = { kind: 'group', id, items, tools }
  if (anchor && typeof anchor === 'object') cachedGroupByFirstItem.set(anchor, group)
  return group
}

export function groupExecutionStreamItems(items = [], { collapseReasoning = false, streamingItem = null, live = false, answerFollows = false } = {}) {
  const isFoldable = live
    ? (item) => (item?.kind === 'tool' && item.toolKind !== 'command_summary' && item.awaitingApproval !== true)
      || (collapseReasoning && item !== streamingItem && item?.kind === 'reasoning')
    : (item) => item !== streamingItem && (
      isSettledToolItem(item) || (collapseReasoning && item?.kind === 'reasoning')
    )
  const out = []
  let run = []
  const flush = (newest = false) => {
    if (live) {
      const head = run.findIndex((item) => item.kind === 'tool') + 1 || run.length
      out.push(...run.slice(0, head))
      const rest = run.slice(head)
      const hasTool = rest.some((item) => item.kind === 'tool')
      const lastThought = newest && hasTool ? rest.findLast((item) => item.kind === 'reasoning') : null
      const folded = lastThought ? rest.filter((item) => item !== lastThought) : rest
      if (hasTool && folded.length >= 2) {
        out.push(cachedExecutionGroup(`group:${folded[0].id || out.length}`, folded, folded.filter((item) => item.kind === 'tool')))
      } else out.push(...folded)
      if (lastThought) out.push(lastThought)
      run = []
      return
    }
    const tools = run.filter((item) => item.kind === 'tool')
    if (tools.length >= 2) out.push(cachedExecutionGroup(`group:${run[0].id || out.length}`, run, tools))
    else out.push(...run)
    run = []
  }
  for (const item of items) {
    if (isFoldable(item)) { run.push(item); continue }
    flush()
    out.push(item)
  }
  flush(!answerFollows)
  return out
}
