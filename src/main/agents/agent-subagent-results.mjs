import { buildMoaAgentReportMarkdown } from '../../common/moa/moa-display-formatters.mjs'
import { isAgentCutOffStopReason } from '../../common/agents/agent-cut-off.mjs'

const MAX_ROWS = 16
const MAX_RESULT_CHARS = 1_200
const MAX_TOTAL_CHARS = 6_000
const clean = value => String(value || '').trim()

// An agent that answered in the call its cap keeps for conclusions is done, at its limit:
// its parent is told so, and its children's results travel with it as for a cut-off agent.
export const CALL_LIMIT_ANSWER_FACT = 'Execution fact: this agent used all of its allowed calls; its last call returned this answer without tools, so part of its task may be unfinished.'
export const answeredAtCallLimit = agent => agent?.status === 'completed' && agent?.stopReason === 'max_tool_rounds'

export const SUBAGENT_RESULTS_FACT = 'These are real recorded subagent executions, not simulations. Use and credit the completed subagents\' results. The delegation summary counts top-level agents; a cut-off parent does not erase its completed children.'

/** Capture settled, started descendants while their full provider results are still available. */
export function collectSubagentResults(graph, parentNodeId, resultsByNode) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const started = new Set(graph.attempts.filter(attempt => attempt.startedAt != null).map(attempt => attempt.nodeId))
  const descendants = graph.nodes.filter(node => {
    if (node.id === parentNodeId || !started.has(node.id)) return false
    const seen = new Set([node.id])
    for (let parent = node.parentNodeId; parent && !seen.has(parent); parent = nodes.get(parent)?.parentNodeId) {
      if (parent === parentNodeId) return true
      seen.add(parent)
    }
    return false
  })
  if (!descendants.length) return null
  let remaining = MAX_TOTAL_CHARS
  const agents = descendants.slice(0, MAX_ROWS).map(node => {
    const attempt = graph.attempts.filter(row => row.nodeId === node.id).sort((a, b) => b.attemptNumber - a.attemptNumber)[0]
    const stopReason = attempt?.stopReason || null
    const status = node.status === 'failed' && isAgentCutOffStopReason(stopReason) ? 'cut_off' : node.status
    const result = resultsByNode.get(node.id), legacy = result?.legacyResult
    const raw = status === 'completed'
      ? clean(legacy?.reportMarkdown || legacy?.output || result?.summary || node.resultSummary)
      : clean(legacy?.userReport ?? result?.userReport)
    const readable = raw ? clean(buildMoaAgentReportMarkdown({ rawOutput: raw, outputContractType: legacy?.outputContractType }) || raw) : ''
    const text = readable.slice(0, Math.min(MAX_RESULT_CHARS, remaining))
    remaining -= text.length
    return { nodeId: node.id, parentNodeId: node.parentNodeId, label: clean(node.roleLabel).replace(/\s+/g, ' ').slice(0, 80) || 'Subagent',
      status, stopReason, text, truncated: text.length < readable.length }
  })
  return { agents, omittedCount: descendants.length - agents.length }
}

function statusText(agent) {
  if (agent.status === 'cut_off') {
    if (agent.stopReason === 'max_duration') return 'cut off at the time limit'
    if (agent.stopReason === 'max_tool_rounds') return 'cut off at the tool-round limit'
    if (agent.stopReason === 'max_cost') return 'cut off at the cost limit'
    if (agent.stopReason === 'loop_guard') return 'cut off by the loop guard'
    if (agent.stopReason === 'stalled') return 'cut off when the provider stopped responding'
    return 'cut off'
  }
  return agent.status === 'cancelled' ? 'stopped' : agent.status
}

/** Separate allowance: the parent's clipped report cannot displace completed child findings. */
export function formatSubagentResults(value, maxChars = MAX_TOTAL_CHARS) {
  if (!Array.isArray(value?.agents) || !value.agents.length || maxChars < 200) return ''
  const lines = ['Recorded subagent results:']
  let used = lines[0].length + 1, shown = 0
  for (const agent of value.agents.slice(0, MAX_ROWS)) {
    const label = clean(agent.label).replace(/\s+/g, ' ').slice(0, 80) || 'Subagent'
    const prefix = `- Subagent ${shown + 1}${label === 'Subagent' ? '' : ` (${label})`} — ${statusText(agent)}`
    const remaining = maxChars - used - prefix.length - 140
    if (remaining < 0) break
    const raw = clean(agent.text).replace(/\s+/g, ' ')
    const text = raw.slice(0, Math.min(MAX_RESULT_CHARS, remaining))
    const line = `${prefix}${text ? `: ${text}${agent.truncated || text.length < raw.length ? '…' : ''}`
      : agent.truncated ? ': [result text omitted to keep this return bounded]' : ''}`
    lines.push(line); used += line.length + 1; shown++
  }
  const omitted = Math.max(0, Number(value.omittedCount) || 0) + value.agents.length - shown
  if (omitted) lines.push(`${omitted} further subagent result(s) omitted to keep this return bounded; see Agents.`)
  return lines.join('\n')
}
