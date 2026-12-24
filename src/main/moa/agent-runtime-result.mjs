import { truncateOutput } from './agent-runtime-helpers.mjs'
import { buildMoaAgentReportMarkdown, parseMoaStructuredOutput } from '../../common/moa/moa-display-formatters.mjs'

export function completeAgentResult({ metadata, finalText, maxOutputChars, usage, rounds, stagedChanges, emit, stopReason = '' }) {
  const clipped = truncateOutput(finalText, maxOutputChars)
  const finishedAt = Date.now()
  const payload = { ...metadata, status: 'completed', output: clipped.output, rawOutput: finalText,
    structuredOutput: parseMoaStructuredOutput(clipped.output),
    reportMarkdown: buildMoaAgentReportMarkdown({ rawOutput: clipped.output, outputContractType: metadata.outputContractType }),
    truncated: clipped.truncated, originalOutputChars: clipped.originalChars,
    tokenUsage: usage, usage, rounds, stagedChanges, finishedAt, ...(stopReason ? { stopReason } : {}),
    durationMs: Math.max(0, finishedAt - metadata.startedAt) }
  emit('moa:agent-done', payload)
  return { ...payload, roleKey: metadata.agentRoleKey, roleId: metadata.agentRoleId,
    role: metadata.agentRole, error: null, attempted: true }
}
