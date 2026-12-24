import { agentToolInputSummary } from '../../common/agents/agent-tool-input-summary.mjs'
import { normalizeAgentToolOutcome, refusedAgentTool } from '../../common/agents/agent-tool-outcome.mjs'
import { createAgentToolInvocations } from './agent-tool-invocations.mjs'
import { resolveAgentToolClass } from './agent-runtime-tool-class.mjs'

// A command's reason, folder and shell, which the Commands panel shows for a helper's command.
function commandInput(toolName, input) {
  if (toolName !== 'run_command' || !input || typeof input !== 'object') return null
  const details = Object.fromEntries(['reason', 'cwd', 'shell']
    .map((key) => [key, typeof input[key] === 'string' ? input[key].trim().slice(0, 1_000) : ''])
    .filter(([, value]) => value))
  return Object.keys(details).length ? details : null
}

function unavailableTool(toolName, context) {
  let subagentsOff = false
  let offMessage = 'Subagents are turned off for this request.'
  if (toolName === 'spawn_agent') {
    try {
      const authority = context?.getDelegationAuthority?.() ?? context
      subagentsOff = authority?.delegationPolicy?.effectiveStep === 'off'
      if (subagentsOff && context?.subagentSettingStep === 'off') offMessage = 'Subagents are off in Settings > Agents.'
      else if (subagentsOff && context?.subagentSettingStep && authority?.delegationPolicy?.requestedStep === 'off') {
        offMessage = 'Your parent agent chose no subagents for this task.'
      }
    } catch { /* An unreadable grant cannot establish that subagents are off. */ }
  }
  return refusedAgentTool(subagentsOff
    ? `${offMessage} Return your findings to your parent agent instead of starting another agent.`
    : `Tool ${toolName} was not offered for this call.`, {
    code: 'agent_tool_unavailable', category: 'tool_unavailable', ...(subagentsOff ? { denyReason: 'subagents_off' } : {}),
  })
}

export function createAgentToolDispatcher({ tools, beforeToolCall, isCancelled = () => false,
  conclusionsOnly = false, collaborationContext = null, routeStreamEvent, execute }) {
  return createAgentToolInvocations(async (toolCall, identity) => {
    const stopped = () => refusedAgentTool('The agent was stopped. No new action ran.', {
      code: 'agent_stopped', category: 'cancelled', decision: 'cancelled' })
    // An already-stopped owner may be finalized: do not append a new invocation to it.
    if (isCancelled()) return stopped()
    const startedAt = Date.now()
    const toolName = String(toolCall?.name || '').trim()
    const toolInput = agentToolInputSummary(toolCall?.input ?? toolCall?.args)
    const command = commandInput(toolName, toolCall?.input ?? toolCall?.args)
    // This records the invocation attempt; only the terminal outcome asserts whether it executed.
    await routeStreamEvent({ kind: 'tool_started', payload: { ...identity, toolName,
      toolClass: resolveAgentToolClass(toolName), ...(toolInput ? { toolInput } : {}), ...(command ? { commandInput: command } : {}) } })
    let execution, fatal
    if (isCancelled()) execution = stopped()
    else if (conclusionsOnly) execution = refusedAgentTool('The final call is reserved for conclusions; no further tool execution is allowed.', {
      code: 'agent_round_budget_exhausted', category: 'budget_exceeded' })
    else if (!Object.hasOwn(tools, toolCall?.name || '')) execution = unavailableTool(toolName, collaborationContext)
    else {
      try {
        await beforeToolCall?.()
        execution = isCancelled() ? stopped() : await execute(toolCall, identity)
      } catch (error) {
        if (isCancelled()) execution = stopped()
        else {
          fatal = error
          execution = refusedAgentTool('Tool admission failed. No action ran.', {
            code: 'agent_admission_failed', category: 'execution_error', decision: null })
        }
      }
    }
    const toolOutcome = normalizeAgentToolOutcome({ ...execution.toolOutcome, durationMs: Math.max(0, Date.now() - startedAt) })
    const status = toolOutcome?.decision === 'cancelled' ? 'cancelled' : execution.isToolError ? 'failed' : 'completed'
    await routeStreamEvent({ kind: 'tool_output', payload: { ...identity, output: execution.result } })
    await routeStreamEvent({ kind: 'tool_completed', payload: { ...identity, status, toolOutcome,
      ...(execution.targetNodeId ? { targetNodeId: execution.targetNodeId } : {}) } })
    if (fatal) throw fatal
    return { ...execution, toolOutcome }
  })
}
