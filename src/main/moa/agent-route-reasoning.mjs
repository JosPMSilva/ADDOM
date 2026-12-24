import { getCachedModelCapabilities, resolveModelCapabilities } from '../api-clients/ai-provider.mjs'
import { isEffortWithin, routeEffortWithin, routeLimitEffort } from '../../common/agents/agent-delegation-grant.mjs'

const LOCAL = new Set(['ollama', 'lmstudio'])
const EVIDENCE = new Set(['provider_thinking_values', 'provider_capabilities'])
const LEVELS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
const trusted = capabilities => EVIDENCE.has(capabilities?.reasoningEvidence)
  || (capabilities?.source === 'provider_probe' && capabilities?.reasoningEvidence !== 'unknown')

/** Resolve only the selected local route; discovery never generates a completion. */
export async function prepareAgentRoleReasoning({ role, routes = [], ceiling = '', abortSignal = null,
  getCachedCapabilities = getCachedModelCapabilities, resolveCapabilities = resolveModelCapabilities } = {}) {
  const selected = routes.find(route => route.provider_id === role.providerId && route.model_id === role.model)
  if (!selected) return { role, routes, adjustments: [] }
  let route = selected
  if (LOCAL.has(role.providerId) && selected.reasoning_supported === null && !selected.reasoning_levels?.length) {
    let capabilities = getCachedCapabilities(role.providerId, role.model)
    if (!trusted(capabilities) && !capabilities?.reasoningProbeAttempted) {
      capabilities = await resolveCapabilities(role.providerId, '', role.model, { abortSignal, forceRefresh: Boolean(capabilities) })
    }
    if (trusted(capabilities)) route = { ...selected, reasoning_supported: capabilities.supportsReasoning === false ? false : true,
      reasoning_levels: (capabilities.reasoningEffortLevels || []).filter(level => LEVELS.has(level)) }
  }
  const updatedRoutes = routes.map(candidate => candidate === selected ? route : candidate)
  const definition = role.agentDefinition || { kind: 'preset', label: role.name, instructions: role.systemPrompt || '',
    requestedReasoningEffort: role.reasoningEffort || null }
  if (route.reasoning_supported === false) return { routes: updatedRoutes, adjustments: [],
    role: { ...role, reasoningEffort: null, agentDefinition: { ...definition, reasoningEffort: null, limitEffort: 'none' } } }
  const current = routeLimitEffort(role)
  const enforced = route.reasoning_levels?.includes(current) && isEffortWithin(current, ceiling)
    ? current : routeEffortWithin(route, ceiling)
  if (!enforced) return { routes: updatedRoutes, adjustments: [], role: route.reasoning_levels?.includes(current) ? role
    : { ...role, reasoningEffort: null, agentDefinition: { ...definition, reasoningEffort: null, limitEffort: '' } } }
  return { routes: updatedRoutes, role: { ...role, reasoningEffort: enforced,
    agentDefinition: { ...definition, reasoningEffort: enforced, limitEffort: enforced,
      reasoningEnforcement: { effort: enforced, source: route === selected ? 'catalog' : 'provider_probe' } } },
  adjustments: enforced === current ? [] : [`Reasoning held to ${enforced} within the ${ceiling || 'medium'} ceiling.`] }
}
