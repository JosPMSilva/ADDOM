import React from 'react'
import FieldRow from '../ui/FieldRow.jsx'
import Icon from '../ui/Icon.jsx'
import useSettingsStore from '../../store/useSettingsStore.js'
import useChatStore from '../../store/useChatStore.js'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { floorCompactTokenLimit, formatAutoCompactDraft } from '../../../common/chat/auto-compact-setting.mjs'
import useAutoCompactValue from './use-auto-compact-value.js'
import { autoCompactSliderBounds, percentForTokens, resolveAutoCompactReference, tokensForPercent } from './auto-compact-control-model.mjs'

const KEY = 'settings:blocks.autoCompact'

function formatTokens(value) {
  try {
    return new Intl.NumberFormat(document.documentElement.lang || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  } catch {
    return String(value)
  }
}

function describeReference(reference, t) {
  if (reference.windowTokens <= 0) {
    return t(`${KEY}.windowUnknown`, { defaultValue: 'This model’s context window is not known, so set a token count.' })
  }
  const options = { model: reference.modelLabel, window: formatTokens(reference.windowTokens) }
  return t(`${KEY}.windowSize`, { defaultValue: '{{model}} has a context window of {{window}} tokens.', ...options })
}

// One control for a provider: the slider sets a percent of the reference window, the field the same value in tokens.
function AutoCompactRow({ providerId, name, value, reference, t }) {
  const windowTokens = reference.windowTokens
  const maxTokens = reference.maxTokens
  const bounds = autoCompactSliderBounds(windowTokens, maxTokens)
  const { draft, preview, error, shownTokens, editDraft, previewTokens, save, commitDraft } = useAutoCompactValue({ providerId, value, t, maxTokens, formatTokens })
  const id = `auto-compact-${providerId}`
  const keyTimerRef = React.useRef(null)
  React.useEffect(() => () => clearTimeout(keyTimerRef.current), [])
  const previewRef = React.useRef(null)
  previewRef.current = preview
  const commitSlider = () => { clearTimeout(keyTimerRef.current); if (previewRef.current) save(previewRef.current) }
  // Arrow keys move in steps, so the value is saved once the keys stop.
  const commitSliderSoon = () => { clearTimeout(keyTimerRef.current); keyTimerRef.current = setTimeout(commitSlider, 500) }

  const custom = shownTokens > 0
  const showSlider = Boolean(bounds) && (custom || reference.defaultTokens > 0)
  // The thumb stays inside the slider; the number always tells the value's real share of the window.
  const actualPercent = custom && windowTokens > 0 ? shownTokens / windowTokens * 100 : 0
  const sliderPercent = custom && bounds
    ? Math.min(bounds.max, Math.max(bounds.min, Math.round(actualPercent)))
    : bounds ? Math.min(bounds.max, Math.max(bounds.min, percentForTokens(reference.defaultTokens, windowTokens) || bounds.max)) : 0
  let percentLabel = custom ? `${Math.round(actualPercent)}%` : `${sliderPercent}%`
  if (custom && actualPercent > 0 && actualPercent < 0.5) percentLabel = '<1%'
  // A value saved on a larger model of this provider is held to this model's latest point.
  const aboveWindow = custom && maxTokens > 0 && shownTokens > maxTokens
  const defaultTokens = reference.defaultTokens
  const defaultHint = defaultTokens && reference.defaultSource === 'price_step'
      ? t(`${KEY}.defaultPriceStep`, { defaultValue: 'Default: about {{tokens}} tokens, before the higher price tier.', tokens: formatTokens(defaultTokens) })
      : defaultTokens
        ? t(`${KEY}.defaultWindow`, { defaultValue: 'Default: compacts at about {{tokens}} tokens, leaving room for replies.', tokens: formatTokens(defaultTokens) })
        : t(`${KEY}.defaultWindowOnly`, { defaultValue: 'Default: the model’s full context window.' })
  let hint = custom ? t(`${KEY}.customHint`, { defaultValue: 'Older messages are condensed once the conversation reaches this size.' }) : defaultHint
  if (aboveWindow) {
    hint = t(`${KEY}.aboveWindow`, { defaultValue: '{{model}} compacts at {{max}} tokens at the latest, so this value compacts there.', model: reference.modelLabel, max: formatTokens(floorCompactTokenLimit(maxTokens)) })
  }

  return (
    <FieldRow
      label={name}
      htmlFor={id}
      description={describeReference(reference, t)}
      status={(
        <span id={`${id}-hint`} className={aboveWindow ? 'text-warning' : undefined}>
          {hint}
          {error ? <span id={`${id}-error`} role="alert" className="block text-danger-soft">{error}</span> : null}
        </span>
      )}
    >
      <div className="flex items-center gap-2" data-ui={`settings-auto-compact-control-${providerId}`}>
        {/* The reset slot keeps its width, so the slider doesn't move when it appears. */}
        <span className="flex w-6 shrink-0 justify-center">
          {custom && !preview ? (
            <button
              type="button"
              data-ui={`settings-auto-compact-reset-${providerId}`}
              onClick={() => save(0)}
              aria-label={t(`${KEY}.reset`, { defaultValue: 'Use default' })}
              title={t(`${KEY}.reset`, { defaultValue: 'Use default' })}
              className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
            >
              <Icon name="arrow-counter-clockwise" size={13} />
            </button>
          ) : null}
        </span>
        {showSlider ? (
          <>
            <input
              type="range"
              data-ui-range=""
              data-ui={`settings-auto-compact-slider-${providerId}`}
              min={bounds.min}
              max={bounds.max}
              step={1}
              value={sliderPercent}
              aria-label={t(`${KEY}.sliderLabel`, { defaultValue: '{{provider}}: compact at this percent of the context window', provider: name })}
              aria-valuetext={percentLabel}
              onChange={(event) => previewTokens(tokensForPercent(Number(event.target.value), windowTokens))}
              onPointerUp={commitSlider}
              onKeyUp={commitSliderSoon}
              onBlur={commitSlider}
              className={`w-32 ${custom ? '' : 'opacity-60'}`}
              style={{ '--range-fill': `${((sliderPercent - bounds.min) / (bounds.max - bounds.min)) * 100}%` }}
            />
            <span data-ui={`settings-auto-compact-percent-${providerId}`} className="w-11 shrink-0 text-right text-[13px] tabular-nums text-text-primary">{percentLabel}</span>
          </>
        ) : null}
        <span className="flex h-7 shrink-0 items-center rounded-md border border-surface-border bg-surface transition-colors focus-within:border-accent/60 focus-within:ring-1 focus-within:ring-accent/20">
          <input
            id={id}
            type="text"
            inputMode="numeric"
            data-ui={`settings-auto-compact-${providerId}`}
            value={draft}
            placeholder={defaultTokens ? formatAutoCompactDraft(defaultTokens) : t(`${KEY}.placeholder`, { defaultValue: 'Default' })}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
            onChange={(event) => editDraft(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => { if (event.key === 'Enter') commitDraft() }}
            className="h-full w-20 bg-transparent px-2 text-right text-[13px] tabular-nums text-text-primary outline-none placeholder:text-text-muted"
          />
          <span className="min-w-[3.25rem] pr-2 text-[13px] text-text-muted">{t(`${KEY}.unit`, { defaultValue: 'tokens' })}</span>
        </span>
      </div>
    </FieldRow>
  )
}

export default function ProviderAutoCompactBlock({ providerIds = [] }) {
  const t = useSettingsTranslator(['settings'])
  const runtime = useSettingsStore((state) => state.coreSettings?.providerRuntimeSettings)
  const providers = useChatStore((state) => state.providers)
  const selectedProvider = useChatStore((state) => state.selectedProvider)
  const selectedModel = useChatStore((state) => state.selectedModel)
  const modelByProvider = useChatStore((state) => state.modelByProvider)
  return (
    <div data-ui="settings-auto-compact" className="contents">
      {providerIds.map((providerId) => (
        <AutoCompactRow
          key={providerId}
          providerId={providerId}
          name={String(providers?.find((entry) => entry?.id === providerId)?.name || providerId)}
          value={runtime?.[providerId]?.autoCompactTokenLimit}
          reference={resolveAutoCompactReference({
            providerId, providers, selectedProvider, selectedModel, modelByProvider, runtimeSettings: runtime?.[providerId],
          })}
          t={t}
        />
      ))}
    </div>
  )
}
