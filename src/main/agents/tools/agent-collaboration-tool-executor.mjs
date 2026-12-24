const COLLABORATION_TOOL_NAMES = new Set([
  'spawn_agent',
  'send_message',
  'followup_agent',
  'wait_agent',
  'list_agents',
  'interrupt_agent',
])

function inputOf(toolCall) {
  return toolCall?.input ?? toolCall?.args ?? {}
}

function targetInput(owner, input) {
  return {
    owner,
    targetNodeId: String(input.agent_id || '').trim(),
  }
}

const MAX_LOGGED_TASK_CHARS = 500

// A spawn result records what was asked next to what was granted
// (effort, adjustments or the refusal), so the tool output in the run log
// shows both without a second log stream.
function describeSpawnRequest(request) {
  const task = request.task.length > MAX_LOGGED_TASK_CHARS
    ? `${request.task.slice(0, MAX_LOGGED_TASK_CHARS)}…`
    : request.task
  return {
    task,
    role: request.role,
    providerId: request.providerId,
    modelId: request.modelId,
    roleKey: request.roleKey,
    reasoningEffort: request.reasoningEffort,
    background: request.background,
  }
}

export function isAgentCollaborationTool(toolName) {
  return COLLABORATION_TOOL_NAMES.has(String(toolName || '').trim())
}

export async function executeAgentCollaborationTool({
  toolCall,
  toolCallId = '',
  context: owner,
  managedRuntime,
} = {}) {
  const toolName = String(toolCall?.name || '').trim()
  if (!isAgentCollaborationTool(toolName)) {
    throw new TypeError(`Unsupported collaboration tool: ${toolName || '(empty)'}`)
  }
  if (!managedRuntime) throw new TypeError('managedRuntime is required')
  const input = inputOf(toolCall)
  if (toolName === 'spawn_agent') {
    const request = {
      task: String(input.task || '').trim(),
      role: String(input.agent_label || input.role || '').trim(),
      providerId: String(input.provider_id || '').trim(),
      modelId: String(input.model_id || '').trim(),
      roleKey: String(input.role_key || '').trim(),
      agentInstructions: String(input.agent_instructions || '').trim(),
      reasoningEffort: String(input.reasoning_effort || '').trim(),
      background: input.background === true,
    }
    const brief = { goal: input.goal, context: input.context, paths: input.paths, constraints: input.constraints,
      expected_output_format: input.expected_output_format }
    // A child sees only its brief. Providers refuse a schema that requires one of
    // two fields at the top level, so ADDOM checks it here before anything starts.
    const hasPaths = Array.isArray(brief.paths) && brief.paths.some(path => String(path || '').trim())
    if (!String(brief.context || '').trim() && !hasPaths) {
      return { status: 'rejected', code: 'brief_incomplete', requested: describeSpawnRequest(request),
        message: 'No child was started. Give context, paths or both: the child sees only this brief, not your conversation.' }
    }
    const spawned = await managedRuntime.spawnAgent({ owner, ...request, brief, ...(toolCallId ? { toolCallId } : {}) })
    return { ...spawned, requested: describeSpawnRequest(request) }
  }
  if (toolName === 'send_message') {
    return managedRuntime.sendMessage({
      ...targetInput(owner, input),
      text: typeof input.message === 'string' ? input.message.trim() : '',
    })
  }
  if (toolName === 'followup_agent') {
    return managedRuntime.followupAgent({
      ...targetInput(owner, input),
      ...(toolCallId ? { toolCallId } : {}),
      text: typeof input.message === 'string' ? input.message.trim() : '',
    })
  }
  if (toolName === 'wait_agent') {
    return managedRuntime.waitAgent(targetInput(owner, input))
  }
  if (toolName === 'list_agents') {
    return managedRuntime.listAgents({
      owner,
      scope: String(input.scope || 'children').trim(),
    })
  }
  return managedRuntime.interruptAgent({
    ...targetInput(owner, input),
    reason: String(input.reason || 'parent_interrupted').trim(),
  })
}
