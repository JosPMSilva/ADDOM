import { formatTokenCompact } from './chat-utils.js'
import i18n from '../../i18n/init.mjs'
import { formatNumber } from '../../i18n/formatters.mjs'
import { DEFAULT_PROVIDER_TRUNCATION_SOFT_TRIGGER_PERCENT } from '../../../common/chat/provider-truncation-budget-policy.mjs'
import { normalizeAutoCompactTokenLimit, resolveAutoCompactThreshold } from '../../../common/chat/auto-compact-setting.mjs'
import { resolveRouteCompactionPoint, resolveRouteMaxCompactAtTokens } from '../../../common/chat/compaction-thresholds.mjs'
import { resolvePriceStepCompactionTokens } from '../../../common/chat/price-step-compaction.mjs'

export { formatTokenCompact }

function translateContextMeterText(key, defaultValue, options = {}) {
  if (i18n?.isInitialized === true) {
    const translated = i18n.t(key, { defaultValue, ...options })
    if (typeof translated === 'string' && translated && translated !== key) {
      return translated
    }
  }
  return String(defaultValue || '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey) => {
    const value = options?.[String(rawKey || '').trim()]
    return value == null ? '' : String(value)
  })
}

function asOptionalTokenCount(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.max(0, Math.round(n)) : null
}

function resolveThreadOccupancyState(usage = {}) {
  const explicitThreadOccupancyTokens = asOptionalTokenCount(usage?.threadOccupancyTokens)
  const effectiveOccupancyTokens = asOptionalTokenCount(usage?.effectiveOccupancyTokens)
  const legacyContextOccupancyTokens = asOptionalTokenCount(usage?.contextOccupancyTokens)
  const resolvedThreadOccupancyTokens = explicitThreadOccupancyTokens ?? effectiveOccupancyTokens ?? legacyContextOccupancyTokens
  const explicitAvailability = typeof usage?.threadOccupancyAvailable === 'boolean'
    ? usage.threadOccupancyAvailable
    : (
        typeof usage?.occupancyAvailable === 'boolean'
          ? usage.occupancyAvailable
          : null
      )

  return {
    occupancyAvailable: explicitAvailability ?? (resolvedThreadOccupancyTokens !== null),
    threadOccupancyTokens: resolvedThreadOccupancyTokens ?? 0,
  }
}

function resolveEmptyThreadFallbackState(usage = {}, modelLimit = 0, occupancyAvailable = false) {
  return (
    usage?.emptyThreadContextLeftFallback === true
    && modelLimit > 0
    && occupancyAvailable !== true
  )
}

function normalizeContextLeftFallbackMode(value = '') {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'empty_thread' || normalized === 'initial_turn') return normalized
  return 'none'
}

function formatWholePercent(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

const BREAKDOWN_LABELS = Object.freeze({ fixed: 'System and tools', summary: 'Summary', conversation: 'Conversation' })

// Splits the ring's token count by the estimated parts of the last request, so
// the rows add up to the number the ring shows.
export function buildContextBreakdownRows(breakdown = null, used = 0) {
  const total = Math.max(0, Math.round(Number(used) || 0))
  const sum = breakdown ? breakdown.fixedTokens + breakdown.summaryTokens + breakdown.historyTokens : 0
  if (!(total > 0) || !(sum > 0)) return []
  const fixed = Math.round(breakdown.fixedTokens / sum * total)
  const summary = Math.min(total - fixed, Math.round(breakdown.summaryTokens / sum * total))
  return [
    { key: 'fixed', tokens: fixed },
    { key: 'summary', tokens: summary },
    { key: 'conversation', tokens: Math.max(0, total - fixed - summary) },
  ].filter((row) => row.key !== 'summary' || row.tokens > 0)
    .map((row) => ({ ...row, percent: row.tokens / total * 100,
      label: translateContextMeterText(`core:chat.contextMeter.breakdown.${row.key}`, BREAKDOWN_LABELS[row.key]),
      value: formatTokenCompact(row.tokens) }))
}

export function buildContextMeterViewModel({
  usage = {},
  contextLeftFallbackMode = 'none',
  compact = false,
  providerRuntimeSettings = {},
} = {}) {
  const modelWindowTokens = Math.max(0, Math.round(Number(usage?.modelLimit || 0) || 0))
  const occupancy = resolveThreadOccupancyState(usage)
  const requestedFallbackMode = normalizeContextLeftFallbackMode(contextLeftFallbackMode)
  const recalculatingCompactionActive = String(usage?.usageRefreshState || '').trim().toLowerCase() === 'recalculating'
    && String(usage?.compactionScope || '').trim().toLowerCase() === 'thread_reset'
  const legacyEmptyThreadFallbackActive = resolveEmptyThreadFallbackState(
    usage,
    modelWindowTokens,
    occupancy.occupancyAvailable,
  )
  const resolvedFallbackMode = recalculatingCompactionActive
    ? 'none'
    : modelWindowTokens > 0 && occupancy.occupancyAvailable !== true
    ? (
        requestedFallbackMode !== 'none'
          ? requestedFallbackMode
          : (legacyEmptyThreadFallbackActive ? 'empty_thread' : 'none')
      )
    : 'none'
  const emptyThreadFallbackActive = resolvedFallbackMode === 'empty_thread'
  const initialTurnFallbackActive = resolvedFallbackMode === 'initial_turn'
  const fallbackActive = emptyThreadFallbackActive || initialTurnFallbackActive
  const occupancyVisible = occupancy.occupancyAvailable || fallbackActive
  const used = occupancyVisible && !fallbackActive
    ? occupancy.threadOccupancyTokens
    : 0
  // ADDOM's own count (after a compaction, or on routes that report nothing)
  // is marked so it never reads as a provider measurement.
  const usedEstimated = used > 0
    && ['calibrated_estimate', 'rough_estimate'].includes(String(usage?.threadOccupancyProvenance || ''))
  const runtime = providerRuntimeSettings?.[usage.providerId] || {}
  const userTokens = normalizeAutoCompactTokenLimit(runtime.autoCompactTokenLimit, 0)
  // The point the chat compacts at, worked out as the chat does.
  const routePoint = modelWindowTokens > 0 ? resolveRouteCompactionPoint({ providerId: usage.providerId,
    model: usage.modelId, authMethod: usage.authMethod, windowTokens: modelWindowTokens, maxOutputTokens: usage.maxOutputTokens,
    userTokens }) : null
  // The latest point the route can compact at; the popup field refuses more.
  const maxCompactAtTokens = modelWindowTokens > 0 ? resolveRouteMaxCompactAtTokens({ providerId: usage.providerId,
    model: usage.modelId, authMethod: usage.authMethod, windowTokens: modelWindowTokens, maxOutputTokens: usage.maxOutputTokens }) : 0
  // The window the route can use: an exact input cap when the provider has one.
  const modelLimit = routePoint?.inputCapTokens > 0 ? Math.min(modelWindowTokens, routePoint.inputCapTokens) : modelWindowTokens
  // A value at or above the route's point changes nothing, so the meter reads as if none were set.
  const userPointActive = userTokens > 0 && modelLimit > 0 && userTokens < modelLimit
    && userTokens <= (routePoint?.triggerTokens || userTokens)
  const userLimit = userPointActive ? userTokens : 0
  // The ring fills toward the point the chat compacts at, set or default: at 100% the chat compacts.
  const routeTrigger = Number(routePoint?.triggerTokens) || 0
  const compactionLimit = fallbackActive ? 0 : userLimit || (routeTrigger > 0 && routeTrigger < modelLimit ? routeTrigger : 0)
  const limit = compactionLimit || modelLimit
  const remaining = limit > 0 && occupancyVisible
    ? Math.max(0, limit - used)
    : 0
  const usedPercent = limit > 0 && occupancyVisible
    ? formatWholePercent((used / limit) * 100)
    : 0
  const remainingPercent = limit > 0 && occupancyVisible
    ? Math.max(0, 100 - usedPercent)
    : 0
  // Compact: a 16px ring, the height of the icons beside it in the composer's status line.
  const radius = compact ? 6.75 : 11
  const diameter = compact ? 16 : 28
  const circumference = 2 * Math.PI * radius
  const ringStyle = modelLimit > 0 && occupancyVisible
    ? (emptyThreadFallbackActive
        ? 'empty_thread_fallback'
        : (initialTurnFallbackActive ? 'initial_turn_fallback' : 'measured'))
    : 'unavailable'
  const tone = ringStyle === 'unavailable' ? 'text-text-muted'
    : usedPercent >= 90 ? 'text-danger' : usedPercent >= 75 ? 'text-warning' : 'text-accent-soft'
  const exceedsWindow = modelLimit > 0 && used > modelLimit
  const configuredThreshold = resolveAutoCompactThreshold(runtime.autoCompactTokenLimit, modelLimit,
    resolvePriceStepCompactionTokens({ providerId: usage.providerId, modelId: usage.modelId, modelLimitTokens: modelLimit,
      authMethod: usage.authMethod }))
  const pointTokens = Number(routePoint?.triggerTokens || configuredThreshold) || 0
  // The default point is approximate, so the field's placeholder shows it in round thousands.
  const shownPoint = !userPointActive && pointTokens >= 10_000 ? Math.round(pointTokens / 1_000) * 1_000 : pointTokens
  const pricePoint = routePoint?.priceSource === 'default' && routePoint.priceTriggerTokens > 0
    && routePoint.triggerTokens === routePoint.priceTriggerTokens
  const tooltipCompactionLabel = exceedsWindow && !recalculatingCompactionActive && modelLimit > 0
    ? translateContextMeterText('core:contextSafety.exceedsWindow', 'This thread exceeds the selected model’s window. Compact it before sending.')
    : ''
  // The size itself stands in the heading and the "Compact at" field; this says what happens there.
  const compactionHelpText = !(modelLimit > 0) ? ''
    : !(pointTokens > 0)
      ? translateContextMeterText('core:contextSafety.compactionPoint', 'Older messages are condensed at about {{percent}}% of the window.', { percent: DEFAULT_PROVIDER_TRUNCATION_SOFT_TRIGGER_PERCENT })
      : pricePoint && !userPointActive
        ? translateContextMeterText('core:contextSafety.compactionHelpPrice', 'At this size, before the higher price tier, older messages are summarized.')
        : translateContextMeterText('core:contextSafety.compactionHelp', 'At this size, older messages are summarized.')
  const titleOptions = { used: formatNumber(used), remaining: formatNumber(remaining),
    modelLimit: formatNumber(modelLimit), limit: formatNumber(limit), usedPercent, remainingPercent }
  const contextWindowTitle = compactionLimit > 0
    ? translateContextMeterText(
        'core:chat.contextMeter.title.compactionLimit',
        'Until compaction: {{usedPercent}}% used ({{remainingPercent}}% left), {{used}}/{{limit}} tokens used',
        titleOptions,
      )
    : translateContextMeterText(
        'core:chat.contextMeter.title.contextWindow',
        'Context window: {{usedPercent}}% used ({{remainingPercent}}% left), {{used}}/{{modelLimit}} tokens used',
        titleOptions,
      )
  const fallbackTitle = translateContextMeterText(
    emptyThreadFallbackActive
      ? 'core:chat.contextMeter.title.contextWindowEmptyThread'
      : 'core:chat.contextMeter.title.contextWindowInitialTurn',
    emptyThreadFallbackActive
      ? 'Context window: 0% used (100% left), empty thread'
      : 'Context window: 0% used (100% left), first turn',
    titleOptions,
  )
  const unavailableTitle = modelLimit > 0
    ? translateContextMeterText(
        'core:chat.contextMeter.title.contextWindowUnavailable',
        'Context window unavailable ({{modelLimit}} token limit; thread occupancy unavailable)',
        titleOptions,
      )
    : translateContextMeterText('core:chat.contextMeter.title.limitUnavailable', 'Context limit unavailable for this model')
  const recalculatingTitle = translateContextMeterText(
    'core:chat.contextMeter.title.contextWindowRecalculating',
    'Context window recalculating after compaction ({{modelLimit}} token limit)',
    titleOptions,
  )
  const title = recalculatingCompactionActive
    ? recalculatingTitle
    : ringStyle === 'unavailable'
      ? unavailableTitle
      : (fallbackActive ? fallbackTitle : contextWindowTitle)

  return {
    modelLimit,
    limitTokens: limit,
    userLimitActive: userLimit > 0,
    compactionLimitActive: compactionLimit > 0 && ringStyle === 'measured',
    windowText: formatTokenCompact(modelLimit),
    maxCompactAtTokens,
    // A value saved on a larger model is held to this model's latest point.
    userPointCapped: userTokens > 0 && maxCompactAtTokens > 0 && userTokens > maxCompactAtTokens,
    // The default point, for the popup field's placeholder.
    defaultPointTokens: userTokens > 0 ? 0 : shownPoint,
    used,
    breakdownRows: ringStyle === 'measured' && !recalculatingCompactionActive
      ? buildContextBreakdownRows(usage?.contextBreakdown, used) : [],
    remaining,
    percent: usedPercent,
    usedPercent,
    remainingPercent,
    ringPercent: usedPercent,
    occupancyAvailable: occupancy.occupancyAvailable,
    emptyThreadFallbackActive,
    initialTurnFallbackActive,
    recalculatingCompactionActive,
    radius,
    diameter,
    circumference,
    tone,
    ringStyle,
    title,
    ringAriaLabel: exceedsWindow ? `${title}. ${tooltipCompactionLabel}` : title,
    tooltipPercentLabel: ringStyle === 'unavailable'
      ? translateContextMeterText('core:chat.contextMeter.tooltipUnavailable', 'Unavailable')
      : translateContextMeterText(
          'core:chat.contextMeter.tooltipPercent',
          '{{usedPercent}}% used ({{remainingPercent}}% left)',
          { usedPercent, remainingPercent },
        ),
    tooltipTokensUsedLabel: ringStyle === 'unavailable'
      ? unavailableTitle
      : translateContextMeterText(
          'core:chat.contextMeter.tooltipTokensUsed',
          '{{used}} / {{modelLimit}} tokens used',
          {
            used: `${usedEstimated ? '≈' : ''}${formatTokenCompact(used)}`,
            modelLimit: formatTokenCompact(limit),
          },
        ),
    usedEstimated,
    tooltipCompactionLabel,
    compactionHelpText,
    tooltipLimitSourceLabel: modelLimit > 0
      ? ['provider', 'provider_reported', 'provider_response_meta', 'lmstudio_live', 'ollama_live', 'openrouter_live', 'openai_input_cap'].includes(String(usage.limitProvenance || usage.source || ''))
        // A window the provider reports needs no note; only an estimate is worth saying.
        ? ''
        : translateContextMeterText('core:chat.contextMeter.tooltipEstimatedLimit', 'Estimated window; the provider may report a different effective limit.')
      : '',
  }
}
