import { getSettings } from '../settings.mjs'
import { readTaskList, renderTaskListForModel } from '../chat/task-list-state.mjs'
import { TURN_STATE_END_MARKER, TURN_STATE_MARKER } from '../chat/turn-state-block.mjs'
import { getDb } from '../memory/db.mjs'
import { headCheckpointId } from '../chat/continuity/checkpoint-store.mjs'

// A helper keeps its own task list and notes, as the root chat does, under its own scope
// (never the root thread's). ADDOM renders them into every request the helper sends, so
// worker compaction never drops them. The advanced.toml switch turns both lists off.
export function helperTaskListEnabled() {
  try { return getSettings().taskListEnabled !== false } catch { return true }
}

export function createHelperTaskListRenderer(projectFolder, scopeKey, { ownerId = '', db = null } = {}) {
  const render = () => {
    let text = ''
    try { text = renderTaskListForModel(readTaskList(projectFolder, { todoScopeKey: scopeKey }), { helper: true }) } catch { text = '' }
    // Task list changes are already reported in task_list_write tool results, so keep one
    // pinned Turn State anchor until a worker compaction advances the checkpoint epoch.
    render.lastChangeKey = text ? 'helper_task_list' : ''
    try { render.lastEpoch = ownerId ? headCheckpointId(db || getDb(), ownerId) || '' : '' } catch { render.lastEpoch = '' }
    return text ? `${TURN_STATE_MARKER}\nADDOM renders this from its durable state for every request. It is not a message from your parent.\n${text}\n${TURN_STATE_END_MARKER}` : ''
  }
  render.lastChangeKey = ''
  render.lastEpoch = ''
  return render
}
