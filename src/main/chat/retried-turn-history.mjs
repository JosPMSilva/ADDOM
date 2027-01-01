import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'

// Anything a later attempt has to know about: steps that ran, or what the user added on the way.
export const WORK_KINDS = ['tool_pending', 'tool_result', 'command_result', 'midturn_user_message', 'assistant_message', 'assistant_final']

const turnIdOf = message => String(message?.addomHistory?.turnId || '').trim()
const hasText = content => (Array.isArray(content) ? content.length > 0 : String(content ?? '').trim().length > 0)

/**
 * Retry sends the same request as a new turn. An earlier attempt that did nothing would only repeat
 * the request to the model, so it leaves the history. One that ran a step or wrote part of an answer
 * stays, so the model knows what was already done. The answer comes from recorded events, so a thread
 * reads the same on every later turn and after a reload.
 */
export function withoutEmptyRetriedTurns(history = [], { threadId = '', retryOfTurnId = '', db = null } = {}) {
  if (!threadId || !Array.isArray(history) || history.length === 0) return history
  db ||= getDb()
  const retried = new Set(db.prepare(`SELECT * FROM chat_events WHERE thread_id = ? AND kind = 'user_message'
    AND payload_json LIKE '%"retryOfTurnId"%'`).all(threadId).map(row => String(mapEventRow(row)?.meta?.retryOfTurnId || '')))
  retried.add(String(retryOfTurnId || ''))
  retried.delete('')
  if (retried.size === 0) return history
  for (const message of history) {
    if (message?.role !== 'user' && hasText(message?.content)) retried.delete(turnIdOf(message))
  }
  const worked = db.prepare(`SELECT 1 FROM chat_events WHERE thread_id = ? AND turn_id = ?
    AND kind IN (${WORK_KINDS.map(() => '?').join(',')}) LIMIT 1`)
  const empty = new Set([...retried].filter(turnId => !worked.get(threadId, turnId, ...WORK_KINDS)))
  return empty.size === 0 ? history : history.filter(message => (
    message?.addomHistory?.kind === 'application_notice' || !empty.has(turnIdOf(message))
  ))
}
