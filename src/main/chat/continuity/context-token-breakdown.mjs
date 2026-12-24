import { isHistoryExecutionContext } from '../../../common/chat/history-execution-context.mjs'

export const isContextSummaryMessage = row => row?.addomContext?.kind === 'checkpoint_summary'

// Attribute envelope overhead to fixed context. Incremental contributions sum
// exactly to the same full-envelope estimate, including schema serialization.
export function contextTokenBreakdown(messages, tools, countTokens, totalTokens = countTokens(messages, tools)) {
  const fixed = messages.filter(row => ['system', 'developer'].includes(row.role)
    && !row.addomContext && !isHistoryExecutionContext(row) && !isContextSummaryMessage(row))
  const summary = messages.filter(isContextSummaryMessage)
  const fixedTokens = countTokens(fixed, tools)
  const summaryTokens = summary.length ? countTokens([...fixed, ...summary], tools) - fixedTokens : 0
  return { fixedTokens, summaryTokens, historyTokens: totalTokens - fixedTokens - summaryTokens }
}
