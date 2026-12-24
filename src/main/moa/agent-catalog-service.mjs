import crypto from 'node:crypto'

import { resolveMoaRoleKey } from '../../common/moa/moa-role-keys.mjs'
import { resolveProviderAgentReadiness } from './provider-credential-readiness.mjs'
import { buildAgentRouteCatalog, resolveAgentCatalogRoute } from './agent-route-catalog.mjs'
import { canRoleStageWrites } from './agent-file-scope.mjs'
import { readHiddenProviderIds } from './paused-providers.mjs'

function clean(value) {
  return String(value ?? '').trim()
}

function cleanList(value) {
  const rows = Array.isArray(value) ? value : [value]
  return [...new Set(rows.map((entry) => clean(entry)).filter(Boolean))].slice(0, 12)
}

function resolveSpecialties(role = {}) {
  return cleanList([
    ...(Array.isArray(role?.specialties) ? role.specialties : []),
    role?.specialty,
    role?.templateLabel,
    role?.templateId,
  ])
}

function resolveEffectiveAccess(role = {}, policy = {}) {
  return canRoleStageWrites(role, policy) ? 'staged_write' : 'read_only'
}

function capabilityClass(readiness = {}) {
  const mode = clean(readiness?.toolSupportMode).toLowerCase()
  if (readiness?.supportsTools === false) return 'unavailable'
  if (mode === 'provider_owned_runtime_only') return 'provider_owned_runtime'
  if (mode) return mode
  return readiness?.ready === true ? 'runtime_negotiated' : 'unavailable'
}

function readinessReason(readiness = {}) {
  return clean(
    readiness?.code
    || readiness?.blockedReason
    || readiness?.canonicalErrorClass
    || (readiness?.ready === true ? '' : 'provider_not_ready'),
  )
}

function defaultReadinessResolver(role = {}, options = {}) {
  return resolveProviderAgentReadiness(role?.providerId, {
    model: role?.model,
    requireConfiguredApiKey: options.requireConfiguredApiKey !== false,
    getApiKey: options.getApiKey,
    getCachedCapabilities: options.getCachedCapabilities,
    hiddenProviderIds: options.hiddenProviderIds,
  })
}

function buildCatalogRole(role = {}, policy = {}, readiness = {}) {
  const ready = readiness?.ready === true
  return {
    key: resolveMoaRoleKey(role),
    name: clean(role?.name) || '(unnamed)',
    status: ready ? 'ready' : 'unavailable',
    readiness_reason: readinessReason(readiness),
    provider_id: clean(role?.providerId).toLowerCase(),
    model: clean(role?.model),
    specialties: resolveSpecialties(role),
    effective_access: resolveEffectiveAccess(role, policy),
    capability_class: capabilityClass(readiness),
  }
}

function catalogHash(roles = [], routes = []) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ version: 1, roles, routes }))
    .digest('hex')
    .slice(0, 16)
}

function matchesRouteFilters(route, providerId, query) {
  const providerMatches = !providerId || [route.provider_id, route.provider_name, ...route.provider_aliases]
    .some(value => clean(value).toLowerCase() === providerId)
  const queryMatches = !query || [route.model_id, route.name, ...route.aliases]
    .some(value => clean(value).toLowerCase().includes(query))
  return providerMatches && queryMatches
}

export function buildAgentCatalogSnapshot({
  moaRoles = [],
  moaPolicy = {},
  requireConfiguredApiKey = moaPolicy?.requireConfiguredApiKey !== false,
  getApiKey = null,
  getCachedCapabilities = null,
  resolveReadiness = null,
  providerManifest = null,
  providerRuntimeSettings = {},
  currentProviderId = '',
  currentModel = '',
  maxRoutes = 80,
  includeUnavailable = false,
  providerId = '',
  query = '',
  hiddenProviderIds = null,
} = {}) {
  const hiddenIds = readHiddenProviderIds(hiddenProviderIds)
  const fullRoutes = buildAgentRouteCatalog({ moaRoles, requireConfiguredApiKey, getApiKey, getCachedCapabilities,
    resolveReadiness, providerManifest, providerRuntimeSettings, currentProviderId, currentModel,
    hiddenProviderIds: hiddenIds })
  const roles = (Array.isArray(moaRoles) ? moaRoles : [])
    .map((role) => {
      const readinessOptions = {
        requireConfiguredApiKey,
        getApiKey,
        getCachedCapabilities,
        hiddenProviderIds: hiddenIds,
      }
      // A preset saved on a paused provider stays listed but never runs.
      const readiness = hiddenIds.includes(clean(role?.providerId).toLowerCase())
        ? resolveProviderAgentReadiness(role?.providerId, { hiddenProviderIds: hiddenIds })
        : typeof resolveReadiness === 'function'
          ? resolveReadiness(role, readinessOptions)
          : defaultReadinessResolver(role, readinessOptions)
      const route = resolveAgentCatalogRoute(fullRoutes, { providerId: role.providerId, modelId: role.model }).route
      const effectiveReadiness = route?.status === 'unavailable' && readiness?.ready === true
        ? { ...readiness, ready: false, code: route.readiness_reason }
        : readiness
      return { ...buildCatalogRole(role, moaPolicy, effectiveReadiness),
        reasoning_effort: clean(role.reasoning_effort || role.reasoningEffort),
        ...(route ? { reasoning_levels: route.reasoning_levels, tools: route.tools, vision: route.vision,
          web: route.web, context: route.context, cost: route.cost, local: route.local } : {}) }
    })
    .filter((role) => role.key)
    .sort((left, right) => left.key.localeCompare(right.key))
  const readyRoleCount = roles.filter((role) => role.status === 'ready').length
  const readyRouteCount = fullRoutes.filter(route => route.status === 'ready').length
  const providerFilter = clean(providerId).toLowerCase()
  const queryFilter = clean(query).toLowerCase()
  const eligibleRoutes = fullRoutes.filter(route => (includeUnavailable || route.status === 'ready')
    && matchesRouteFilters(route, providerFilter, queryFilter))
    .sort((left, right) => Number(right.is_current) - Number(left.is_current)
      || Number(right.status === 'ready') - Number(left.status === 'ready')
      || left.provider_id.localeCompare(right.provider_id)
      || Number(left.model_id.startsWith('~')) - Number(right.model_id.startsWith('~')))
  const cap = Number.isFinite(Number(maxRoutes)) ? Math.max(0, Math.floor(Number(maxRoutes))) : 80
  const routes = eligibleRoutes.slice(0, cap)
  const routesByProvider = [...new Set(routes.map(route => route.provider_id))].map(provider_id => ({
    provider_id, provider_name: routes.find(route => route.provider_id === provider_id).provider_name,
    model_ids: routes.filter(route => route.provider_id === provider_id).map(route => route.model_id),
  }))

  const snapshot = {
    version: 1,
    hash: catalogHash(roles, fullRoutes),
    role_count: roles.length,
    ready_role_count: readyRoleCount,
    unavailable_role_count: Math.max(0, roles.length - readyRoleCount),
    roles,
    route_count: fullRoutes.length,
    ready_route_count: readyRouteCount,
    unavailable_route_count: fullRoutes.length - readyRouteCount,
    matched_route_count: eligibleRoutes.length,
    omitted_route_count: eligibleRoutes.length - routes.length,
    routes_truncated: eligibleRoutes.length > routes.length,
    routes,
    routes_by_provider: routesByProvider,
  }
  // Runtime resolution needs the complete snapshot; tool JSON must stay bounded.
  Object.defineProperty(snapshot, 'full_routes', { value: fullRoutes, enumerable: false })
  return snapshot
}
