import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import { preferredDirectProviderRoute } from './agent-route-preference.mjs'

const clean = value => String(value ?? '').trim()
const identity = value => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '')
const REASONING_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const DEFAULT_HELPER_PROMPT = 'Complete the assigned task using the available tools. Return concrete evidence and conclusions to your parent. Respect workspace permissions; stage proposed edits for review.'
const providerMatches = (route, provider) => Boolean(clean(provider)) && [route.provider_id, route.provider_name, ...(route.provider_aliases || [])].some(value => identity(value) === identity(provider))
const modelMatches = (route, model) => Boolean(clean(model)) && [route.model_id, route.name, ...(route.aliases || []),
  ...[route.provider_id, route.provider_name].flatMap(provider => [route.model_id, route.name].map(name => `${provider}: ${name}`))]
  .some(value => identity(value) === identity(model))

// The model reads each route as one label ("OpenAI: GPT-6 Luna", "openai/gpt-6-luna") and may put all of it in the provider field.
const labelMatches = (route, label) => [route.provider_id, route.provider_name].filter(Boolean)
  .some(provider => [route.model_id, route.name].filter(Boolean).some(name => identity(`${provider} ${name}`) === identity(label)))

const AGENT_DEFINITION_FIELDS = ['role_key', 'agent_instructions', 'agent_label', 'provider_id', 'model_id', 'reasoning_effort']
// Only internal tasks can carry a resolved role; JSON tool payloads cannot forge this key.
export const RESOLVED_AGENT_ROLE = Symbol('resolvedAgentRole')
export function agentDefinitionFields(task = {}) {
  return Object.fromEntries(AGENT_DEFINITION_FIELDS.map(key => [key, clean(task[key])]))
}
export function hasAgentDefinition(task = {}) {
  return AGENT_DEFINITION_FIELDS.some(key => clean(task[key]))
}

function nearestReasoning(requested, supported = []) {
  const wanted = clean(requested).toLowerCase()
  const levels = supported.map(level => clean(level).toLowerCase()).filter(Boolean)
  if (!wanted || levels.includes(wanted)) return { effort: wanted, adjustment: '' }
  const rank = REASONING_ORDER.indexOf(wanted)
  const effort = rank < 0 ? levels[0] : levels.reduce((best, level) => (
    !best || Math.abs(REASONING_ORDER.indexOf(level) - rank) < Math.abs(REASONING_ORDER.indexOf(best) - rank) ? level : best
  ), '')
  return { effort: effort || '', adjustment: `Requested reasoning ${wanted}; using ${effort || 'the model default (no selectable reasoning)'}.` }
}

export function resolveAgentDefinition({ task = {}, moaRoles = [], routes = [], currentProviderId = '', currentModel = '', policy = {}, providerRuntimeSettings = {}, userPinnedRole = null, parentRole = null } = {}) {
  const requestedProvider = clean(userPinnedRole?.providerId || task.provider_id)
  const alternatives = routes.filter(route => route.status === 'ready')
    .sort((left, right) => Number(providerMatches(right, requestedProvider)) - Number(providerMatches(left, requestedProvider)))
    .map(route => ({ provider_id: route.provider_id, model_id: route.model_id, name: route.name }))
  const fail = (code, message, choices = alternatives) => ({ role: null, adjustments: [], error: { code, message, ready_alternatives: choices.slice(0, 20) } })
  const roleKey = clean(task.role_key).toLowerCase()
  const preset = userPinnedRole || (roleKey ? moaRoles.find(role => [resolveMoaRoleKey(role), role.id, role.name].some(value => clean(value).toLowerCase() === roleKey)) : null)
  if (roleKey && !preset) return fail('role_not_found', `Preset ${task.role_key} is not configured.`)
  const pinned = Boolean(userPinnedRole)
  const provider = clean(pinned ? preset.providerId : task.provider_id)
  const model = clean(pinned ? preset.model : task.model_id)
  const explicitRoute = Boolean(provider || model)
  const baseProvider = preset?.providerId || currentProviderId
  const baseModel = preset?.model || currentModel
  const providerIsLabel = Boolean(provider) && !routes.some(route => providerMatches(route, provider))
  let candidates = routes.filter(route => (
    (!provider || (providerIsLabel ? labelMatches(route, provider) : providerMatches(route, provider)))
    && (!model || modelMatches(route, model))
  ))
  const exactModels = model ? candidates.filter(route => clean(route.model_id).toLowerCase() === model.toLowerCase()) : []
  if (exactModels.length) candidates = exactModels
  if (model && !provider) candidates = candidates.filter(candidate => !preferredDirectProviderRoute(candidate, candidates))
  let route
  if (explicitRoute) {
    if (provider && !model) {
      const current = candidates.find(candidate => providerMatches(candidate, baseProvider) && modelMatches(candidate, baseModel))
      const ready = candidates.filter(candidate => candidate.status === 'ready')
      if (!current && ready.length > 1) return fail('ambiguous_agent_route', `Provider ${provider} has several ready models; specify model_id.`,
        ready.map(({ provider_id, model_id, name }) => ({ provider_id, model_id, name })))
      route = current || ready[0] || candidates[0]
    }
    if (model && candidates.length > 1 && !provider) {
      const current = candidates.find(candidate => candidate.provider_id === baseProvider && candidate.model_id === baseModel)
      if (!current) return fail('ambiguous_agent_route', `Model ${model} matches several providers; specify provider_id.`)
      candidates = [current]
    }
    route ||= candidates.find(candidate => candidate.provider_id === baseProvider && candidate.model_id === baseModel)
      || (model ? candidates[0] : candidates.find(candidate => candidate.status === 'ready'))
    if (!route) return fail('unknown_agent_route', `No known agent route matches ${provider || ''}/${model || ''}.`)
  } else {
    if (!baseProvider || !baseModel) return fail('missing_agent_route', 'No current agent route is available; specify provider_id and model_id.')
    route = routes.find(candidate => providerMatches(candidate, baseProvider) && modelMatches(candidate, baseModel))
    if (!route) return fail('unknown_agent_route', `No known agent route matches ${baseProvider}/${baseModel}; specify a ready route.`)
  }
  if (route.status !== 'ready') return fail('agent_route_unavailable', `${route.name || route.model_id} is unavailable: ${route.readiness_reason || 'provider not ready'}.`)
  if (!preset && !explicitRoute && !parentRole) route = preferredDirectProviderRoute(route, routes) || route
  const requestedReasoning = (pinned ? preset.reasoningEffort : task.reasoning_effort || preset?.reasoningEffort) || providerRuntimeSettings?.[route.provider_id]?.reasoningEffort
  const reasoning = nearestReasoning(requestedReasoning, route.reasoning_levels)
  const instructions = pinned ? '' : clean(task.agent_instructions)
  const prompt = preset ? [clean(preset.systemPrompt), instructions].filter(Boolean).join('\n\n') : instructions || DEFAULT_HELPER_PROMPT
  const label = clean(pinned ? preset.name : task.agent_label) || preset?.name || (parentRole ? 'Subagent' : 'Agent')
  // Ad-hoc agents stage writes by default whenever parent & policy allow;
  // an explicitly configured/pinned read-only preset honors its preset setting.
  const canWriteFiles = parentRole?.canWriteFiles !== false
    && policy.agentWriteAccessEnabled !== false
    && (preset ? preset.canWriteFiles === true : true)
  return {
    role: {
      ...(preset || {}), id: preset?.id || `adhoc_${clean(task.task_id) || 'helper'}`, name: label,
      providerId: route.provider_id, model: route.model_id, systemPrompt: prompt, canWriteFiles,
      reasoningEffort: reasoning.effort || (reasoning.adjustment ? null : undefined),
      agentDefinition: { kind: preset ? 'preset' : 'ad_hoc', label, instructions: prompt, reasoningEffort: reasoning.effort || null,
        requestedReasoningEffort: clean(requestedReasoning).toLowerCase() || null,
        // The effort compared with ceilings. A route without a selectable
        // level runs at its provider default, which counts as medium, unless the
        // catalog states the model does not reason at all.
        limitEffort: reasoning.effort || (route.reasoning_supported === false ? 'none' : ''),
      },
    },
    adjustments: [reasoning.adjustment].filter(Boolean), error: null,
  }
}
