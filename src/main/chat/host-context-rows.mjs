import { isHistoryExecutionContext } from '../../common/chat/history-execution-context.mjs'

export const isHostInstructions = row => row?.addomHistory?.hostInstructions === true
export const markHostInstructions = row => ({ ...row, addomHistory: { ...row.addomHistory, hostInstructions: true } })

const isCheckpointSummary = row => row?.addomContext?.kind === 'checkpoint_summary'
const isToolRecoveryNote = row => row?.addomContext?.kind === 'tool_recovery_note'

// Preserve note positions by source/call identity, never by their wording.
export function captureHostContextRows(history) {
  const rows = []
  let afterSourceEventId = null, afterToolCallId = null, afterCheckpointSummary = false
  for (const message of history) {
    if (isHostInstructions(message) || isHistoryExecutionContext(message)) continue
    if (['system', 'developer'].includes(message.role)
      && (!message.addomContext || isToolRecoveryNote(message))) {
      rows.push({ message, afterSourceEventId, afterToolCallId, afterCheckpointSummary })
      continue
    }
    if (isCheckpointSummary(message)) {
      afterCheckpointSummary = true
      afterSourceEventId = null
      afterToolCallId = null
      continue
    }
    if (message.addomHistory?.sourceEventId) {
      afterSourceEventId = message.addomHistory.sourceEventId
      afterCheckpointSummary = false
    }
    const result = Array.isArray(message.content) && message.content.findLast(p => p.type === 'tool-result')
    afterToolCallId = result?.toolCallId || null
    if (afterToolCallId) afterCheckpointSummary = false
  }
  return rows
}

export function restoreHostContextRows(messages, rows) {
  const out = [...messages]
  const restored = new Set()
  for (const { message, afterSourceEventId, afterToolCallId, afterCheckpointSummary = false } of rows) {
    if (out.includes(message)) continue
    let at = afterToolCallId ? out.findLastIndex(row => Array.isArray(row.content)
      && row.content.some(p => p.type === 'tool-result' && p.toolCallId === afterToolCallId))
      : afterSourceEventId ? out.findLastIndex(row => row.addomHistory?.sourceEventId === afterSourceEventId) : -1
    // A tool recovery note applies only while its failed tool batch is still in the live tail.
    if (isToolRecoveryNote(message)) {
      if (at < 0) continue
    } else {
      const anchored = Boolean(afterToolCallId || afterSourceEventId || afterCheckpointSummary)
      // An anchor the checkpoint covers is in its text, so the row follows the checkpoint.
      if (at < 0 && anchored) at = out.findIndex(isCheckpointSummary)
      if (at < 0 && anchored) continue
      if (at < 0) while (isHostInstructions(out[at + 1])) at++
    }
    while (isToolRecoveryNote(out[at + 1]) || restored.has(out[at + 1])) at++
    out.splice(at + 1, 0, message)
    restored.add(message)
  }
  return out
}
