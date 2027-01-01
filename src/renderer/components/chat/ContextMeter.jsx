import React, { useId } from 'react'
import { buildContextMeterViewModel } from './context-meter-view-model.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import SpendSummary from './SpendSummary.jsx'
import Icon from '../ui/Icon.jsx'
import useSettingsStore from '../../store/useSettingsStore.js'
import useAppStore from '../../store/useAppStore.js'
import useChatStore from '../../store/useChatStore.js'
import {
  autoCompactConfiguredProviderIds,
  floorCompactTokenLimit,
  formatAutoCompactDraft,
  formatAutoCompactShortDraft,
} from '../../../common/chat/auto-compact-setting.mjs'
import useAutoCompactValue from '../settings/use-auto-compact-value.js'
import { formatTokenCompact } from './chat-utils.js'
import useMenuInlineFit from './use-menu-inline-fit.js'
import useMenuBlockFit from './use-menu-block-fit.js'

const AUTO_COMPACT_SETTINGS_TARGET = Object.freeze({ categoryId: 'providers', sectionId: 'auto-compact' })
// Moving from the ring to the panel crosses a small gap, so closing on hover waits briefly.
const HOVER_CLOSE_DELAY_MS = 150
// Conversation shares the ring's colour; it is the part compaction shortens.
// Steps of one accent, not separate hues: some themes map info and accent to the same colour.
const BREAKDOWN_SWATCH = Object.freeze({ fixed: 'bg-text-muted/60', summary: 'bg-accent/40', conversation: 'bg-accent' })

// Hover and keyboard focus show the panel; a click on the ring keeps it open until Escape, a click elsewhere
// or another click on the ring. A dismissal holds until the pointer or focus comes back from outside.
function useMeterPanel() {
  const rootRef = React.useRef(null)
  const ringRef = React.useRef(null)
  const closeTimerRef = React.useRef(null)
  const [hovered, setHovered] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const [pinned, setPinned] = React.useState(false)
  const [dismissed, setDismissed] = React.useState(false)
  const open = !dismissed && (hovered || focused || pinned)
  const close = () => { setPinned(false); setDismissed(true) }

  React.useEffect(() => () => clearTimeout(closeTimerRef.current), [])
  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (rootRef.current?.contains(event.target)) return
      setPinned(false)
      setFocused(false)
    }
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      if (rootRef.current?.contains(document.activeElement)) ringRef.current?.focus()
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const rootProps = {
    ref: rootRef,
    onPointerEnter: () => { clearTimeout(closeTimerRef.current); setHovered(true); setDismissed(false) },
    onPointerLeave: () => {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = setTimeout(() => setHovered(false), HOVER_CLOSE_DELAY_MS)
    },
    // A mouse click also focuses the ring; only keyboard focus opens the panel on its own.
    onFocus: (event) => {
      if (!rootRef.current?.contains(event.relatedTarget)) setDismissed(false)
      if (event.target !== ringRef.current || event.target.matches(':focus-visible')) setFocused(true)
    },
    // Closing makes the panel inert, which moves focus out of it; that must not reopen it under the pointer.
    onBlur: (event) => {
      if (rootRef.current?.contains(event.relatedTarget)) return
      setFocused(false)
      setPinned(false)
    },
  }
  const toggle = () => {
    if (pinned) { close(); return }
    setDismissed(false)
    setPinned(true)
  }
  return { open, close, toggle, rootProps, ringRef }
}

// The provider's "compact at" value, edited where the user reads the meter. Empty means the default.
// Whole thousands read as typed ("35k"); other counts keep one decimal ("27.4k").
const shortTokens = (tokens) => tokens % 1_000 === 0 ? formatAutoCompactDraft(tokens) : formatTokenCompact(tokens)

// A value above the latest point this model can compact at is refused and the field goes back to the
// value in force; one saved on a larger model reads as that point, which one quiet line explains.
// The pill holds the value and the reset, and grows with the value; the settings button stands beside it.
function MeterCompactAtField({ providerId, value, maxTokens, capped, placeholderTokens, open, onOpenSettings, t }) {
  const id = useId()
  const inputRef = React.useRef(null)
  const { draft, error, saved, editDraft, save, commitDraft, cancelDraft } = useAutoCompactValue({ providerId, value, t, maxTokens,
    formatTokens: shortTokens, enforce: true, formatDraft: formatAutoCompactShortDraft })
  const placeholder = placeholderTokens > 0 ? formatAutoCompactDraft(placeholderTokens) : t('settings:blocks.autoCompact.placeholder', { defaultValue: 'Default' })
  const settingsLabel = t('core:chat.contextMeter.compactionSettings', { defaultValue: 'Compaction settings' })
  const resetLabel = t('settings:blocks.autoCompact.reset', { defaultValue: 'Use default' })
  // Closing the panel clears any refusal and reverts an uncommitted or invalid draft to the value in force.
  const cancelDraftRef = React.useRef(cancelDraft)
  cancelDraftRef.current = cancelDraft
  React.useEffect(() => { if (!open) cancelDraftRef.current() }, [open])
  return (
    <div data-ui="context-meter-compact-at" className="mt-2 border-t border-surface-border pt-2">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 flex-1 truncate text-[11px] font-medium text-text-secondary">
          {t('core:chat.contextMeter.compactAt', { defaultValue: 'Compact at' })}
        </label>
        <span className="group flex h-6 shrink-0 items-center rounded-md border border-surface-border bg-surface transition-colors focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/20">
          {/* A hidden copy of the text sizes the input, so any value fits exactly. */}
          <span className="inline-grid h-full">
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 whitespace-pre px-1.5 text-[11px] tabular-nums">{draft || placeholder}</span>
          <input
            ref={inputRef}
            id={id}
            type="text"
            inputMode="numeric"
            size={1}
            data-ui="context-meter-compact-at-input"
            value={draft}
            placeholder={placeholder}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => editDraft(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); commitDraft() }
              else if (event.key === 'Escape') cancelDraft()
            }}
            className="col-start-1 row-start-1 h-full w-full min-w-0 bg-transparent px-1.5 text-right text-[11px] tabular-nums text-text-primary outline-none placeholder:text-text-muted"
          />
          </span>
          {saved > 0 ? (
            <button
              type="button"
              data-ui="context-meter-compact-at-reset"
              onClick={() => {
                save(0)
                inputRef.current?.focus()
              }}
              aria-label={resetLabel}
              title={resetLabel}
              className="mr-0.5 flex h-5 w-5 items-center justify-center rounded text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Icon name="arrow-counter-clockwise" size={11} />
            </button>
          ) : null}
        </span>
        <button
          type="button"
          data-ui="context-meter-compaction-settings"
          onClick={onOpenSettings}
          aria-label={settingsLabel}
          title={settingsLabel}
          className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-surface-panel hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <Icon name="sliders-horizontal" size={12} />
        </button>
      </div>
      {error ? <p id={`${id}-error`} role="alert" className="mt-1 text-[11px] leading-snug text-danger-soft">{error}</p>
        : capped ? (
          <p data-ui="context-meter-compact-at-capped" className="mt-1 text-[11px] leading-snug text-text-tertiary">
            {t('core:chat.contextMeter.compactAtCapped', { defaultValue: 'Compacts at {{max}}, the most this model allows.', max: shortTokens(floorCompactTokenLimit(maxTokens)) })}
          </p>
        ) : null}
    </div>
  )
}

export default function ContextMeter({
  usage,
  activeThreadIsEmpty = false,
  activeThreadContextFallbackMode = 'none',
  compact = false,
}) {
  const { t } = useRendererTranslation(['core', 'settings'])
  const providerRuntimeSettings = useSettingsStore(state => state.coreSettings?.providerRuntimeSettings)
  const providers = useChatStore(state => state.providers)
  const openSettingsTarget = useAppStore(state => state.openSettingsTarget)
  const tooltipId = useId()
  const panelId = useId()
  const panel = useMeterPanel()
  const panelRef = React.useRef(null)
  // The panel stays centred over the ring; the fit only moves it when the pane edge would clip it.
  const panelStyle = useMenuInlineFit(panel.open, panelRef, compact)
  const panelBlockStyle = useMenuBlockFit(panel.open, panelRef, panel.ringRef, compact)
  const vm = buildContextMeterViewModel({
    usage: {
      ...(usage && typeof usage === 'object' ? usage : {}),
      ...(activeThreadIsEmpty === true ? { emptyThreadContextLeftFallback: true } : {}),
    },
    contextLeftFallbackMode: activeThreadContextFallbackMode,
    compact,
    providerRuntimeSettings,
  })
  const {
    modelLimit,
    tone,
    diameter,
    radius,
    circumference,
    ringStyle,
    ringPercent,
    usedPercent,
    ringAriaLabel,
    tooltipPercentLabel,
    tooltipTokensUsedLabel,
    tooltipCompactionLabel,
    compactionHelpText,
    tooltipLimitSourceLabel,
    breakdownRows,
    compactionLimitActive,
    windowText,
    defaultPointTokens,
    maxCompactAtTokens,
    userPointCapped,
  } = vm

  const resolvedRingPercent = modelLimit > 0
    ? Math.max(0, Math.min(100, Math.round(ringPercent)))
    : 0
  const ringStrokeOffset = circumference - ((resolvedRingPercent / 100) * circumference)
  const unavailableRing = ringStyle === 'unavailable'
  // An unknown occupancy shows the still track and "?" only: a dashed or very short arc on a faint
  // track reads as a loading spinner.
  const ringDasharray = circumference
  // An icon's stroke weight at the compact size.
  const ringStrokeWidth = compact ? 1.75 : 2.6
  const ringDashoffset = unavailableRing ? circumference : ringStrokeOffset
  const windowTitle = t('core:chat.contextMeter.tooltipTitle', { defaultValue: 'Context window' })
  const tooltipTitle = compactionLimitActive
    ? t('core:chat.contextMeter.tooltipTitleCompaction', { defaultValue: 'Until compaction' })
    : windowTitle
  // What happens at that size, and the model's own window: worth a hover, not a line each.
  const headingHint = [
    userPointCapped ? '' : compactionHelpText,
    compactionLimitActive ? `${windowTitle}: ${windowText}` : '',
  ].filter(Boolean).join(' ')
  const settingsAvailable = Boolean(usage?.providerId)
    && autoCompactConfiguredProviderIds(providers).includes(usage.providerId)
  const openCompactionSettings = () => {
    panel.close()
    openSettingsTarget?.(AUTO_COMPACT_SETTINGS_TARGET)
  }

  return (
    <div
      {...panel.rootProps}
      className="group/context-meter relative"
      data-ui="context-meter"
      data-open={panel.open ? 'true' : undefined}
    >
      <button
        ref={panel.ringRef}
        type="button"
        data-ui="context-meter-ring"
        className={[
          compact
            // The status line's button size, like the agents and more buttons beside it.
            ? 'relative flex h-7 w-7 items-center justify-center rounded-full transition-colors'
            : 'relative flex h-10 w-10 items-center justify-center rounded-full transition-colors',
          '',
        ].join(' ')}
        aria-label={ringAriaLabel}
        aria-describedby={tooltipId}
        aria-expanded={panel.open}
        aria-controls={panelId}
        onClick={panel.toggle}
      >
        <div className="relative" style={{ width: diameter, height: diameter }}>
          <span
            className={`pointer-events-none absolute left-1/2 top-1/2 ${compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} -translate-x-1/2 -translate-y-1/2 rounded-full bg-transparent transition-colors group-hover/context-meter:bg-accent-soft/18 group-focus-visible/context-meter:bg-accent-soft/24`}
            aria-hidden="true"
          />
          {unavailableRing && (
            <span
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${compact ? 'text-[8px]' : 'text-[10px]'} font-semibold uppercase tracking-wide text-text-muted`}
              aria-hidden="true"
            >
              ?
            </span>
          )}
          <svg width={diameter} height={diameter} viewBox={`0 0 ${diameter} ${diameter}`} className="-rotate-90">
            <circle data-meter-track="true" cx={diameter / 2} cy={diameter / 2} r={radius} stroke="var(--color-text-muted)" opacity="0.5" strokeWidth={ringStrokeWidth} fill="none" />
            <circle
              cx={diameter / 2}
              cy={diameter / 2}
              r={radius}
              stroke="currentColor"
              strokeWidth={ringStrokeWidth}
              fill="none"
              strokeLinecap={unavailableRing ? 'butt' : 'round'}
              strokeDasharray={ringDasharray}
              strokeDashoffset={ringDashoffset}
              className={tone}
              data-meter-ring={ringStyle}
            />
          </svg>
        </div>
        <span className="sr-only">{ringAriaLabel}</span>
      </button>

      <div
        ref={panelRef}
        id={panelId}
        data-ui="context-meter-panel"
        style={{ ...panelStyle, ...panelBlockStyle }}
        aria-hidden={panel.open ? undefined : 'true'}
        inert={panel.open ? undefined : true}
        className={[
          'absolute bottom-[calc(100%+8px)] left-1/2 z-[72] w-[13rem] max-w-[var(--menu-inline-available,100vw)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-lg border border-surface-border bg-surface-raised px-2.5 py-2.5 text-left shadow-[0_16px_34px_rgb(var(--theme-deep-cool-shadow-rgb)_/_0.32)] transition-none',
          // Stay hidden until the layout effect has fitted it; never paint a position reset on close.
          panel.open && panelStyle && panelBlockStyle ? 'visible' : 'pointer-events-none invisible',
        ].join(' ')}
      >
        <div id={tooltipId}>
          {/* The panel says each thing once: the limit is the field below, the room left is the empty bar. */}
          <p title={headingHint || undefined} className="flex items-baseline justify-between gap-4 text-[11px] font-medium text-text-secondary">
            <span>{tooltipTitle}</span>
            <span data-ui="context-meter-percent" className="tabular-nums text-text-primary">{tooltipPercentLabel}</span>
          </p>
          {headingHint ? <p data-ui="context-meter-hint" className="sr-only">{headingHint}</p> : null}
          {breakdownRows.length === 0 && <p data-ui="context-meter-used" className="mt-1 text-[11px] leading-snug text-text-tertiary">{tooltipTokensUsedLabel}</p>}
          {breakdownRows.length > 0 && (
            <div data-ui="context-meter-breakdown" className="mt-2 text-left">
              <div aria-hidden="true" className="flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-surface-border/60">
                {/* Filled only as far as the context is used, so the empty part is the room left. */}
                {breakdownRows.map((row) => row.tokens > 0 && (
                  <span key={row.key} className={BREAKDOWN_SWATCH[row.key]} style={{ width: `${row.percent * Math.min(100, usedPercent) / 100}%` }} />
                ))}
              </div>
              <ul aria-label={t('core:chat.contextMeter.breakdown.label')} className="mt-1.5 space-y-0.5">
                {breakdownRows.map((row) => (
                  <li key={row.key} data-breakdown={row.key} className="flex items-center gap-1.5 text-[11px] leading-snug text-text-secondary">
                    <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${BREAKDOWN_SWATCH[row.key]}`} />
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    <span className="tabular-nums text-text-tertiary">{row.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tooltipLimitSourceLabel && <p className="mt-2 text-[11px] leading-snug text-text-muted">{tooltipLimitSourceLabel}</p>}
          {usage?.threadSpend && <div className="mt-2 border-t border-surface-border pt-2"><SpendSummary spend={usage.threadSpend} thread /></div>}
          {tooltipCompactionLabel ? (
            <p className="mt-3 text-[11px] font-medium leading-snug text-text-muted">
              {tooltipCompactionLabel}
            </p>
          ) : null}
        </div>
        {settingsAvailable ? (
          <MeterCompactAtField
            key={usage.providerId}
            providerId={usage.providerId}
            value={providerRuntimeSettings?.[usage.providerId]?.autoCompactTokenLimit}
            maxTokens={maxCompactAtTokens}
            capped={userPointCapped}
            open={panel.open}
            placeholderTokens={defaultPointTokens}
            onOpenSettings={openCompactionSettings}
            t={t}
          />
        ) : null}
      </div>
    </div>
  )
}
