import { buildMoaAgentReportMarkdown, parseMoaStructuredOutput } from '../../common/moa/moa-display-formatters.mjs'
import { truncateOutput } from './agent-runtime-helpers.mjs'

function assistantText(message = {}) {
  if (message.role !== 'assistant') return ''
  if (typeof message.content === 'string') return message.content.trim()
  return (Array.isArray(message.content) ? message.content : [])
    .filter((part) => part?.type === 'text')
    .map((part) => String(part.text || '')).join('\n').trim()
}

function compactObservation(value) {
  const text = String(value || '')
  // This is ADDOM's machine envelope, not a rule for interpreting the tool's prose.
  const header = text.slice(0, 2500).match(/^\[Tool result truncated for model context\]\r?\n(?:[a-z_]+: [^\r\n]*\r?\n){0,20}?spillover_cleanup_deleted_bytes: \d+\r?\n/)
  const originalChars = header?.[0].match(/\noriginal_chars: (\d+)\r?\n/)?.[1]
  const count = Number(originalChars)
  if (!originalChars || !Number.isSafeInteger(count) || count < 0) return text
  return `(truncated, ${count.toLocaleString('en-US')} chars) ${text.slice(header[0].length)}`
}

function toolObservation(part = {}) {
  if (part.type !== 'tool-result') return ''
  // The settled run supplies structured child results; control-tool JSON is not a child's findings.
  if (['spawn_agent', 'wait_agent', 'send_message', 'followup_agent', 'list_agents'].includes(part.toolName)) return ''
  const output = part.output || {}
  const value = output.type === 'content'
    ? (Array.isArray(output.value) ? output.value : []).filter((item) => item?.type === 'text').map((item) => item.text).join('\n')
    : output.type === 'json' ? JSON.stringify(output.value) : String(output.value || '')
  const snippet = compactObservation(value).replace(/\s+/g, ' ').slice(0, 400)
  return `- ${String(part.toolName || 'tool')}: ${output.type === 'error-text' ? 'failed' : 'returned'}${snippet ? ` — ${snippet}` : ''}`
}

// Agents often answer in their structured output contract. Show it the way a completed agent's
// report is shown; JSON that does not parse (often cut off mid-object) stays readable as a code block.
function readableAgentText(value = '', outputContractType = '') {
  const text = String(value || '').trim()
  if (!text) return ''
  const markdown = String(buildMoaAgentReportMarkdown({ rawOutput: text, outputContractType }) || '').trim()
  if (markdown && markdown !== text) return markdown
  if (!/^[[{]/.test(text)) return text
  const structured = parseMoaStructuredOutput(text)
  const code = structured ? JSON.stringify(structured, null, 2) : text
  // Indented code cannot leave an open fence when the report's output cap cuts it.
  return `\n${code.split('\n').map((line) => `    ${line}`).join('\n')}`
}

function durationText(milliseconds) {
  const seconds = Number(milliseconds) / 1000
  const minutes = seconds / 60
  if (Number.isInteger(minutes) && minutes > 0) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  return `${seconds} second${seconds === 1 ? '' : 's'}`
}

function usdText(amount) {
  return `$${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// Every ADDOM stop ends the same way: a cut-off report with the agent's partial findings.
const AGENT_LIMITS = Object.freeze({
  tool_rounds: { code: 'agent_tool_round_limit', stopReason: 'max_tool_rounds',
    reason: ({ limit }) => `Agent reached the configured tool-round limit (${limit}).` },
  duration: { code: 'agent_time_limit', stopReason: 'max_duration',
    reason: ({ limit }) => `Agent reached the configured time limit (${durationText(limit)}).` },
  cost: { code: 'agent_cost_limit', stopReason: 'max_cost',
    reason: ({ limit }) => `This turn reached its cost limit (${usdText(limit)}).` },
  loop_guard: { code: 'agent_loop_guard', stopReason: 'loop_guard', reason: ({ detail }) => detail },
  stalled: { code: 'agent_stalled', stopReason: 'stalled',
    reason: () => 'The provider stopped sending data, so the agent was stopped.' },
})

export function createAgentBudgetLimitError({
  limitType = 'tool_rounds', limit = 0, detail = '', history = [], finalText = '', maxOutputChars = 8_000, outputContractType = '',
} = {}) {
  const kind = AGENT_LIMITS[limitType]
  if (!kind) throw new TypeError(`Unknown agent limit: ${limitType}`)
  const reason = kind.reason({ limit, detail })
  const conclusions = String(finalText || '').trim()
  const notes = [...new Set(history.map(assistantText).filter((text) => text && text !== conclusions))]
    .slice(-3).map((text) => readableAgentText(text.slice(0, 1_200), outputContractType))
  const observations = history.filter((message) => message.role === 'tool')
    .flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .map(toolObservation).filter(Boolean).slice(-6)
  const report = [
    `Incomplete agent report. ${reason} The task remains unfinished; these are partial observations, not a completed review.`,
    conclusions ? `Latest agent response:\n${readableAgentText(conclusions, outputContractType)}` : '',
    notes.length > 0 ? `Available agent text:\n${notes.join('\n\n')}` : conclusions ? '' : 'The agent did not return written findings.',
    observations.length > 0 ? `Observed tool results:\n${observations.join('\n')}` : '',
  ].filter(Boolean).join('\n\n')
  const clipped = truncateOutput(report, Math.min(8_000, maxOutputChars))
  const text = conclusions ? readableAgentText(conclusions, outputContractType) : notes.join('\n\n')
  const displayLimit = Math.max(0, Math.min(8_000, Number(maxOutputChars) || 8_000))
  // Status chrome localizes the recorded reason; generated English belongs only in the model report.
  const userReport = truncateOutput(text, Math.max(0, displayLimit - '\n... [truncated]'.length)).output
  const error = new Error(`${reason} The task remains incomplete.`)
  error.code = kind.code
  error.partialResult = {
    partial: true, stopReason: kind.stopReason,
    output: clipped.output, rawOutput: clipped.output, reportMarkdown: userReport, userReport,
    structuredOutput: conclusions ? parseMoaStructuredOutput(conclusions) : null,
    truncated: clipped.truncated, originalOutputChars: clipped.originalChars,
  }
  return error
}
