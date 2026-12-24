import { resolveRegistryModel } from '../../common/api-clients/model-registry.mjs'

const lower = value => String(value ?? '').trim().toLowerCase()

/** Match only ready direct equivalents without depending on credentials or settings. */
export function preferredDirectProviderRoute(route, routes = []) {
  if (route?.provider_id !== 'openrouter') return null
  const [vendor, ...parts] = lower(route.model_id).split('/')
  const provider = ({ google: 'gemini', 'x-ai': 'grok', xai: 'grok', mistralai: 'mistral', moonshotai: 'moonshot' })[vendor] || vendor
  if (['openrouter', 'ollama', 'lmstudio'].includes(provider) || !parts.length) return null
  const modelId = parts.join('/')
  const canonical = resolveRegistryModel(provider, modelId)?.model.id
  const identity = value => lower(value).replace(/[^a-z0-9]+/g, '')
  const names = new Set([canonical, modelId].filter(Boolean).map(identity))
  return routes.find(candidate => candidate.provider_id === provider && candidate.status === 'ready'
    && [candidate.model_id, candidate.name, ...(candidate.aliases || [])].some(value => names.has(identity(value)))) || null
}
