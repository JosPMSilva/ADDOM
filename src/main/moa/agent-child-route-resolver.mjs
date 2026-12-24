import { routesWithinCeiling } from '../../common/agents/agent-delegation-grant.mjs'
import { resolveAgentDefinition } from './agent-definition-resolver.mjs'
import { resolveProviderCredentialReadiness } from './provider-credential-readiness.mjs'
import { prepareAgentRoleReasoning } from './agent-route-reasoning.mjs'

export function createAgentChildRouteResolver({ moaRoles, routes, policy, projectFolder, getApiKey, agentRuntime }) {
  return async ({ providerId, modelId, role: label, roleKey, agentInstructions, reasoningEffort, parentRole, task, ceiling = null }) => {
    const preset = roleKey || (!providerId && !modelId && !agentInstructions
      ? moaRoles.find(role => [role.id, role.name].some(value => String(value).toLowerCase() === String(label).toLowerCase()))?.id : '')
    const definition = resolveAgentDefinition({
      moaRoles, routes, policy, parentRole,
      providerRuntimeSettings: agentRuntime.providerRuntimeSettings,
      currentProviderId: parentRole?.providerId, currentModel: parentRole?.model,
      task: { task_id: 'nested', role_key: preset, agent_label: label,
        provider_id: providerId, model_id: modelId,
        agent_instructions: agentInstructions || (!preset && !providerId && !modelId ? parentRole?.systemPrompt : ''),
        reasoning_effort: reasoningEffort || (!preset ? parentRole?.reasoningEffort : undefined),
        access: parentRole?.canWriteFiles ? 'staged_write' : 'read_only', instruction: task },
    })
    if (definition.error) return { error: definition.error }
    const prepared = await prepareAgentRoleReasoning({ role: definition.role, routes,
      ceiling: ceiling ?? definition.role.agentDefinition?.requestedReasoningEffort ?? '',
      abortSignal: agentRuntime.abortSignal })
    definition.role = prepared.role
    const auth = definition.role.providerId === 'openai'
      ? resolveProviderCredentialReadiness('openai', { model: definition.role.model, getApiKey }) : null
    return {
      role: definition.role, apiKey: auth ? auth.apiKey : getApiKey(definition.role.providerId), projectFolder,
      adjustments: [...definition.adjustments, ...prepared.adjustments],
      ...(ceiling !== null ? { routesWithinCeiling: routesWithinCeiling(prepared.routes, ceiling) } : {}),
      agentRuntime: { ...agentRuntime, agentWriteAccessRequested: definition.role.canWriteFiles,
        ...(auth ? { openAIExecutionAuthSnapshot: { ...auth, ok: auth.ready } } : {}) },
    }
  }
}
