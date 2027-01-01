import { isAgentCutOffStopReason } from '../../common/agents/agent-cut-off.mjs'
import { parseAgentOutputContract } from './agent-output-contract.mjs'
import { formatSubagentActivity } from '../agents/agent-subagent-activity.mjs'
import { answeredAtCallLimit, CALL_LIMIT_ANSWER_FACT, formatSubagentResults, SUBAGENT_RESULTS_FACT } from '../agents/agent-subagent-results.mjs'
import { latestAgentStagedChanges } from './staged-write-pipeline.mjs'

export const DELEGATION_RETURN_BUDGETS = Object.freeze({
  summaryChars: 1_200,
  itemCount: 4,
  issueChars: 320,
  evidenceChars: 480,
  suggestionChars: 240,
  rationaleChars: 240,
  parseFailClipChars: 2_000,
  failureClipChars: 2_000,
  stagedInventoryRows: 20,
  envelopeSoftCharsPerAgent: 12_000,
  envelopeHardChars: 48_000,
  // Reports reach the main agent whole. Each is already bounded by the delegation setting
  // max_output_chars; this only stops many very long ones from flooding a single step.
  toolResultTotal: 400_000,
})

function clean(value) {
  return String(value ?? '').trim()
}

export function formatAgentFileSetting(agent = {}) {
  return agent.fileChangesDisabledBySetting === true
    ? 'File changes: disabled by the user setting "Agents can change files" in Settings > Agents.' : ''
}

export function isAgentReturnCutOff(agent = {}) {
  return agent.status === 'budget_exceeded' || (agent.status === 'failed'
    && isAgentCutOffStopReason(agent.stopReason))
}

function clip(value, maxChars) {
  const text = clean(value)
  return text.slice(0, Math.max(0, Number(maxChars || 0)))
}

export function hasRevisionBackedStagedWrites(agent = {}) {
  const staged = Array.isArray(agent?.stagedChanges) ? agent.stagedChanges : []
  return staged.some((row) => clean(row?.revisionId).length > 0)
}

function revisionBackedStagedRows(agent = {}) {
  return latestAgentStagedChanges(agent?.stagedChanges)
}

function formatContractProjection(parsed, budgets) {
  const lines = []
  const summary = clip(parsed?.summary, budgets.summaryChars)
  if (summary) lines.push(`Summary: ${summary}`)
  const findings = Array.isArray(parsed?.findings) ? parsed.findings.slice(0, budgets.itemCount) : []
  // The evidence carries what the agent actually found (a value, a quote); the
  // issue alone is only its title, and an answer built from titles is wrong.
  for (const row of findings) {
    const evidence = clip(row.evidence, budgets.evidenceChars)
    const suggestion = clip(row.suggestion, budgets.suggestionChars)
    lines.push(
      `Finding [${clean(row.severity) || 'info'}] ${clean(row.file) || '(no file)'}: ${clip(row.issue, budgets.issueChars)}`,
      ...(evidence ? [`  Evidence: ${evidence}`] : []),
      ...(suggestion ? [`  Suggestion: ${suggestion}`] : []),
    )
  }
  const recommendations = Array.isArray(parsed?.recommendations)
    ? parsed.recommendations.slice(0, budgets.itemCount)
    : []
  for (const row of recommendations) {
    lines.push(
      `Recommendation [${clean(row.priority) || 'medium'}] ${clip(row.title, 240)}`,
      ...(clean(row.rationale) ? [`  Rationale: ${clip(row.rationale, budgets.rationaleChars)}`] : []),
    )
  }
  const scorecard = Array.isArray(parsed?.scorecard) ? parsed.scorecard.slice(0, budgets.itemCount) : []
  for (const row of scorecard) {
    lines.push(`Scorecard ${clip(row.label, 200)}=${Number(row.score) || 0}`,
      ...(clean(row.rationale) ? [`  Rationale: ${clip(row.rationale, budgets.rationaleChars)}`] : []))
  }
  const omittedItems = {
    findings: Math.max(0, (parsed?.findings?.length || 0) - findings.length),
    recommendations: Math.max(0, (parsed?.recommendations?.length || 0) - recommendations.length),
    scorecard: Math.max(0, (parsed?.scorecard?.length || 0) - scorecard.length),
  }
  for (const [kind, count] of Object.entries(omittedItems)) {
    if (count > 0) lines.unshift(`${kind} omitted from this result: ${count}; continue this helper to get them.`)
  }
  return { lines, omittedItems }
}

function stagedChangeType(change = {}) {
  return clean(change.changeType) || clean(change.type) || 'update'
}

function formatStagedInventory(agent, budgets) {
  const rows = revisionBackedStagedRows(agent).slice(0, budgets.stagedInventoryRows)
  if (rows.length === 0) return []
  const lines = [`Staged changes: ${rows.length}`]
  for (const change of rows) {
    lines.push(
      `- ${clean(change.filePath) || '(unknown path)'} `
      + `[${stagedChangeType(change)}] `
      + `(revision ${clean(change.revisionId)}, `
      + `+${Number(change.addedLines || 0)} / -${Number(change.removedLines || 0)})`,
    )
  }
  return lines
}

/**
 * Per-agent orchestrator projection. Parses agent.output itself (no envelope.reducer).
 * Rich tier only when workspace/tool staged rows carry a revisionId.
 */
export function projectAgentReturnForOrchestrator(agent = {}, options = {}) {
  const budgets = { ...DELEGATION_RETURN_BUDGETS, ...(options.budgets || {}) }
  const status = clean(agent?.status).toLowerCase() || 'unknown'
  const rich = hasRevisionBackedStagedWrites(agent)
  const parsed = parseAgentOutputContract(agent?.output, {
    type: agent?.outputContractType,
  })
  const activity = formatSubagentActivity(agent.subagentActivity)
  const lines = [formatAgentFileSetting(agent), activity].filter(Boolean)
  let omittedItems = { findings: 0, recommendations: 0, scorecard: 0 }
  if (Number.isSafeInteger(agent.requiredSubagentCount) && agent.subagentActivity) {
    lines.push(`Subagent requirement: ${agent.requiredSubagentCount} requested; ${agent.subagentActivity.started} actually started${agent.subagentActivity.started < agent.requiredSubagentCount ? '; requirement NOT met' : ''}.`)
  }

  // Before the report, so a clipped report never drops it.
  if (answeredAtCallLimit(agent)) lines.push(CALL_LIMIT_ANSWER_FACT)
  if (status === 'completed') {
    if (parsed.parsedOk) {
      const projection = formatContractProjection(parsed, budgets)
      lines.push(...projection.lines)
      omittedItems = projection.omittedItems
    } else {
      const salvage = clip(agent?.output || parsed.summary, budgets.parseFailClipChars)
      lines.push(salvage || '[no agent output]')
    }
    if (rich) lines.push(...formatStagedInventory(agent, budgets))
  } else if (status === 'pending') {
    lines.push('Pending: waiting for runtime role approval before dispatch.')
  } else {
    lines.push(`${isAgentReturnCutOff(agent) ? 'Cut off' : 'Error'}: ${clean(agent?.error) || 'Unknown error'}`)
    const partial = clip(agent?.output, budgets.failureClipChars)
    if (partial) {
      lines.push('Partial output:')
      lines.push(partial)
    }
  }

  if (isAgentReturnCutOff(agent) || answeredAtCallLimit(agent)) {
    const children = formatSubagentResults(agent.subagentResults)
    if (children) lines.push(children, `Execution fact: ${SUBAGENT_RESULTS_FACT}`)
  }
  const text = lines.join('\n').trim()
  let mode = 'error'
  if (status === 'pending') mode = 'pending'
  else if (status === 'completed') {
    if (rich) mode = 'contract_with_staged'
    else if (parsed.parsedOk) mode = 'contract'
    else mode = 'clipped_output'
  }
  return {
    text: text || '[no projected output]',
    rich,
    parsedOk: parsed.parsedOk === true,
    omittedItems,
    mode,
  }
}
