import React from 'react'
import useVaultStore from '../../store/useVaultStore.js'
import { providerIsUsable } from '../../../common/api-clients/provider-readiness.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { ChevronDownIcon } from './chat-header-control-ornaments.jsx'
import useMenuInlineFit from './use-menu-inline-fit.js'
import { getLogoUrl } from '../../utils/model-logos.js'
import { POPUP_LISTBOX, usePopupKeyboard } from '../ui/popup-keyboard.mjs'
import Icon from '../ui/Icon.jsx'
import { modelSelectorDetails, shortModelLabel, shortProviderLabel } from './model-selector-details.mjs'
import { ProviderMark } from './ProviderMark.jsx'
import { RAIL_LABEL_TEXT } from './rail-label-text.mjs'

const MANUAL_GROUP_COLLAPSE = '__manual_group_collapse__'

export default function ProviderModelSelectorMenus({
  providerMenuRef,
  modelMenuRef,
  providerMenuOpen = false,
  effectiveModelMenuOpen = false,
  providerLabel: providerLabelProp = '',
  configured = [],
  selectedProvider = '',
  activeProvider = null,
  modelList = [],
  modelMenuTopContent = null,
  modelMenuBottomContent = null,
  modelGroups = [],
  expandedGroup = '',
  setProviderMenuOpen = () => {},
  setModelMenuOpen = () => {},
  modelMenuOpenOverride = undefined,
  setExpandedGroup = () => {},
  selectedModelValue = '',
  onProviderOptionSelect = () => {},
  onModelOptionSelect = () => {},
  onManageProviders = null,
  manageProvidersLabel = 'Manage providers…',
  trailingContent = null,
  modelTriggerMark = null,
  modelTriggerMarkLabel = '',
}) {
  const { t } = useRendererTranslation(['core'])
  const providerLabel = providerLabelProp || t('core:uiLabels.provider')
  const providerTriggerLabel = providerLabelProp ? shortProviderLabel(activeProvider?.id || selectedProvider, providerLabel) : providerLabel
  const selectedModelText = String(
    modelGroups
      .flatMap((groupEntry) => groupEntry.options || [])
      .find((option) => option.id === selectedModelValue)?.displayLabel
    || selectedModelValue
    || activeProvider?.defaultModel
    || '',
  )
  const selectedModelLabel = selectedModelText || t('core:uiLabels.model')
  const modelProviderId = activeProvider?.id || selectedProvider
  const selectedModelGroup = React.useMemo(() => {
    const selectedId = String(selectedModelValue || '').trim()
    if (!selectedId) return ''
    const groupEntry = modelGroups.find((entry) => (
      Array.isArray(entry?.options)
      && entry.options.some((option) => String(option?.id || '').trim() === selectedId)
    ))
    return String(groupEntry?.group || '').trim()
  }, [modelGroups, selectedModelValue])
  const effectiveExpandedGroup = expandedGroup === MANUAL_GROUP_COLLAPSE
    ? ''
    : (String(expandedGroup || '').trim() || selectedModelGroup)
  const providerTriggerRef = React.useRef(null)
  const modelTriggerRef = React.useRef(null)
  const providerListRef = React.useRef(null)
  const modelListRef = React.useRef(null)
  const providerMenuFit = useMenuInlineFit(providerMenuOpen, providerListRef)
  const modelMenuFit = useMenuInlineFit(effectiveModelMenuOpen, modelListRef)

  // One read of the provider list; it also asks Ollama and LM Studio whether they are running.
  React.useEffect(() => {
    if (providerMenuOpen || effectiveModelMenuOpen) void useVaultStore.getState().reloadProvidersQuietly()
  }, [providerMenuOpen, effectiveModelMenuOpen])

  // Opening a list moves focus to the current choice; arrows, Home/End and typeahead move
  // between options (and the controls marked data-listbox-nav); Escape and Tab close it and
  // return focus to its trigger. Tab from an option reaches a text field in the popup first.
  const providerKeyboard = usePopupKeyboard({
    open: providerMenuOpen,
    kind: POPUP_LISTBOX,
    popupRef: providerListRef,
    triggerRef: providerTriggerRef,
    onClose: (returnFocus) => {
      setProviderMenuOpen(false)
      if (returnFocus) providerTriggerRef.current?.focus?.()
    },
  })
  const modelKeyboard = usePopupKeyboard({
    open: effectiveModelMenuOpen,
    kind: POPUP_LISTBOX,
    popupRef: modelListRef,
    triggerRef: modelTriggerRef,
    onClose: (returnFocus) => {
      if (typeof modelMenuOpenOverride !== 'boolean') setModelMenuOpen(false)
      if (returnFocus) modelTriggerRef.current?.focus?.()
    },
  })

  // Choosing an option unmounts it; keep keyboard focus on the menu's trigger instead of the page.
  const selectAndReturnFocus = (triggerRef, select) => {
    triggerRef.current?.focus?.()
    select()
  }

  return (
    // The provider's mark, the model and reasoning read as one phrase: no fill or dividers; each
    // part shows it opens a menu on hover.
    <div className="relative flex min-w-0 max-w-full items-center" data-ui="provider-model-pill">
      <div className="relative flex min-w-0 items-center" data-ui="provider-model-selector">
        <div ref={providerMenuRef} className="relative flex w-fit max-w-[9rem] shrink-0">
          <button
            ref={providerTriggerRef}
            type="button"
            onClick={() => {
              setProviderMenuOpen((prev) => !prev)
              setModelMenuOpen(false)
            }}
            className={[
              'relative inline-flex h-7 max-w-full items-center rounded-lg px-1.5 text-[11.5px] transition-colors',
              providerMenuOpen
                ? 'bg-surface-border/40 text-text-primary'
                : 'text-text-secondary hover:bg-surface-border/30 hover:text-text-primary',
            ].join(' ')}
            aria-haspopup="listbox"
            aria-expanded={providerMenuOpen}
            aria-label={providerLabelProp ? `${t('core:uiLabels.provider')}: ${providerLabel}` : providerLabel}
            title={providerLabel}
            data-ui="provider-model-selector-provider-trigger"
          >
            <ProviderMark providerId={modelProviderId} logoUrl={getLogoUrl(activeProvider?.logoPath || configured.find((row) => row?.id === selectedProvider)?.logoPath)} label={providerTriggerLabel} />
          </button>

          {providerMenuOpen && (
            <div
              ref={providerListRef}
              {...providerKeyboard}
              className="absolute bottom-[calc(100%+6px)] left-0 z-[70] w-max min-w-[min(9rem,var(--menu-inline-available,100vw))] max-w-[min(14rem,88vw,var(--menu-inline-available,100vw))] rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.28)]"
              style={providerMenuFit}
              data-ui="provider-model-selector-provider-menu"
            >
              <div className="max-h-56 overflow-y-auto pr-0.5" role="listbox" aria-label={t('core:uiLabels.provider')}>
                {/* Only providers that can answer now are listed: a local model that is not running, or a
                   provider without a connection, stays in Settings. */}
                {configured.filter(providerIsUsable).map((provider) => {
                  const providerId = String(provider?.id || '').trim()
                  if (!providerId) return null
                  const optionLabel = String(provider?.name || providerId)
                  const selected = providerId === String(selectedProvider || '').trim()
                  return (
                    <button
                      key={providerId}
                      type="button"
                      tabIndex={-1}
                      onClick={() => selectAndReturnFocus(providerTriggerRef, () => onProviderOptionSelect(providerId))}
                      className={[
                        'flex min-h-7 w-full items-center gap-2 rounded-md border border-transparent px-2 py-1 text-left text-[11px] transition-colors hover:bg-surface-panel-alt hover:text-text-primary focus-inset',
                        selected ? 'font-medium text-text-primary' : 'text-text-subtle',
                      ].join(' ')}
                      role="option"
                      aria-selected={selected}
                      title={optionLabel}
                      data-ui="provider-model-selector-provider-option"
                    >
                      {/* The same mark as the trigger, so a provider is found by its logo as well as its name. */}
                      <ProviderMark providerId={providerId} logoUrl={getLogoUrl(provider?.logoPath)} label={optionLabel} />
                      <span className="min-w-0 flex-1 truncate">{optionLabel}</span>
                      <span className="flex w-[13px] shrink-0" aria-hidden="true">
                        {selected && <Icon name="check" size={13} />}
                      </span>
                    </button>
                  )
                })}
              </div>
              {typeof onManageProviders === 'function' ? (
                <div className="mt-1 border-t border-surface-border pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProviderMenuOpen(false)
                      onManageProviders()
                    }}
                    className="min-h-7 w-full rounded-md px-2 py-1 text-left text-[11px] text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary focus-inset"
                    data-ui="provider-model-selector-manage-providers"
                    data-listbox-nav=""
                    tabIndex={-1}
                  >
                    {manageProvidersLabel}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {activeProvider && activeProvider.noKeyRequired && !activeProvider.localAvailable ? (
          <button
            type="button"
            onClick={onManageProviders || undefined}
            title={t('core:chat.providerSelector.localProviderHelp', { defaultValue: 'Start {{name}} and enable its local server. Configure its address in Settings → Providers.', name: activeProvider.name || activeProvider.id })}
            aria-label={t('core:chat.providerSelector.localProviderSettings', { defaultValue: 'Set up {{name}}', name: activeProvider.name || activeProvider.id })}
            className="rounded-r-lg px-2 text-[11px] text-text-muted hover:text-text-primary"
          >{t('core:chat.providerSelector.notRunning', { defaultValue: 'Not running' })}</button>
        ) : activeProvider && modelList.length === 0 ? (
          <span className="px-2 text-[11px] text-text-muted">{t('core:chat.providerSelector.noModelsLoaded', { defaultValue: 'No models loaded' })}</span>
        ) : activeProvider && (
          <div ref={modelMenuRef} className="relative flex w-fit min-w-0 max-w-[12rem]">
            <button
              ref={modelTriggerRef}
              type="button"
              onClick={() => {
                const opening = !effectiveModelMenuOpen
                if (opening) {
                  setExpandedGroup(selectedModelGroup)
                }
                if (typeof modelMenuOpenOverride !== 'boolean') {
                  setModelMenuOpen((prev) => !prev)
                }
                setProviderMenuOpen(false)
              }}
              className={[
                'relative inline-flex h-7 max-w-full items-center rounded-lg px-1.5 text-[11.5px] transition-colors',
                effectiveModelMenuOpen
                  ? 'bg-surface-border/40 text-text-primary'
                  : 'text-text-secondary hover:bg-surface-border/30 hover:text-text-primary',
              ].join(' ')}
              aria-haspopup="dialog"
              aria-expanded={effectiveModelMenuOpen}
              aria-label={[
                selectedModelText ? `${t('core:uiLabels.model')}: ${selectedModelText}` : selectedModelLabel,
                modelTriggerMark ? modelTriggerMarkLabel : '',
              ].filter(Boolean).join(', ')}
              title={[selectedModelLabel, modelTriggerMark ? modelTriggerMarkLabel : ''].filter(Boolean).join(' · ')}
              data-ui="provider-model-selector-model-trigger"
            >
              <span className={`min-w-0 truncate text-left font-medium text-text-subtle ${RAIL_LABEL_TEXT}`} data-ui="provider-model-selector-model-label">
                {shortModelLabel(modelProviderId, selectedModelLabel)}
              </span>
              {modelTriggerMark}
            </button>

            {/* The model popup holds a switch, group headers and a custom model field beside the
                options, so it is a dialog; each group's options form their own listbox. */}
            {effectiveModelMenuOpen && (
              <div
                ref={modelListRef}
                role="dialog"
                aria-label={t('core:uiLabels.model')}
                {...modelKeyboard}
                className="absolute left-0 bottom-[calc(100%+6px)] z-[70] w-max min-w-[min(10rem,var(--menu-inline-available,100vw))] max-w-[min(20rem,88vw,var(--menu-inline-available,100vw))] rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_14px_32px_rgb(var(--theme-shadow-rgb)_/_0.28)]"
                style={modelMenuFit}
                data-ui="provider-model-selector-model-menu"
                data-tooltip-beside=""
              >
                {/* Chromium makes a scroller whose children are all tabindex -1 a Tab stop of its
                    own; this one has no name and sat between the options and the custom model
                    field. Arrow keys already scroll it by moving focus between the options. */}
                <div className="max-h-72 overflow-y-auto pr-0.5" tabIndex={-1}>
                  {modelMenuTopContent && (
                    <div className="mb-1 px-0.5 pb-1" data-ui="provider-model-selector-menu-top">
                      {modelMenuTopContent}
                    </div>
                  )}
                  {modelGroups.map((groupEntry) => (
                    <div key={groupEntry.group || 'models'} className="mb-0.5 last:mb-0">
                      {/* One family needs no header: its models are the whole list. */}
                      {groupEntry.group && modelGroups.length > 1 ? (
                        <button
                          type="button"
                          data-listbox-nav=""
                          tabIndex={-1}
                          aria-expanded={effectiveExpandedGroup === groupEntry.group}
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            setExpandedGroup(effectiveExpandedGroup === groupEntry.group ? MANUAL_GROUP_COLLAPSE : groupEntry.group)
                          }}
                          className="flex min-h-7 w-full items-center justify-between rounded-md px-2 py-1 text-[11px] transition-colors text-text-secondary hover:bg-surface-panel-alt hover:text-text-primary focus-inset"
                          title={groupEntry.group}
                          data-ui="provider-model-selector-model-group"
                        >
                          <span className="mr-2 block min-w-0 flex-1 truncate text-left font-medium">
                            {groupEntry.group}
                          </span>
                          <span className="mr-2 text-text-tertiary" data-ui="provider-model-selector-group-count">({groupEntry.options.length})</span>
                          <ChevronDownIcon open={effectiveExpandedGroup === groupEntry.group} />
                        </button>
                      ) : null}

                      {(!groupEntry.group || effectiveExpandedGroup === groupEntry.group || modelGroups.length === 1) && (
                        <div className={groupEntry.group && modelGroups.length > 1 ? 'mt-0.5' : ''} role="listbox" aria-label={groupEntry.group || t('core:uiLabels.model')}>
                          {groupEntry.options.map((option) => {
                            const selected = option.id === selectedModelValue
                            const selectable = option.selectable !== false
                            const runtimeDetail = String(option.providerRuntimeBadge?.label || '').trim()
                            const catalogDetail = modelSelectorDetails(option, activeProvider, t)
                            const optionTitle = !selectable
                              ? (option.unavailableReason || `${option.label} is unavailable.`)
                              : option.providerRuntimeBadge?.title
                              ? `${option.label} - ${option.providerRuntimeBadge.title}`
                              : option.label
                            return (
                              <button
                                key={option.id}
                                type="button"
                                tabIndex={-1}
                                // An unavailable model stays focusable (aria-disabled below) but cannot be chosen.
                                onClick={() => {
                                  if (!selectable) return
                                  selectAndReturnFocus(modelTriggerRef, () => onModelOptionSelect(option.id))
                                }}
                                className={[
                                  'group mb-0.5 flex min-h-7 w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-[11px] font-normal transition-colors last:mb-0 focus-inset',
                                  !selectable
                                    ? 'cursor-not-allowed border-transparent text-text-muted opacity-50'
                                    : selected
                                    ? 'border-transparent bg-surface-panel-alt text-text-primary font-medium'
                                    : 'border-transparent text-text-muted hover:bg-surface-panel-alt hover:text-text-secondary',
                                ].join(' ')}
                                role="option"
                                aria-selected={selected}
                                aria-disabled={!selectable}
                                // Names only; context and prices show on hover and are read as a description.
                                title={`${optionTitle}\n${catalogDetail}`}
                                aria-description={catalogDetail || undefined}
                                data-ui="provider-model-selector-model-option"
                                data-tooltip-slow=""
                              >
                                <span className="block min-w-0 flex-1 truncate">{shortModelLabel(modelProviderId, option.displayLabel || option.label)}</span>
                                {runtimeDetail && (
                                  <span
                                    className="min-w-0 max-w-0 overflow-hidden truncate whitespace-nowrap text-[10px] text-text-tertiary opacity-0 transition-opacity group-hover:max-w-[38%] group-hover:opacity-100 group-focus-visible:max-w-[38%] group-focus-visible:opacity-100"
                                    aria-hidden="true"
                                    data-ui="provider-model-selector-option-detail"
                                  >
                                    {runtimeDetail}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {modelMenuBottomContent}
              </div>
            )}
          </div>
        )}
      </div>
      {trailingContent ? <div className="flex shrink-0 items-center">{trailingContent}</div> : null}
    </div>
  )
}
