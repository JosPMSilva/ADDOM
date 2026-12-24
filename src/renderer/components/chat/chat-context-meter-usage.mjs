import { applySelectedContextMeterRoute } from './context-meter-selected-route.mjs'
import { localWindowEstimateContradicted, UNVERIFIED_LOCAL_CONTEXT } from '../../../common/chat/local-context-window.mjs'

function shouldEnableEmptyThreadContextLeftFallback(contextUsage = {}, { threadIsEmpty = false } = {}) {
  if (threadIsEmpty !== true) return false
  if (String(contextUsage?.usageRefreshState || '').trim().toLowerCase() === 'recalculating') return false
  const modelLimit = Number(contextUsage?.modelLimit || 0)
  if (!(modelLimit > 0)) return false
  const threadOccupancyAvailable = typeof contextUsage?.threadOccupancyAvailable === 'boolean'
    ? contextUsage.threadOccupancyAvailable
    : (typeof contextUsage?.occupancyAvailable === 'boolean' ? contextUsage.occupancyAvailable : false)
  if (threadOccupancyAvailable === true) return false
  return true
}

function applyEmptyThreadContextLeftFallback(contextUsage = {}, options = {}) {
  const emptyThreadContextLeftFallback = shouldEnableEmptyThreadContextLeftFallback(contextUsage, options)
  return {
    ...contextUsage,
    emptyThreadContextLeftFallback,
  }
}

export function providerSupportsContextMeter(provider = null) {
  return provider?.capabilities?.contextTelemetry !== false
}

export function buildContextMeterUsage(contextUsage = {}, activeModelManifest = null, options = {}) {
  contextUsage = applySelectedContextMeterRoute(contextUsage, activeModelManifest, options)
  const localSource = `${options.selectedProviderId}_live`
  if (['lmstudio', 'ollama'].includes(options.selectedProviderId)
    && activeModelManifest?.contextWindowSource === localSource
    && contextUsage.source !== 'provider_reported'
    && Number(activeModelManifest.contextWindowLastVerified) >= Number(contextUsage.limitLastVerified || 0)) {
    const limit = Number(activeModelManifest.contextWindowTokens || activeModelManifest.contextWindow)
    const remaining = Math.max(0, limit - Number(contextUsage.threadOccupancyTokens ?? contextUsage.contextOccupancyTokens ?? 0))
    contextUsage = { ...contextUsage, modelLimit: limit, source: localSource, limitProvenance: localSource,
      limitPrecision: 'exact', limitLastVerified: String(activeModelManifest.contextWindowLastVerified),
      contextRemainingTokens: remaining, remainingTokens: remaining }
  }
  if (localWindowEstimateContradicted(contextUsage)) {
    contextUsage = { ...contextUsage, modelLimit: 0, source: UNVERIFIED_LOCAL_CONTEXT,
      limitProvenance: UNVERIFIED_LOCAL_CONTEXT, limitPrecision: 'estimated' }
  }
  // Neither a disproven estimate nor a cold model's unknown window may be restored from a stale list.
  if (contextUsage.source === UNVERIFIED_LOCAL_CONTEXT) return contextUsage
  const existingLimit = Number(contextUsage?.modelLimit || 0)
  if (existingLimit > 0) {
    return applyEmptyThreadContextLeftFallback(contextUsage, options)
  }

  const fallbackLimit = Number(activeModelManifest?.contextWindowTokens || activeModelManifest?.contextWindow || 0)
  if (fallbackLimit <= 0) return contextUsage

  const fallbackProvenance = String(
    activeModelManifest?.contextWindowProvenance
    || activeModelManifest?.contextWindowSource
    || contextUsage?.limitProvenance
    || contextUsage?.source
    || 'estimated',
  )
  const fallbackPrecision = String(
    activeModelManifest?.contextWindowPrecision
    || contextUsage?.limitPrecision
    || (
      fallbackProvenance === 'provider' || fallbackProvenance === 'exact'
        ? 'exact'
        : (fallbackProvenance === 'openrouter_fallback' || fallbackProvenance === 'verified_fallback'
          ? 'verified_fallback'
          : 'estimated')
    ),
  )
  const effectiveOccupancyTokens = Number.isFinite(Number(contextUsage?.effectiveOccupancyTokens))
    ? Number(contextUsage.effectiveOccupancyTokens)
    : Number(contextUsage?.contextOccupancyTokens || 0)
  const hasExplicitOccupancy = (
    Number.isFinite(Number(contextUsage?.effectiveOccupancyTokens))
    || Number.isFinite(Number(contextUsage?.contextOccupancyTokens))
  )
  const occupancyAvailable = typeof contextUsage?.occupancyAvailable === 'boolean'
    ? contextUsage.occupancyAvailable
    : hasExplicitOccupancy
  const fallbackRemainingTokens = Math.max(0, fallbackLimit - effectiveOccupancyTokens)

  const nextUsage = {
    ...contextUsage,
    modelLimit: fallbackLimit,
    latestMeasuredTurnTokens: Number.isFinite(Number(contextUsage?.latestMeasuredTurnTokens))
      ? Number(contextUsage.latestMeasuredTurnTokens)
      : (Number.isFinite(Number(contextUsage?.totalTokens)) ? Number(contextUsage.totalTokens) : 0),
    sessionSpendTokens: Number.isFinite(Number(contextUsage?.sessionSpendTokens))
      ? Number(contextUsage.sessionSpendTokens)
      : (Number.isFinite(Number(contextUsage?.rollingTotalTokens)) ? Number(contextUsage.rollingTotalTokens) : 0),
    threadOccupancyTokens: Number.isFinite(Number(contextUsage?.threadOccupancyTokens))
      ? Number(contextUsage.threadOccupancyTokens)
      : effectiveOccupancyTokens,
    threadOccupancyAvailable: typeof contextUsage?.threadOccupancyAvailable === 'boolean'
      ? contextUsage.threadOccupancyAvailable
      : occupancyAvailable,
    threadOccupancySource: String(contextUsage?.threadOccupancySource || contextUsage?.occupancySource || 'estimated_history'),
    threadOccupancyConfidence: String(contextUsage?.threadOccupancyConfidence || contextUsage?.occupancyConfidence || 'rough_estimate'),
    threadOccupancyMethod: String(contextUsage?.threadOccupancyMethod || contextUsage?.occupancyMethod || 'history_estimate'),
    threadOccupancyProvenance: String(contextUsage?.threadOccupancyProvenance || (
      String(contextUsage?.threadOccupancyConfidence || contextUsage?.occupancyConfidence || '').trim().toLowerCase() || 'rough_estimate'
    )),
    estimatedThreadOccupancyTokens: Number.isFinite(Number(contextUsage?.estimatedThreadOccupancyTokens))
      ? Number(contextUsage.estimatedThreadOccupancyTokens)
      : (
          Number.isFinite(Number(contextUsage?.estimatedOccupancyTokens))
            ? Number(contextUsage.estimatedOccupancyTokens)
            : effectiveOccupancyTokens
        ),
    providerVerifiedThreadOccupancyTokens: Number.isFinite(Number(contextUsage?.providerVerifiedThreadOccupancyTokens))
      ? Number(contextUsage.providerVerifiedThreadOccupancyTokens)
      : null,
    contextOccupancyTokens: effectiveOccupancyTokens,
    effectiveOccupancyTokens,
    estimatedOccupancyTokens: Number.isFinite(Number(contextUsage?.estimatedOccupancyTokens))
      ? Number(contextUsage.estimatedOccupancyTokens)
      : contextUsage?.estimatedOccupancyTokens,
    contextRemainingTokens: fallbackRemainingTokens,
    remainingTokens: fallbackRemainingTokens,
    source: String(activeModelManifest?.contextWindowSource || contextUsage?.source || 'estimated'),
    limitProvenance: fallbackProvenance,
    limitPrecision: fallbackPrecision,
    limitLastVerified: String(activeModelManifest?.contextWindowLastVerified || activeModelManifest?.contextWindowVerifiedAt || contextUsage?.limitLastVerified || ''),
    occupancyAvailable,
  }
  return applyEmptyThreadContextLeftFallback(nextUsage, options)
}
