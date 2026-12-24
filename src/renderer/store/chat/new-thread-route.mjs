import { resolveUsableDefaultProvider } from '../../../common/api-clients/provider-readiness.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'

/**
 * The route (provider and model) the user last chose by hand. Only a pick made in the provider and
 * model menus counts; a route restored from a thread or filled in as the default does not.
 */
export function normalizeExplicitRoute(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const providerId = String(value.providerId || '').trim()
  if (!providerId) return null
  return { providerId, model: String(value.model || '').trim() }
}

// A custom model id or a model the catalog hides is a valid pick, so the model is dropped only when
// the provider says its list is complete and neither the list nor the catalog knows it.
function modelStillOffered(provider, model) {
  if (!model || provider?.capabilities?.customModelIds !== false) return true
  const listed = Array.isArray(provider.models) ? provider.models : []
  if (listed.length === 0 || listed.some((row) => String(row?.id || row || '') === model)) return true
  return Boolean(resolveRegistryModel(provider.id, model)?.model)
}

/**
 * The route a new thread starts on: the user's last explicit pick while that provider can still be
 * used, otherwise null so the configured default applies. Before the provider list has loaded the
 * pick is kept as it is, since nothing yet says it cannot be used. A model the provider no longer
 * offers is dropped, which leaves the provider's own default model.
 */
export function resolveNewThreadRoute({ lastExplicitRoute = null, providers = [] } = {}) {
  const route = normalizeExplicitRoute(lastExplicitRoute)
  if (!route) return null
  const list = Array.isArray(providers) ? providers : []
  if (list.length === 0) return route
  const provider = resolveUsableDefaultProvider(list, route.providerId)
  if (!provider || provider.id !== route.providerId) return null
  return { providerId: route.providerId, model: modelStillOffered(provider, route.model) ? route.model : '' }
}

/**
 * The route the home screen shows and starts a task on: the one a new thread gets. Without an
 * explicit pick that is the current route, or a provider that can answer when it cannot.
 */
export function resolveHomeRoute({ lastExplicitRoute = null, providers = [], selectedProvider = '', selectedModel = '' } = {}) {
  const list = Array.isArray(providers) ? providers : []
  const route = resolveNewThreadRoute({ lastExplicitRoute, providers: list })
    || normalizeExplicitRoute({ providerId: selectedProvider, model: selectedModel })
  const provider = resolveUsableDefaultProvider(list, route?.providerId)
  if (!provider) return route
  const model = provider.id === route?.providerId ? route.model : ''
  return { providerId: provider.id, model: model || String(provider.defaultModel || '') }
}

/** Puts a just created thread, already the active one, on its route: the given one, else the rule above. */
export function applyNewThreadRoute(chat, threadId, route = null) {
  const target = normalizeExplicitRoute(route)
    || resolveNewThreadRoute({ lastExplicitRoute: chat.lastExplicitRoute, providers: chat.providers })
  if (target) {
    chat.setThreadRoute(target, { threadId })
    return
  }
  const usableProvider = resolveUsableDefaultProvider(chat.providers, chat.selectedProvider)
  if (usableProvider?.id !== chat.selectedProvider) chat.setSelectedProvider(usableProvider?.id || null, { threadId })
}
