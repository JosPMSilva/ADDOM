import { isSettledToolItem } from './live-execution-stream-clusters.mjs'

// Finished tools and folded thoughts between two model messages read as one row ("Read 5 files,
// Edited 2 files, Ran 1 command") that expands into the individual entries. Model messages, agent
// groups, a running or waiting tool and the thought being written stay visible and split the groups.
//
// While the turn is live, a run of tools shows its first tool and folds every later one straight into a
// group row below it, running or not, so a burst of fast reads only updates that row's count instead of
// adding, settling and regrouping rows. A single later tool stays a row: a group of one would only
// repeat its label. A finished thought folds into the run with the steps around it, in its place, as it
// does once the turn settles: models that think between every call (untitled reasoning) would otherwise
// split each run into single rows. The thought being written stays its own row below the group. A tool
// waiting on the user stays its own row. The settled layout above takes over when the turn ends.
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

export function groupExecutionStreamItems(items = [], { collapseReasoning = false, streamingItem = null, live = false } = {}) {
  const isFoldable = live
    ? (item) => (item?.kind === 'tool' && item.toolKind !== 'command_summary' && item.awaitingApproval !== true)
      || (collapseReasoning && item !== streamingItem && item?.kind === 'reasoning')
    : (item) => item !== streamingItem && (
      isSettledToolItem(item) || (collapseReasoning && item?.kind === 'reasoning')
    )
  const out = []
  let run = []
  const flush = () => {
    if (live) {
      // Rows up to the first tool stay visible; everything after it folds into one group.
      const head = run.findIndex((item) => item.kind === 'tool') + 1 || run.length
      out.push(...run.slice(0, head))
      const rest = run.slice(head)
      const tools = rest.filter((item) => item.kind === 'tool')
      if (tools.length >= 2) out.push(cachedExecutionGroup(`group:${rest[0].id || out.length}`, rest, tools))
      else out.push(...rest)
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
  flush()
  return out
}
